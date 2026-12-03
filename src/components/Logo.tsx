import React from 'react';
import { motion } from 'motion/react';

export const BrandWordmark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`inline-flex items-baseline tracking-tight whitespace-nowrap ${className}`}>
    <span className="text-foreground">Lear</span>
    <span className="text-sky-500 dark:text-sky-400">N</span>
    <span className="text-orange-500 dark:text-orange-400">ova</span>
  </span>
);

export const Logo: React.FC<{ className?: string }> = ({ className = 'w-10 h-10' }) => {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `ln-bg-${uid}`;
  const goldId = `ln-gold-${uid}`;
  const skyId = `ln-sky-${uid}`;
  const novaId = `ln-nova-${uid}`;

  return (
    <motion.div
      initial={{ scale: 0.92, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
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
          <linearGradient id={bgId} x1="10" y1="6" x2="90" y2="94" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#090d16" />
          </linearGradient>
          <linearGradient id={goldId} x1="20" y1="22" x2="48" y2="78" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde047" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
          <linearGradient id={skyId} x1="46" y1="24" x2="76" y2="76" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7dd3fc" />
            <stop offset="100%" stopColor="#0284c7" />
          </linearGradient>
          <linearGradient id={novaId} x1="64" y1="14" x2="86" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fdba74" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>
        </defs>

        {/* Clean Precision Rounded Tile */}
        <rect x="4" y="4" width="92" height="92" rx="26" fill={`url(#${bgId})`} />
        <rect
          x="5.5"
          y="5.5"
          width="89"
          height="89"
          rx="24.5"
          stroke="#ffffff"
          strokeOpacity="0.14"
          strokeWidth="2"
        />

        {/* Minimal Geometric "L" Prism */}
        <path
          d="M27 28V66C27 70.4 30.6 74 35 74H49"
          stroke={`url(#${goldId})`}
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Clean Ascending "N" Ribbon */}
        <path
          d="M47 73V34L71 71V35"
          stroke={`url(#${skyId})`}
          strokeWidth="8.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Sharp Nova Sparkle */}
        <path
          d="M74 14L76.6 21.4L84 24L76.6 26.6L74 34L71.4 26.6L64 24L71.4 21.4L74 14Z"
          fill={`url(#${novaId})`}
        />
      </svg>
    </motion.div>
  );
};
