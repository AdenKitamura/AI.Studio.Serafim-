import {
  FALLBACK_MODEL,
  PRIMARY_MODEL,
  createGenAI,
  getApiKey,
  trackGlobalTokens,
  withRetryAndFallback
} from './geminiService';
import { logger } from './logger';

/**
 * Google Maps & Places Intelligence Services for Serafim OS
 * Powered by Gemini with Google Search Grounding (no hardcoded stubs).
 */

export interface GroundingSource {
  title: string;
  url: string;
}

export interface VenueReview {
  author: string;
  rating: number;
  timeAgo: string;
  text: string;
}

export interface PlaceResult {
  name: string;
  address: string;
  category: string;
  rating: number;
  userRatingsTotal: number;
  priceLevel: string;
  openingHours: string;
  isOpenNow: boolean;
  summary: string;
  highlights: string[];
  reviews: VenueReview[];
  googleMapsUrl: string;
  sources?: GroundingSource[];
}

export interface DirectionsResult {
  origin: string;
  destination: string;
  travelMode: 'transit' | 'walking' | 'driving';
  distance: string;
  duration: string;
  routeSummary: string;
  nextDeparture?: string;
  transitLine?: string;
  transitInterval?: string;
  stopsCount?: number;
  steps: string[];
  departureAdvice: string;
  googleMapsUrl: string;
  sources?: GroundingSource[];
}

const PRIMARY_GROUNDING_MODEL = PRIMARY_MODEL;
const FALLBACK_GROUNDING_MODEL = FALLBACK_MODEL;

const extractJsonFromText = (rawText: string): any | null => {
  if (!rawText) return null;
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
};

const extractGroundingSources = (response: any): GroundingSource[] => {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri || chunk?.maps?.uri;
    const title = chunk?.web?.title || chunk?.maps?.title || uri;
    if (uri && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title: String(title), url: String(uri) });
    }
  }
  return sources.slice(0, 6);
};

const generateWithSearchGrounding = async (prompt: string) => {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('API-ключ Gemini не настроен. Добавьте ключ в настройках для поиска через Google Search.');
  }

  const ai = createGenAI();
  const response = await withRetryAndFallback(
    (model) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
    {
      primaryModel: PRIMARY_GROUNDING_MODEL,
      fallbackModel: FALLBACK_GROUNDING_MODEL,
      label: 'GoogleMaps.SearchGrounding',
    }
  );

  trackGlobalTokens(response?.usageMetadata?.totalTokenCount);
  return response;
};

/**
 * Searches real places, restaurants, cafes, spots via Gemini Google Search Grounding.
 */
export const searchPlaces = async (
  query: string,
  location?: string
): Promise<{ places: PlaceResult[]; summary: string; sources?: GroundingSource[] }> => {
  const cleanQuery = query.trim();
  const searchQuery = location ? `${cleanQuery}, ${location}` : cleanQuery;
  const fallbackMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(searchQuery)}`;

  const prompt = `Найди через Google Поиск актуальную, реальную информацию о месте или заведениях по запросу: "${cleanQuery}"${location ? ` в локации "${location}"` : ''}.
Не выдумывай адреса, рейтинги, цены, часы работы и отзывы. Используй только найденные в поиске факты; если какого-то показателя нет в поиске, укажи 0 для числа или "Уточняется" для текста.

Верни строго один JSON-объект (без markdown-обёрток и пояснений) следующей структуры:
{
  "summary": "краткое резюме результатов поиска на русском (1-2 предложения)",
  "places": [
    {
      "name": "точное название заведения или места",
      "address": "точный адрес из поиска",
      "category": "категория заведения на русском",
      "rating": 4.7,
      "userRatingsTotal": 120,
      "priceLevel": "средний чек или ценовая категория (если найдено)",
      "openingHours": "режим работы (если найдено)",
      "isOpenNow": true,
      "summary": "краткое описание места на основе реальных данных",
      "highlights": ["реальная особенность 1", "реальная особенность 2"],
      "reviews": [
        {
          "author": "источник или имя автора (если найдено)",
          "rating": 5,
          "timeAgo": "период или 'по отзывам'",
          "text": "краткая выдержка реального отзыва/впечатления гостей из поиска"
        }
      ],
      "googleMapsUrl": "ссылка на место или оставь пустым"
    }
  ]
}
Если запрос общий (например, лучшие кофейни), верни до 3 реальных заведений; если конкретное место — 1-2 точных совпадения.`;

  logger.log('Maps', `Поиск через Google Search Grounding: "${searchQuery}"`, 'info');
  const response = await generateWithSearchGrounding(prompt);
  const rawText = (response?.text || '').trim();
  const sources = extractGroundingSources(response);
  const parsed = extractJsonFromText(rawText);

  if (parsed && Array.isArray(parsed.places) && parsed.places.length > 0) {
    const places: PlaceResult[] = parsed.places.map((p: any) => {
      const placeName = String(p?.name || cleanQuery).trim();
      const placeQuery = location && !placeName.toLowerCase().includes(location.toLowerCase())
        ? `${placeName}, ${location}`
        : placeName;
      const mapsUrl =
        typeof p?.googleMapsUrl === 'string' && p.googleMapsUrl.startsWith('http')
          ? p.googleMapsUrl
          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeQuery)}`;

      return {
        name: placeName,
        address: String(p?.address || (location ? `${location} (уточните адрес на карте)` : 'Адрес уточняется')),
        category: String(p?.category || 'Место / Заведение'),
        rating: typeof p?.rating === 'number' && Number.isFinite(p.rating) ? p.rating : 0,
        userRatingsTotal:
          typeof p?.userRatingsTotal === 'number' && Number.isFinite(p.userRatingsTotal)
            ? p.userRatingsTotal
            : 0,
        priceLevel: String(p?.priceLevel || 'Уточняется'),
        openingHours: String(p?.openingHours || 'Уточняется'),
        isOpenNow: typeof p?.isOpenNow === 'boolean' ? p.isOpenNow : true,
        summary: String(p?.summary || parsed?.summary || ''),
        highlights: Array.isArray(p?.highlights) ? p.highlights.map(String).filter(Boolean) : [],
        reviews: Array.isArray(p?.reviews)
          ? p.reviews
              .filter((r: any) => r && r.text)
              .map((r: any) => ({
                author: String(r.author || 'Посетитель'),
                rating: typeof r.rating === 'number' && Number.isFinite(r.rating) ? r.rating : 5,
                timeAgo: String(r.timeAgo || 'по отзывам'),
                text: String(r.text),
              }))
          : [],
        googleMapsUrl: mapsUrl,
        sources,
      };
    });

    return {
      places,
      summary: String(parsed.summary || `Найдено мест: ${places.length}`),
      sources,
    };
  }

  // Fallback if model returned plain grounded prose instead of JSON
  if (!rawText) {
    throw new Error('Не удалось получить данные о заведении из Google Поиска.');
  }

  return {
    places: [
      {
        name: cleanQuery,
        address: location || 'Уточните по ссылке на карте',
        category: 'Результаты Google Поиска',
        rating: 0,
        userRatingsTotal: 0,
        priceLevel: 'Уточняется',
        openingHours: 'Уточняется',
        isOpenNow: true,
        summary: rawText,
        highlights: [],
        reviews: [],
        googleMapsUrl: fallbackMapsUrl,
        sources,
      },
    ],
    summary: rawText,
    sources,
  };
};

/**
 * Calculates real directions, transit routes, and ETA via Gemini Google Search Grounding.
 */
export const getDirectionsAndETA = async (
  origin: string,
  destination: string,
  travelMode: 'transit' | 'walking' | 'driving' = 'transit'
): Promise<DirectionsResult> => {
  const modeKey = travelMode === 'transit' ? 'transit' : travelMode === 'driving' ? 'driving' : 'walking';
  const mapsRouteUrl = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=${modeKey}`;

  const modeRu =
    travelMode === 'transit'
      ? 'общественный транспорт (автобусы, троллейбусы, метро, маршрутки)'
      : travelMode === 'driving'
      ? 'автомобиль / такси'
      : 'пешком';

  const prompt = `Найди через Google Поиск реальный маршрут и ориентировочное время в пути от "${origin}" до "${destination}" способом: ${modeRu}.
Не выдумывай несуществующие номера автобусов или расстояния — опирайся на реальную географию, улицы и маршруты транспорта из поиска.

Верни строго один JSON-объект (без markdown-обёрток и пояснений) следующей структуры:
{
  "distance": "реальное примерное расстояние (например, '3.5 км')",
  "duration": "реальное ориентировочное время в пути (например, '20–25 мин')",
  "routeSummary": "краткое описание реального маршрута через улицы/транспорт",
  "transitLine": "реальные номера маршрутов транспорта или название линии (если travelMode='transit', иначе null)",
  "nextDeparture": "информация об интервале или расписании (если найдена, иначе null)",
  "transitInterval": "интервал движения (если найден, иначе null)",
  "stopsCount": 0,
  "steps": ["шаг 1", "шаг 2", "шаг 3"],
  "departureAdvice": "практический совет по маршруту с учетом расстояния и транспорта"
}`;

  logger.log('Maps', `Расчёт маршрута через Google Search Grounding: "${origin}" -> "${destination}" (${modeKey})`, 'info');
  const response = await generateWithSearchGrounding(prompt);
  const rawText = (response?.text || '').trim();
  const sources = extractGroundingSources(response);
  const parsed = extractJsonFromText(rawText);

  if (parsed && typeof parsed === 'object') {
    return {
      origin,
      destination,
      travelMode,
      distance: String(parsed.distance || 'Уточняется на карте'),
      duration: String(parsed.duration || 'Уточняется на карте'),
      routeSummary: String(parsed.routeSummary || rawText || `Маршрут от "${origin}" до "${destination}"`),
      transitLine: parsed.transitLine ? String(parsed.transitLine) : undefined,
      nextDeparture: parsed.nextDeparture ? String(parsed.nextDeparture) : undefined,
      transitInterval: parsed.transitInterval ? String(parsed.transitInterval) : undefined,
      stopsCount: typeof parsed.stopsCount === 'number' && parsed.stopsCount > 0 ? parsed.stopsCount : undefined,
      steps: Array.isArray(parsed.steps) && parsed.steps.length > 0
        ? parsed.steps.map(String)
        : [`Откройте маршрут на Google Картах: ${origin} → ${destination}`],
      departureAdvice: String(parsed.departureAdvice || 'Проверьте актуальную дорожную ситуацию по ссылке Google Maps.'),
      googleMapsUrl: mapsRouteUrl,
      sources,
    };
  }

  if (!rawText) {
    throw new Error('Не удалось получить маршрут из Google Поиска.');
  }

  return {
    origin,
    destination,
    travelMode,
    distance: 'Уточняется на карте',
    duration: 'Уточняется на карте',
    routeSummary: rawText,
    steps: [rawText],
    departureAdvice: 'Актуальное время и движение транспорта доступны по ссылке Google Maps.',
    googleMapsUrl: mapsRouteUrl,
    sources,
  };
};
