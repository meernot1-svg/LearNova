import React from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Sun, Moon, Zap, LogIn, UserPlus, LogOut } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useTheme } from '../hooks/useTheme';
import { useLanguage, LANGUAGE_OPTIONS, type AppLanguage } from '../hooks/useLanguage';
import { auth } from '../lib/firebase';
import { Logo, BrandWordmark } from './Logo';
import { PWAInstallButton } from './PWAInstallButton';

export default function Header() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage } = useLanguage();

  const handleLogout = async () => {
    await auth.signOut();
    navigate('/');
  };

  const themeOptions: { id: 'light' | 'dark' | 'midnight', icon: React.ReactNode }[] = [
    { id: 'light', icon: <Sun size={18} /> },
    { id: 'midnight', icon: <Zap size={18} /> },
    { id: 'dark', icon: <Moon size={18} /> },
  ];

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
