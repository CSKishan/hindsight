# Hindsight

> Every scene makes sense in hindsight.

Hindsight turns a logo into a hidden storyboard for narrated videos. Each beat of the script gets one 16:9 scene tile. The tiles are laid out so that together they form the logo. A camera travels from tile to tile in script order, and at the end it pulls back to reveal the logo.

**Status:** pre-alpha. M0–M6 are done: the text pipeline and CLI, layout, path and camera, a Studio that takes a script, prompts, images, a voiceover and subtitles end to end, and MP4 export. Saving projects and the v1.0 release are next (M7). The build plan is in [`SPEC.md`](SPEC.md), and the Studio shell is live at **https://cskishan.github.io/hindsight/**.

## Quickstart (development)

Requires Node 20.19 or later and pnpm.

```sh
pnpm i
pnpm build
npx hindsight --help     # the CLI
pnpm dev                 # the Studio at http://localhost:5173
pnpm test                # unit tests
pnpm e2e                 # end-to-end tests (first run: pnpm --filter @hindsight/studio exec playwright install chromium)
```

## What's in this repo

| Path                | What it is                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `SPEC.md`           | The full build spec for v1: pipeline, algorithms, settings, milestones and tests                                               |
| `packages/core`     | Pure TypeScript core, with no DOM (runs in Node, tests, the CLI and the Studio)                                                |
| `packages/render`   | The frame renderer shared by preview and export                                                                                |
| `packages/cli`      | The `hindsight` command-line tool for the pipeline steps                                                                       |
| `apps/studio`       | The Studio web app                                                                                                             |
| `samples/`          | Generic shapes, a demo script with timings and subtitles, and placeholder images. See [`samples/README.md`](samples/README.md) |
| `reference/`        | The camera mockup and the subtitle presets reference. Open them in a browser                                                   |
| `docs/decisions.md` | Judgement calls made during the build                                                                                          |
| `docs/KICKOFF.md`   | How this is built with Claude Code, milestone by milestone                                                                     |

## The pipeline in one line

script → beat sheet → voiceover → timings → scene descriptions → prompts → images → Hindsight (layout, camera, subtitles) → MP4

## Licence

MIT. See [`LICENSE`](LICENSE).

The sample shapes in this repo are generic. Hindsight doesn't ship any company's logo, and you're responsible for how you use trademarks in your own videos.
