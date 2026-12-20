import React, { useRef, useState } from 'react';
import { themes } from '../themes';
import { ThemeKey, IconWeight, GeminiModel, FontFamily } from '../types';
import { 
  CheckCircle, Palette, Database, Download, Upload, 
  AlertTriangle, PenTool, Zap, Brain, RefreshCw, Key, Eye, EyeOff, Trash2
} from 'lucide-react';

interface SettingsProps {
  currentTheme: ThemeKey;
  setTheme: (theme: ThemeKey) => void;
  geminiModel: GeminiModel;
  setGeminiModel: (m: GeminiModel) => void;
  onClose: () => void;
  exportData: any;
  onImport: (data: any) => void;
  customization: {
    iconWeight: IconWeight;
    setIconWeight: (w: IconWeight) => void;
    font: FontFamily;
    setFont: (f: FontFamily) => void;
  };
}

const Settings: React.FC<SettingsProps> = ({ 
    currentTheme, setTheme, geminiModel, setGeminiModel, 
    onClose, exportData, onImport, customization 
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [apiKeyInput, setApiKeyInput] = useState<string>(() => {
    try {
      return localStorage.getItem('serafim_gemini_api_key') || '';
    } catch {
      return '';
    }
  });
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeyStatus, setApiKeyStatus] = useState<'saved' | 'removed' | null>(null);

  const handleSaveApiKey = () => {
    const cleaned = apiKeyInput.trim();
    try {
      if (cleaned) {
        localStorage.setItem('serafim_gemini_api_key', cleaned);
        setApiKeyInput(cleaned);
        setApiKeyStatus('saved');
      } else {
        localStorage.removeItem('serafim_gemini_api_key');
        setApiKeyInput('');
        setApiKeyStatus('removed');
      }
      setTimeout(() => setApiKeyStatus(null), 2500);
    } catch {}
  };

  const handleClearApiKey = () => {
    try {
      localStorage.removeItem('serafim_gemini_api_key');
    } catch {}
    setApiKeyInput('');
    setApiKeyStatus('removed');
    setTimeout(() => setApiKeyStatus(null), 2500);
  };

  const handleExport = () => {
    const dataStr = JSON.stringify(exportData, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `serafim-backup-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const json = JSON.parse(e.target?.result as string);
            onImport(json);
            alert('Данные успешно импортированы!');
        } catch (err) {
            alert('Ошибка импорта. Некорректный формат файла.');
        }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUpdateApp = () => {
      if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then((registrations) => {
              for (const registration of registrations) {
                  registration.unregister();
              }
              window.location.reload();
          });
      } else {
          window.location.reload();
      }
  };

  const iconWeights: {id: IconWeight, label: string}[] = [
      { id: '1px', label: 'Ultra Thin' },
      { id: '1.5px', label: 'Thin' },
      { id: '2px', label: 'Regular' },
      { id: '2.5px', label: 'Medium' },
      { id: '3px', label: 'Bold' },
  ];

  return (
    <div className="h-full bg-transparent p-6 overflow-y-auto no-scrollbar relative z-50">
      
      <div className="max-w-xl mx-auto space-y-8 pb-24">
        
        {/* --- SYSTEM UPDATE --- */}
        <section>
            <div className="glass-panel p-4 rounded-2xl flex items-center justify-between border-emerald-500/20 bg-emerald-500/5">
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-emerald-500/20 text-emerald-500 rounded-lg"><RefreshCw size={18} /></div>
                    <div>
                        <h3 className="text-sm font-bold text-[var(--text-main)]">Версия Приложения</h3>
                        <p className="text-[10px] text-[var(--text-muted)] opacity-60">Обновить до последней версии</p>
                    </div>
                </div>
                <button 
                    onClick={handleUpdateApp}
                    className="px-4 py-2 bg-emerald-500 text-[var(--text-on-accent)] rounded-xl text-xs font-bold uppercase tracking-widest hover:bg-emerald-600 transition-all shadow-lg active:scale-95"
                >
                    Обновить
                </button>
            </div>
        </section>

        {/* --- APPEARANCE --- */}
        <section>
          <div className="flex items-center gap-3 mb-4 px-2">
            <Palette size={16} className="text-[var(--accent)]" />
            <h3 className="text-xs font-black text-[var(--text-muted)] uppercase tracking-widest">Атмосфера</h3>
          </div>

          <div className="grid grid-cols-2 gap-3">
             {(Object.keys(themes) as ThemeKey[]).map((key) => {
               const theme = themes[key];
               const isActive = currentTheme === key;
               return (
                 <button
                   key={key}
                   onClick={() => setTheme(key)}
                   className={`
                     relative h-20 rounded-2xl p-3 flex flex-col justify-between transition-all duration-300
                     ${isActive ? 'ring-2 ring-[var(--accent)] scale-[1.02] shadow-lg' : 'hover:scale-[1.02]'}
                     glass-panel
                   `}
                   style={{
                      backgroundColor: isActive ? 'color-mix(in srgb, var(--bg-item), transparent 20%)' : 'color-mix(in srgb, var(--bg-item), transparent 60%)'
                   }}
                 >
                   <div className="flex items-center gap-2">
                      <div className="w-4 h-4 rounded-full shadow-sm" style={{ backgroundColor: theme.colors['--accent'] }}></div>
                      <div className="w-4 h-4 rounded-full shadow-sm border border-white/10" style={{ backgroundColor: theme.colors['--bg-main'] }}></div>
                   </div>
                   <div className="flex justify-between items-end">
                     <span className={`text-[9px] font-black uppercase tracking-widest ${isActive ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>
                       {theme.name}
                     </span>
                     {isActive && <CheckCircle size={12} className="text-[var(--accent)]" />}
                   </div>
                 </button>
               );
             })}
          </div>
        </section>

        {/* --- AI MODEL --- */}
        <section>
          <div className="flex items-center gap-3 mb-4 px-2">
            <Brain size={16} className="text-[var(--accent)]" />
            <h3 className="text-xs font-black text-[var(--text-muted)] uppercase tracking-widest">Нейросетевая Модель</h3>
          </div>
          <div className="glass-panel p-2 rounded-2xl flex gap-2">
              <button 
                  onClick={() => setGeminiModel('flash')}
                  className={`flex-1 py-4 rounded-xl flex flex-col items-center justify-center gap-2 transition-all ${geminiModel === 'flash' ? 'bg-[var(--bg-main)] shadow-md border border-[var(--border-color)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-item)]'}`}
              >
                  <Zap size={20} className={geminiModel === 'flash' ? 'text-yellow-500' : 'opacity-50'} />
                  <span className={`text-[10px] font-black uppercase tracking-widest ${geminiModel === 'flash' ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>Gemini 4 Hydrogen</span>
                  <span className="text-[9px] text-[var(--text-muted)] opacity-60">Быстрая и умная</span>
              </button>
              
              <button 
                  onClick={() => setGeminiModel('pro')}
                  className={`flex-1 py-4 rounded-xl flex flex-col items-center justify-center gap-2 transition-all ${geminiModel === 'pro' ? 'bg-[var(--bg-main)] shadow-md border border-[var(--border-color)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-item)]'}`}
              >
                  <Brain size={20} className={geminiModel === 'pro' ? 'text-purple-500' : 'opacity-50'} />
                  <span className={`text-[10px] font-black uppercase tracking-widest ${geminiModel === 'pro' ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}`}>Hydrogen Deep</span>
                  <span className="text-[9px] text-[var(--text-muted)] opacity-60">Глубокий анализ</span>
              </button>
          </div>
        </section>

        {/* --- GEMINI API KEY --- */}
        <section>
          <div className="flex items-center justify-between mb-4 px-2">
            <div className="flex items-center gap-3">
              <Key size={16} className="text-[var(--accent)]" />
              <h3 className="text-xs font-black text-[var(--text-muted)] uppercase tracking-widest">Gemini API Key</h3>
            </div>
            {apiKeyStatus === 'saved' && (
              <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider">Сохранено</span>
            )}
            {apiKeyStatus === 'removed' && (
              <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">Удалено</span>
            )}
          </div>
          <div className="glass-panel p-3 rounded-2xl flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="AIza..."
                aria-label="Gemini API Key"
                className="w-full bg-[var(--bg-main)] border border-[var(--border-color)] rounded-xl pl-3 pr-9 py-2 text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)]/50 focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((prev) => !prev)}
                aria-label={showApiKey ? 'Скрыть ключ' : 'Показать ключ'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              >
                {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
            {apiKeyInput && (
              <button
                type="button"
                onClick={handleClearApiKey}
                title="Очистить ключ"
                aria-label="Очистить ключ"
                className="p-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-rose-500 transition-colors"
              >
                <Trash2 size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveApiKey}
              className="px-3.5 py-2 bg-[var(--accent)] text-[var(--text-on-accent)] rounded-xl text-[10px] font-black uppercase tracking-wider hover:opacity-90 active:scale-95 transition-all shrink-0"
            >
              Сохранить
            </button>
          </div>
        </section>

        {/* --- TYPOGRAPHY --- */}
        <section>
          <div className="flex items-center gap-3 mb-4 px-2">
            <PenTool size={16} className="text-[var(--accent)]" />
            <h3 className="text-xs font-black text-[var(--text-muted)] uppercase tracking-widest">Шрифт</h3>
          </div>
          <div className="glass-panel p-2 rounded-2xl">
            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto no-scrollbar">
              {(['JetBrains Mono', 'Inter', 'SF Pro Text', 'Roboto', 'Outfit', 'Space Grotesk', 'Playfair Display', 'Fira Code', 'system-ui'] as FontFamily[]).map(font => (
                 <button
                    key={font}
                    onClick={() => customization.setFont(font)}
                    className={`py-3 px-4 rounded-xl text-xs font-bold text-left transition-all ${customization.font === font ? 'bg-[var(--bg-main)] text-[var(--text-main)] border border-[var(--border-color)] shadow-sm' : 'text-[var(--text-muted)] hover:bg-[var(--bg-item)] border border-transparent'}`}
                    style={{ fontFamily: font === 'JetBrains Mono' ? '"JetBrains Mono", monospace' : font === 'Inter' ? '"Inter", sans-serif' : font === 'SF Pro Text' ? '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif' : font === 'Roboto' ? '"Roboto", sans-serif' : font === 'Outfit' ? '"Outfit", sans-serif' : font === 'Space Grotesk' ? '"Space Grotesk", sans-serif' : font === 'Playfair Display' ? '"Playfair Display", serif' : font === 'Fira Code' ? '"Fira Code", monospace' : 'system-ui, sans-serif' }}
                 >
                    {font}
                 </button>
              ))}
            </div>
          </div>
        </section>

        {/* --- ICON WEIGHT --- */}
        <section>
          <div className="flex items-center gap-3 mb-4 px-2">
            <PenTool size={16} className="text-[var(--accent)]" />
            <h3 className="text-xs font-black text-[var(--text-muted)] uppercase tracking-widest">Вес Иконок</h3>
          </div>
          <div className="flex bg-[var(--bg-main)] p-1 rounded-xl border border-[var(--border-color)]">
              {iconWeights.map((w) => (
                  <button
                      key={w.id}
                      onClick={() => customization.setIconWeight(w.id)}
                      className={`flex-1 py-2 rounded-lg flex items-center justify-center transition-all ${customization.iconWeight === w.id ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'}`}
                  >
                      <div className="w-4 h-4 rounded-full border border-current" style={{ borderWidth: w.id }}></div>
                  </button>
              ))}
          </div>
        </section>

        {/* --- GOOGLE WORKSPACE --- */}
        <section>
          <div className="flex items-center gap-3 mb-4 px-2">
            <RefreshCw size={16} className="text-emerald-400" />
            <h3 className="text-xs font-black text-[var(--text-muted)] uppercase tracking-widest">Google Workspace</h3>
          </div>

          <div className="glass-panel p-5 rounded-3xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-[var(--text-main)]">Google Календарь</h4>
                <p className="text-[10px] text-[var(--text-muted)] opacity-70 mt-0.5">
                  Push-напоминания и уведомления встреч даже при закрытом приложении
                </p>
              </div>
              <button
                onClick={async () => {
                  try {
                    const { connectGoogleServices } = await import('../services/googleService');
                    await connectGoogleServices();
                  } catch (e: any) {
                    console.warn('Google Workspace connect error:', e);
                  }
                }}
                className="px-3.5 py-2 bg-[var(--accent)] text-[var(--text-on-accent)] font-bold text-xs uppercase tracking-wider rounded-xl hover:opacity-90 active:scale-95 transition-all shadow-md"
              >
                Подключить
              </button>
            </div>
          </div>
        </section>

        {/* --- DATA --- */}
        <section>
          <div className="flex items-center gap-3 mb-4 px-2">
            <Database size={16} className="text-amber-500" />
            <h3 className="text-xs font-black text-[var(--text-muted)] uppercase tracking-widest">Данные</h3>
          </div>

          <div className="glass-panel p-5 rounded-3xl space-y-4">
              <div className="flex items-start gap-3 p-3 bg-amber-500/5 rounded-xl border border-amber-500/10">
                  <AlertTriangle size={16} className="text-amber-500 shrink-0" />
                  <p className="text-[10px] text-amber-500/80 font-bold leading-relaxed">
                      Локальное хранилище. Создавайте резервные копии.
                  </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                  <button 
                      onClick={handleExport}
                      className="py-4 bg-[var(--bg-main)] border border-[var(--border-color)] rounded-2xl flex flex-col items-center justify-center gap-2 hover:border-[var(--text-muted)] transition-all group"
                  >
                      <Download size={20} className="text-[var(--text-muted)] group-hover:text-[var(--text-main)]" />
                      <span className="text-[9px] font-black uppercase text-[var(--text-muted)] group-hover:text-[var(--text-main)]">Бэкап</span>
                  </button>
                  <button 
                      onClick={() => fileInputRef.current?.click()}
                      className="py-4 bg-[var(--bg-main)] border border-[var(--border-color)] rounded-2xl flex flex-col items-center justify-center gap-2 hover:border-[var(--text-muted)] transition-all group"
                  >
                      <Upload size={20} className="text-[var(--text-muted)] group-hover:text-[var(--text-main)]" />
                      <span className="text-[9px] font-black uppercase text-[var(--text-muted)] group-hover:text-[var(--text-main)]">Восстановить</span>
                  </button>
              </div>
              <input type="file" ref={fileInputRef} className="hidden" accept=".json" onChange={handleFileImport} />
          </div>
        </section>
        
        {/* Footer */}
        <div className="text-center py-6 opacity-30">
            <p className="text-[9px] font-black uppercase tracking-widest">Serafim OS v4.5 Pro</p>
            <p className="text-[9px] font-serif italic mt-1">For Cognitive Excellence</p>
        </div>

      </div>
    </div>
  );
};

export default Settings;