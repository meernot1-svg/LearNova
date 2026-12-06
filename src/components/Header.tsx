import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Sun, Moon, Zap, LogIn, UserPlus, LogOut, Settings, Volume2, VolumeX, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { useLanguage, LANGUAGE_OPTIONS, type AppLanguage } from '../hooks/useLanguage';
import { useGlobalTtsVolume } from '../lib/ttsVolume';
import { auth } from '../lib/firebase';
import { Logo, BrandWordmark } from './Logo';
import { PWAInstallButton } from './PWAInstallButton';

export default function Header() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage } = useLanguage();
  const [ttsVolume, setTtsVolume] = useGlobalTtsVolume();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const lastNonZeroVolRef = useRef(ttsVolume > 0 ? ttsVolume : 0.85);
  const settingsContainerRef = useRef<HTMLDivElement | null>(null);

  if (ttsVolume > 0) {
    lastNonZeroVolRef.current = ttsVolume;
  }

  useEffect(() => {
    if (!settingsOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (settingsContainerRef.current && !settingsContainerRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [settingsOpen]);

  const handleLogout = async () => {
    await auth.signOut();
    navigate('/');
  };

  const themeOptions: { id: 'light' | 'dark' | 'midnight', icon: React.ReactNode }[] = [
    { id: 'light', icon: <Sun size={18} /> },
    { id: 'midnight', icon: <Zap size={18} /> },
    { id: 'dark', icon: <Moon size={18} /> },
  ];

  const volumePercent = Math.round(ttsVolume * 100);

  return (
    <motion.header
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="sticky top-0 z-50 bg-background/85 backdrop-blur-lg border-b border-border transition-colors"
    >
      <div className="px-6 md:px-12 h-20 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
           <Link to="/" className="flex items-center gap-3 font-black text-2xl tracking-tight group whitespace-nowrap shrink-0">
              <Logo className="w-10 h-10 group-hover:scale-105 group-hover:-rotate-3 transition-transform duration-300 shadow-lg shadow-primary/20 text-primary" />
              <BrandWordmark className="hidden sm:inline-flex" />
           </Link>
        </div>

        <div className="flex items-center gap-2 sm:gap-4 md:gap-5">
          <PWAInstallButton />

          <select
            aria-label="Language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as AppLanguage)}
            className="hidden sm:block bg-muted/60 border border-border rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-foreground cursor-pointer hover:border-primary/40 transition-colors"
            title="Select Study & AI Language"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.nativeLabel}
              </option>
            ))}
          </select>

          <div className="flex items-center bg-muted/50 rounded-full p-1 border border-border relative">
            {themeOptions.map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = e.clientX || rect.left + rect.width / 2;
                    const y = e.clientY || rect.top + rect.height / 2;
                    setTheme(opt.id, { x, y });
                  }}
                  aria-label={`${opt.id.charAt(0).toUpperCase() + opt.id.slice(1)} Mode`}
                  aria-pressed={active}
                  className={`relative p-2 rounded-full transition-colors cursor-pointer ${
                    active
                      ? 'text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  title={`${opt.id.charAt(0).toUpperCase() + opt.id.slice(1)} Mode`}
                >
                  {active && (
                    <motion.span
                      layoutId="header-theme-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                      className="absolute inset-0 rounded-full bg-primary shadow-md"
                    />
                  )}
                  <motion.span
                    animate={active ? { rotate: [0, -14, 0], scale: [0.9, 1.12, 1] } : { rotate: 0, scale: 1 }}
                    transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    className="relative z-10 block"
                  >
                    {opt.icon}
                  </motion.span>
                </button>
              );
            })}
          </div>

          {/* Global Settings Panel Trigger (TTS Volume Slider, Language, Theme) */}
          <div className="relative" ref={settingsContainerRef}>
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              aria-label="Open settings panel"
              aria-expanded={settingsOpen}
              title="Settings & Lumi Voice Volume"
              className={`p-2 rounded-xl border transition-colors cursor-pointer flex items-center gap-1.5 ${
                settingsOpen
                  ? 'bg-primary text-primary-foreground border-primary shadow-md'
                  : 'bg-muted/50 border-border text-muted-foreground hover:text-foreground hover:border-primary/40'
              }`}
            >
              <Settings size={17} />
              <span className="hidden md:inline text-[11px] font-bold">
                {volumePercent}%
              </span>
            </button>

            <AnimatePresence>
              {settingsOpen && (
                <motion.div
                  role="dialog"
                  aria-label="Settings Panel"
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.96 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  className="absolute right-0 mt-2.5 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-card/98 backdrop-blur-xl border border-border shadow-2xl p-4 space-y-4 z-50"
                >
                  <div className="flex items-center justify-between border-b border-border/70 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Settings size={15} className="text-primary" />
                      <h3 className="text-sm font-black text-foreground">Voice & App Settings</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(false)}
                      aria-label="Close settings panel"
                      className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {/* Global TTS Volume Slider */}
                  <div className="space-y-2.5 bg-muted/35 border border-border/70 rounded-xl p-3">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="global-tts-volume-slider" className="text-xs font-bold text-foreground">
                        Lumi & Voice Volume
                      </label>
                      <span className="text-xs font-black tabular-nums text-primary">
                        {volumePercent}%
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (ttsVolume > 0) {
                            lastNonZeroVolRef.current = ttsVolume;
                            setTtsVolume(0);
                          } else {
                            setTtsVolume(lastNonZeroVolRef.current || 0.85);
                          }
                        }}
                        aria-label={ttsVolume > 0 ? 'Mute TTS voice' : 'Unmute TTS voice'}
                        title={ttsVolume > 0 ? 'Mute TTS voice' : 'Unmute TTS voice'}
                        className="p-1.5 rounded-lg bg-background border border-border text-foreground hover:border-primary/50 cursor-pointer shrink-0"
                      >
                        {ttsVolume === 0 ? <VolumeX size={15} className="text-rose-500" /> : <Volume2 size={15} className="text-primary" />}
                      </button>

                      <input
                        id="global-tts-volume-slider"
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={volumePercent}
                        onChange={(e) => setTtsVolume(Number(e.target.value) / 100)}
                        aria-label="Global TTS Volume"
                        className="w-full h-2 accent-primary cursor-pointer"
                      />
                    </div>

                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Controls Lumi and all voice explanations independently of your device volume.
                    </p>
                  </div>

                  {/* Study & AI Language */}
                  <div className="space-y-1.5">
                    <label htmlFor="settings-language-select" className="text-xs font-bold text-foreground block">
                      Study & AI Language
                    </label>
                    <select
                      id="settings-language-select"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as AppLanguage)}
                      className="w-full bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold text-foreground cursor-pointer focus:outline-none focus:border-primary"
                    >
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.nativeLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Quick Theme Picker */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold text-foreground block">Appearance Theme</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {themeOptions.map((opt) => {
                        const active = theme === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              setTheme(opt.id, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
                            }}
                            className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl border text-[11px] font-bold capitalize cursor-pointer transition-colors ${
                              active
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'bg-background border-border text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {opt.icon}
                            <span>{opt.id}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {!user ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="flex items-center gap-1.5 px-3 py-2 sm:px-4 sm:py-2 text-xs sm:text-sm font-medium hover:text-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer btn-press"
              >
                <LogIn size={16} />
                <span className="hidden xs:inline">Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="flex items-center gap-1.5 px-3.5 py-2 sm:px-4 sm:py-2 text-xs sm:text-sm font-bold bg-primary text-primary-foreground rounded-xl hover:opacity-95 shadow-md shadow-primary/15 whitespace-nowrap shrink-0 cursor-pointer btn-press cta-shimmer"
              >
                <UserPlus size={16} />
                <span>Join</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 sm:gap-4">
              <Link to="/dashboard" className="text-sm font-bold hover:text-primary transition-colors flex items-center gap-2.5 max-w-[140px] sm:max-w-[220px] group">
                <div className="w-8 h-8 rounded-full bg-primary/12 text-primary flex items-center justify-center font-bold text-xs shrink-0 border border-primary/25 group-hover:scale-105 transition-transform">
                  {profile?.displayName ? profile.displayName[0].toUpperCase() : 'U'}
                </div>
                <span className="truncate hidden xs:inline max-w-[90px] sm:max-w-none">{profile?.displayName || user.email?.split('@')[0]}</span>
                {profile?.role && (
                  <span className="text-[11px] font-medium text-muted-foreground capitalize shrink-0 hidden md:inline">
                    · {profile.role}
                  </span>
                )}
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="p-2 rounded-xl hover:bg-red-500/10 text-red-500 transition-colors cursor-pointer btn-press"
                title="Logout"
              >
                <LogOut size={18} />
              </button>
            </div>
          )}
        </div>
      </div>
    </motion.header>
  );
}

