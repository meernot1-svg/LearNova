import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, Chrome, Copy, Check, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import { useAuth } from '../hooks/useAuth';
import { preloadLumiWelcomeVoice } from '../lib/lumiVoiceCache';
import { Logo, BrandWordmark } from './Logo';

const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

export default function Login() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = React.useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = React.useState(false);

  useEffect(() => {
    preloadLumiWelcomeVoice();
  }, []);

  useEffect(() => {
    if (user && profile) {
      navigate('/dashboard');
    } else if (user && !profile) {
      navigate('/registration');
    }
  }, [user, profile, navigate]);

  const handleGoogleLogin = async () => {
    if (isLoading) return;
    if (!navigator.onLine) {
      setError('You appear to be offline. Please check your internet connection and try again.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setUnauthorizedDomain(null);
    try {
      const result = await signInWithGoogle();
      if (result?.user) {
        navigate('/dashboard');
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        setError('Sign-in was cancelled before verification finished. Click below to try again.');
      } else if (err?.code === 'auth/network-request-failed') {
        console.error('Login network failed:', err);
        setError('Network connection was interrupted during sign-in. Please try again.');
      } else if (err?.code === 'auth/popup-blocked') {
        setError('Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.');
      } else if (err?.code === 'auth/unauthorized-domain') {
        console.error('Login unauthorized domain:', err);
        const host = window.location.hostname;
        setUnauthorizedDomain(host);
        setError(`Unauthorized domain: Add '${host}' under Firebase Console → Authentication → Settings → Authorized domains.`);
      } else if (err?.code === 'auth/operation-not-allowed') {
        console.error('Login provider disabled:', err);
        setError('Google Sign-In is not enabled in your Firebase project yet.');
      } else {
        console.error('Login failed:', err);
        setError(err?.message || 'Sign-in could not be completed. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-6 py-12 relative overflow-hidden">
      {/* Subtle architectural background */}
      <div className="absolute inset-0 hero-grid-bg opacity-60 pointer-events-none" />
      <div className="absolute -top-24 -right-24 w-[420px] h-[420px] bg-primary/12 rounded-full blur-[110px] pointer-events-none animate-ambient-drift" />
      <div className="absolute -bottom-24 -left-24 w-[420px] h-[420px] bg-amber-500/10 rounded-full blur-[110px] pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
        className="max-w-md w-full relative z-10"
      >
        <div className="bg-card/95 backdrop-blur-xl border border-border p-8 sm:p-10 rounded-[2rem] shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-primary via-amber-400 to-primary" />

          <div className="text-center mb-8">
            <motion.div
              animate={{ y: [0, -6, 0] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
              className="w-20 h-20 rounded-3xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mx-auto mb-5 shadow-md"
            >
              <Logo className="w-13 h-13" />
            </motion.div>

            <div className="flex justify-center mb-2">
              <BrandWordmark className="text-xl" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground mb-2">
              Welcome back
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-xs mx-auto">
              Sign in with Google to open your virtual science labs, study plans, and Lumi tutor.
            </p>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.4, ease: EASE_OUT_EXPO }}
            className="space-y-4"
          >
            <AnimatePresence mode="wait">
              {error && (
                <motion.div
                  key={error}
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.2 }}
                  className="p-4 bg-red-500/10 border border-red-500/25 rounded-2xl text-red-600 dark:text-red-400 text-xs font-medium text-center space-y-2.5"
                >
                  <p className="leading-relaxed">{error}</p>
                  {unauthorizedDomain && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(unauthorizedDomain);
                          setCopiedDomain(true);
                          setTimeout(() => setCopiedDomain(false), 2000);
                        } catch {}
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 transition-colors cursor-pointer"
                    >
                      {copiedDomain ? <Check size={12} /> : <Copy size={12} />}
                      <span>
                        {copiedDomain ? 'Copied!' : `Copy Domain (${unauthorizedDomain})`}
                      </span>
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <motion.button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isLoading}
              whileHover={isLoading ? undefined : { y: -2 }}
              whileTap={isLoading ? undefined : { scale: 0.985 }}
              className={`w-full flex items-center justify-center gap-3 px-6 py-4 rounded-2xl bg-primary text-primary-foreground font-semibold text-sm shadow-lg shadow-primary/25 transition-all group cursor-pointer ${
                isLoading ? 'opacity-65 cursor-not-allowed' : 'cta-shimmer hover:shadow-xl hover:shadow-primary/30'
              }`}
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : (
                <Chrome size={19} className="transition-transform group-hover:scale-110" />
              )}
              <span>{isLoading ? 'Signing in...' : 'Continue with Google'}</span>
              {!isLoading && (
                <ArrowRight size={16} className="opacity-80 transition-transform group-hover:translate-x-1" />
              )}
            </motion.button>
          </motion.div>

          <div className="mt-8 pt-6 border-t border-border/70 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck size={15} className="text-primary shrink-0" />
            <span>Protected by Google Sign-In</span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
