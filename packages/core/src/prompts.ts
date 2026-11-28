/** Prompt composition (SPEC §8.5). */
import { beatSeed, effectiveStyle, type ImageStyle, splitStyleBlock } from './image-styles.ts';
import type { Act, Beat } from './schema.ts';
import { IMAGE_SIZE, type Settings } from './settings.ts';

export const DEFAULT_TEMPLATE = '{style}\n\n{scene}';

/** Small built-in colour-name table for `{act_colour_name}`. */
export const COLOUR_NAMES: Array<[string, string]> = [
  ['red', '#d7263d'],
  ['tomato red', '#e0523f'],
  ['burnt orange', '#d9622b'],
  ['orange', '#f28c28'],
  ['mustard', '#e3a92b'],
  ['yellow', '#f0d43a'],
  ['olive', '#8a8f3a'],
  ['green', '#2fa36b'],
  ['forest green', '#2d6a4f'],
  ['teal', '#2a8c82'],
  ['turquoise', '#3cc6c0'],
  ['sky blue', '#5aa9e6'],
  ['blue', '#3b7de0'],
  ['navy', '#2d3a5c'],
  ['purple', '#8e5bd6'],
  ['plum', '#7b3f73'],
  ['pink', '#e86a92'],
  ['brown', '#7a4e2d'],
  ['warm grey', '#8d8580'],
  ['charcoal', '#33363b'],
  ['black', '#111111'],
  ['off-white', '#f4efe6'],
  ['white', '#ffffff'],
];

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Nearest plain colour name by (weighted) RGB distance. */
export function colourName(hex: string): string {
  if (!/^#?[0-9a-f]{6}$/i.test(hex)) return '';
  const [r, g, b] = rgb(hex);
  let best = '';
  let bestD = Infinity;
  for (const [name, h] of COLOUR_NAMES) {
    const [r2, g2, b2] = rgb(h);
    const rm = (r + r2) / 2;
    const d =
      (2 + rm / 256) * (r - r2) ** 2 + 4 * (g - g2) ** 2 + (2 + (255 - rm) / 256) * (b - b2) ** 2;
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}

export interface ComposedPrompt {
  beatId: string;
  number: string;
  prompt: string;
  source: 'override' | 'template';
  warning?: string;
}

/** Fills a template. Unknown placeholders are left as written. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (m, key: string) =>
    key in values ? (values[key] as string) : m,
  );
}

/** The composition phrase for `{composition}`: wide for 16:9 images, tall for 9:16 ones. */
export function compositionPhrase(aspect: '16:9' | '9:16'): string {
  return aspect === '9:16' ? 'Tall 9:16 portrait composition' : 'Wide 16:9 composition';
}

export function composePrompt(
  beat: Beat,
  act: Act | undefined,
  styleBlock: string,
  template = DEFAULT_TEMPLATE,
  aspect: '16:9' | '9:16' = '16:9',
): ComposedPrompt {
  if (beat.prompt?.trim()) {
    return { beatId: beat.id, number: beat.number, prompt: beat.prompt.trim(), source: 'override' };
  }
  const hasScene = !!beat.scene?.trim();
  const { medium, look } = splitStyleBlock(styleBlock);
  const values: Record<string, string> = {
    style: styleBlock.trim(),
    medium,
    look,
    scene: hasScene ? (beat.scene as string).trim() : beat.text,
    text: beat.text,
    label: beat.label ?? '',
    act: act?.name ?? '',
    act_colour_hex: act?.colourHex ?? '',
    act_colour_name: act ? colourName(act.colourHex) : '',
    number: beat.number,
    notes: beat.notes ?? '',
    composition: compositionPhrase(aspect),
  };
  const out: ComposedPrompt = {
    beatId: beat.id,
    number: beat.number,
    prompt: fillTemplate(template, values)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    source: 'template',
  };
  if (!hasScene && /\{scene\}/.test(template))
    out.warning = `Beat ${beat.number} has no scene; its spoken text was used instead.`;
  return out;
}

export function composePrompts(
  beats: Beat[],
  acts: Act[],
  styleBlock: string,
  template = DEFAULT_TEMPLATE,
  aspect: '16:9' | '9:16' = '16:9',
): ComposedPrompt[] {
  const byId = new Map(acts.map((a) => [a.id, a]));
  return beats.map((b) => composePrompt(b, byId.get(b.actId), styleBlock, template, aspect));
}

/**
 * The project's prompts: a built-in image style (settings.prompts.imageStyle) replaces the style
 * block and brings its own template; 'custom' uses the project's style block and template.
 */
export function composeProjectPrompts(
  beats: Beat[],
  acts: Act[],
  styleBlock: string,
  prompts: Pick<Settings['prompts'], 'imageStyle' | 'template'>,
  aspect: '16:9' | '9:16' = '16:9',
): ComposedPrompt[] {
  const eff = effectiveStyle(prompts, styleBlock, DEFAULT_TEMPLATE);
  return composePrompts(beats, acts, eff.block, eff.template, aspect);
}

/** Extra fields for prompts.jsonl and prompts.md. */
export interface PromptExportOptions {
  /** settings.prompts.seedSalt */
  seedSalt?: number;
  /** The image shape: 16:9 (the default) or 9:16. It gives the default size when width and height are not set. */
  aspect?: '16:9' | '9:16';
  width?: number;
  height?: number;
  /** The built-in style id, or 'custom'. */
  imageStyle?: string;
}

/** `beat_037`-style filename prefix. Numbers pad to 3 digits; letter suffixes are kept. */
export function filenamePrefix(number: string): string {
  const m = number.match(/^(\d+)([a-z]*)$/i);
  return m
    ? `beat_${(m[1] as string).padStart(3, '0')}${(m[2] as string).toLowerCase()}`
    : `beat_${number}`;
}

export function toPromptsJsonl(
  prompts: ComposedPrompt[],
  beats: Beat[],
  acts: Act[],
  opts: PromptExportOptions = {},
): string {
  const beatById = new Map(beats.map((b) => [b.id, b]));
  const actById = new Map(acts.map((a) => [a.id, a]));
  return prompts
    .map((p) => {
      const b = beatById.get(p.beatId);
      const a = b ? actById.get(b.actId) : undefined;
      return JSON.stringify({
        beat_id: p.beatId,
        number: p.number,
        filename_prefix: filenamePrefix(p.number),
        prompt: p.prompt,
        aspect: opts.aspect ?? '16:9',
        act: a?.name ?? '',
        act_colour_hex: a?.colourHex ?? '',
        seed: beatSeed(p.beatId, opts.seedSalt ?? 0),
        width: opts.width ?? IMAGE_SIZE[opts.aspect ?? '16:9'].width,
        height: opts.height ?? IMAGE_SIZE[opts.aspect ?? '16:9'].height,
        style: opts.imageStyle ?? 'custom',
      });
    })
    .join('\n')
    .concat(prompts.length ? '\n' : '');
}

/**
 * A readable image brief: per act, each beat's spoken line, scene, file name, seed and the full
 * prompt, for reviewing before generating.
 */
export function toPromptsMarkdown(
  prompts: ComposedPrompt[],
  beats: Beat[],
  acts: Act[],
  opts: PromptExportOptions & { title?: string; style?: ImageStyle | null } = {},
): string {
  const byId = new Map(beats.map((b) => [b.id, b]));
  const actName = new Map(acts.map((a) => [a.id, a.name]));
  const lines: string[] = [`# Image prompts${opts.title ? `: ${opts.title}` : ''}`, ''];
  lines.push(
    `${prompts.length} images, ${opts.width ?? IMAGE_SIZE[opts.aspect ?? '16:9'].width}×${opts.height ?? IMAGE_SIZE[opts.aspect ?? '16:9'].height}, style: ${opts.style ? `${opts.style.name} (\`${opts.style.id}\`)` : 'custom'}.`,
    'Each file should start with its name below (beat_037…) so Hindsight places it automatically.',
    '',
  );
  let act: string | null = null;
  for (const p of prompts) {
    const b = byId.get(p.beatId);
    if (!b) continue;
    const name = actName.get(b.actId) ?? '';
    if (name !== act) {
      act = name;
      lines.push(`## ${name || 'Beats'}`, '');
    }
    lines.push(
      `### ${b.number}${b.label ? ` · ${b.label}` : ''}`,
      '',
      `- **File:** \`${filenamePrefix(p.number)}\` · **Seed:** ${beatSeed(p.beatId, opts.seedSalt ?? 0)}`,
      `- **Spoken:** ${b.text}`,
      `- **Scene:** ${b.scene?.trim() || '_none: the spoken text is used_'}`,
      '',
      '```text',
      p.prompt,
      '```',
      '',
    );
  }
  return lines.join('\n');
}

/** One prompt per line; newlines inside a prompt become spaces. */
export function toPromptsTxt(prompts: ComposedPrompt[]): string {
  return (
    prompts.map((p) => p.prompt.replace(/\s*\n+\s*/g, ' ')).join('\n') +
    (prompts.length ? '\n' : '')
  );
}

export interface PromptLine {
  beat_id: string;
  number: string;
  prompt: string;
}

export function parsePromptsJsonl(text: string): PromptLine[] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as PromptLine);
}
