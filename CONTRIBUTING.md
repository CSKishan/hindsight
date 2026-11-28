# Contributing to Hindsight

Thanks for helping. Hindsight is a static web app and a small CLI, built in TypeScript. Bug reports, fixes, docs and ideas are all welcome.

## Ground rules

- **Be kind.** Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Keep it local.** Hindsight has no servers, no accounts, no telemetry and no AI generation, and it should stay that way. Everything runs in the user's browser or on their machine.
- **Never change the user's files.** The CLI writes new files; the Studio downloads new files.
- **Deterministic output.** All randomness comes from one seeded PRNG (`createRng` in `@hindsight/core`), used in a fixed order. The same project and seed must give the same video.
- **`packages/core` has no DOM.** It runs in Node, workers and the browser. Its tsconfig has no DOM types, and ESLint rejects browser globals and `node:*` imports there.
- **Licences.** Dependencies must be MIT, Apache-2.0, BSD or ISC. `pnpm licenses:check` enforces this; the few approved exceptions are listed in `scripts/check-licenses.ts`. Open an issue before proposing anything else.

## Setting up

```sh
corepack enable          # uses the pnpm version pinned in package.json
pnpm install
pnpm build
pnpm dev                 # the Studio at http://localhost:5173
```

## Before you open a pull request

```sh
pnpm check               # lint, format, typecheck, unit tests, build, samples and licences
pnpm e2e                 # Playwright (first run: pnpm --filter @hindsight/studio exec playwright install chromium)
pnpm a11y                # Lighthouse accessibility, every page must score 90 or more (after pnpm build)
```

- **Tests:** add tests next to the code (`*.test.ts`). Sample-driven tests live in `packages/core/test/`.
- **Goldens:** golden files change only on purpose. Use `pnpm vitest run -u` for the camera trajectory, and `pnpm --filter @hindsight/studio exec playwright test --update-snapshots` for the reveal and subtitle frames. Say why in the pull request.
- **Decisions:** record any judgement call in [`docs/decisions.md`](docs/decisions.md) with the date, the decision, the reason and the alternatives.
- **Writing:** user-facing text is plain and short. Errors say what happened and what to do next.

## Where things are

See the layout table in [`CLAUDE.md`](CLAUDE.md). In short:

- `packages/core`: the pipeline;
- `packages/render`: the frame renderer;
- `packages/cli`: the command-line tool;
- `apps/studio`: the web app;
- `samples/`: the generated samples;
- `docs/`: the guides.

## Good first issues

These are planned for after v1 (SPEC §19). They are good places to start; open an issue to talk about the approach first.

- In-browser forced alignment from raw audio (for example a WASM speech model).
- A direct ComfyUI API client in the Studio: send prompts, watch outputs, auto-import.
- Muxing the voiceover into the exported video.
- A subtitles-only transparent overlay export (WebM with alpha).
- Hero tiles: larger tiles for key beats.
- Rendering from the command line, and keyframe export for After Effects, DaVinci Resolve or Blender.
- Stroke-order paths for letterforms, and several logos per video.

## Releases

Hindsight uses semantic versioning. Changes go in [`CHANGELOG.md`](CHANGELOG.md). Vercel deploys the Studio from `main` (see `vercel.json`). A `v*` tag marks a release.
