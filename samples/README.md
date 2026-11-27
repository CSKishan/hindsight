# Samples

Generic inputs for tests, demos and trying the pipeline. Everything marked *generated* is written by `pnpm samples` (`scripts/gen-samples.ts`) with fixed seeds. `pnpm samples:check` verifies that the committed copies are up to date. Don't edit generated files by hand.

| Path | Kind | What it is |
|---|---|---|
| `demo/script.md` | hand-written | "The Lamp at Gull Point", an invented story with 60 beats in 4 acts (14, 17, 15, 14), labels, emphasis, notes and numbers. Beat 13 is deliberately too short and beat 58 too long. |
| `demo/timings.words.json` | generated | Synthetic WhisperX-style word timestamps for the whole script (about 6 minutes) |
| `demo/timings.chars.json` | generated | Character timestamps (ElevenLabs "with timestamps" shape) for beats 1–10, on the same timeline |
| `demo/subs.srt` | generated | Transcription-style SRT from the same timings. Cues of at most 42 characters, ignoring beat boundaries |
| `demo/truth.beats.json` | generated | Ground truth: the true start and end of every beat |
| `shapes/*.svg`, `shapes/*.png` | generated | Ring with a gap and a bar, four quadrants, star, bold "H", two-colour wave, and a hairline ring (which should trigger the legibility warning). PNGs are 1024 px with transparency |
| `images/beat-names/` | generated | 60 placeholders named `beat_001.png` … |
| `images/comfy-counter/` | generated | 60 placeholders named like ComfyUI saves, `Krea2_turbo_00001_.png` …, in beat order |
| `images/comfy-prompt/` | generated | 60 placeholders with unordered names, each carrying a ComfyUI `prompt` PNG text chunk with its beat's prompt |
| `style-blocks/mid-century-flat.txt` | hand-written | A locked style block for prompt composition |
| `prompt-template.txt` | hand-written | An example prompt template |
| `script-format-example.md` | hand-written | A short example of the script markup |

The story, places and people in the demo script are fictional. The shapes are generic and deliberately not modelled on any brand.
