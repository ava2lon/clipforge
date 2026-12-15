"use client";

/**
 * Shared motion primitives (Framer Motion, already a project dependency).
 *
 * - MotionProvider: reducedMotion="user" makes every transform/layout
 *   animation respect the OS prefers-reduced-motion setting automatically.
 * - Reveal: scroll-triggered fade/rise entrance (used once).
 * - Stagger/StaggerItem: coordinated list/card entrances.
 * - AnimatedCounter: count-up on first view; instant for reduced motion.
 *
 * Prefer transform/opacity only. Business logic stays outside these.
 */
import { useEffect, useRef, type ReactNode } from "react";
import {
  MotionConfig,
  animate,
  motion,
  useInView,
  useReducedMotion,
} from "framer-motion";
import {
  EASE_EMPHASIS,
  MOTION_DURATIONS,
  fadeUpVariant,
  staggerContainerVariant,
  staggerItemVariant,
} from "@/lib/motion";

export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Seconds to delay the entrance (for sequencing sibling reveals). */
  delay?: number;
  /** Vertical travel distance in px. */
  y?: number;
}

export function Reveal({ children, className, delay = 0, y = 16 }: RevealProps) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: MOTION_DURATIONS.slow, delay, ease: EASE_EMPHASIS }}
    >
      {children}
    </motion.div>
  );
}

export function Stagger({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      variants={staggerContainerVariant}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, margin: "-40px" }}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div className={className} variants={staggerItemVariant}>
      {children}
    </motion.div>
  );
}

interface AnimatedCounterProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

/** Counts from 0 to `value` the first time it scrolls into view. */
export function AnimatedCounter({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  className,
}: AnimatedCounterProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const node = ref.current;
    if (!node || !inView) return;
    const format = (current: number) =>
      `${prefix}${current.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}${suffix}`;
    if (reduceMotion) {
      node.textContent = format(value);
      return;
    }
    const controls = animate(0, value, {
      duration: 0.9,
      ease: EASE_EMPHASIS,
      onUpdate: (current) => {
        node.textContent = format(current);
      },
    });
    return () => controls.stop();
  }, [inView, value, decimals, prefix, suffix, reduceMotion]);

  return (
    <span ref={ref} className={className}>
      {prefix}0{suffix}
    </span>
  );
}

export { fadeUpVariant };
