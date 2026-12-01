import React from 'react';
import { motion } from 'motion/react';

export const BrandWordmark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-baseline tracking-tight whitespace-nowrap ${className}`}>
    <span className="text-foreground">Lear</span>
    <span className="text-sky-600 dark:text-sky-400">N</span>
    <span className="text-orange-600 dark:text-orange-400">ova</span>
  </span>
);

export const Logo: React.FC<{ className?: string }> = ({ className = 'w-10 h-10' }) => {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `ln-bg-${uid}`;
  const learId = `ln-lear-${uid}`;
  const nId = `ln-n-${uid}`;
  const ovaId = `ln-ova-${uid}`;
  const arcId = `ln-arc-${uid}`;

  return (
    <motion.div
      initial={{ scale: 0.9, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className={`relative inline-flex items-center justify-center rounded-2xl overflow-hidden select-none ${className}`}
    >
      <svg
        viewBox="0 0 100 100"
        className="w-full h-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="LearNova Logo"
      >
        <defs>
          <linearGradient id={bgId} x1="8" y1="8" x2="92" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0f172a" />
            <stop offset="100%" stopColor="#020617" />
          </linearGradient>
          <linearGradient id={learId} x1="20" y1="24" x2="54" y2="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="50%" stopColor="#facc15" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
          <linearGradient id={nId} x1="42" y1="30" x2="70" y2="72" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7dd3fc" />
            <stop offset="55%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#0284c7" />
          </linearGradient>
          <linearGradient id={ovaId} x1="60" y1="14" x2="84" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fdba74" />
            <stop offset="50%" stopColor="#fb923c" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>
          <linearGradient id={arcId} x1="16" y1="74" x2="84" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#fb923c" />
          </linearGradient>
        </defs>

        {/* Precision Squircle Obsidian Shell */}
        <rect x="4" y="4" width="92" height="92" rx="24" fill={`url(#${bgId})`} />
        <rect
          x="5.5"
          y="5.5"
          width="89"
          height="89"
          rx="22.5"
          stroke="currentColor"
          strokeOpacity="0.28"
          strokeWidth="2.5"
        />

        {/* Orbital Science Halo */}
        <ellipse
          cx="50"
          cy="50"
          rx="34"
          ry="17"
          transform="rotate(-28 50 50)"
          stroke={`url(#${arcId})`}
          strokeWidth="3.2"
          strokeOpacity="0.6"
          strokeLinecap="round"
        />

        {/* Ascending Geometric Prism / Monogram "L" (unchanged gold) + "N" (sky cyan) */}
        <path
          d="M27 28V67C27 70.3137 29.6863 73 33 73H52"
          stroke={`url(#${learId})`}
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M44 73V33L67 68V35"
          stroke={`url(#${nId})`}
          strokeWidth="6.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* 4-Point Nova Spark Star (coral-orange accent matching "ova") */}
        <path
          d="M72 15L74.8 22.2L82 25L74.8 27.8L72 35L69.2 27.8L62 25L69.2 22.2L72 15Z"
          fill={`url(#${ovaId})`}
        />
      </svg>
    </motion.div>
  );
};
