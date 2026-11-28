# Hindsight

> Every scene makes sense in hindsight.

Hindsight turns a logo into a hidden storyboard for narrated videos. Each beat of your script gets one 16:9 scene tile, and the tiles are laid out so that together they form the logo. A camera travels from tile to tile in script order, timed to the voiceover. At the end it pulls back, the tiles take on the logo's colours, and the logo appears.

![The camera pulls back from the last scenes to reveal that the tiles form the logo](docs/reveal.gif)

**Open the Studio: https://cskishan.github.io/hindsight/** It runs entirely in your browser. There are no accounts, no servers and no tracking, and your files never leave your machine.

## What you need

- A script, written in [`script.md` format](docs/formats.md#scriptmd): one paragraph per scene, `##` for acts.
- A logo: SVG, PNG or WebP.
- Optional, for the real thing:
  - one image per beat, made with any generator (ComfyUI, Midjourney, your own art);
  - a voiceover, with a word-timestamps file from your voice tool or an aligner such as WhisperX.

## How it works

script → beat sheet → voiceover → timings → scene descriptions → prompts → images → Hindsight (layout, camera, subtitles) → MP4

The Studio walks you through nine steps:

1. **Script.** Import the script, check every beat's length, and split or merge beats.
2. **Prompts.** Write a style block once, and export one prompt per beat for your image generator.
3. **Logo.** Upload the logo and check its mask and colours.
4. **Layout and path.** One tile per beat, in the shape of the logo. Choose where acts come from, pin beats to tiles, and re-plan the path.
5. **Images.** Drop in a folder of images. They are matched to beats by filename, by the prompt embedded in the image, by generator counter or by time. Review the result and fix anything by dragging.
6. **Voiceover and timing.** Load the audio and its timestamps; Hindsight aligns them to the script.
7. **Subtitles.** Choose from 7 presets or make your own style. Export SRT, VTT or ASS, or burn them into the video.
8. **Camera and reveal.** Choose a camera feel (Calm, Default or Lively), the visibility mode, the wash and the wordmark.
9. **Export.** Render an MP4 (H.264) at up to 4K, the whole video or a range, plus a slot map, beat sheet and subtitle files.

Your project autosaves in the browser. **Save** downloads a `.hindsight` file you can open anywhere.

The full walkthrough, including a ComfyUI batch script and notes on timing tools, is in [`docs/pipeline.md`](docs/pipeline.md). Every file format is described in [`docs/formats.md`](docs/formats.md).

## The command-line tool

The text steps also run without a browser:

```sh
hindsight beats   script.md -o beats.csv --tts tts.txt          # beats, estimates, warnings
hindsight prompts beats.csv -o prompts.jsonl --style style.txt  # one prompt per beat
hindsight align   beats.csv timings.json -o beats.timed.csv --srt subs.srt
hindsight images  ./renders --beats beats.csv -o mapping.csv --copy-to ./renamed
hindsight check   beats.csv                                     # what to fix before rendering
```

The CLI isn't on npm yet. Build it from this repo (see below) and run it as `npx hindsight` in the repo, or `node packages/cli/bin/hindsight.js` from anywhere. It never changes your files: it writes new ones.

## Quickstart (development)

You need Node 20.19 or later and pnpm (the version pinned in `package.json`; `corepack enable` sets it up).

```sh
git clone https://github.com/CSKishan/hindsight.git
cd hindsight
pnpm install
pnpm build
npx hindsight --help     # the CLI
pnpm dev                 # the Studio at http://localhost:5173
pnpm test                # unit tests
```

For the end-to-end tests, run `pnpm --filter @hindsight/studio exec playwright install chromium` once, then `pnpm e2e`. To run everything CI runs except e2e, use `pnpm check`. [`CONTRIBUTING.md`](CONTRIBUTING.md) has the rest.

## What's in this repo

| Path              | What it is                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| `packages/core`   | Pure TypeScript core with no DOM: script, beats, timing, subtitles, layout, path, camera, projects |
| `packages/render` | The frame renderer shared by preview and export                                                    |
| `packages/cli`    | The `hindsight` command-line tool                                                                  |
| `apps/studio`     | The Studio web app                                                                                 |
| `samples/`        | Generic shapes, a demo script with timings and subtitles, and placeholder images                   |
| `docs/`           | The pipeline guide, file formats, and the decisions made while building                            |
| `SPEC.md`         | The build spec for v1                                                                              |
| `reference/`      | The camera mockup and the subtitle presets reference that the Studio was built from                |

## Licence

MIT. See [`LICENSE`](LICENSE). Third-party licences ship with the Studio in `THIRD_PARTY_NOTICES.md`. The bundled fonts are under the SIL Open Font License, and Mediabunny under the Mozilla Public License 2.0.

The sample shapes in this repo are generic. Hindsight doesn't ship any company's logo, and you're responsible for how you use trademarks in your own videos.
