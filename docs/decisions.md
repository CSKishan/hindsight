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

## M1: Text pipeline in core and CLI

### 2026-11-28: New dependencies

- **Decision:** `zod` (MIT) validates settings in `core`. `fflate` (MIT) inflates compressed PNG text chunks (`zTXt`, compressed `iTXt`). Both are pure JS with no DOM.
- **Reason:** SPEC §6 names Zod. Inflate is the one part of the PNG chunk reader that isn't worth writing in-house.
- **Alternatives:** `DecompressionStream`, which is async and not in the ES lib types, so `core` couldn't use it under its no-DOM tsconfig.

### 2026-11-28: CSV is in-house

- **Decision:** `core/src/csv.ts` is a small RFC 4180 reader and writer. It writes CRLF row ends and quotes only when needed. It reads a BOM, CRLF or LF, and quoted commas, quotes and newlines.
- **Reason:** About 80 lines and fully tested. Papa Parse would add a dependency for no gain.

### 2026-11-28: Numbers in duration estimates count as their spoken words (differs from the SPEC example)

- **Decision:** A number weighs as the words of its spoken form: "1998" → "nineteen ninety eight" = **3** words, and "4,000" → "four thousand" = 2. SPEC §8.2 says "1998" counts as 4.
- **Rule:** Four-digit numbers 1100–1999 and 2010–2099 written without a separator read as years. Everything else reads as a cardinal ("2009" → "two thousand nine"). Ordinals and decimals are handled too.
- **Reason:** The same number-to-words rule drives alignment normalisation, where it must give the spoken tokens. No simple English reading of 1998 gives 4 words. The difference is about 0.4 s per year mentioned, well inside the ±20% estimate tolerance. **Confirmed by the owner on 2026-11-28.**

### 2026-11-28: Beat ids, numbering and re-import

- **Ids:**
  - Beat ids are `b_` plus 6 hex digits: a 24-bit fold of a 32-bit FNV-1a hash of (act name, normalised text, occurrence).
  - Act ids are `a_` plus the same hash of (name, occurrence).
  - On the rare collision, the id is re-hashed with a deterministic salt.
- **Frozen numbering:** an inserted beat takes the previous beat's base number plus the next free letter (`37a`, `37b`). One inserted before beat 1 becomes `0a`. A beat split while frozen gets its first part's number plus a letter.
- **Re-import:**
  - A DP finds the best order-preserving pairing with token Jaccard ≥ 0.6. A second pass then pairs leftovers in any order, so moved beats keep their ids.
  - Matched beats keep their scene, prompt, image file, tile and extra columns.
  - Timings are kept only for unchanged beats.
- **Reason:** SPEC §8.3. The second pass is the simplest way to satisfy "reorder keeps ids" in §18.

### 2026-11-28: Beat sheet fields

- **Decision:** `Beat` gains `imageFile`, `tileId` and `extra` (unknown columns, in order). These carry the sheet's `image_file`, `tile_id` and extra columns through the CLI pipeline.
- **Prompts:** `Beat.prompt` holds only a user- or LLM-supplied override (the `prompt` column). Composed prompts go to `prompts.jsonl`. Otherwise a re-read sheet would freeze composed prompts as overrides, and style edits would stop applying.
- **Emphasis:** The sheet has no emphasis. `hindsight align --script script.md` recovers it, matching by beat id.

### 2026-11-28: Alignment details

- **Band:** The band is ±200 tokens, widened to `|n − m| + 50` when the token counts differ more than that, so the end corner is always reachable.
- **Match rate:** A script word counts as matched when at least half of its normalised tokens match. "1998" is 3 tokens, so one missing token still counts. The match rate is matched words over spoken words.
- **Unmatched words:** These get times by character position between the nearest matched neighbours (extrapolated at the ends). A beat's start and end are its first and last word's times.
- **Confidence:** `aligned` when both edge words matched, otherwise `interpolated`. Beats timed from SRT/VTT are always `interpolated`.
- **Calibration:** `wpmActual = words · 60 / Σ(end − start − pause · (sentences − 1))`, the inverse of the estimate formula over spoken spans.

### 2026-11-28: Subtitle chunking details

- **Sizes:** Cue sizes come from the active preset's `maxChars` and `maxLines` (`PRESETS`, per aspect). The settings `maxChars` and `maxLines` are fallbacks for styles that don't set them.
- **Number group:** Two adjacent tokens that both contain digits, or a number next to a month name ("3 November 1927").
- **Over-long units:** An emphasis span or number group longer than a whole cue stays whole on its own (over-long) cue, rather than being split.
- **Too short:** A cue shorter than `minCue` merges with a neighbour in the same beat when the result still fits. Otherwise it extends into the gap after it, then before it.
- **Too long:** A cue longer than `maxCue` splits at the allowed break nearest its time middle.
- **Labels:** Every cue of a beat carries the beat's label, so the chip stays up for the whole beat.
- **Emphasis ranges:** These are relative to `lines.join(' ')`.

### 2026-11-28: ASS mapping

- **Basics:** Styles map to one ASS style at PlayRes 1920×1080 (or 1080×1920). Font size is `sizePct` of PlayResY, and `WrapStyle: 2`, so line breaks are exactly Hindsight's `\N`.
- **Boxes:** Box styles use `BorderStyle 3` (opaque box), with the box colour and opacity in OutlineColour and BackColour and the padding as Outline. Others use `BorderStyle 1` with the stroke width scaled from 1080p, plus a shadow when the preset has one.
- **Inline overrides:**
  - Emphasis becomes an inline `\1c` colour (act colour resolved per cue), `\u1` or `\fscx/\fscy`.
  - Labels become an inline chip in `labelColour` and `labelFont`, placed above for Lower third.
  - Fades become `\fad`, and pop becomes a `\t` scale-in.
- **Karaoke:** `\k` (or `\kf` for wordFill), with centisecond durations that sum exactly to the cue. The ASS Secondary colour is the text colour at `futureOpacity`, so words brighten as they're spoken.
- **Not representable in ASS:** The act-coloured current word, the Lower third stripe, the Typewriter caret, slide-up (approximated by a fade) and rounded pill corners. These render exactly in the burn-in (M5).

### 2026-11-28: Image ordering details

- **ComfyUI:** The prompt is the text of the text-encode node(s) linked to a sampler's `positive` input. Only when there is no sampler is every text-encode node used. This keeps negative prompts out of the match.
- **Prompt matching:**
  - Before computing Jaccard, tokens shared by 80% or more of the beat prompts or of the image prompts (in corpora of 5 or more) are removed.
  - Without this, the shared style block makes near-identical beats ambiguous. Beat 12 ("Somebody started counting…") and beat 59 ("Somebody always starts counting…") would lead by less than 0.1.
  - With it, all 60 sample images match, with or without `--prompts`.
- **Auto mode:** Ambiguous prompt matches fall through to the next mode (still flagged), as SPEC §8.8 "fills the rest with the next mode" says. Filename duplicates for one beat resolve like prompt duplicates: the newest wins and the others go into history.
- **Sequential modes:** These skip beats that already have an image, start at the first free beat or `--start`, and send overflow to extras.
- **`mapping.csv`:** One row per beat in order (gaps blank), then one row per unassigned image with `order_mode = unassigned`.

### 2026-11-28: CLI never writes over its inputs (differs from the SPEC example)

- **Decision:** Every command refuses an output path that equals any input, and exits 2 with a message suggesting another name. SPEC §9's example `hindsight align beats.csv timings.json -o beats.csv` therefore fails; the documented form is `-o beats.timed.csv`. `--copy-to` refuses the source folder and refuses to overwrite existing files.
- **Reason:** CLAUDE.md: "Never modify user files in place. The CLI writes copies." **Confirmed by the owner on 2026-11-28.**
- **Extra flags:**
  - `align --aspect 16:9|9:16` (picks per-aspect preset values) and `align --script` (emphasis for ASS and VTT)
  - `images --prompts prompts.jsonl` (exact prompts for matching)
  - `--wpm` on `align` and `check`

### 2026-11-28: One pipeline module for CLI and Studio

- **Decision:** `core/src/pipeline.ts` (`runBeats`, `runPrompts`, `runAlign`, `runImages`, `runCheck`) works on file contents. The CLI only does file I/O around it. The end-to-end tests compare the CLI's files with both these functions and the lower-level core functions.
