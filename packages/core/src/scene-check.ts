/**
 * Scene review: does every beat have a scene detailed enough for a good image, written by the
 * rules in docs/writing.md? Flags missing and thin scenes (errors) and scenes that name a style,
 * use negatives, ask for readable text or logos, name people or brands, or repeat another scene
 * (warnings). Used by the Prompts step and the MCP server's check_scenes tool.
 */
import type { Beat } from './schema.ts';

export type SceneIssueCode =
  'missing' | 'thin' | 'long' | 'style' | 'negative' | 'text' | 'names' | 'repeat' | 'spoken';

export interface SceneIssue {
  beatId: string;
  number: string;
  code: SceneIssueCode;
  severity: 'error' | 'warning';
  message: string;
}

export interface SceneCheck {
  ok: boolean;
  beats: number;
  withScene: number;
  /** Mean words per scene (scenes only). */
  meanWords: number;
  errors: number;
  warnings: number;
  issues: SceneIssue[];
  counts: Partial<Record<SceneIssueCode, number>>;
}

export interface SceneCheckOptions {
  /** Fewer words than this is "thin" (default 35). */
  minWords?: number;
  /** More words than this is "long" (default 120). */
  maxWords?: number;
}

/**
 * Words that describe a medium or rendering: the image style's job, not the scene's. Objects that
 * happen to be pictures ("a painting on the wall") are fine, so only rendering terms are listed.
 */
const STYLE_WORDS =
  /\b(photorealistic|photo-?realistic|hyper-?realistic|illustrated|illustration style|watercolou?r style|cinematic|3d render|rendered in|cgi|anime|cartoon style|comic style|vector art|digital art|art style|in the style of|4k|8k|uhd|hdr|ultra-?detailed|highly detailed|masterpiece|trending on|unreal engine|octane|film grain|bokeh|35 ?mm|50 ?mm|85 ?mm|lens)\b/i;

/** "No people", "without text", "don't show": inert at CFG 1, or they add the thing. */
const NEGATIVE = /\b(no|without|never|don'?t|do not|avoid|none of)\s+\w+/i;

/** Readable text and logos, which image models garble. */
const TEXT =
  /(["“][^"”]{2,}["”])|\b(logo|logos|lettering|letters reading|sign (?:reading|that reads|saying)|text (?:reading|saying)|headline|caption|banner reading|written on|the words?)\b/i;

const words = (s: string) => s.split(/\s+/).filter(Boolean);

/** Last words that make a capitalised run a place, which scenes may name. */
const PLACE =
  /^(Park|Street|St|Avenue|Ave|Road|Rd|Valley|University|College|School|Bay|City|Hall|Square|River|Island|Bridge|Building|Tower|Center|Centre|Mountain|Mountains|Lake|Station|Airport|Harbor|Harbour|Beach|County|State|Coast|Desert|Canyon|Heights|Village|Campus|Boulevard|Way|Lane|Plaza)$/;
const SKIP = new Set(
  'I A An The Seen In On At January February March April May June July August September October November December Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split(
    ' ',
  ),
);

/**
 * Person-like names in a scene: two or more capitalised words in a row (“Larry Page”) or a
 * capitalised possessive (“Page's”), outside sentence starts. Runs ending in a place word
 * (“Menlo Park”, “Silicon Valley”) are allowed.
 */
export function properNames(scene: string): string[] {
  const out: string[] = [];
  for (const sentence of scene.split(/(?<=[.!?;:])\s+/)) {
    const ws = words(sentence).map((w) => w.replace(/^[^\p{L}]+|[^\p{L}'’]+$/gu, ''));
    let run: string[] = [];
    const flush = () => {
      if (run.length >= 2 && !PLACE.test(run[run.length - 1] as string)) out.push(run.join(' '));
      run = [];
    };
    ws.forEach((w, i) => {
      const cap = i > 0 && /^\p{Lu}\p{Ll}/u.test(w) && !SKIP.has(w.replace(/['’]s$/, ''));
      if (!cap) return flush();
      if (/['’]s$/.test(w)) {
        run.push(w.replace(/['’]s$/, ''));
        if (run.length === 1) out.push(run[0] as string);
        else flush();
        run = [];
        return;
      }
      run.push(w);
    });
    flush();
  }
  return [...new Set(out)];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);

/** Word-set overlap (Jaccard), for spotting near-copies. */
function overlap(a: string[], b: string[]): number {
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  const union = A.size + B.size - inter;
  return union ? inter / union : 0;
}

export function checkScenes(beats: readonly Beat[], opts: SceneCheckOptions = {}): SceneCheck {
  const minWords = opts.minWords ?? 35;
  const maxWords = opts.maxWords ?? 120;
  const issues: SceneIssue[] = [];
  const add = (b: Beat, code: SceneIssueCode, severity: SceneIssue['severity'], message: string) =>
    issues.push({ beatId: b.id, number: b.number, code, severity, message });
  let total = 0;
  let withScene = 0;
  const seen: Array<{ beat: Beat; tokens: string[] }> = [];

  for (const b of beats) {
    if (b.prompt?.trim()) continue; // A full prompt override is the user's call.
    const scene = b.scene?.trim() ?? '';
    if (!scene) {
      add(b, 'missing', 'error', 'No scene: the spoken text would be used as the image prompt.');
      continue;
    }
    withScene++;
    const n = words(scene).length;
    total += n;
    if (n < minWords)
      add(
        b,
        'thin',
        'error',
        `Only ${n} words. Add the setting, period details, composition and light (aim for ${minWords}–90).`,
      );
    else if (n > maxWords)
      add(b, 'long', 'warning', `${n} words. Keep one focal point; trim to about 90.`);
    const style = scene.match(STYLE_WORDS);
    if (style)
      add(
        b,
        'style',
        'warning',
        `Mentions “${style[0]}”: the image style sets the medium, so leave it out of the scene.`,
      );
    const neg = scene.match(NEGATIVE);
    if (neg)
      add(
        b,
        'negative',
        'warning',
        `“${neg[0]}”: negatives do nothing at CFG 1, or add the thing. Describe what is there.`,
      );
    const text = scene.match(TEXT);
    if (text)
      add(
        b,
        'text',
        'warning',
        `Asks for readable text or a logo (“${text[0]}”), which comes out garbled. Describe it as plain or unmarked.`,
      );
    const names = properNames(scene);
    if (names.length)
      add(
        b,
        'names',
        'warning',
        `Names ${names.slice(0, 4).join(', ')}: describe people by how they look, and keep the description the same every time they appear.`,
      );
    const tokens = norm(scene);
    if (overlap(tokens, norm(b.text)) > 0.6)
      add(b, 'spoken', 'warning', 'Repeats the spoken line: describe the picture instead.');
    const twin = seen.find((s) => overlap(tokens, s.tokens) > 0.7);
    if (twin)
      add(
        b,
        'repeat',
        'warning',
        `Nearly the same as beat ${twin.beat.number}: vary the subject, angle or setting.`,
      );
    seen.push({ beat: b, tokens });
  }

  const counts: Partial<Record<SceneIssueCode, number>> = {};
  for (const i of issues) counts[i.code] = (counts[i.code] ?? 0) + 1;
  const errors = issues.filter((i) => i.severity === 'error').length;
  return {
    ok: errors === 0 && issues.length === 0,
    beats: beats.length,
    withScene,
    meanWords: withScene ? Math.round(total / withScene) : 0,
    errors,
    warnings: issues.length - errors,
    issues,
    counts,
  };
}
