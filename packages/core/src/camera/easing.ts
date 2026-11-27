/** Move easings (SPEC §13 camera.easing) and their maximum slopes, used by the continuity guard. */
export type EasingName = 'inOutCubic' | 'inOutQuad' | 'inOutSine';

export const EASINGS: Record<EasingName, (u: number) => number> = {
  // Identical to the reference mockup's ease().
  inOutCubic: (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2),
  inOutQuad: (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2),
  inOutSine: (u) => -(Math.cos(Math.PI * u) - 1) / 2,
};

/** max |de/du| on [0, 1]. */
export const MAX_SLOPE: Record<EasingName, number> = {
  inOutCubic: 3,
  inOutQuad: 2,
  inOutSine: Math.PI / 2,
};

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export function smoothstep(u: number): number {
  const x = clamp(u, 0, 1);
  return x * x * (3 - 2 * x);
}
