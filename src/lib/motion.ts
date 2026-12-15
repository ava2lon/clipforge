/**
 * Shared animation tokens for JS-driven motion (Framer Motion).
 * Mirrors the CSS tokens in src/app/globals.css (--duration-*, --ease-*);
 * keep the two in sync. Durations are in seconds for Framer Motion.
 */
export const MOTION_DURATIONS = {
  fast: 0.12,
  normal: 0.22,
  slow: 0.38,
} as const;

/** Ease-out emphasis curve (matches --ease-emphasis in globals.css). */
export const EASE_EMPHASIS = [0.22, 1, 0.36, 1] as const;

/** Standard ease for exits and small state changes (matches --ease-standard). */
export const EASE_STANDARD = [0.4, 0, 0.2, 1] as const;

export const fadeUpVariant = {
  hidden: { opacity: 0, y: 16 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATIONS.slow, ease: EASE_EMPHASIS },
  },
} as const;

export const staggerContainerVariant = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
} as const;

export const staggerItemVariant = {
  hidden: { opacity: 0, y: 14 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.32, ease: EASE_EMPHASIS },
  },
} as const;
