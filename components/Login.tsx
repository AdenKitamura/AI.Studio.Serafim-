import React, { useState, useEffect } from 'react';
import { auth } from '../services/firebaseClient';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { WORKSPACE_SCOPES, setCachedAccessToken } from '../services/googleService';
import { Fingerprint, Loader2, Copy, Check, ExternalLink, AlertCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import BackgroundGlow from './BackgroundGlow';

interface LoginProps {
  onContinueAsGuest?: () => void;
}

const Login: React.FC<LoginProps> = ({ onContinueAsGuest }) => {
  const [loading, setLoading] = useState(false);
  const [isTelegram, setIsTelegram] = useState(false);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const ua = (navigator.userAgent || navigator.vendor || (window as any).opera || '').toLowerCase();
      const tg = ua.includes('telegram') || ua.includes('tg');
      const inApp = tg || 
        ua.includes('fban') || 
        ua.includes('fbav') || 
        ua.includes('instagram') || 
        ua.includes('micromessenger') || 
        ua.includes('line/') || 
        ua.includes('vkshare') || 
        (ua.includes('iphone') && !ua.includes('safari') && !ua.includes('crios'));
      
      setIsTelegram(tg);
      setIsInAppBrowser(inApp);
    }
  }, []);

  const handleCopyLink = async () => {
    try {
      const currentUrl = window.location.href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(currentUrl);
      } else {
        const input = document.createElement('input');
        input.value = currentUrl;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (e) {
      console.warn('Copy link error:', e);
    }
  };

  const handleGoogleLogin = async (includeWorkspaceScopes = true) => {
    setLoading(true);
    setErrorMessage(null);

    try {
      const provider = new GoogleAuthProvider();
      if (includeWorkspaceScopes) {
        for (const scope of WORKSPACE_SCOPES) {
          provider.addScope(scope);
        }
      }
      provider.setCustomParameters({
        prompt: 'select_account'
      });

      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setCachedAccessToken(credential.accessToken);
      }
    } catch (error: any) {
      console.error('Login Error:', error);
      setLoading(false);

      if (error.code === 'auth/popup-blocked') {
        setErrorMessage('Браузер заблокировал всплывающее окно Google. Разрешите всплывающие окна в настройках браузера или откройте ссылку в обычном Safari/Chrome.');
      } else if (error.code === 'auth/popup-closed-by-user') {
        // Окно закрыто пользователем без ошибки
        setErrorMessage(null);
      } else if (error.code === 'auth/unauthorized-domain') {
        setErrorMessage('Домен приложения не добавлен в авторизованные домены Firebase Console.');
      } else if (
        error.message?.includes('access_denied') || 
        error.code === 'auth/access-denied' ||
        error.message?.includes('blocked')
      ) {
        setErrorMessage('Google запросил подтверждение прав доступа. 1) Если Google показывает «Приложение не проверено»: нажмите «Дополнительно (Advanced)» → «Перейти на страницу приложения», чтобы разрешить доступ. 2) Если статус проекта в Google Cloud Console — «Testing», добавьте аккаунт в Test users или опубликуйте экран согласия (Publish App).');
      } else if (
        error.message?.includes('missing initial state') || 
        error.code === 'auth/cancelled-popup-request' ||
        (isInAppBrowser && error.code === 'auth/internal-error')
      ) {
        setErrorMessage('Сессия прервана браузером (missing initial state). Встроенные браузеры блокируют межсайтовые сессии Google. Скопируйте ссылку ниже и откройте в обычном Chrome/Safari, либо войдите без аккаунта.');
      } else if (error.code === 'auth/network-request-failed') {
        setErrorMessage('Сетевая ошибка при связи с сервером Google. Проверьте подключение к интернету.');
      } else {
        setErrorMessage(error.message || 'Не удалось завершить вход. Попробуйте еще раз.');
      }
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex flex-col bg-black relative overflow-hidden text-white font-sans selection:bg-emerald-500/30">
      <BackgroundGlow />
      
      {/* Background radial gradient */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,_rgba(16,185,129,0.08)_0%,_transparent_60%)] pointer-events-none" />
      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-emerald-500/20 to-transparent" />
      
      {/* Main Content Area */}
      <main className="flex-1 flex flex-col items-center justify-center relative z-10 w-full px-5 py-8 max-w-md mx-auto">
        
        {/* Brand Icon */}
        <div className="mb-7 relative group cursor-default">
          <div className="w-20 h-20 rounded-3xl bg-[#090d16] border border-white/10 overflow-hidden flex items-center justify-center relative shadow-2xl shadow-emerald-500/10">
            <img src="/icon-512.png?v=5" alt="Serafim OS" className="w-full h-full object-cover" />
          </div>
        </div>

        {/* Brand Header */}
        <div className="text-center mb-8 space-y-2">
          <h1 className="text-3xl font-extrabold tracking-tight text-white">
            Serafim<span className="text-emerald-400">.</span>OS
          </h1>
          <p className="text-xs text-zinc-400 font-normal leading-relaxed max-w-xs mx-auto">
            Личная операционная система продуктивности
          </p>
        </div>

        {/* In-App Browser Warning Banner (Telegram / WebKit) */}
        {isInAppBrowser && (
          <div className="w-full mb-5 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 backdrop-blur-md text-left animate-in fade-in slide-in-from-top-2 duration-300">
            <div className="flex items-start gap-3">
              <ExternalLink size={18} className="text-amber-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-amber-300">
                  {isTelegram ? 'Открыто во встроенном браузере Telegram' : 'Встроенный браузер приложения'}
                </p>
                <p className="text-[11px] text-zinc-300 mt-1 leading-normal">
                  Мессенджер блокирует защищенную авторизацию Google (ошибка <i>missing initial state</i>).
                </p>
                <div className="mt-2.5 pt-2 border-t border-amber-500/15 text-[11px] text-zinc-300 space-y-1">
                  <p>1. Нажмите меню <strong>[ ••• ]</strong> в углу экрана</p>
                  <p>2. Выберите <strong>«Открыть в Safari»</strong> или <strong>«В браузере»</strong></p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="mt-3 w-full py-2.5 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 text-xs font-medium transition-colors flex items-center justify-center gap-2 active:scale-[0.98]"
                >
                  {copied ? (
                    <>
                      <Check size={14} className="text-emerald-400" />
                      <span className="text-emerald-300 font-semibold">Ссылка скопирована! Вставьте в Safari</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>Скопировать ссылку для Safari / Chrome</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Error Notification Card */}
        {errorMessage && (
          <div className="w-full mb-5 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 backdrop-blur-md text-left animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-start gap-3">
              <AlertCircle size={18} className="text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-rose-300 leading-relaxed">
                  {errorMessage}
                </p>
                <div className="mt-3 flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleGoogleLogin(true)}
                    disabled={loading}
                    className="py-1.5 px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-xs font-medium transition-colors flex items-center gap-1.5"
                  >
                    <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
                    <span>Повторить вход с Календарем</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGoogleLogin(false)}
                    disabled={loading}
                    className="py-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 text-xs font-medium transition-colors"
                    title="Войти только для задач и заметок без прав Google Workspace"
                  >
                    <span>Войти только в профиль</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="py-1.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-xs font-medium transition-colors flex items-center gap-1.5"
                  >
                    <Copy size={12} />
                    <span>Скопировать ссылку</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Actions Container */}
        <div className="w-full space-y-3">
          {/* Primary Action Button - Google Firebase */}
          <button
            type="button"
            onClick={() => handleGoogleLogin(true)}
            disabled={loading}
            className="group relative w-full h-14 bg-white hover:bg-zinc-100 text-zinc-950 rounded-2xl font-bold text-sm transition-all duration-200 active:scale-[0.98] disabled:opacity-50 disabled:cursor-wait overflow-hidden shadow-lg shadow-white/5 flex items-center justify-center gap-3 px-5"
          >
            {loading ? (
              <>
                <Loader2 size={18} className="animate-spin text-zinc-950" />
                <span className="whitespace-nowrap">Авторизация в Google...</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                <span className="whitespace-nowrap">Войти через Google</span>
              </>
            )}
          </button>

          <p className="text-[11px] text-zinc-400 text-center flex items-center justify-center gap-1.5 pt-0.5">
            <ShieldCheck size={13} className="text-emerald-400 shrink-0" />
            <span>Автоматический запрос доступа к вашему Календарю</span>
          </p>

          {onContinueAsGuest && (
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="w-full h-12 bg-zinc-900/60 hover:bg-zinc-800 text-zinc-300 rounded-2xl font-medium text-xs border border-white/5 transition-all duration-200 active:scale-[0.98] flex items-center justify-center gap-2"
            >
              <span>Продолжить без аккаунта (Локальный режим)</span>
            </button>
          )}
        </div>

        {/* Unboxed Metadata Text */}
        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-zinc-500 text-center flex-wrap">
          <span>Синхронизация Firestore</span>
          <span aria-hidden="true">·</span>
          <span>Google Календарь</span>
        </div>

      </main>

      {/* Footer */}
      <footer className="py-4 relative z-10 text-center shrink-0 border-t border-white/5 bg-zinc-950/40 backdrop-blur-md">
        <p className="text-xs text-zinc-500">
          Serafim OS · Безопасный вход через Google
        </p>
      </footer>

    </div>
  );
};

export default Login;
