/**
 * The Hindsight MCP server: tools that make a logo-reveal storyboard video from Claude, from the
 * script to the MP4, plus the guides as resources and a "make a video" prompt.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { imageFiles, inputFile, outputDir, outputFile, PathError } from './paths.ts';
import type { StudioSession } from './studio.ts';

export const SERVER_VERSION = '1.0.0';

type Json = Record<string, unknown>;

const text = (value: unknown): CallToolResult => ({
  content: [
    { type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) },
  ],
});

const fail = (e: unknown): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }],
});

/** Wraps a handler: errors become tool errors with a readable message. */
const tool =
  <A>(fn: (args: A, extra: Extra) => Promise<CallToolResult>) =>
  async (args: A, extra: Extra) => {
    try {
      return await fn(args, extra);
    } catch (e) {
      return fail(e);
    }
  };

interface Extra {
  _meta?: { progressToken?: string | number };
  sendNotification: (n: {
    method: 'notifications/progress';
    params: { progressToken: string | number; progress: number; total?: number; message?: string };
  }) => Promise<void>;
}

const beatRef = z.union([z.string(), z.number()]).describe('A beat number ("37", "37a") or id');
const aspect = z.enum(['16:9', '9:16']);

export function createServer(studio: StudioSession, docsDir: string): McpServer {
  const server = new McpServer(
    { name: 'hindsight', title: 'Hindsight', version: SERVER_VERSION },
    {
      instructions:
        'Hindsight turns a logo into a hidden storyboard video: one 16:9 image tile per script beat, laid out in the shape of the logo; the camera travels tile to tile with the voiceover, then pulls back to reveal the logo. ' +
        'Typical order: load_script → set_style_block (and scenes via edit_beats) → export_files (prompts.jsonl for the image generator) → set_logo → add_images → load_timing + load_voiceover → set_subtitle_style / set_camera_preset → preview_frame → render_video → save_project. ' +
        'Call get_status any time to see what is loaded and what is missing. Paths are absolute, or relative to the server working folder. Outputs never overwrite existing files unless overwrite is true.',
    },
  );

  const status = () => studio.call<Json>('summary');

  // ---------------------------------------------------------------- project

  server.registerTool(
    'get_status',
    {
      title: 'Project status',
      description:
        'What is loaded (script, beats, logo, images, timing, voiceover), layout legibility, video length, subtitle styles, export settings and any problems.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return text(await status());
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'new_project',
    {
      title: 'New project',
      description:
        'Clears the current project (unsaved work is lost: save_project first if needed).',
      inputSchema: { name: z.string().optional().describe('Project name') },
      annotations: { destructiveHint: true },
    },
    tool(async ({ name }: { name?: string }) => text(await studio.call('newProject', name))),
  );

  server.registerTool(
    'open_project',
    {
      title: 'Open a .hindsight project',
      description:
        'Opens a project saved by save_project or the Studio (replaces the current one).',
      inputSchema: { path: z.string().describe('Path to a .hindsight file') },
    },
    tool(async ({ path }: { path: string }) =>
      text(await studio.useFiles('project', [inputFile(path)])),
    ),
  );

  server.registerTool(
    'save_project',
    {
      title: 'Save the project',
      description:
        'Saves everything (script, logo, images, timing, voiceover, settings, styles) as one .hindsight file that the Studio or open_project can open.',
      inputSchema: {
        path: z.string().describe('Where to save, e.g. ./my-video.hindsight'),
        overwrite: z.boolean().optional(),
      },
    },
    tool(async ({ path, overwrite }: { path: string; overwrite?: boolean }) => {
      const out = outputFile(path, overwrite, '.hindsight');
      const r = await studio.download(out, () => studio.call<Json>('saveProject'));
      return text({ saved: out, bytes: r.bytes });
    }),
  );

  // ---------------------------------------------------------------- script and prompts

  server.registerTool(
    'load_script',
    {
      title: 'Load the script',
      description:
        'Loads script.md (one paragraph per beat, "## Act" headings, [[label]], **emphasis**, "> notes") from a path or as text, or a beats.csv. With beats already loaded, a new script is diffed and applied (ids, images and scenes stay attached); a beats.csv with a scene column fills in scenes.',
      inputSchema: {
        path: z.string().optional().describe('script.md or beats.csv'),
        text: z.string().optional().describe('The script itself, instead of a path'),
        apply_changes: z
          .boolean()
          .optional()
          .describe('Apply a changed script straight away (default true)'),
      },
    },
    tool(async (a: { path?: string; text?: string; apply_changes?: boolean }) => {
      const apply = a.apply_changes ?? true;
      if (a.path)
        return text(await studio.useFiles('script', [inputFile(a.path)], { applyChanges: apply }));
      if (a.text) return text(await studio.call('setScriptText', a.text, 'script.md', apply));
      throw new Error('Give a path or the script text.');
    }),
  );

  server.registerTool(
    'use_sample_beats',
    {
      title: 'Use sample beats',
      description:
        'Loads the bundled demo script (60 beats, a fictional lighthouse story) or N placeholder beats, to try a logo before the real script exists.',
      inputSchema: {
        kind: z.enum(['demo', 'placeholder']),
        count: z
          .number()
          .int()
          .min(1)
          .max(2000)
          .optional()
          .describe('Placeholder beats (default 101)'),
        acts: z.number().int().min(1).max(8).optional().describe('Placeholder acts (default 4)'),
      },
    },
    tool(async (a: { kind: 'demo' | 'placeholder'; count?: number; acts?: number }) =>
      text(
        a.kind === 'demo'
          ? await studio.call('loadDemoScript')
          : await studio.call('usePlaceholders', a.count ?? 101, a.acts ?? 4),
      ),
    ),
  );

  server.registerTool(
    'list_beats',
    {
      title: 'List the beats',
      description:
        'Every beat: number, act, spoken text, label, duration (estimated, or real once timing is loaded), band (flash/short/ideal/long/hold), scene, the composed image prompt and the image placed on it.',
      inputSchema: {
        include_prompts: z
          .boolean()
          .optional()
          .describe('Include each composed prompt (default false)'),
      },
      annotations: { readOnlyHint: true },
    },
    tool(async ({ include_prompts }: { include_prompts?: boolean }) => {
      const beats = await studio.call<Array<Json>>('beats');
      return text(include_prompts ? beats : beats.map(({ prompt: _p, ...b }) => b));
    }),
  );

  server.registerTool(
    'edit_beats',
    {
      title: 'Edit beats',
      description:
        'Sets scene descriptions and per-beat prompt overrides, and splits (at the sentence nearest the middle) or merges (with the next beat in the same act) beats. Aim for 3–6 s per beat: split "hold" beats, merge "flash" beats.',
      inputSchema: {
        scenes: z
          .array(z.object({ beat: beatRef, scene: z.string() }))
          .optional()
          .describe('What each image shows (empty clears)'),
        prompts: z
          .array(z.object({ beat: beatRef, prompt: z.string() }))
          .optional()
          .describe('Full prompts that replace the template for those beats'),
        split: z.array(beatRef).optional(),
        merge: z.array(beatRef).optional(),
      },
    },
    tool(async (a: Json) => text(await studio.call('editBeats', a))),
  );

  server.registerTool(
    'set_style_block',
    {
      title: 'Set the style block',
      description:
        'The paragraph that fixes the look of every image (it goes first in each prompt by default). Optionally change the prompt template: placeholders {style} {scene} {text} {label} {act} {act_colour_hex} {act_colour_name} {number} {notes}.',
      inputSchema: {
        text: z.string().optional(),
        path: z.string().optional().describe('A .txt file with the style block'),
        template: z.string().optional().describe('Default "{style}\\n\\n{scene}"'),
      },
    },
    tool(async (a: { text?: string; path?: string; template?: string }) => {
      if (a.template !== undefined) await studio.call('setTemplate', a.template);
      if (a.path) return text(await studio.useFiles('styleBlock', [inputFile(a.path)]));
      if (a.text !== undefined) return text(await studio.call('setStyleBlock', a.text));
      return text(await status());
    }),
  );

  // ---------------------------------------------------------------- logo and images

  server.registerTool(
    'set_logo',
    {
      title: 'Set the logo',
      description:
        'The logo whose shape the tiles form: an SVG, PNG or WebP file (transparent background works best), or a bundled sample shape. Returns its colours and the layout legibility (≥ 0.65 reads well at the reveal).',
      inputSchema: {
        path: z.string().optional(),
        sample: z
          .enum(['ring-gap-bar', 'quadrants', 'star', 'bold-h', 'wave', 'hairline-ring'])
          .optional(),
      },
    },
    tool(async (a: { path?: string; sample?: string }) => {
      if (a.path) return text(await studio.useFiles('logo', [inputFile(a.path)]));
      if (a.sample) return text(await studio.call('setLogoSample', a.sample));
      throw new Error('Give a path or a sample.');
    }),
  );

  server.registerTool(
    'add_images',
    {
      title: 'Add images',
      description:
        'Imports image files or whole folders and places them on beats automatically: by beat number in the name (beat_037.png), by the prompt embedded by ComfyUI/A1111, by generator counter, or by file time. An image for a beat that already has one replaces it (the old one is kept in history). Later batches fill gaps.',
      inputSchema: {
        paths: z.array(z.string()).min(1).describe('Image files and/or folders'),
        mode: z
          .enum(['auto', 'filenameBeat', 'promptMatch', 'counter', 'modifiedTime', 'manual'])
          .optional()
          .describe('Default auto'),
        start_at: z
          .string()
          .optional()
          .describe('For counter/time/manual: first beat number to fill'),
      },
    },
    tool(async (a: { paths: string[]; mode?: string; start_at?: string }) => {
      const files = imageFiles(a.paths);
      if (!files.length) throw new Error('No images found in those paths.');
      return text(
        await studio.useFiles('images', files, {
          mode: a.mode ?? 'auto',
          startAt: a.start_at ?? '',
        }),
      );
    }),
  );

  server.registerTool(
    'move_image',
    {
      title: 'Move an image',
      description:
        'Puts an image (by file name) on a beat, swapping with the image already there, or sends it to the unassigned tray (beat: null). Or shifts every image from a beat right (insert a gap) or left (remove one).',
      inputSchema: {
        file_name: z.string().optional(),
        beat: beatRef.nullable().optional(),
        shift_from_beat: beatRef.optional(),
        direction: z.enum(['right', 'left']).optional(),
      },
    },
    tool(
      async (a: {
        file_name?: string;
        beat?: string | number | null;
        shift_from_beat?: string | number;
        direction?: 'right' | 'left';
      }) => {
        if (a.shift_from_beat !== undefined)
          return text(await studio.call('shiftImages', a.shift_from_beat, a.direction ?? 'right'));
        if (!a.file_name) throw new Error('Give file_name (and beat), or shift_from_beat.');
        return text(await studio.call('moveImage', a.file_name, a.beat ?? null));
      },
    ),
  );

  // ---------------------------------------------------------------- voiceover

  server.registerTool(
    'load_timing',
    {
      title: 'Load voiceover timings',
      description:
        'Word or character timestamps (ElevenLabs-style alignment JSON, WhisperX JSON, a plain [{word,start,end}] array) or SRT/VTT. Aligns them to the script and reports the match rate (aim above 90%) and unmatched passages. The camera and subtitles then follow the voice.',
      inputSchema: { path: z.string() },
    },
    tool(async ({ path }: { path: string }) =>
      text(await studio.useFiles('timing', [inputFile(path)])),
    ),
  );

  server.registerTool(
    'load_voiceover',
    {
      title: 'Load the voiceover audio',
      description:
        'The voiceover file (MP3, WAV, M4A…), kept with the project. The exported video has no audio: combine them in an editor, both starting at 0.',
      inputSchema: { path: z.string() },
    },
    tool(async ({ path }: { path: string }) =>
      text(await studio.useFiles('audio', [inputFile(path)])),
    ),
  );

  // ---------------------------------------------------------------- look

  server.registerTool(
    'set_camera_preset',
    {
      title: 'Camera feel',
      description: 'Calm (slower, softer), default, or lively (quicker, deeper lifts).',
      inputSchema: { preset: z.enum(['calm', 'default', 'lively']) },
    },
    tool(async ({ preset }: { preset: 'calm' | 'default' | 'lively' }) =>
      text(await studio.call('cameraPreset', preset)),
    ),
  );

  server.registerTool(
    'update_settings',
    {
      title: 'Update settings',
      description:
        'Changes settings by group, e.g. {"reveal": {"wordmarkText": "Gull Point", "peek": true}, "visibility": {"mode": "sealed"}, "acts": {"source": "script"}, "camera": {"fill": 0.7}, "timing": {"fixedHold": 4}}. Groups: beats, prompts, timing, images, subtitles, layout, palette, acts, path, camera, visibility, reveal, look, export. Invalid values are rejected and nothing changes. Also: timing_mode for beats without a voiceover, and reseed to try another camera path.',
      inputSchema: {
        settings: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
        timing_mode: z.enum(['estimate', 'fixed']).optional(),
        reseed: z.boolean().optional().describe('Re-plan the camera path with a new random seed'),
        seed: z.number().int().nonnegative().optional(),
      },
    },
    tool(
      async (a: {
        settings?: Record<string, Record<string, unknown>>;
        timing_mode?: 'estimate' | 'fixed';
        reseed?: boolean;
        seed?: number;
      }) => {
        let out: unknown = null;
        if (a.settings) out = await studio.call('updateSettings', a.settings);
        if (a.timing_mode) out = await studio.call('setTimingMode', a.timing_mode);
        if (a.reseed || a.seed !== undefined) out = await studio.call('setSeed', a.seed);
        return text(out ?? (await status()));
      },
    ),
  );

  server.registerTool(
    'set_subtitle_style',
    {
      title: 'Subtitle style',
      description:
        'Picks the subtitle style for an aspect (presets: clean-pill, outline-bold, karaoke, pop-words, lower-third, typewriter, minimal; or a custom style id), and optionally changes properties, which makes a custom style: font, weight, sizePct, case (asIs/upper/title), colour, emphasisStyle, emphasisColour ("act" = act colour), highlightMode (none/word/wordFill), strokeWidth, box (none/pill/bar/fullWidth), boxColour, boxOpacity, showLabel, position (bottom/middle/top), offsetPct, align, maxWidthPct, mode (lines/words), maxChars, maxLines, animIn/animOut, safeArea. Or import a style JSON. To burn subtitles into the video, use render_video burn_subtitles.',
      inputSchema: {
        aspect: aspect.optional().describe('Default 16:9'),
        style: z.string().optional(),
        changes: z.record(z.string(), z.unknown()).optional(),
        import_path: z.string().optional().describe('A subtitle style .json to import and use'),
        list: z.boolean().optional().describe('Only list the available styles'),
      },
    },
    tool(
      async (a: {
        aspect?: '16:9' | '9:16';
        style?: string;
        changes?: Json;
        import_path?: string;
        list?: boolean;
      }) => {
        const asp = a.aspect ?? '16:9';
        if (a.list) return text(await studio.call('subtitleStyles'));
        let out: unknown = null;
        if (a.import_path) {
          const r = await studio.useFiles<{ result: { added: Array<{ id: string }> } }>('style', [
            inputFile(a.import_path),
          ]);
          const id = r.result.added[0]?.id;
          if (id) out = await studio.call('selectSubtitleStyle', asp, id);
        }
        if (a.style) out = await studio.call('selectSubtitleStyle', asp, a.style);
        if (a.changes) out = await studio.call('editSubtitleStyle', asp, a.changes);
        return text(out ?? (await studio.call('subtitleStyles')));
      },
    ),
  );

  server.registerTool(
    'add_font',
    {
      title: 'Add a font',
      description:
        'Registers a TTF, OTF or WOFF2 font for subtitles (its family is the file name).',
      inputSchema: { path: z.string() },
    },
    tool(async ({ path }: { path: string }) =>
      text(await studio.useFiles('font', [inputFile(path)])),
    ),
  );

  // ---------------------------------------------------------------- look at it

  server.registerTool(
    'preview_frame',
    {
      title: 'Preview a frame',
      description:
        'Renders one frame of the video exactly as it will be exported, as an image you can look at. time: seconds, or "reveal" (the logo with the wordmark) or "end". Use it to check framing, subtitles and the reveal before rendering.',
      inputSchema: {
        time: z.union([z.number().min(0), z.enum(['reveal', 'end'])]),
        width: z
          .number()
          .int()
          .min(160)
          .max(1920)
          .optional()
          .describe('Default 960 (16:9) or 540 (9:16)'),
        subtitles: z.boolean().optional().describe('Default true'),
        save_to: z.string().optional().describe('Also save the PNG here'),
        overwrite: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    tool(
      async (a: {
        time: number | 'reveal' | 'end';
        width?: number;
        subtitles?: boolean;
        save_to?: string;
        overwrite?: boolean;
      }) => {
        const plan = await studio.call<{ settings: { aspect: '16:9' | '9:16' } }>('exportPlan');
        const tall = plan.settings.aspect === '9:16';
        const w = a.width ?? (tall ? 540 : 960);
        const h = Math.round(tall ? (w * 16) / 9 : (w * 9) / 16);
        const r = await studio.call<{ t: number; png: string }>(
          'frame',
          a.time,
          w,
          h,
          a.subtitles ?? true,
        );
        const content: CallToolResult['content'] = [
          { type: 'image', data: r.png, mimeType: 'image/png' },
          { type: 'text', text: `Frame at ${r.t.toFixed(2)} s (${w}×${h}).` },
        ];
        if (a.save_to) {
          const out = outputFile(a.save_to, a.overwrite, '.png');
          writeFileSync(out, Buffer.from(r.png, 'base64'));
          content.push({ type: 'text', text: `Saved ${out}` });
        }
        return { content };
      },
    ),
  );

  server.registerTool(
    'export_slot_map',
    {
      title: 'Slot map PNG',
      description:
        'Saves the director view at 4096 px: every tile with its beat number, the acts and the camera path. Handy for planning which scene sits where in the logo.',
      inputSchema: { path: z.string(), overwrite: z.boolean().optional() },
    },
    tool(async ({ path, overwrite }: { path: string; overwrite?: boolean }) => {
      const out = outputFile(path, overwrite, '.png');
      writeFileSync(out, Buffer.from(await studio.call<string>('slotMap'), 'base64'));
      return text({ saved: out });
    }),
  );

  // ---------------------------------------------------------------- outputs

  server.registerTool(
    'export_files',
    {
      title: 'Export text files',
      description:
        'Writes the text outputs into a folder: beats.csv, tts.txt (exactly what the voice tool should read), prompts.jsonl and prompts.txt (one per beat, with filename_prefix beat_037…), subtitles.srt/.vtt/.ass, mapping.csv. Files that can’t be made yet (e.g. subtitles with no beats) are skipped.',
      inputSchema: {
        dir: z.string(),
        files: z
          .array(
            z.enum([
              'beats.csv',
              'tts.txt',
              'prompts.jsonl',
              'prompts.txt',
              'subtitles.srt',
              'subtitles.vtt',
              'subtitles.ass',
              'mapping.csv',
            ]),
          )
          .optional()
          .describe('Default: all'),
        overwrite: z.boolean().optional(),
      },
    },
    tool(async (a: { dir: string; files?: string[]; overwrite?: boolean }) => {
      const dir = outputDir(a.dir);
      const all = await studio.call<Record<string, string | null>>('texts');
      const written: string[] = [];
      const skipped: string[] = [];
      for (const [name, body] of Object.entries(all)) {
        if (a.files && !a.files.includes(name)) continue;
        if (body === null) {
          skipped.push(name);
          continue;
        }
        const out = outputFile(join(dir, name), a.overwrite);
        writeFileSync(out, body);
        written.push(out);
      }
      return text({ written, skipped });
    }),
  );

  server.registerTool(
    'render_video',
    {
      title: 'Render the video',
      description:
        'Renders the MP4 (H.264; WebM VP9 if the browser lacks an H.264 encoder) with the same renderer as the Studio. Without a voiceover timing file, beats use estimated or fixed durations. Rendering is faster than real time; a full video can still take minutes. Use start/end (seconds) for a quick test range first.',
      inputSchema: {
        path: z.string().describe('Output file, e.g. ./video.mp4'),
        aspect: aspect.optional(),
        resolution: z.enum(['720p', '1080p', '1440p', '2160p']).optional(),
        fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).optional(),
        bitrate_mbps: z.number().min(1).max(80).optional(),
        start: z.number().min(0).optional(),
        end: z.number().min(0).optional(),
        burn_subtitles: z.boolean().optional(),
        overwrite: z.boolean().optional(),
      },
    },
    tool(
      async (
        a: {
          path: string;
          aspect?: '16:9' | '9:16';
          resolution?: '720p' | '1080p' | '1440p' | '2160p';
          fps?: 24 | 25 | 30 | 60;
          bitrate_mbps?: number;
          start?: number;
          end?: number;
          burn_subtitles?: boolean;
          overwrite?: boolean;
        },
        extra,
      ) => {
        const out = outputFile(a.path, a.overwrite, '.mp4');
        const opts: Json = {};
        if (a.aspect) opts.aspect = a.aspect;
        if (a.resolution) opts.resolution = a.resolution;
        if (a.fps) opts.fps = a.fps;
        if (a.bitrate_mbps) opts.bitrate = a.bitrate_mbps;
        if (a.start !== undefined) opts.start = a.start;
        if (a.end !== undefined) opts.end = a.end;
        if (a.burn_subtitles !== undefined) opts.burnSubtitles = a.burn_subtitles;
        const token = extra._meta?.progressToken;
        let done = false;
        const progress = (async () => {
          while (!done && token !== undefined) {
            await new Promise((r) => setTimeout(r, 1000));
            const s = await studio.call<{ state: string; frame?: number; frames?: number }>(
              'exportStatus',
            );
            if (s.state === 'running' && s.frames)
              await extra
                .sendNotification({
                  method: 'notifications/progress',
                  params: {
                    progressToken: token,
                    progress: s.frame ?? 0,
                    total: s.frames,
                    message: `Frame ${s.frame} of ${s.frames}`,
                  },
                })
                .catch(() => undefined);
          }
        })();
        try {
          const r = await studio.download(out, () => studio.call<Json>('exportVideo', opts));
          // The Studio picks the container; keep the extension honest.
          const name = String(r.fileName ?? '');
          let saved = out;
          if (name.endsWith('.webm') && !out.endsWith('.webm')) {
            saved = out.replace(/\.[^.\\/]+$/, '') + '.webm';
            const target = outputFile(saved, a.overwrite);
            renameSync(out, target);
          }
          return text({ saved, ...r });
        } finally {
          done = true;
          await progress;
        }
      },
    ),
  );

  // ---------------------------------------------------------------- docs and a guided prompt

  for (const [name, file, title] of [
    ['guide', 'guide.md', 'User guide'],
    ['pipeline', 'pipeline.md', 'Pipeline guide (voice, images, timing tools)'],
    ['formats', 'formats.md', 'File formats'],
    ['mcp', 'mcp.md', 'Using Hindsight from Claude'],
  ] as const) {
    server.registerResource(
      name,
      `hindsight://docs/${name}`,
      { title, mimeType: 'text/markdown' },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'text/markdown', text: readDoc(docsDir, file) }],
      }),
    );
  }

  server.registerPrompt(
    'make_video',
    {
      title: 'Make a Hindsight video',
      description: 'Walks through making a logo-reveal storyboard video from a script and a logo.',
      argsSchema: {
        script: z.string().describe('Path to script.md (or "write one with me")'),
        logo: z.string().describe('Path to the logo (SVG, PNG or WebP)'),
        images: z.string().optional().describe('Folder of generated images, if you have them'),
        timing: z.string().optional().describe('Voiceover timestamps (JSON, SRT or VTT), if any'),
        voiceover: z.string().optional().describe('Voiceover audio, if any'),
        output: z.string().optional().describe('Where to save the video (default ./hindsight.mp4)'),
      },
    },
    (a) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              'Make a Hindsight video with the hindsight tools.',
              `Script: ${a.script}. Logo: ${a.logo}.` +
                (a.images ? ` Images: ${a.images}.` : ' No images yet.') +
                (a.timing ? ` Timing: ${a.timing}.` : '') +
                (a.voiceover ? ` Voiceover: ${a.voiceover}.` : '') +
                ` Output: ${a.output ?? './hindsight.mp4'}.`,
              'Steps:',
              '1. new_project, then load_script. Check list_beats: fix beats that flash by (merge) or hold too long (split); aim for 3–6 s each.',
              '2. set_logo. If legibility is under 0.65 or the act sizes don’t fit the script, tell me before going on.',
              '3. If there are no images yet: write a scene for each beat (edit_beats), set_style_block, export_files (prompts.jsonl) and stop so I can generate the images. Otherwise add_images and fix any gaps or flags.',
              '4. load_timing and load_voiceover if given (report the match rate).',
              '5. Choose a camera preset and subtitle style that suit the script, set the wordmark (update_settings reveal.wordmarkText), and preview_frame a few moments plus "reveal" to check.',
              '6. render_video a 5 s test range, then the full video, and save_project next to it. Report where everything is.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  return server;
}

function readDoc(dir: string, file: string): string {
  try {
    return readFileSync(join(dir, file), 'utf8');
  } catch {
    return `The document ${file} isn't bundled with this build.`;
  }
}

export { PathError };
