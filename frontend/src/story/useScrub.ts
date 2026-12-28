import { transform, useTransform, type MotionValue } from 'framer-motion';

/** Like useTransform(progress, from, to), but points before 0 or after 1 are allowed. */
export function useScrub(progress: MotionValue<number>, from: number[], to: number[]): MotionValue<number> {
  const map = transform(from, to);
  return useTransform(progress, (v) => map(v));
}
