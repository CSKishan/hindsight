/** Async Studio actions: loading logos and samples. */
import { type BeatsSource, stageBeats } from './derive.ts';
import { LogoLoadError, loadLogoBlob, loadLogoUrl, loadSvgText, type LoadedLogo } from './logo.ts';
import { DEMO_SCRIPT, MOCKUP_ACT_COLOURS, SAMPLE_SHAPES } from './samples.ts';
import { useStudio } from './store.ts';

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

export function chooseBeats(source: BeatsSource) {
  const st = useStudio.getState();
  st.setBeatsSource(source);
  st.setPlaying(false);
}

export const demoBeats = (): BeatsSource => ({
  kind: 'script',
  name: DEMO_SCRIPT.name,
  text: DEMO_SCRIPT.text,
});

export interface SampleOptions {
  shape?: string;
  beats?: number | 'demo';
  acts?: number;
  seed?: number;
}

/**
 * The ring sample: the ring logo, 101 placeholder beats in 4 script acts with the mockup's act
 * colours, fixed 4.5 s beats and seed 11, so it matches core's golden camera trajectory.
 */
export async function loadSample(opts: SampleOptions = {}): Promise<boolean> {
  const st = useStudio.getState();
  const beats: BeatsSource =
    opts.beats === 'demo'
      ? demoBeats()
      : { kind: 'placeholder', count: opts.beats ?? 101, acts: opts.acts ?? 4 };
  st.setBeatsSource(beats);
  st.setSeed(opts.seed ?? 11);
  st.setTimingMode(beats.kind === 'placeholder' ? 'fixed' : 'estimate');
  st.setSettings({
    acts: { source: beats.kind === 'placeholder' ? 'script' : 'logoColours' },
    reveal: { wordmarkText: 'Hindsight' },
  });
  if (beats.kind === 'placeholder') {
    const built = stageBeats(beats, useStudio.getState().settings.beats);
    if (built?.ok)
      st.setActColours(
        Object.fromEntries(
          built.value.acts.map((a, i) => [
            a.id,
            MOCKUP_ACT_COLOURS[i % MOCKUP_ACT_COLOURS.length] as string,
          ]),
        ),
      );
  }
  return loadSampleShape(opts.shape ?? 'ring-gap-bar');
}
