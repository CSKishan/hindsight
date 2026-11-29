/**
 * The Hindsight MCP server: tools that make a logo-reveal storyboard video from Claude, from the
 * script to the MP4, plus the guides as resources and a "make a video" prompt.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkScript, IMAGE_STYLES, parseSettings } from '@hindsight/core';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  exportTextFiles,
  type Json,
  type RenderOptions,
  renderVideo,
  saveProject,
  saveThumbnail,
  TEXT_FILES,
} from './actions.ts';
import { imageFiles, inputFile, outputFile, PathError, workdir as workdirBase } from './paths.ts';
import { parseRecipe, readRecipe, RecipeSchema, runRecipe } from './recipe.ts';
import type { StudioSession } from './studio.ts';

export const SERVER_VERSION = '1.1.0';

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
        'Hindsight turns a logo into a hidden storyboard video: one image tile per script beat, laid out in the shape of the logo (wide 16:9 for a 16:9 video, tall 9:16 for a vertical one: the tile and image shape follow the video format, so for a Short set update_settings export.aspect to 9:16 first, before export_files writes the prompts and before images are made); the camera travels tile to tile with the voiceover, then pulls back to reveal the logo. ' +
        'Writing a script: read hindsight://docs/writing (or use the write_script prompt), write script.md in that format, and run check_script until it is clean, before any voice is recorded. ' +
        'Typical order: update_settings export.aspect (the video format) → apply_profile (a channel look) → load_script → set_image_style and scenes via edit_beats → check_scenes until ok → export_files (prompts.jsonl + prompts.md for the image generator) → set_logo → add_images → load_voiceover + load_timing (+ load_music) → preview_frame → render_video (with sound) → export_thumbnail → save_project. ' +
        'A recipe JSON runs all of that in one call (build_video). show_studio opens the Studio in a window the user can watch and edit. ' +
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
    tool(async ({ path, overwrite }: { path: string; overwrite?: boolean }) =>
      text(await saveProject(studio, path, overwrite)),
    ),
  );

  server.registerTool(
    'show_studio',
    {
      title: 'Show the Studio',
      description:
        'Opens the Studio in a browser window on the user’s screen, with the current project, so they can watch each change you make and edit anything themselves (their edits are part of the project you see in get_status). visible: false hides it again. The project is kept either way. If the user closes the window, the project in it is lost: save_project first.',
      inputSchema: { visible: z.boolean().optional().describe('Default true') },
    },
    tool(async ({ visible }: { visible?: boolean }) => {
      const v = visible ?? true;
      const r = await studio.setVisible(v, tmpdir());
      return text({
        visible: v,
        changed: r === 'changed',
        note: v
          ? 'The Studio is open in its own window. Changes made there and here are the same project.'
          : 'The Studio runs hidden again.',
      });
    }),
  );

  server.registerTool(
    'save_profile',
    {
      title: 'Save a channel profile',
      description:
        'Saves the project’s look as a channel profile (.json): camera, subtitles and custom subtitle styles, reveal (Free/Uniform), image style or style block, sound mix, visibility, export settings. Per-video things (wordmark text, range, anchor beat, logo colour count) are left out. apply_profile puts it on any project.',
      inputSchema: {
        path: z.string().describe('e.g. ./channel.hindsight-profile.json'),
        name: z.string().optional(),
        description: z.string().optional(),
        overwrite: z.boolean().optional(),
      },
    },
    tool(async (a: { path: string; name?: string; description?: string; overwrite?: boolean }) => {
      const out = outputFile(a.path, a.overwrite, '.json');
      writeFileSync(out, await studio.call<string>('profile', a.name, a.description));
      return text({ saved: out });
    }),
  );

  server.registerTool(
    'apply_profile',
    {
      title: 'Apply a channel profile',
      description:
        'Applies a channel profile (.json from save_profile or the Studio) to the project, so every video of a channel looks and sounds the same. Per-video settings stay as they are.',
      inputSchema: { path: z.string() },
    },
    tool(async ({ path }: { path: string }) =>
      text(await studio.useFiles('profile', [inputFile(path)])),
    ),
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
    'check_script',
    {
      title: 'Check a script',
      description:
        'Reviews a script.md before it is loaded or recorded, without changing the project: beats, words, estimated length, beats per act, beats that flash by (merge) or hold too long (split), parse problems, and suggestions. Use it while writing, until "ok" is true. The rules are in hindsight://docs/writing.',
      inputSchema: {
        text: z.string().optional().describe('The script itself'),
        path: z.string().optional().describe('Or a script.md file'),
        target_minutes: z.number().min(0.5).max(180).optional(),
        wpm: z.number().min(90).max(240).optional().describe('Speaking speed (default 155)'),
      },
      annotations: { readOnlyHint: true },
    },
    tool(async (a: { text?: string; path?: string; target_minutes?: number; wpm?: number }) => {
      const body = a.text ?? (a.path ? readFileSync(inputFile(a.path), 'utf8') : null);
      if (body === null) throw new Error('Give the script text or a path.');
      const settings = parseSettings(a.wpm ? { beats: { wpm: a.wpm } } : {});
      return text(
        checkScript(body, settings, a.target_minutes ? { targetMinutes: a.target_minutes } : {}),
      );
    }),
  );

  server.registerTool(
    'list_image_styles',
    {
      title: 'Image styles',
      description:
        'The 15 built-in image styles (documentary, archival, mid-century, editorial-vector, clay-diorama, oil-painting, ligne-claire, noir, risograph, paper-cut, ukiyo-e, blueprint, pixel-art, watercolour-sketch, art-deco) with their full style text, plus "custom" (the project’s own style block). Scenes stay the same when the style changes. With previews: true, also returns a sample image per style (the same scene and seed in every style, made with Krea 2 Turbo) to show the user when choosing.',
      inputSchema: { previews: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    tool(async ({ previews }: { previews?: boolean }) => {
      let list: unknown;
      try {
        list = await studio.call('imageStyles');
      } catch {
        list = IMAGE_STYLES;
      }
      if (!previews) return text(list);
      const content: CallToolResult['content'] = [
        { type: 'text', text: JSON.stringify(list, null, 2) },
      ];
      for (const s of IMAGE_STYLES) {
        const file = join(studio.studioDir, 'styles', `${s.id}.webp`);
        if (!existsSync(file)) continue;
        content.push({ type: 'text', text: `${s.name} (${s.id}): ${s.summary}` });
        content.push({
          type: 'image',
          data: readFileSync(file).toString('base64'),
          mimeType: 'image/webp',
        });
      }
      return { content };
    }),
  );

  server.registerTool(
    'check_scenes',
    {
      title: 'Check the scenes',
      description:
        'Reviews every beat’s scene before prompts are exported or images generated. Errors: a missing scene, or a thin one (under 35 words). Warnings: over 120 words, style or camera words (the image style adds those), negatives ("no people"), readable text or logos, person names (describe people by look, the same way each time), a near-copy of another scene, or the spoken line repeated. Fix with edit_beats and run it again until "ok" is true. Beats with a full prompt override are skipped.',
      inputSchema: {
        min_words: z.number().int().min(10).max(80).optional().describe('Default 35'),
      },
      annotations: { readOnlyHint: true },
    },
    tool(async ({ min_words }: { min_words?: number }) =>
      text(await studio.call('sceneCheck', min_words)),
    ),
  );

  server.registerTool(
    'set_image_style',
    {
      title: 'Set the image style',
      description:
        'Switches every prompt to a built-in image style (see list_image_styles) or back to "custom" (the style block from set_style_block). The scenes don’t change, so one storyboard can be drawn in any style. new_seeds gives every beat a fresh seed for a new batch.',
      inputSchema: {
        style: z.string().optional(),
        new_seeds: z.boolean().optional(),
      },
    },
    tool(async (a: { style?: string; new_seeds?: boolean }) => {
      let out: unknown = null;
      if (a.style) out = await studio.call('setImageStyle', a.style);
      if (a.new_seeds) out = { ...(out as Json), seeds: await studio.call('newSeeds') };
      return text(out ?? (await status()));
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
        'Your own style paragraph for every image (used when the image style is "custom"; setting it switches to custom). Start with the medium, then light, palette and texture; keep it shorter than a scene. Optionally change the prompt template: placeholders {style} {medium} (the first sentence) {look} (the rest) {scene} {text} {label} {act} {act_colour_hex} {act_colour_name} {number} {notes} {composition} ("Wide 16:9 composition", or "Tall 9:16 portrait composition" for a vertical video).',
      inputSchema: {
        text: z.string().optional(),
        path: z.string().optional().describe('A .txt file with the style block'),
        template: z.string().optional().describe('Default "{style}\\n\\n{scene}"'),
      },
    },
    tool(async (a: { text?: string; path?: string; template?: string }) => {
      if (a.template !== undefined) await studio.call('setTemplate', a.template);
      if (a.path || a.text !== undefined) await studio.call('setImageStyle', 'custom');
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
        'The voiceover file (MP3, WAV, M4A…), kept with the project and mixed into the exported video (settings group "audio": includeVoice, voiceGain).',
      inputSchema: { path: z.string() },
    },
    tool(async ({ path }: { path: string }) =>
      text(await studio.useFiles('audio', [inputFile(path)])),
    ),
  );

  server.registerTool(
    'load_music',
    {
      title: 'Load a music bed',
      description:
        'A music file that loops under the voice in the exported video: it dips while the voice speaks and fades in and out. Tune it with update_settings group "audio": musicGain (dB, default -16), duck (dB, default 10), duckAttack, duckRelease, musicFadeIn, musicFadeOut, includeMusic. remove: true takes it out.',
      inputSchema: { path: z.string().optional(), remove: z.boolean().optional() },
    },
    tool(async (a: { path?: string; remove?: boolean }) => {
      if (a.remove) return text(await studio.call('clearMusic'));
      if (!a.path) throw new Error('Give a path, or remove: true.');
      return text(await studio.useFiles('music', [inputFile(a.path)]));
    }),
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
        'Changes settings by group, e.g. {"reveal": {"wordmarkText": "Gull Point", "shape": "uniform", "peek": true}, "visibility": {"mode": "sealed"}, "acts": {"source": "script"}, "camera": {"fill": 0.7}, "audio": {"musicGain": -18, "duck": 12}}. reveal.shape: "free" (the tiles make the shape; curved logos) or "uniform" (straight rows, cut to the exact logo outline and colours at the reveal; straight-edged logos). Or "mosaic" (tiles shatter into small cells of the story images, cut to the logo; sharp with few tiles, for Shorts; reveal.mosaicCells, reveal.mosaicOutside). reveal.ending "freeze" ends on the last beat with no pull-back (a Part I); reveal.endCardText (e.g. "To be continued…") shows an end card from the spoken reveal.endCardCue word; reveal.endCardTemplate "auto" (matches prompts.imageStyle) or a template id (one per image style id, e.g. "pixel-art", "blueprint", "noir"), reveal.endCardPosition "center" or "bottom-right" (small, inside the Shorts safe area, above the subtitles). path.order "rows" moves the camera row by row, each row left to right from the top-left tile (default "auto", the shortest path). Groups: beats, prompts, timing, images, subtitles, layout, palette, acts, path, camera, visibility, reveal, look, export, audio. Invalid values are rejected and nothing changes. Also: timing_mode for beats without a voiceover, and reseed to try another camera path.',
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
        'Writes the text outputs into a folder: beats.csv, tts.txt (exactly what the voice tool should read), prompts.jsonl (one per beat: prompt, filename_prefix beat_037, seed, width, height, style), prompts.md (a readable image brief per act and beat), prompts.txt, subtitles.srt/.vtt/.ass, mapping.csv. Files that can’t be made yet (e.g. subtitles with no beats) are skipped.',
      inputSchema: {
        dir: z.string(),
        files: z.array(z.enum(TEXT_FILES)).optional().describe('Default: all'),
        overwrite: z.boolean().optional(),
      },
    },
    tool(async (a: { dir: string; files?: string[]; overwrite?: boolean }) =>
      text(await exportTextFiles(studio, a.dir, a.files, a.overwrite)),
    ),
  );

  server.registerTool(
    'export_thumbnail',
    {
      title: 'Save a thumbnail',
      description:
        'Saves a thumbnail PNG (1280×720 by default): the finished reveal, the logo made of the video’s own scenes, with the logo on the left, right or centre and an optional title beside or below it. Returns the image so you can check it.',
      inputSchema: {
        path: z.string().describe('e.g. ./thumbnail.png'),
        layout: z.enum(['left', 'right', 'center']).optional().describe('Where the logo sits'),
        title: z.string().optional(),
        width: z.number().int().min(320).max(3840).optional(),
        height: z.number().int().min(180).max(2160).optional(),
        overwrite: z.boolean().optional(),
      },
    },
    tool(
      async (a: {
        path: string;
        layout?: 'left' | 'right' | 'center';
        title?: string;
        width?: number;
        height?: number;
        overwrite?: boolean;
      }) => {
        const opts: Parameters<typeof saveThumbnail>[2] = { layout: a.layout ?? 'left' };
        if (a.title) opts.title = a.title;
        if (a.width) opts.width = a.width;
        if (a.height) opts.height = a.height;
        const r = await saveThumbnail(studio, a.path, opts, a.overwrite);
        return {
          content: [
            { type: 'image', data: r.png, mimeType: 'image/png' },
            { type: 'text', text: `Saved ${r.saved}` },
          ],
        };
      },
    ),
  );

  const progressReporter = (extra: Extra) => {
    const token = extra._meta?.progressToken;
    if (token === undefined) return undefined;
    return (frame: number, frames: number) =>
      extra
        .sendNotification({
          method: 'notifications/progress',
          params: {
            progressToken: token,
            progress: frame,
            total: frames,
            message: `Frame ${frame} of ${frames}`,
          },
        })
        .catch(() => undefined);
  };

  server.registerTool(
    'render_video',
    {
      title: 'Render the video',
      description:
        'Renders the MP4 (H.264 with AAC sound; WebM/Opus if the browser lacks an H.264 encoder) with the same renderer as the Studio. The voiceover and music bed are mixed in (settings group "audio"). Without a voiceover timing file, beats use estimated or fixed durations. Rendering is faster than real time; a full video can still take minutes. Use start/end (seconds) for a quick test range first. The tiles follow the video format, so an aspect different from the project’s lays the board out again (tall or wide tiles, a new path): the result then carries a notice; set the format before making images instead.',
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
        const opts: RenderOptions = {};
        if (a.aspect) opts.aspect = a.aspect;
        if (a.resolution) opts.resolution = a.resolution;
        if (a.fps) opts.fps = a.fps;
        if (a.bitrate_mbps) opts.bitrate = a.bitrate_mbps;
        if (a.start !== undefined) opts.start = a.start;
        if (a.end !== undefined) opts.end = a.end;
        if (a.burn_subtitles !== undefined) opts.burnSubtitles = a.burn_subtitles;
        return text(await renderVideo(studio, a.path, opts, a.overwrite, progressReporter(extra)));
      },
    ),
  );

  server.registerTool(
    'build_video',
    {
      title: 'Build a video from a recipe',
      description:
        'Makes a whole video in one call from a recipe: profile, script, logo, images, voiceover, timing, music, image style, camera, subtitles and settings, then the text files, thumbnail, video and project. Give a recipe .json path (its relative paths resolve against its folder) or the recipe itself (paths resolve against the working folder). With strict: true it stops before rendering if beats lack images, the voice matches under 90% of the script, or the logo reads poorly. The same recipe runs without Claude: node hindsight-mcp.js render recipe.json. Format: hindsight://docs/formats#recipe-json.',
      inputSchema: {
        path: z.string().optional().describe('A recipe .json file'),
        recipe: RecipeSchema.optional().describe('Or the recipe itself'),
      },
    },
    tool(async (a: { path?: string; recipe?: unknown }, extra) => {
      let r;
      if (a.path) {
        const { recipe, base } = readRecipe(a.path);
        r = await runRecipe(studio, recipe, base, undefined, progressReporter(extra));
      } else if (a.recipe) {
        r = await runRecipe(
          studio,
          parseRecipe(a.recipe),
          workdirBase(),
          undefined,
          progressReporter(extra),
        );
      } else throw new Error('Give a recipe path or a recipe.');
      return text(r);
    }),
  );

  // ---------------------------------------------------------------- docs and a guided prompt

  for (const [name, file, title] of [
    ['guide', 'guide.md', 'User guide'],
    ['pipeline', 'pipeline.md', 'Pipeline guide (voice, images, timing tools)'],
    ['formats', 'formats.md', 'File formats'],
    ['mcp', 'mcp.md', 'Using Hindsight from Claude'],
    ['writing', 'writing.md', 'Writing scripts and scenes for Hindsight (and Krea 2 prompts)'],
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

  server.registerPrompt(
    'write_script',
    {
      title: 'Write a Hindsight script',
      description:
        'Researches and writes a narration script in Hindsight’s format (one beat per paragraph, acts as ## headings), checks it with check_script, then writes a style-neutral scene for every beat.',
      argsSchema: {
        topic: z.string().describe('What the video is about, e.g. "How Google rose to dominance"'),
        minutes: z.string().optional().describe('Target length in minutes (default 12)'),
        folder: z.string().optional().describe('Where to save script.md (default ./)'),
        style: z.string().optional().describe('Built-in image style (default documentary)'),
      },
    },
    (a) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Write a Hindsight script about: ${a.topic}. Target: ${a.minutes ?? '12'} minutes.`,
              'First read hindsight://docs/writing and follow it exactly.',
              '1. Research the facts. Keep a short list of claims with their sources; never invent numbers, dates or quotes. Anything uncertain is said as uncertain.',
              '2. Plan 4 or 5 acts with a clear arc (origin, rise, peak, turn, legacy or fall), and a hook in the first three beats.',
              `3. Write script.md: a # title, ## act headings, one beat per paragraph (one image per thought, 10–16 spoken words, one or two short sentences), [[year]] labels where a date matters, **emphasis** sparingly. Save it in ${a.folder ?? './'}.`,
              `4. Run check_script with target_minutes ${a.minutes ?? '12'} and fix every problem and suggestion. Repeat until "ok" is true.`,
              `5. new_project, load_script, set_image_style ${a.style ?? 'documentary'}, then edit_beats with a scene for every beat, written by the scene rules in the guide (style-neutral, concrete, 40–90 words, no brand names, logos, readable text or real people’s names). Work one act at a time so every scene gets the same care. Then run check_scenes and fix every error and warning with edit_beats until "ok" is true.`,
              `6. export_files prompts.jsonl, prompts.md and tts.txt into ${a.folder ?? './'}, and save_project. Report the beat count, length, act sizes and where the files are.`,
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'make_episode',
    {
      title: 'Make an episode end to end',
      description:
        'From finished inputs (script, logo, ComfyUI images, voiceover with timestamps, optional music and channel profile) to the MP4 with sound, thumbnail, captions and project, checking each step.',
      argsSchema: {
        folder: z.string().describe('The episode folder (script.md, logo, renders/, voice files…)'),
        profile: z.string().optional().describe('Channel profile .json'),
        wordmark: z.string().optional().describe('Text under the logo at the reveal'),
        title: z.string().optional().describe('Thumbnail title'),
      },
    },
    (a) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Make the Hindsight episode in ${a.folder}.`,
              '1. Look in the folder for: script.md, the logo (SVG preferred), the images folder, the voiceover audio and its timestamps JSON, and music. Ask me if something is missing or ambiguous.',
              `2. ${a.profile ? `apply_profile ${a.profile}, then ` : ''}load_script, set_logo, add_images, load_voiceover, load_timing, load_music.`,
              '3. get_status: every beat needs an image (fix gaps with move_image), the match rate should be above 90%, legibility 0.65 or more. For a straight-edged logo use reveal.shape "uniform"; for a curved one keep "free".',
              `4. Set the wordmark${a.wordmark ? ` to "${a.wordmark}"` : ' to the company name'} (update_settings reveal.wordmarkText). show_studio if I want to watch.`,
              '5. preview_frame at 0, a mid-point and "reveal". Fix anything that looks wrong.',
              '6. render_video a 10-second test range with sound, then the full video (1080p).',
              `7. export_thumbnail (layout left${a.title ? `, title "${a.title}"` : ''}), export_files subtitles.vtt, and save_project. Report every path.`,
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
