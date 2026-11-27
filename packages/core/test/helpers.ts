import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const samplePath = (rel: string) =>
  fileURLToPath(new URL(`../../../samples/${rel}`, import.meta.url));
export const readSample = (rel: string) => readFileSync(samplePath(rel), 'utf8');
export const readSampleBytes = (rel: string) => new Uint8Array(readFileSync(samplePath(rel)));

export interface TruthBeat {
  index: number;
  number: string;
  act: string;
  start: number;
  end: number;
  words: number;
  text: string;
}
export const truth = () =>
  (JSON.parse(readSample('demo/truth.beats.json')) as { beats: TruthBeat[] }).beats;
