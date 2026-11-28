# CLAUDE.md

Working notes for Claude Code on this repo.

## Source of truth

- `SPEC.md` defines what to build, and in what order (section 17, milestones M0–M7).
- `reference/hindsight-mockup.html` is the reference for the look and camera feel (spec sections 10–11 and 21).
- `reference/hindsight-subtitles.html` is the reference for subtitle preset defaults (`PRESETS`, spec section 12). The file is about 360 KB because line 163 embeds images. Read `PRESETS` at lines 178–232 with an offset, not the whole file.
- When the spec and a reference file disagree, the spec wins, except for subtitle preset default values, where `PRESETS` wins.

## How to work

- Do one milestone at a time. At the end of each, run its acceptance checks and summarise what passed, what failed and any open questions. Then stop and wait. Commit at the end of each milestone.
- Keep `packages/core` free of DOM and browser APIs. Its tsconfig has no DOM lib and ESLint bans browser globals and `node:*` imports there (tests excepted).
- Keep everything deterministic: one seeded PRNG (`mulberry32` / `createRng` from `@hindsight/core`), consumed in a fixed order.
- Record judgement calls in `docs/decisions.md` (date, decision, reason, alternatives).
- Add a dependency only if it's MIT, Apache-2.0, BSD or ISC. Ask first for anything else. `pnpm licenses:check` enforces this; build-time exceptions are listed in `scripts/check-licenses.ts`.
- Never modify user files in place. The CLI writes copies, and the Studio downloads new files.
- Don't add AI generation, accounts, network servers or telemetry. The one exception is the local MCP server (`packages/mcp`): stdio only, plus a static file server on 127.0.0.1 for the Studio's own page.

## Commands

Node ≥ 20.19 (CI uses 22, see `.nvmrc`), pnpm 12.

| Command                                           | What it does                                                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `pnpm i`                                          | Install. The pnpm release-age policy is on, so very new versions may be refused. Pin the previous version.                    |
| `pnpm dev`                                        | Studio dev server at http://localhost:5173                                                                                    |
| `pnpm build`                                      | Build the CLI bundle (`packages/cli/dist`) and the Studio (`apps/studio/dist`)                                                |
| `pnpm test`                                       | Vitest for every project (`core`, `render`, `cli`, `scripts`)                                                                 |
| `pnpm e2e`                                        | Playwright (Chromium) against the built Studio. First run: `pnpm --filter @hindsight/studio exec playwright install chromium` |
| `pnpm lint` / `pnpm format` / `pnpm format:check` | ESLint and Prettier                                                                                                           |
| `pnpm typecheck`                                  | `tsc` per package, plus `scripts/`                                                                                            |
| `pnpm samples` / `pnpm samples:check`             | Regenerate the derived samples, or verify the committed ones match                                                            |
| `pnpm licenses:check`                             | Licence allow-list gate                                                                                                       |
| `pnpm check`                                      | Everything CI runs except e2e and a11y                                                                                        |
| `pnpm a11y`                                       | Lighthouse accessibility on the built Studio (every page ≥ 90); run after `pnpm build`                                        |
| `npx hindsight --help`                            | The CLI, from the repo root, after `pnpm build`                                                                               |
| `pnpm --filter hindsight-mcp test:e2e`            | The MCP server end to end through a real MCP client (after `pnpm build`; needs Chrome, Edge or Playwright Chromium)           |

Running one test file: `pnpm vitest run packages/core/src/rng.test.ts`.

## Layout

```
packages/core/     @hindsight/core: pure TS, exports TS source.
                     src/: schema, settings (Zod), settings-help, project-file (versions, migrations), rng, csv, beatsheet, prompts,
                       image-styles (10 built-in styles, seeds), profile (channel profiles), audio/mix (ducking, resampler),
                       pipeline (runBeats/runPrompts/runAlign/runImages/runCheck, shared by CLI and Studio)
                     src/text/ numbers, normalise · src/script/ parse, tts, check (script review)
                     src/beats/ ids, build, estimate, numbering, edit, reimport
                     src/timing/ parse, align · src/subtitles/ presets (PRESETS port), chunk, formats
                     src/images/ sha1, metadata (PNG chunks, sizes, prompts), order
                     src/logo/ colour (Lab), raster (RgbaImage, resize to 1024), mask, palette (seeded k-means), art (Uniform reveal)
                     src/layout/ fit (exact-N tiles), acts (colour regions, script cuts), refit, logo-layout
                     src/path/ plan (NN, 2-opt, jitter, pins), project-path (logo or script acts)
                     src/camera/ easing, timeline (segments, cameraAt, continuity guard, visibility), presets
                     test/: sample-driven tests (acceptance checks live here); test/png.ts decodes PNGs for tests;
                       timing budgets use bestOf() from test/helpers.ts
                     test/__golden__/: golden camera trajectory (JSON + SVG); update with `pnpm vitest run -u`
packages/render/   @hindsight/render: renderFrame() on Canvas 2D / OffscreenCanvas. Exports TS source.
                     src/: frame (renderFrame), tiles (placeholders, images, sealed), subtitles, uniform (exact-logo reveal), thumbnail,
                       director (renderDirector, hit testing), scene (per-Derived lookups), mips
packages/cli/      hindsight-cli: bin "hindsight", bundled with esbuild (build.mjs) to dist/hindsight.js.
                     src/commands.ts holds the commands (render hands a recipe to the MCP bundle); src/io.ts refuses to overwrite inputs
packages/mcp/      hindsight-mcp: MCP server for Claude, bundled by build.mjs to dist/hindsight-mcp.js (+ studio/, dist/docs/).
                     src/: server.ts (tools, resources, prompts), studio.ts (static server + Chrome/Edge driving the
                       Studio, headless or shown), actions.ts (render, save, thumbnail, text files), recipe.ts (recipe.json
                       runner, also `hindsight-mcp render`), paths.ts (inputs must exist, outputs never overwrite);
                       test/mcp.e2e.ts drives it through a real MCP client
apps/studio/       Vite + React Studio; e2e/ holds the Playwright specs (+ __screenshots__/ golden)
                     src/: derive.ts (memoised pipeline, no DOM), store.ts (zustand project state),
                       *-actions.ts (beats, images, timing), styles.ts (subtitle styles, fonts),
                       assets.ts + image-worker.ts (hash, metadata, mips off the main thread),
                       logo.ts (rasterise), live.ts + player.ts (clock, audio, redraws), components/, steps/,
                       help.ts (in-app step help), help/ (Help page: bundled docs/*.md, Markdown renderer, #help routes),
                       automation.ts (?automation=1 API used by the MCP server); public/logo.svg (logo and favicon)
                       persist/: storage.ts (IndexedDB + OPFS), project.ts (snapshot, restore, save, open, autosave),
                       prompt-files.ts, profile-actions.ts
                       export/: run.ts (codec, job, progress, cancel), worker.ts (renderFrame → Mediabunny), audio-mix.ts
                         (decode, resample, duck and mix in the worker), thumbnail.ts,
                         fonts.ts (font files for the worker), slotmap.ts, inspect.ts (e2e: decode and compare)
                     URL ?sample=ring-gap-bar&beats=101&seed=11&t=reveal&debug=1 loads the ring sample;
                       ?sample=quadrants&beats=demo&timing=words&style=karaoke&aspect=9:16 the demo
scripts/           gen-samples.ts (+ lib/: png, shapes, font, mini-script), check-licenses.ts, notices.mjs
samples/           shapes/, demo/ (script.md, timings, SRT, truth), images/ (3 naming variants), style-blocks/
docs/              guide.md (user guide), writing.md (scripts, scenes, image styles), mcp.md, pipeline.md, formats.md,
                     decisions.md, reveal.gif
                     (pnpm --filter @hindsight/studio gif), KICKOFF.md
reference/         the two HTML references (never edited)
.github/workflows/ ci.yml (lint → e2e → a11y → MCP e2e); ISSUE_TEMPLATE/. The Studio deploys on Vercel (vercel.json at the root and in apps/studio).
```

## Test approach

- Unit tests sit next to the code (`*.test.ts`) and run with Vitest. Golden values use inline snapshots.
- Sample-driven tests read from `samples/`. Ground truth for timing alignment is `samples/demo/truth.beats.json`, produced independently of `core`.
- E2E tests run in `apps/studio/e2e/`, against the production build. The reveal golden (`e2e/__screenshots__/`) is one PNG for every platform; update it with `pnpm --filter @hindsight/studio exec playwright test --update-snapshots`.
- `apps/studio/e2e/m7.spec.ts` checks persistence: reload and save/open in a fresh profile must match the snapshot and render identical frames.
- `packages/core/test/ass-parser.ts` validates ASS output in core tests and in the e2e export test.
- The renderer is tested in Node with a recording mock context (`packages/render/src/index.test.ts`); real pixels are checked by the e2e golden.

## Repo

- GitHub: `CSKishan/hindsight` (public). The Studio is deployed on Vercel from `main` at https://studio-hindsight.vercel.app. The Vercel project's Root Directory is `apps/studio`, so `apps/studio/vercel.json` is the one that applies (the root `vercel.json` covers a project rooted at the repo). GitHub Pages is no longer used.
