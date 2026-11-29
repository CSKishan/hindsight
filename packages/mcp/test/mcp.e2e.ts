/**
 * End to end through a real MCP client over stdio: the built server (dist/hindsight-mcp.js) and a
 * browser make a video from the demo samples. Run with `pnpm --filter hindsight-mcp test:e2e`
 * after `pnpm build`; needs Chrome, Edge or Playwright's Chromium.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodePng } from '../../core/test/png.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const sample = (p: string) => join(root, 'samples', p);
const work = mkdtempSync(join(tmpdir(), 'hindsight-mcp-'));
let client: Client;

type Content = Array<{ type: string; text?: string; data?: string; mimeType?: string }>;

async function call(name: string, args: Record<string, unknown> = {}, onprogress?: () => void) {
  const r = (await client.callTool(
    { name, arguments: args },
    undefined,
    onprogress
      ? { onprogress, timeout: 600_000, resetTimeoutOnProgress: true }
      : { timeout: 300_000 },
  )) as { content: Content; isError?: boolean };
  return r;
}
const json = <T = Record<string, unknown>>(r: { content: Content }) =>
  JSON.parse(r.content.find((c) => c.type === 'text')!.text!) as T;

/** A silent 8 kHz, 8-bit mono WAV. */
function silentWav(seconds: number): Buffer {
  const rate = 8000;
  const n = rate * seconds;
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  return b;
}

beforeAll(async () => {
  client = new Client({ name: 'hindsight-test', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(root, 'packages/mcp/dist/hindsight-mcp.js')],
      env: { ...process.env, HINDSIGHT_WORKDIR: work } as Record<string, string>,
      stderr: 'inherit',
    }),
  );
}, 60_000);

afterAll(async () => {
  await client?.close();
  rmSync(work, { recursive: true, force: true });
});

describe('Hindsight MCP server', () => {
  it('lists its tools, the make_video prompt and the guides', async () => {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const t of [
      'get_status',
      'new_project',
      'load_script',
      'list_beats',
      'edit_beats',
      'set_style_block',
      'set_logo',
      'add_images',
      'load_timing',
      'load_voiceover',
      'set_subtitle_style',
      'set_camera_preset',
      'update_settings',
      'preview_frame',
      'render_video',
      'export_files',
      'save_project',
      'open_project',
      'check_script',
      'list_image_styles',
      'set_image_style',
      'load_music',
      'save_profile',
      'apply_profile',
      'export_thumbnail',
      'show_studio',
      'build_video',
    ])
      expect(tools).toContain(t);
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name);
    for (const p of ['make_video', 'write_script', 'make_episode']) expect(prompts).toContain(p);
    const writing = await client.readResource({ uri: 'hindsight://docs/writing' });
    expect(String((writing.contents[0] as { text: string }).text)).toContain(
      '# Writing for Hindsight',
    );
    const guide = await client.readResource({ uri: 'hindsight://docs/guide' });
    expect(String((guide.contents[0] as { text: string }).text)).toContain('# User guide');
  });

  it('makes a video from a script, logo, images, timing and voiceover', async () => {
    expect(json(await call('new_project', { name: 'MCP test' }))).toMatchObject({
      name: 'MCP test',
    });
    const loaded = json<{ summary: { beats: number } }>(
      await call('load_script', { path: sample('demo/script.md') }),
    );
    expect(loaded.summary.beats).toBe(60);
    await call('set_style_block', { path: sample('style-blocks/mid-century-flat.txt') });
    const logo = json<{ summary: { layout: { tiles: number } } }>(
      await call('set_logo', { path: sample('shapes/quadrants.png') }),
    );
    expect(logo.summary.layout.tiles).toBe(60);

    const images = json<{ result: { message: string }; summary: { images: { onBeats: number } } }>(
      await call('add_images', { paths: [sample('images/comfy-prompt')] }),
    );
    expect(images.result.message).toContain('60 of 60 images placed (promptMatch)');
    expect(images.summary.images.onBeats).toBe(60);

    const timing = json<{ summary: { timing: { matchRate: number } } }>(
      await call('load_timing', { path: sample('demo/timings.words.json') }),
    );
    expect(timing.summary.timing.matchRate).toBe(100);
    writeFileSync(join(work, 'voiceover.wav'), silentWav(30));
    expect(json(await call('load_voiceover', { path: 'voiceover.wav' }))).toMatchObject({
      summary: { voiceover: { file: 'voiceover.wav' } },
    });

    await call('set_camera_preset', { preset: 'lively' });
    await call('set_subtitle_style', { aspect: '16:9', style: 'karaoke' });
    const settings = json(
      await call('update_settings', { settings: { reveal: { wordmarkText: 'Gull Point' } } }),
    );
    expect(settings).toMatchObject({ cameraPreset: 'lively', subtitles: { style16x9: 'Karaoke' } });
    const bad = await call('update_settings', { settings: { camera: { fill: 7 } } });
    expect(bad.isError).toBe(true);

    const beats = json<Array<{ number: string; band: string; timed: boolean }>>(
      await call('list_beats'),
    );
    expect(beats).toHaveLength(60);
    expect(beats.every((b) => b.timed)).toBe(true);

    const frame = await call('preview_frame', { time: 'reveal', save_to: 'reveal.png' });
    const img = frame.content.find((c) => c.type === 'image')!;
    expect(img.mimeType).toBe('image/png');
    const png = Buffer.from(img.data!, 'base64');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([960, 540]);
    expect(existsSync(join(work, 'reveal.png'))).toBe(true);

    const files = json<{ written: string[] }>(await call('export_files', { dir: 'out' }));
    expect(files.written.map((f) => f.split(/[\\/]/).pop()).sort()).toEqual([
      'beats.csv',
      'mapping.csv',
      'prompts.jsonl',
      'prompts.md',
      'prompts.txt',
      'subtitles.ass',
      'subtitles.srt',
      'subtitles.vtt',
      'tts.txt',
    ]);
    expect(readFileSync(join(work, 'out/prompts.jsonl'), 'utf8').trim().split('\n')).toHaveLength(
      60,
    );

    let progress = 0;
    const video = json<{ saved: string; frames: number; bytes: number }>(
      await call(
        'render_video',
        { path: 'test.mp4', start: 10, end: 13, resolution: '720p', fps: 30, burn_subtitles: true },
        () => progress++,
      ),
    );
    expect(video.frames).toBe(90);
    expect((video as { sound?: boolean }).sound).toBe(true);
    expect(existsSync(video.saved)).toBe(true);
    expect(readFileSync(video.saved).length).toBe(video.bytes);
    expect(video.saved).toMatch(/test\.(mp4|webm)$/);

    const saved = json<{ saved: string }>(
      await call('save_project', { path: 'project.hindsight' }),
    );
    expect(existsSync(saved.saved)).toBe(true);
    await call('new_project');
    const reopened = json<{ summary: { beats: number; images: { onBeats: number } } }>(
      await call('open_project', { path: 'project.hindsight' }),
    );
    expect(reopened.summary.beats).toBe(60);
    expect(reopened.summary.images.onBeats).toBe(60);

    // New project while an autosave is still writing the reopened files: it must reset
    // cleanly, and Save must still work afterwards (it used to fail with "Failed to fetch").
    for (let i = 0; i < 3; i++) {
      await call('open_project', { path: 'project.hindsight' });
      const fresh = await call('new_project', { name: `Fresh ${i}` });
      expect(fresh.isError, fresh.content[0]!.text).toBeFalsy();
      expect(json(fresh)).toMatchObject({ name: `Fresh ${i}` });
    }
    await call('use_sample_beats', { kind: 'placeholder', count: 12 });
    const after = await call('save_project', { path: 'after-new.hindsight' });
    expect(after.isError, after.content[0]!.text).toBeFalsy();
    // The tests below continue from the reopened project.
    await call('open_project', { path: 'project.hindsight' });
  }, 600_000);

  it('never overwrites files unless asked, and never writes over an input', async () => {
    const again = await call('preview_frame', { time: 1, save_to: 'reveal.png' });
    expect(again.isError).toBe(true);
    expect(again.content[0]!.text).toContain('already exists');
    // A project just opened is an input: even overwrite can't replace it.
    const overOpened = await call('save_project', { path: 'project.hindsight', overwrite: true });
    expect(overOpened.isError).toBe(true);
    expect(overOpened.content[0]!.text).toContain('input file');
    const overInput = await call('export_slot_map', {
      path: sample('demo/script.md'),
      overwrite: true,
    });
    expect(overInput.isError).toBe(true);
    expect(overInput.content[0]!.text).toContain('input file');
    const missing = await call('load_script', { path: 'nope.md' });
    expect(missing.isError).toBe(true);
    expect(missing.content[0]!.text).toContain('File not found');
  }, 120_000);

  it('ends a Short with a mosaic reveal, or a freeze and a To be continued card', async () => {
    const framePng = async (time: number | 'end') => {
      const f = await call('preview_frame', { time, width: 270, subtitles: false });
      const img = f.content.find((c) => c.type === 'image')!;
      return decodePng(Buffer.from(img.data!, 'base64'));
    };
    const px = (im: { width: number; data: Uint8ClampedArray }, x: number, y: number) => {
      const o = (y * im.width + x) * 4;
      return [im.data[o]!, im.data[o + 1]!, im.data[o + 2]!];
    };
    await call('update_settings', {
      settings: {
        export: { aspect: '9:16' },
        reveal: { shape: 'mosaic', mosaicOutside: '#0d0d0f', mosaicCells: 200 },
      },
    });
    const mosaic = await framePng('end');
    // Outside the logo is the outside colour; the logo itself is drawn over it.
    expect(px(mosaic, 2, 2)).toEqual([13, 13, 15]);
    let lit = 0;
    for (let i = 0; i < mosaic.data.length; i += 4)
      if (mosaic.data[i]! + mosaic.data[i + 1]! + mosaic.data[i + 2]! > 120) lit++;
    expect(lit / (mosaic.width * mosaic.height)).toBeGreaterThan(0.1);

    const st = json<{ summary?: unknown; video: { seconds: number } }>(
      await call('update_settings', {
        settings: {
          reveal: { ending: 'freeze', freezeHold: 3, endCardText: 'To be continued…' },
        },
      }),
    );
    const end = await framePng('end');
    // The red arrow of the card, in the middle of the frame.
    let red = 0;
    for (let i = 0; i < end.data.length; i += 4)
      if (end.data[i]! > 150 && end.data[i + 1]! < 60 && end.data[i + 2]! < 80) red++;
    expect(red / (end.width * end.height)).toBeGreaterThan(0.03);
    const clip = json<{ frames: number }>(
      await call('render_video', {
        path: 'end-card.mp4',
        start: st.video.seconds - 2,
        end: st.video.seconds,
        resolution: '720p',
      }),
    );
    expect(clip.frames).toBe(60);
    await call('update_settings', {
      settings: {
        export: { aspect: '16:9' },
        reveal: { shape: 'free', ending: 'reveal', endCardText: '' },
      },
    });
  }, 240_000);

  it('checks scripts, switches image styles, mixes music and keeps a channel look', async () => {
    const check = json<{ beats: number; acts: unknown[]; ok: boolean }>(
      await call('check_script', { path: sample('demo/script.md'), target_minutes: 5 }),
    );
    expect(check.beats).toBe(60);
    expect(check.acts.length).toBeGreaterThan(1);
    const short = json<{ ok: boolean; problems: Array<{ issue: string }> }>(
      await call('check_script', { text: 'Yes.\n\nNo.\n' }),
    );
    expect(short.ok).toBe(false);
    expect(short.problems[0]?.issue).toBe('flash');

    const scenes = json<{ ok: boolean; errors: number; issues: Array<{ code: string }> }>(
      await call('check_scenes'),
    );
    expect(scenes.ok).toBe(false);
    expect(scenes.errors).toBe(60);
    expect(scenes.issues[0]?.code).toBe('missing');
    await call('edit_beats', {
      scenes: [
        {
          beat: '1',
          scene:
            'A narrow suburban street at dusk in the late 1990s, seen from across the road: a two-car garage with its roll-up door half open, warm light spilling onto the driveway, a hand-painted mailbox and a station wagon parked at the kerb. Inside, two young men bend over a desk stacked with beige computer towers.',
        },
      ],
    });
    const after = json<{ errors: number; issues: Array<{ number: string }> }>(
      await call('check_scenes'),
    );
    expect(after.errors).toBe(59);
    expect(after.issues.some((i) => i.number === '1')).toBe(false);
    const styles = json<Array<{ id: string }>>(await call('list_image_styles'));
    expect(styles.map((s) => s.id)).toContain('noir');
    expect(styles).toHaveLength(11);
    const withPreviews = await call('list_image_styles', { previews: true });
    const pics = withPreviews.content.filter((c) => c.type === 'image');
    expect(pics).toHaveLength(10);
    expect(pics.every((p) => p.mimeType === 'image/webp')).toBe(true);
    await call('set_image_style', { style: 'noir', new_seeds: true });
    const beats = json<Array<{ prompt: string }>>(
      await call('list_beats', { include_prompts: true }),
    );
    expect(beats[0]?.prompt.startsWith('High-contrast graphic novel panel')).toBe(true);
    expect((await call('set_image_style', { style: 'nope' })).isError).toBe(true);

    writeFileSync(join(work, 'music.wav'), silentWav(5));
    expect(json(await call('load_music', { path: 'music.wav' }))).toMatchObject({
      summary: { music: { file: 'music.wav' } },
    });
    await call('update_settings', {
      settings: { reveal: { shape: 'uniform' }, audio: { musicGain: -20 } },
    });

    const prof = json<{ saved: string }>(
      await call('save_profile', { path: 'channel.json', name: 'Test channel' }),
    );
    const profile = JSON.parse(readFileSync(prof.saved, 'utf8')) as {
      settings: { reveal: Record<string, unknown>; audio: { musicGain: number } };
    };
    expect(profile.settings.reveal.shape).toBe('uniform');
    expect(profile.settings.reveal).not.toHaveProperty('wordmarkText');
    expect(profile.settings.audio.musicGain).toBe(-20);
    await call('update_settings', { settings: { reveal: { shape: 'free' } } });
    expect(json(await call('apply_profile', { path: 'channel.json' }))).toMatchObject({
      summary: { revealShape: 'uniform', imageStyle: 'noir' },
    });

    const thumb = await call('export_thumbnail', { path: 'thumb.png', title: 'Gull Point' });
    const png = Buffer.from(thumb.content.find((c) => c.type === 'image')!.data!, 'base64');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 720]);
    expect(existsSync(join(work, 'thumb.png'))).toBe(true);
  }, 300_000);

  it('builds a whole video from a recipe in one call', async () => {
    const recipe = {
      name: 'Recipe test',
      profile: 'channel.json',
      script: sample('demo/script.md'),
      logo: sample('shapes/quadrants.png'),
      images: sample('images/beat-names'),
      timing: sample('demo/timings.words.json'),
      voiceover: 'voiceover.wav',
      image_style: 'documentary',
      settings: { reveal: { wordmarkText: 'Gull Point' } },
      files: { dir: 'recipe-out', include: ['subtitles.vtt', 'prompts.md'] },
      thumbnail: { path: 'recipe-out/thumb.png', layout: 'center' },
      video: { path: 'recipe-out/clip.mp4', start: 0, end: 2, resolution: '720p' },
      project: 'recipe-out/clip.hindsight',
      strict: true,
    };
    writeFileSync(join(work, 'recipe.json'), JSON.stringify(recipe));
    const r = json<{ steps: string[]; warnings: string[]; outputs: Record<string, string> }>(
      await call('build_video', { path: 'recipe.json' }, () => undefined),
    );
    expect(r.warnings).toEqual([]);
    for (const k of ['video', 'thumbnail', 'project', 'subtitles.vtt', 'prompts.md'])
      expect(existsSync(r.outputs[k] as string)).toBe(true);
    expect(r.steps.join(' ')).toContain('with sound');
    expect(readFileSync(r.outputs['prompts.md'] as string, 'utf8')).toContain(
      'Cinematic documentary photograph',
    );

    // Strict stops before writing anything when the images are missing.
    writeFileSync(
      join(work, 'recipe-strict.json'),
      JSON.stringify({
        ...recipe,
        images: undefined,
        files: undefined,
        thumbnail: undefined,
        project: undefined,
        video: { path: 'never.mp4' },
      }),
    );
    const stopped = await call('build_video', { path: 'recipe-strict.json' });
    expect(stopped.isError).toBe(true);
    expect(stopped.content[0]!.text).toContain('Stopped before rendering');
    expect(existsSync(join(work, 'never.mp4'))).toBe(false);
  }, 600_000);
});
