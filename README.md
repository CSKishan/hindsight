# Hindsight

> Every scene makes sense in hindsight.

Hindsight turns a logo into a hidden storyboard for narrated videos. Each beat of your script gets one 16:9 scene tile, and the tiles are laid out so that together they form the logo. A camera travels from tile to tile in script order, timed to the voiceover. At the end it pulls back, the tiles take on the logo's colours, and the logo appears.

![The camera pulls back from the last scenes to reveal that the tiles form the logo](docs/reveal.gif)

You can use Hindsight three ways:

- **The Studio**, a web app: open it at <https://studio-hindsight.vercel.app>, or run it locally with `pnpm dev`.
- **Claude**, through the [MCP server](#make-videos-from-claude-mcp): ask for a video in plain words.
- **The command-line tool**, for the text steps.

Everything runs on your machine or in your browser. There are no accounts and no tracking, and your files go nowhere.

## Documentation

| Guide                                      | Read it for                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| [User guide](docs/guide.md)                | How to use the Studio, step by step: every control, shortcut, saving, exporting, troubleshooting       |
| [Using Hindsight from Claude](docs/mcp.md) | Setting up the MCP server in Claude Desktop or Claude Code, the tools, and example requests            |
| [The pipeline](docs/pipeline.md)           | From script to MP4 with your voice and image tools (with a ComfyUI batch script and timing-tool notes) |
| [File formats](docs/formats.md)            | `script.md`, `beats.csv`, prompts, timing files, subtitles, `.hindsight` projects                      |
| [Decisions](docs/decisions.md)             | Why things work the way they do                                                                        |

All of these guides are also in the Studio itself. Open **Help** in the sidebar or the header for a searchable copy, and every step has a **How to use this step** panel that links to its section.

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
2. **Prompts.** Pick one of 10 image styles (or write your own), describe each beat's scene, and export one prompt per beat for your image generator, each with a fixed seed and file name. Switching the style redraws the whole video from the same scenes.
3. **Logo.** Upload the logo and check its mask and colours.
4. **Layout and path.** One tile per beat, in the shape of the logo. Choose where acts come from, pin beats to tiles, and re-plan the path.
5. **Images.** Drop in a folder of images. They are matched to beats by filename, by the prompt embedded in the image, by generator counter or by time. Review the result and fix anything by dragging.
6. **Voiceover and timing.** Load the audio and its timestamps; Hindsight aligns them to the script. Add a music bed that dips under the voice.
7. **Subtitles.** Choose from 7 presets or make your own style. Export SRT, VTT or ASS, or burn them into the video.
8. **Camera and reveal.** Choose a camera feel (Calm, Default or Lively), the logo shape (Free, or Uniform for an exact straight-edged logo), the visibility mode, the wash and the wordmark.
9. **Export.** Render an MP4 (H.264, with the voice and music mixed in) at up to 4K, the whole video or a range, plus a thumbnail, slot map, beat sheet and subtitle files.

Your project autosaves in the browser. **Save** downloads a `.hindsight` file you can open anywhere. **Save profile** keeps a channel's look (camera, subtitles, image style, sound, reveal) to apply to every new video.

## Make videos from Claude (MCP)

Hindsight includes a local MCP server. With it, Claude can:

- write and check the script in Hindsight's format (`check_script`, the `write_script` prompt);
- write a scene for every beat and switch between 10 image styles;
- place your images, sync to the voiceover and add music;
- choose the look, show you frames, and render the MP4 with sound and a thumbnail;
- open the Studio in a window so you can watch and adjust (`show_studio`);
- build a whole video from a recipe in one call (`build_video`).

It runs the real Studio in Chrome or Edge on your computer.

```sh
pnpm install && pnpm build
claude mcp add hindsight -- node /path/to/hindsight/packages/mcp/dist/hindsight-mcp.js   # Claude Code
```

For Claude Desktop, the tool list and example requests, see [docs/mcp.md](docs/mcp.md).

## The command-line tool

The text steps also run without a browser:

```sh
hindsight beats   script.md -o beats.csv --tts tts.txt          # beats, estimates, warnings
hindsight prompts beats.csv -o prompts.jsonl --image-style documentary  # one prompt per beat
hindsight align   beats.csv timings.json -o beats.timed.csv --srt subs.srt
hindsight images  ./renders --beats beats.csv -o mapping.csv --copy-to ./renamed
hindsight check   beats.csv                                     # what to fix before rendering
hindsight render  recipe.json                                   # a whole video, no Claude needed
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

## Deploying

The Studio is a static site, live at <https://studio-hindsight.vercel.app> and redeployed by Vercel on every push to `main`. Two `vercel.json` files configure the build, so the project's Root Directory can be either the repository root or `apps/studio` (Vercel reads `vercel.json` only from the Root Directory):

- install with `pnpm install --frozen-lockfile` (from either folder, pnpm installs the whole workspace);
- build the Studio (`pnpm --filter @hindsight/studio build` from the root, `pnpm run build` from `apps/studio`);
- serve its `dist` folder, with long-term caching for hashed assets.

To deploy your own copy:

1. Import the repository in Vercel. Set the Root Directory to `apps/studio` (or leave it at the root) and leave the framework preset at "Other"; `vercel.json` sets the rest, overriding the build settings in the dashboard.
2. Use Node 22 or later (Project Settings → General → Node.js Version).
3. Add the environment variable `ENABLE_EXPERIMENTAL_COREPACK=1`, so Vercel uses the pnpm version pinned in `package.json`.

Any static host works the same way: run `pnpm --filter @hindsight/studio build` and serve `apps/studio/dist`. To serve it from a sub-path, set `HINDSIGHT_BASE=/sub/path/` when building.

## What's in this repo

| Path              | What it is                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| `packages/core`   | Pure TypeScript core with no DOM: script, beats, timing, subtitles, layout, path, camera, projects |
| `packages/render` | The frame renderer shared by preview and export                                                    |
| `packages/cli`    | The `hindsight` command-line tool                                                                  |
| `packages/mcp`    | The MCP server for Claude (`hindsight-mcp`)                                                        |
| `apps/studio`     | The Studio web app                                                                                 |
| `samples/`        | Generic shapes, a demo script with timings and subtitles, and placeholder images                   |
| `docs/`           | The user guide, MCP guide, pipeline guide, file formats, and the decisions made while building     |
| `SPEC.md`         | The build spec for v1                                                                              |
| `reference/`      | The camera mockup and the subtitle presets reference that the Studio was built from                |

## Licence

MIT. See [`LICENSE`](LICENSE). Third-party licences ship with the Studio in `THIRD_PARTY_NOTICES.md`. The bundled fonts are under the SIL Open Font License, and Mediabunny under the Mozilla Public License 2.0.

The sample shapes in this repo are generic. Hindsight doesn't ship any company's logo, and you're responsible for how you use trademarks in your own videos.
