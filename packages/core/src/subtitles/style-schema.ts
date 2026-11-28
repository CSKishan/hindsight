/**
 * Validation for subtitle styles loaded from JSON (custom styles, SPEC §12.3). Missing keys take
 * the Clean pill defaults, so a partial or older style file still loads.
 */
import { z } from 'zod';
import { getPreset, type SubtitleStyle } from './presets.ts';

const perAspect = <T extends z.ZodType>(t: T) => z.union([t, z.object({ '16:9': t, '9:16': t })]);
const colour = z.string().regex(/^(act|#[0-9a-fA-F]{3,8})$/, 'a hex colour or "act"');
const anim = z.enum(['none', 'fade', 'pop', 'slideUp', 'typewriter', 'wordByWord']);

export const SubtitleStyleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  best: z.string().optional(),
  basedOn: z.string().optional(),
  font: z.string().min(1),
  weight: z.number().int().min(100).max(900),
  sizePct: perAspect(z.number().min(0.5).max(30)),
  case: z.enum(['asIs', 'upper', 'title']),
  letterSpacing: z.number().min(-0.2).max(0.5),
  lineHeight: z.number().min(0.8).max(2.5),
  colour,
  emphasisStyle: z.enum(['colour', 'underline', 'scale', 'none']),
  emphasisColour: colour.optional(),
  highlightMode: z.enum(['none', 'word', 'wordFill']),
  highlightColour: colour.optional(),
  futureOpacity: z.number().min(0).max(1).optional(),
  strokeWidth: z.number().min(0).max(40),
  strokeColour: colour.optional(),
  shadow: z.string(),
  box: z.enum(['none', 'pill', 'bar', 'fullWidth']),
  boxColour: colour.optional(),
  boxOpacity: z.number().min(0).max(1).optional(),
  boxRadius: z.number().min(0).max(3).optional(),
  boxPaddingX: z.number().min(0).max(3).optional(),
  boxPaddingY: z.number().min(0).max(3).optional(),
  stripe: z.enum(['none', 'act']),
  showLabel: z.boolean(),
  labelPosition: z.enum(['inline-left', 'above']).optional(),
  labelColour: colour.optional(),
  labelFont: z.string().optional(),
  caret: z.boolean().optional(),
  caretColour: colour.optional(),
  position: z.enum(['bottom', 'middle', 'top']),
  offsetPct: perAspect(z.number().min(0).max(60)),
  align: z.enum(['left', 'center', 'right']),
  insetPct: z.number().min(0).max(40).optional(),
  maxWidthPct: perAspect(z.number().min(10).max(100)),
  mode: z.enum(['lines', 'words']),
  maxChars: perAspect(z.number().int().min(10).max(60)).optional(),
  maxLines: z.number().int().min(1).max(3),
  wordsPerCue: z.number().int().min(1).max(3).optional(),
  animIn: anim,
  animOut: anim,
  animMs: z.number().min(0).max(2000),
  safeArea: z.enum(['none', 'youtube16x9', 'shorts9x16']),
});

export class StyleImportError extends Error {}

/** Parses a style (or a list of styles) from JSON text, filling missing keys from Clean pill. */
export function parseStyleJson(text: string): SubtitleStyle[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new StyleImportError("That file isn't valid JSON.");
  }
  const list = Array.isArray(raw) ? raw : [raw];
  // Only required keys take the Clean pill defaults; optional ones stay absent when not given.
  const pill = getPreset('clean-pill') as SubtitleStyle;
  const shape = SubtitleStyleSchema.shape as Record<string, z.ZodType>;
  const base = Object.fromEntries(
    Object.entries(pill).filter(([k]) => shape[k] && !shape[k].safeParse(undefined).success),
  );
  return list.map((item, i) => {
    if (!item || typeof item !== 'object')
      throw new StyleImportError(`Style ${i + 1} isn't an object.`);
    const r = SubtitleStyleSchema.safeParse({ ...base, ...(item as object) });
    if (!r.success) {
      const issue = r.error.issues[0];
      throw new StyleImportError(
        `Style ${i + 1}: ${issue?.path.join('.') || 'value'} ${issue?.message ?? 'is invalid'}.`,
      );
    }
    return r.data as SubtitleStyle;
  });
}
