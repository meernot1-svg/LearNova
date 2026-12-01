import React from 'react';
import { motion } from 'motion/react';

export const Logo: React.FC<{ className?: string }> = ({ className = 'w-10 h-10' }) => {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `ln-bg-${uid}`;
  const novaId = `ln-nova-${uid}`;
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
          <linearGradient id={novaId} x1="20" y1="18" x2="82" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="45%" stopColor="#facc15" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
          <linearGradient id={arcId} x1="16" y1="74" x2="84" y2="24" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#facc15" />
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
          strokeOpacity="0.55"
          strokeLinecap="round"
        />

        {/* Ascending Geometric Prism / Monogram "L + N" */}
        <path
          d="M27 28V67C27 70.3137 29.6863 73 33 73H52"
          stroke={`url(#${novaId})`}
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M44 73V33L67 68V35"
          stroke="#f8fafc"
          strokeWidth="6.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* 4-Point Nova Spark Star */}
        <path
          d="M72 15L74.8 22.2L82 25L74.8 27.8L72 35L69.2 27.8L62 25L69.2 22.2L72 15Z"
          fill={`url(#${novaId})`}
        />
      </svg>
    </motion.div>
  );
};
