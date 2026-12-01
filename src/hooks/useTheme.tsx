import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export type AppTheme = 'light' | 'dark' | 'midnight';

export interface ThemeTransitionOrigin {
  x?: number;
  y?: number;
}

interface ThemeContextType {
  theme: AppTheme;
  setTheme: (theme: AppTheme, origin?: ThemeTransitionOrigin) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

function applyThemeClass(nextTheme: AppTheme) {
  const root = window.document.documentElement;
  root.classList.remove('light', 'dark', 'midnight');
  root.classList.add(nextTheme);
  root.style.colorScheme = nextTheme === 'light' ? 'light' : 'dark';
  localStorage.setItem('theme', nextTheme);
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<AppTheme>(() => {
    const saved = localStorage.getItem('theme');
    return saved === 'dark' || saved === 'midnight' || saved === 'light' ? saved : 'light';
  });
  const fallbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) {
        window.clearTimeout(fallbackTimerRef.current);
      }
    };
  }, []);

  const setTheme = useCallback(
    (newTheme: AppTheme, origin?: ThemeTransitionOrigin) => {
      if (newTheme === theme) return;

      const root = window.document.documentElement;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const lowBandwidth = root.classList.contains('low-bandwidth');

      if (prefersReducedMotion || lowBandwidth) {
        setThemeState(newTheme);
        applyThemeClass(newTheme);
        return;
      }

      const x = typeof origin?.x === 'number' && Number.isFinite(origin.x) ? origin.x : window.innerWidth - 140;
      const y = typeof origin?.y === 'number' && Number.isFinite(origin.y) ? origin.y : 40;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      const docWithTransition = document as Document & {
        startViewTransition?: (cb: () => void) => {
          ready: Promise<void>;
          finished: Promise<void>;
        };
      };

      if (typeof docWithTransition.startViewTransition === 'function') {
        root.style.setProperty('--theme-origin-x', `${x}px`);
        root.style.setProperty('--theme-origin-y', `${y}px`);
        root.style.setProperty('--theme-origin-r', `${endRadius}px`);

        const transition = docWithTransition.startViewTransition(() => {
          flushSync(() => {
            setThemeState(newTheme);
          });
          applyThemeClass(newTheme);
        });

        transition.ready
          .then(() => {
            document.documentElement.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${endRadius}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: 460,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                pseudoElement: '::view-transition-new(root)',
              }
            );
          })
          .catch(() => {
            // View transition aborted or unsupported on nested frame; state is already applied cleanly.
          });
        return;
      }

      // Smooth CSS variable crossfade fallback
      root.classList.add('theme-transitioning');
      if (fallbackTimerRef.current) {
        window.clearTimeout(fallbackTimerRef.current);
      }
      setThemeState(newTheme);
      applyThemeClass(newTheme);
      fallbackTimerRef.current = window.setTimeout(() => {
        root.classList.remove('theme-transitioning');
      }, 420);
    },
    [theme]
  );

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
};
