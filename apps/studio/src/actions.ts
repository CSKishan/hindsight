/** Async Studio actions: loading logos and samples. */
import { choosePlaceholders, loadScriptText } from './beats-actions.ts';
import { LogoLoadError, loadLogoBlob, loadLogoUrl, loadSvgText, type LoadedLogo } from './logo.ts';
import {
  DEMO_SCRIPT,
  DEMO_STYLE_BLOCK,
  DEMO_TIMINGS,
  MOCKUP_ACT_COLOURS,
  SAMPLE_SHAPES,
} from './samples.ts';
import { useStudio } from './store.ts';
import { loadTimingFile } from './timing-actions.ts';

async function run(name: string, load: () => Promise<LoadedLogo & { name?: string }>) {
  const st = useStudio.getState();
  st.setLogoBusy(true);
  try {
    const loaded = await load();
    st.setLogo({ name: loaded.name ?? name, image: loaded.image, previewUrl: loaded.previewUrl });
    st.setPlaying(false);
    return true;
  } catch (e) {
    st.setLogoBusy(
      false,
      e instanceof LogoLoadError ? e.message : `Couldn't load the logo: ${String(e)}`,
    );
    return false;
  }
}

export const loadLogoFile = (file: File) => run(file.name, () => loadLogoBlob(file, file.name));
export const loadPastedSvg = (text: string) => run('pasted.svg', () => loadSvgText(text));
export const loadLogoFromUrl = (url: string) => run(url, () => loadLogoUrl(url));

export async function loadSampleShape(id: string): Promise<boolean> {
  const shape = SAMPLE_SHAPES.find((s) => s.id === id);
  if (!shape) return false;
  return run(`${shape.id}.png`, async () => {
    const res = await fetch(shape.url);
    return loadLogoBlob(await res.blob(), `${shape.id}.png`);
  });
}

export interface SampleOptions {
  shape?: string;
  beats?: number | 'demo';
  acts?: number;
  seed?: number;
  /** Demo only: load the sample timings ('words' or 'srt'). */
  timing?: 'words' | 'srt';
}

/** The demo script, with the sample style block. */
export function loadDemoScript(): void {
  useStudio.setState({ script: null, beats: [], acts: [] });
  loadScriptText('script.md', DEMO_SCRIPT.text);
  if (!useStudio.getState().styleBlock) useStudio.setState({ styleBlock: DEMO_STYLE_BLOCK });
}

/**
 * The ring sample: the ring logo, 101 placeholder beats in 4 script acts with the mockup's act
 * colours, fixed 4.5 s beats and seed 11, so it matches core's golden camera trajectory.
 * With `beats: 'demo'` it loads the demo script instead (logo-colour acts, estimates or timings).
 */
export async function loadSample(opts: SampleOptions = {}): Promise<boolean> {
  const st = useStudio.getState();
  const demo = opts.beats === 'demo';
  if (opts.beats === 'demo') loadDemoScript();
  else choosePlaceholders(opts.beats ?? 101, opts.acts ?? 4);
  st.setSeed(opts.seed ?? 11);
  st.setTimingMode(demo ? 'estimate' : 'fixed');
  st.setSettings({
    acts: { source: demo ? 'logoColours' : 'script' },
    reveal: { wordmarkText: 'Hindsight' },
  });
  if (!demo)
    st.setActColours(
      Object.fromEntries(
        useStudio
          .getState()
          .acts.map((a, i) => [a.id, MOCKUP_ACT_COLOURS[i % MOCKUP_ACT_COLOURS.length] as string]),
      ),
    );
  if (demo && opts.timing) {
    const t = opts.timing === 'srt' ? DEMO_TIMINGS.srt : DEMO_TIMINGS.words;
    loadTimingFile(t.name, t.text);
  }
  return loadSampleShape(opts.shape ?? 'ring-gap-bar');
}
