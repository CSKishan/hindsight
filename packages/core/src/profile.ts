/**
 * Channel profiles: the settings that make a channel's videos look and sound alike (camera,
 * subtitles, reveal, image style, audio mix, export), saved as one JSON file and applied to any
 * project in one step. Things that belong to a single video (its wordmark, range, anchor beat,
 * logo colour count) are left out, so applying a profile never overwrites them.
 */
import { z } from 'zod';
import { type Settings, SettingsSchema } from './settings.ts';
import { SubtitleStyleSchema } from './subtitles/style-schema.ts';
import type { SubtitleStyle } from './subtitles/presets.ts';

export const PROFILE_FORMAT = 'hindsight-profile';
export const PROFILE_VERSION = 1;

export type SettingsPatch = { [G in keyof Settings]?: Partial<Settings[G]> };

export interface ChannelProfile {
  format: typeof PROFILE_FORMAT;
  version: typeof PROFILE_VERSION;
  name: string;
  description?: string;
  settings: SettingsPatch;
  /** The custom image style block (used when settings.prompts.imageStyle is 'custom'). */
  styleBlock?: string;
  /** Custom subtitle styles the settings refer to. */
  subtitleStyles?: SubtitleStyle[];
}

export class ProfileError extends Error {}

/** Per-video settings a profile never carries. */
export const PER_VIDEO_SETTINGS: ReadonlyArray<[keyof Settings, string]> = [
  ['export', 'range'],
  ['reveal', 'anchorBeat'],
  ['reveal', 'wordmarkText'],
  ['palette', 'colourCount'],
];

/**
 * Applies a patch group by group, validating each changed group. Unchanged groups keep their
 * identity (the Studio memoises on them). Throws a ZodError on an invalid value.
 */
export function mergeSettingsPatch(base: Settings, patch: SettingsPatch): Settings {
  const out = { ...base } as Record<string, unknown>;
  const shape = SettingsSchema.shape as Record<string, { parse(v: unknown): unknown }>;
  for (const [group, values] of Object.entries(patch)) {
    if (!values) continue;
    const schema = shape[group];
    if (!schema) continue;
    out[group] = schema.parse({ ...(base as Record<string, object>)[group], ...values });
  }
  return out as Settings;
}

function withoutPerVideo(settings: SettingsPatch): SettingsPatch {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [group, values] of Object.entries(settings)) {
    if (!values) continue;
    out[group] = { ...(values as Record<string, unknown>) };
  }
  for (const [group, key] of PER_VIDEO_SETTINGS) delete out[group]?.[key];
  return out as SettingsPatch;
}

/** A profile from a project's current settings and styles. */
export function makeProfile(
  name: string,
  settings: Settings,
  opts: { description?: string; styleBlock?: string; customStyles?: SubtitleStyle[] } = {},
): ChannelProfile {
  const used = new Set([settings.subtitles.style16x9, settings.subtitles.style9x16]);
  const subtitleStyles = (opts.customStyles ?? []).filter((s) => used.has(s.id));
  const profile: ChannelProfile = {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    name: name.trim() || 'Channel profile',
    settings: withoutPerVideo(settings as SettingsPatch),
  };
  if (opts.description?.trim()) profile.description = opts.description.trim();
  if (opts.styleBlock?.trim()) profile.styleBlock = opts.styleBlock.trim();
  if (subtitleStyles.length) profile.subtitleStyles = subtitleStyles;
  return profile;
}

const ProfileShape = z.object({
  format: z.literal(PROFILE_FORMAT),
  version: z.number().int(),
  name: z.string(),
  description: z.string().optional(),
  settings: z.record(z.string(), z.record(z.string(), z.unknown())),
  styleBlock: z.string().optional(),
  subtitleStyles: z.array(SubtitleStyleSchema).optional(),
});

/** Reads and checks a profile: every setting must be valid, and per-video settings are dropped. */
export function parseProfile(text: string): ChannelProfile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ProfileError('That profile isn’t valid JSON.');
  }
  const r = ProfileShape.safeParse(raw);
  if (!r.success) {
    const fmt = (raw as { format?: unknown } | null)?.format;
    if (fmt !== PROFILE_FORMAT) throw new ProfileError('That file isn’t a Hindsight profile.');
    const issue = r.error.issues[0];
    throw new ProfileError(
      `The profile is damaged: ${issue?.path.join('.') || 'a value'} ${issue?.message ?? 'is invalid'}.`,
    );
  }
  if (r.data.version > PROFILE_VERSION)
    throw new ProfileError(
      `This profile was made by a newer Hindsight (version ${r.data.version}). Update to use it.`,
    );
  const groups = SettingsSchema.shape as Record<string, unknown>;
  const unknown = Object.keys(r.data.settings).filter((g) => !(g in groups));
  if (unknown.length)
    throw new ProfileError(`The profile has unknown setting groups: ${unknown.join(', ')}.`);
  const settings = withoutPerVideo(r.data.settings as SettingsPatch);
  // Validate against the defaults so a bad value is reported now, not when applied.
  try {
    mergeSettingsPatch(SettingsSchema.parse({}), settings);
  } catch (e) {
    const issue = (e as { issues?: Array<{ path: PropertyKey[]; message: string }> }).issues?.[0];
    throw new ProfileError(
      `The profile has an invalid setting${issue ? ` (${issue.path.map(String).join('.')}: ${issue.message})` : ''}.`,
    );
  }
  const out: ChannelProfile = {
    format: PROFILE_FORMAT,
    version: PROFILE_VERSION,
    name: r.data.name,
    settings,
  };
  if (r.data.description) out.description = r.data.description;
  if (r.data.styleBlock !== undefined) out.styleBlock = r.data.styleBlock;
  if (r.data.subtitleStyles?.length)
    out.subtitleStyles = r.data.subtitleStyles as unknown as SubtitleStyle[];
  return out;
}

export const profileJson = (p: ChannelProfile): string => `${JSON.stringify(p, null, 2)}\n`;
