/**
 * Camera presets (SPEC §13): named bundles of camera and timing values. Any other combination is
 * "Custom".
 */
import type { Settings } from '../settings.ts';

export type CameraPresetId = 'calm' | 'default' | 'lively';

export interface CameraPreset {
  id: CameraPresetId;
  name: string;
  description: string;
  camera: Settings['camera'];
  timing: Pick<Settings['timing'], 'maxMoveShare'>;
}

export const CAMERA_PRESETS: readonly CameraPreset[] = [
  {
    id: 'calm',
    name: 'Calm',
    description: 'Slower, softer moves and a gentle push-in. For reflective narration.',
    camera: {
      fill: 0.78,
      fillVertical: 0.92,
      holdPush: 0.03,
      nudgeDuration: 1.1,
      glideBase: 1.2,
      glidePerPitch: 0.15,
      glideMax: 2.4,
      swoopDuration: 2.6,
      glideDip: 1.2,
      swoopDip: 1.9,
      easing: 'inOutSine',
    },
    timing: { maxMoveShare: 0.45 },
  },
  {
    id: 'default',
    name: 'Default',
    description: 'The spec defaults: the mockup feel.',
    camera: {
      fill: 0.78,
      fillVertical: 0.92,
      holdPush: 0.05,
      nudgeDuration: 0.8,
      glideBase: 0.9,
      glidePerPitch: 0.12,
      glideMax: 1.8,
      swoopDuration: 2.0,
      glideDip: 1.3,
      swoopDip: 2.3,
      easing: 'inOutCubic',
    },
    timing: { maxMoveShare: 0.4 },
  },
  {
    id: 'lively',
    name: 'Lively',
    description: 'Quicker moves, deeper lifts and a stronger push-in. For fast-paced scripts.',
    camera: {
      fill: 0.78,
      fillVertical: 0.92,
      holdPush: 0.07,
      nudgeDuration: 0.6,
      glideBase: 0.7,
      glidePerPitch: 0.1,
      glideMax: 1.4,
      swoopDuration: 1.6,
      glideDip: 1.45,
      swoopDip: 2.6,
      easing: 'inOutCubic',
    },
    timing: { maxMoveShare: 0.35 },
  },
];

const close = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b;

/** The preset these settings match exactly, or 'custom'. Fill is the user's framing, not part of the feel. */
export function cameraPresetOf(settings: Settings): CameraPresetId | 'custom' {
  for (const p of CAMERA_PRESETS) {
    const keys = Object.keys(p.camera).filter((k) => k !== 'fill' && k !== 'fillVertical') as Array<
      keyof Settings['camera']
    >;
    if (
      keys.every((k) => close(settings.camera[k], p.camera[k])) &&
      close(settings.timing.maxMoveShare, p.timing.maxMoveShare)
    )
      return p.id;
  }
  return 'custom';
}

/** The settings patch that applies a preset (keeping the user's framing). */
export function applyCameraPreset(
  settings: Settings,
  id: CameraPresetId,
): Pick<Settings, 'camera' | 'timing'> {
  const p = CAMERA_PRESETS.find((x) => x.id === id) as CameraPreset;
  return {
    camera: {
      ...p.camera,
      fill: settings.camera.fill,
      fillVertical: settings.camera.fillVertical,
    },
    timing: { ...settings.timing, ...p.timing },
  };
}
