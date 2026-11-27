# Decisions

Judgement calls made while building Hindsight. Newest milestone last. Each entry: date, decision, reason, alternatives.

## M0: Scaffold

### 2026-11-28: Toolchain versions

- **Decision:** TypeScript is pinned to `~6.0.3`, not 7.x. Vite 8, Vitest 5, ESLint 10 (flat config) with typescript-eslint 8, Prettier 3, React 19 and Playwright 1.65.
- **Reason:** typescript-eslint 8.74 supports TypeScript `<6.1`. TypeScript 7 (the native port) is not yet supported by the lint stack.
- **Alternatives:** TS 7 without type-aware linting; Biome instead of ESLint and Prettier. Revisit when typescript-eslint supports TS 7.

### 2026-11-28: Internal packages are consumed as TypeScript source

- **Decision:** `@hindsight/core` and `@hindsight/render` are private workspace packages whose `exports` point at `src/index.ts`. Vite, Vitest and tsx compile them on the fly. The CLI is bundled with esbuild into `packages/cli/dist/hindsight.js`, which inlines `core`.
- **Reason:** No build step or watch mode between packages, and one source of truth. Only the CLI is published, so only it needs JavaScript output.
- **Alternatives:** `tsc -b` project references that emit `dist/` for every package. That's more moving parts for no benefit while `core` and `render` stay private.

### 2026-11-28: CLI package name and `npx hindsight`

- **Decision:** The CLI package is `hindsight-cli` with the bin name `hindsight`. The root package devDepends on it (`workspace:*`), so `npx hindsight --help` works from the repo root after `pnpm build`.
- **Reason:** The npm name `hindsight` is taken. The bin name is what users type.
- **Alternatives:** A scoped name (`@<scope>/hindsight`). The final npm name is confirmed at M7, before publishing.

### 2026-11-28: Enforcing "core has no DOM"

- **Decision:** `packages/core/tsconfig.json` uses `lib: ["ES2022"]` and `types: []`, so any DOM or Node API fails the typecheck. ESLint also bans browser globals (`no-restricted-globals`) and `node:*` imports in `core`, except in tests.
- **Reason:** SPEC §0 requires `core` to run in Node, tests, the CLI and the Studio. Typecheck catches it before review does.

### 2026-11-28: One PRNG

- **Decision:** `core` exports `mulberry32` (byte-for-byte the mockup's algorithm, tested against a verbatim copy) and a `createRng` helper (`next`, `int`, `range`, `shuffle`).
- **Reason:** SPEC §8.12 names mulberry32. Matching the mockup's stream lets M3 compare the feel at the same seed.

### 2026-11-28: Licence policy for build-time tooling (approved by the owner)

- **Decision:** Every direct dependency and everything that ships (the Studio bundle's and the CLI's production deps) must be MIT, Apache-2.0, BSD or ISC. Four build-time-only transitive packages are named exceptions: `lightningcss` (MPL-2.0, required by Vite 8), `caniuse-lite` (CC-BY-4.0 data, via Babel in eslint-plugin-react-hooks), and `minimatch` and `@isaacs/nonrecursive-glob-match` (BlueOak-1.0.0, via ESLint). `pnpm licenses:check` enforces this in CI and fails on anything new.
- **Reason:** None of these is distributed with Hindsight. The owner approved them on 2026-11-28 rather than downgrading Vite or dropping the React lint rules.
- **Alternatives:** Vite 7 plus no react-hooks plugin (still leaves the ESLint BlueOak deps), or Biome instead of ESLint.

### 2026-11-28: Supply-chain release-age policy

- **Decision:** `eslint-config-prettier` is pinned to `10.1.8`. The owner's pnpm `minimumReleaseAge` policy rejected 10.1.9, which was published the day before. esbuild's install script is allowed through `allowBuilds` in `pnpm-workspace.yaml`.
- **Reason:** Respect the existing policy instead of adding an exclusion. Unpin it at a later milestone.

### 2026-11-28: Samples are generated, deterministic and checked

- **Decision:** `scripts/gen-samples.ts` writes every derived sample: shapes (SVG and PNG), timings, SRT, character timestamps, ground truth and 180 placeholder images. It uses fixed seeds, and the outputs are committed. `pnpm samples:check` regenerates into a temp folder and compares: text files byte for byte, and PNGs by decoded pixels and text chunks, so a zlib version change can't cause false failures.
- **Reason:** M1–M5 acceptance checks depend on these files. Committing them makes the tests fast, and the check keeps them honest.
- **Hand-written inputs:** `samples/demo/script.md`, `samples/style-blocks/*`, `samples/prompt-template.txt`, `samples/script-format-example.md`.

### 2026-11-28: Sample timings come from an independent mini-parser

- **Decision:** The generator reads `script.md` with its own small parser (`scripts/lib/mini-script.ts`), not `core`'s, and writes `truth.beats.json` with the true start and end of every beat.
- **Reason:** M1's acceptance checks ("beat starts within 1 ms of the truth") need ground truth that isn't produced by the code under test.

### 2026-11-28: Formats of the sample timing files

- **Decision:**
  - `timings.words.json` is WhisperX-style (`language`, `segments[] {start,end,text,words[] {word,start,end,score}}`), with words written as spoken text tokens, punctuation included, as WhisperX does. Segments are sentences and never cross a beat.
  - `timings.chars.json` follows the ElevenLabs "with timestamps" shape (`alignment {characters, character_start_times_seconds, character_end_times_seconds}`) for beats 1–10, on the same timeline. Beats are separated by `\n\n`, as in `tts.txt`.
  - `subs.srt` is transcription-like: cues of at most 42 characters that ignore beat boundaries.
- **Reason:** These are the most common real-world shapes. M1's parsers should also accept the bare `alignment` object and plain word arrays (SPEC §8.6).

### 2026-11-28: Placeholder images

- **Decision:** 256×144 RGB PNGs, each the act colour at 35% over the board colour with an act-colour border and the 3-digit beat number. A 1–3-square marker in the corner distinguishes the three sets, so their SHA-1s never collide across sets.
  - `beat-names/beat_###.png`
  - `comfy-counter/Krea2_turbo_#####_.png`, in beat order
  - `comfy-prompt/render_xxxxxx.png`: random letter names with no digits, so the only ordering signal is the ComfyUI `prompt` tEXt chunk.
- The ComfyUI graph has a positive `CLIPTextEncode` with the prompt and a negative one ("lettering, watermark, blurry"). The prompt is `{style}\n\n{scene}` with the scene falling back to the beat's spoken text (SPEC §8.5), because the demo beat sheet has no scenes yet.
- **Reason:** Small (about 400 KB for all 180), and a realistic test of prompt matching, including the negative-prompt node.

### 2026-11-28: Sample shapes avoid brand look-alikes

- **Decision:** The "ring with a gap and a bar" is drawn in neutral ink (`#151a22`), not blue. "Four quadrants" is a disc cut into four sectors in the mid-century palette, not four coloured squares.
- **Reason:** In the first draft, the blue ring and the red, yellow, green and blue squares closely resembled well-known brand marks. SPEC §20 requires generic shapes only.

### 2026-11-28: Demo script

- **Decision:** `samples/demo/script.md` is an invented story, "The Lamp at Gull Point", with 60 beats in 4 acts (14, 17, 15, 14). It includes labels, emphasis, notes, numbers (`1871`, `4,000`, `3 November 1927`), a Markdown link, `*italic*` and `_italic_`, an apostrophe, a hyphenated number word, quotes and HTML comments. Beat 13 is deliberately too short (about 1 s) and beat 58 deliberately too long (about 15 s), to exercise the duration warnings.
- **Reason:** The owner asked for a fictional story with no real companies (SPEC §20).

### 2026-11-28: Studio shell and E2E

- **Decision:** M0's Studio is a static shell: a header, the 9-step sidebar from SPEC §5 (each step shows the milestone it arrives in), and empty viewer and director's-view cards in the mockup's palette. Playwright runs against `vite build` plus `vite preview`, the same artefact GitHub Pages serves. The Pages base path comes from `HINDSIGHT_BASE` (`/hindsight/` in CI).
- **Reason:** M0 only needs the shell live. Testing the production build catches base-path mistakes early.
- **Deferred:** Bundled OFL fonts (M4/M5; the shell uses the system stack for now), the npm release workflow and `THIRD_PARTY_NOTICES.md` (M7).
