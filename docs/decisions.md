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

## M2: Layout and acts

### 2026-11-28: Rasterising stays out of core

- **Decision:** `core` takes RGBA pixels (`RgbaImage`) and normalises them so the longest side is exactly 1024 px. It area-averages when shrinking and uses bilinear when enlarging, both alpha-weighted. Turning SVG, PNG or WebP into pixels is the Studio's job (canvas, M4). Tests decode the sample PNGs with a test-only decoder.
- **Reason:** SVG rasterisation needs a browser. Keeping `core` DOM-free (SPEC §0) means it accepts pixels.

### 2026-11-28: Mask details

- **Specks:** Specks are 4-connected inside components smaller than 0.1% of the image area (about 1,049 px at 1024²). Holes aren't filled.
- **Background mode:** Pixels with alpha below 128 are always outside, even in background mode. A user-chosen background colour forces background mode.

### 2026-11-28: Palette details (k = 1 allowed)

- **Speed:** k-means runs on unique sampled colours weighted by count. Logos have few distinct colours, so this is fast and gives identical results to running on raw pixels.
- **One colour:** When the inside is effectively one colour (rms ΔE < 5 from its mean), k = 1. SPEC §8.9 says "elbow (2–8)", but a single-colour mark such as the ring, the H or the star must not be split in two. **Confirmed by the owner on 2026-11-28.**
- **Elbow:** Otherwise the smallest k in 2–8 where SSE(k)/SSE(1) < 0.04, or where the next k improves SSE by less than 2% of SSE(1).
- **RNG order:** sample draws (only above 65,536 inside pixels), then k-means++ seeding for k = 1…9 in order.
- **Entries:** Each entry's hex is the mean RGB of its members. Entries are sorted by share and get the ids `c1`, `c2`, …

### 2026-11-28: Fit details

- **Coverage:** an integral image read bilinearly at the fractional tile corners. This is exact for axis-aligned rectangles.
- **IoU:** `Σ coverage·tileArea / (maskArea + N·tileArea − Σ coverage·tileArea)`. The gaps between tiles count against it, so a perfectly tiled solid shape tops out around 0.84 with the default gaps. Measured: ring 0.71–0.78 and "H" 0.73–0.79 at N ≥ 100; hairline ring 0.24–0.55.
- **Size search:**
  - Binary search for the largest tile width that still gives ≥ N candidates in some phase.
  - Then 13 widths across ±3%. At each, the phase with the best IoU among those with ≥ N candidates is trimmed to N.
  - The best IoU after trimming wins.
- **Trim:**
  - Pre-existing islands of 1–2 tiles are dropped first, while the count allows.
  - Removal then follows the spec order: lowest coverage first, ties broken by distance from the mask centroid (farthest first). A removal is skipped if it would leave a neighbouring island under 3 tiles. Neighbours are the same row ±1 pitch, plus adjacent rows within 1 pitch horizontally.
  - If nothing more can go without stranding a small island, removal falls back to plain order.
- **Tiles:**
  - `x`, `y` are tile **centres** (as in the mockup), in board units.
  - Ids run 0…N−1 in reading order (row, then x).
  - Colours are a majority vote of the palette index over 12×7 points, falling back to every pixel in the tile.
- **Minimum tile width:** 2 board units. Below that the fit fails with "This logo can't hold N tiles."
- **Colour warning:** A colour with 0 tiles is warned too ("gets no tiles and won't show"), alongside the spec's 1–2 tile case.
- **`revealTilePx`:** Measured at 1920 px wide, 16:9, with the final-frame formula from SPEC §10.4.

### 2026-11-28: Acts

- **Region angle:** measured around the board centre (the centre of the tile bounds), clockwise from 12 o'clock. Ties break by colour id.
- **Act ids:** Logo-colour act ids derive from the colour id, so they survive re-plans. The default names are "Region 1…n" until the user renames them.
- **Dealing beats:** Beats go to regions in script order, each region taking as many beats as it has tiles.
- **From script:** `cutIntoActs` cuts any tile order into script-sized segments with majority colours. M3 feeds it the planned path.

### 2026-11-28: Re-fit

- **Decision:** Tiles are matched old → new by centre distance within a quarter pitch (greedy, nearest first). Pins follow their matched tile; pins whose tile vanished are returned as dropped. Unmatched new tiles are the "moved" set for the director's view.

### 2026-11-28: Timing budgets in tests

- **Decision:** Budget tests (parse, alignment, chunking, layout) assert the best of 2–3 runs.
- **Reason:** Vitest runs test files in parallel. A single run of the 3,500-word parse measured 60 ms while the layout tests were saturating the CPU, against 13 ms cold and 6 ms warm when run alone. The best run measures the code, not the contention.

## M3: Path, timeline, camera

### 2026-11-28: One seed, one stream per stage

- **Decision:** Each stage that needs randomness starts its own mulberry32 stream from the project seed, and consumes it in a documented order: the palette (`logo/palette.ts`) and the path (`path/plan.ts`).
- **Reason:** A stage's output then depends only on its inputs and the seed. That's what memoising stages (SPEC §6) needs, and recomputing one stage never shifts another's random numbers.
- **Alternatives:** A single shared stream threaded through every stage, which would make the path depend on how many numbers the palette drew.

### 2026-11-28: Path details

- **Distance:** In pitch units, distance is the Euclidean distance divided by `pitchX` (as in the mockup).
- **2-opt:** "Up to 2000 iterations" means up to 2000 improving reversals. A precomputed distance matrix keeps N = 300 well under the 200 ms budget.
- **Hop jitter:**
  - Jitter windows start after the start tile, which stays fixed.
  - The follow-up sweep only accepts reversals that **reduce** the number of long moves. A sweep that also accepted plain distance improvements would mostly undo the jitter, and `hopWindow` ("higher hop means more glides") would stop mattering.
  - `hopWindow` = 1 turns jitter off.
- **Pins:**
  - Rejected with a message when the beat or tile no longer exists, when a beat or tile is pinned twice (the first pin wins), or, in logo-colour mode, when the tile sits in another act's colour region.
  - The local 2-opt after pinning only reverses segments within ±8 positions of a pin. It never spans a pinned position or an act boundary.
- **Script-act mode:** One global path starts at the tile nearest the board's top-left, then is cut into the script's act sizes. Each act takes its segment's majority tile colour unless the user picked one.
  - On a shape two tiles thick (the ring), the path runs down one side of the band and back up the other, so neighbouring acts can interleave spatially while staying contiguous in time. Logo-colour mode doesn't have this.

### 2026-11-28: Timeline details and the continuity guard (differs from the SPEC durations)

- **Arrivals:** Arrivals are clamped to be non-decreasing. The first hold starts at t = 0 even when beat 0 starts later.
- **Minimum hold:** As in the spec: `D = min(kind duration, 0.4 · interval)`. If the hold would be shorter than `minHold`, the move shortens first, to a floor of 0.25 s.
- **Continuity guard:**
  - A move is never shorter than the time that keeps every 60 fps frame within 0.2·pitchX of centre travel and a 5% width change (SPEC §10.5).
  - The bound uses the easing's maximum slope (cubic 3, quad 2, sine π/2), plus a 2% margin.
  - When it applies, the move takes longer than its nominal duration and the hold before it shortens. When even the whole interval is too short, the beat is flagged (`fastMove`); a hold squeezed under `minHold` is flagged `shortHold`.
  - Without the guard, a long glide (d ≈ 10) or a swoop between distant regions breaks §10.5. With it, every continuity test passes, including the demo's real aligned timings. **Confirmed by the owner on 2026-11-28.**
  - The pull-back also stretches past 8 s only if continuity needs it, which only happens on very large boards.
- **Anchored pull-back:** It starts at the anchor beat's start. Later beats play over the reveal, so their tiles aren't visited; they're flagged `notVisited`, and subtitles stay up.
- **On-screen beat:** During a move, the beat on screen switches at u = 0.5 (mockup). Subtitles fade over 0.3 s from the pull-back start (the spec gives no length).
- **Peek:** The optional mid-video peek (`reveal.peek`, off by default) arrived in M4; see the M4 section.

### 2026-11-28: Golden camera trajectory

- **Decision:** `packages/core/test/__golden__/ring-101-seed11.camera.json` samples the camera at 5 fps, rounded to 0.01 board units. Setup: ring sample, N = 101, seed 11, script acts 25/25/25/26 like the mockup's four acts, fixed 4.5 s beats, 16:9.
- **Picture:** `ring-101-seed11.camera.svg` draws the tiles by act, the planned path, the camera centre and every 10th held frame, for people to compare with the mockup.
- **Updating:** Both are file snapshots. Update them deliberately with `pnpm vitest run -u`. Prettier ignores `__golden__/`.

## M4: Studio parity with the mockup

### 2026-11-28: OFL fonts are the one shipped licence exception

- **Decision:** All seven fonts of SPEC §12.4 (DM Sans, Inter, Montserrat, Bebas Neue, Archivo Black, Lora and IBM Plex Mono) ship through the `@fontsource/*` packages (OFL-1.1). The licence check allows OFL-1.1 for `@fontsource/*` packages only. The Studio build emits the font licences as `fonts/LICENSES.txt`, linked from the footer. DM Sans and IBM Plex Mono came in M4, the other five in M5.
- **Reason:** SPEC §12.4 and §20 require bundled, self-hosted OFL fonts, but the dependency rule allows only MIT, Apache, BSD and ISC. **Approved by the owner on 2026-11-28.**
- **Alternatives:** Committing the font files by hand (same licence, no updates); system fonts (the look and the reveal golden would depend on the machine).

### 2026-11-28: renderFrame and Derived

- **Decision:** `renderFrame(ctx, project, derived, assets, t, target)` takes `project = { settings, palette, pins }` and `derived = { layout, path, beats, acts, timeline, cues }`, with beats in path order and the acts in effect (colour regions or script acts). It returns the camera state, the number of tiles drawn and the cue on screen. `target.pixelRatio` (optional) keeps screen-space thresholds in CSS pixels.
- **Studio pipeline:** `apps/studio/src/derive.ts` chains the core stages (beats → logo analysis → layout → path → timeline → cues). Each stage is memoised on its inputs by identity, and settings changes replace only the changed group, so moving a camera slider re-runs only the timeline. The file has no DOM code, so the export worker (M6) can reuse it.
- **Reason:** One function for preview and export (SPEC §11). Everything the renderer reads is a pure function of the project.
- **Settings:** The `look` and `export` groups (SPEC §13) exist from M4. The preview aspect is `export.aspect`, so the preview and the export never disagree.

### 2026-11-28: Look details

- **Scale:** Placeholder drawing is designed at the mockup's 160 bu tile and scaled to the layout's tile width. So are `look.radius` (5 bu on a 160 bu tile) and the dot grid (one dot every quarter tile width). Layout tiles are about 50–70 bu wide (1 bu = 1 mask pixel), so a literal 5 bu radius would make tiles look round.
- **Placeholder:** The act colour at 35% over the board (SPEC §11), the beat number and label (top left and right), the mockup's image glyph and the first 60 characters of the text, cut at a word, in up to two lines. The number shows once a tile is at least 52 CSS px wide on screen (the mockup's threshold). The glyph and text show from 130 px, where the text is about 7 px tall. Placeholder text fades with the reveal.
- **Wash:** Placeholder tiles blend the act tint and the wash colour into one fill. Image tiles get the wash as an overlay. `washSource` picks the logo colour (the tile's palette colour) or the act colour.
- **Border:** `look.borderOpacity` (0.15) in ink, fading with the reveal, about 1 CSS pixel wide. The mockup's darker 0.6 outline is a wireframe style; the spec's value wins.
- **Wordmark:** Bottom centre, 8.5% of the frame width, letter-spacing −0.02 em, bottom edge 3% of the width above the frame bottom (the mockup's CSS), shrunk to fit 90% of the width.
- **Dot grid:** One repeating-pattern fill rather than one rectangle per dot. With 300 tiles at 1080p, per-dot drawing cost up to 8 ms a frame mid pull-back.

### 2026-11-28: Subtitles in M4

- **Decision:** M4 draws the subtitle layer with the line-based look of the presets (box, label chip on a beat's first cue, emphasis colour, stroke, shadow, fade/pop/slide-up). Word-mode presets (Pop words, the 9:16 default) render as Clean pill until M5. Karaoke, typewriter, word-by-word, the safe-area guide and the style editor arrive with step 7 in M5.
- **Reason:** The mockup's caption pill is part of the look M4 must match (SPEC §21). The full preset set is M5's acceptance.

### 2026-11-28: Mid-video peek

- **Decision:** With `reveal.peek` on, a 3 s peek sits inside one hold near `peekAt × pull-back start`. Only holds whose middle lies within 15% of the video from that point qualify, so the peek stays mid-video. Among those, the nearest hold of at least 3 s is used. Otherwise the longest one is used with a shorter peek (flagged `peekShort`), or the peek is skipped below 1.5 s (`peekSkipped`).
- **Motion:** The width moves towards the final frame in log space with a sin²(πu) profile (smooth at both ends). The centre follows the widening, so the held tile stays in view. The wash rises to 50% of `washStrength` at the middle.
- **How far it pulls back:** As far as continuity (§10.5) allows. A bisection finds the largest amount whose every 60 fps frame stays within the limits. On the ring with N = 101 it nearly reaches the full reveal; on the H with N = 290 it shows most of the board.
- **Visibility:** The visibility mode still applies during the peek, so "appear on arrival" shows how far the board has filled in.
- **Reason:** SPEC §11 says only "a 3-second mini pull-back at reveal.peekAt, with the wash at 50%". A full 3 s pull-back to the final frame would break §10.5 on larger boards.

### 2026-11-28: Studio structure

- **Viewer and stage:** The viewer and the director's view show from step 3 onward (SPEC §5), under the step panel. The act and move chips are HTML over the canvas, as in the mockup, and not part of the video.
- **Script step stand-in:** Until the full Script step (M5), step 1 picks the demo script or N placeholder beats in K acts (split evenly, remainder last; 101 in 4 gives 25/25/25/26).
- **Ring sample:** "Load the ring sample" uses the ring logo, 101 placeholder beats in 4 script acts with the mockup's act colours, fixed 4.5 s beats, seed 11 and the wordmark "Hindsight". This is the golden trajectory's setup.
- **Samples load from their PNGs:** Chromium decodes them with `colorSpaceConversion: 'none'`, so the Studio gets the same pixels as core's tests. The e2e test checks that the Studio's path order, pitch and camera trajectory equal the M3 golden JSON.
- **Timing without a voiceover:** Estimate (default for scripts) or a fixed hold (default for placeholders), chosen in step 8. This is a Studio choice until the voiceover step (M5).
- **Keyboard:** ← and → go to the previous or next beat's arrival. Pressing ← more than 0.5 s into a beat first goes back to its start. Shift moves by act the same way. End goes to the reveal, which is the end of the pull-back plus 0.8 s, when the wordmark is fully in. Keys are ignored while typing in a field.
- **Director's view:** A click seeks to the tile's beat and pauses. Dragging a tile onto another swaps them and pins both beats to their new tiles, replacing earlier pins on those beats or tiles. The path is then re-planned with the same seed. Pins show as locks; moves longer than `path.maxMove` are drawn red with a flag.
- **URL parameters:** `?sample=&beats=N|demo&acts=&seed=&t=seconds|reveal&mode=&aspect=&speed=&step=` set up a sample, for testing and comparison with the mockup. `&debug=1` adds `window.__hindsight` (camera, info, director positions) for the e2e tests. Nothing is sent anywhere.
- **Logo URLs:** `fetch` with `mode: 'cors'`, no credentials and no referrer. Any failure shows the spec's message.

### 2026-11-28: Reveal golden screenshot

- **Decision:** `apps/studio/e2e/__screenshots__/studio.spec.ts/ring-101-reveal.png` is the viewer canvas's own pixels (via `toDataURL`, so the HTML chips aren't in it). Setup: the ring sample at the reveal, 1280×800 viewport, device pixel ratio 1. There's one golden for every platform, compared with `maxDiffPixelRatio` 0.01.
- **Reason:** Playwright stores goldens per platform by default. CI runs Linux and local runs are on Windows, and a Linux golden can't be produced here. Canvas geometry is drawn the same way everywhere; only text antialiasing in the wordmark differs, well under 1% of the pixels. If CI shows otherwise, the fallback is a Linux golden generated in CI.
- **Updating:** `pnpm --filter @hindsight/studio exec playwright test --update-snapshots`.

### 2026-11-28: Preview speed

- **Measured:** With the H sample at N = 300 on a 1920×1080 canvas, renderFrame takes 1.8 ms median during holds and moves, 3.5 ms median and 8.2 ms at the 95th percentile during the pull-back, and 3.8 ms at the reveal. That leaves room for 60 fps (SPEC §16). Images (M5) will add decode and mip costs.
- **What made it fit:** The dot pattern, placeholder text only when readable, wrapped lines cached per beat, and one blended fill per placeholder tile.

## M5: Script, prompts, images, voiceover and subtitles in the Studio

### 2026-11-28: Project state replaces the M4 beat source

- **Decision:** Beats and acts are now project state (script order), edited by step 1 (import, split, merge, re-import, numbering) and step 2 (scene and prompt override). Images, the timing file, the voiceover and custom styles are project state too. `derive.ts` adds memoised stages for alignment, timed beats, cues and prompts.
- **Times:** One stage gives every beat its time: aligned times when a timing file is loaded, otherwise estimates or fixed holds. Path planning reads the untimed beats, so loading a timing file never re-plans the path.
- **Subtitle cues:** Computed from the timed beats in script order, so subtitles export without a logo.

### 2026-11-28: Script step details

- **Re-import:** The first real script replaces placeholder beats directly. Any later script is diffed and waits for Apply (a list of changed, added and removed beats). Images of removed beats go to the Unassigned tray, and their pins are dropped.
- **Beat sheet import:** With a script loaded, `beats.csv` reads `scene`, `prompt` and `image_file` into the beats, matching by id, else by number. Without one, the sheet becomes the beats.
- **Duration warnings:** Shown inline. A beat that holds too long gets **Split**, one that flashes by gets **Merge with next**.
- **Numbering:** Numbering switches to frozen the first time images arrive (SPEC §8.3), with a notice. "Renumber all" asks for confirmation in the page.
- **Exports:** The `beats.csv` export fills `start` and `end` only when a timing file exists (SPEC §8.4), plus `image_file` and `tile_id`.

### 2026-11-28: Images step details

- **Worker:** Files are read off the main thread by a pool of up to four workers. Each worker computes the SHA-1 (Web Crypto), reads the size and PNG text chunks (core) and decodes 512 px and 128 px mips as ImageBitmaps. Smaller images keep their own size as the only level. The full-size decode waits for export (M6).
- **Speed:** 30 PNGs at 1920×1080 (57 MB) were read in 0.27 s, about 109 images/s against the 10/s budget.
- **Batches:** A batch is ordered with `orderImages` against the composed prompts. Beats that already have an image are skipped by the sequential modes (`occupied`). An image that lands on an occupied beat replaces its image, which goes into the new one's history.
- **Review:** Each beat shows its ordering mode and confidence as a badge, plus flags: time ties, duplicates (same SHA-1), unclear prompt matches and "will be cropped" (outside 16:9 ±3%). The summary also counts gaps and the tray, and says when the image count doesn't match the beat count.
- **Edits:** Drag an image onto a beat to assign it; dragging from another beat swaps the two. Drop a file on a beat, or use its replace button, to replace its image, with the old one kept in history and restorable. There are also shift right and shift left from a beat, send to tray, and a "Place on beat" menu on tray images for keyboard users. Manual edits mark the image `manual · high`.
- **Exports:** `mapping.csv` and the renamed set (`beat_037.png` …) as a zip, built with fflate (MIT, already used by core). The originals are never touched.

### 2026-11-28: The voiceover drives the clock

- **Decision:** With a voiceover loaded, each animation frame reads `audio.currentTime` once, stores it and draws both canvases with it in the same frame. When not playing, store changes redraw as before. After the audio ends (the reveal), the wall clock carries on from there.
- **Test:** The e2e test plays 5 minutes of audio at 16×. All 1,184 frames took their time from the audio, the audio clock moved by 0 while a frame was being drawn, and the drawn time never led the audio.
- **Speed:** The speed buttons set `playbackRate`.

### 2026-11-28: Subtitle rendering (all presets)

- **Words:** The renderer lays out each cue word by word (with `cue.words` for timing), which gives karaoke (the current word in the highlight colour, words to come at `futureOpacity`), sweep (`wordFill`), typewriter (characters typed in sync, with a blinking caret block) and word-by-word.
- **Typewriter box:** The box keeps the full cue's size while characters appear, so it doesn't grow as text is typed. The reference lets its box grow; a steady box reads better on video.
- **Layout:** The label chip shows on a beat's first cue only, inline or above (Lower third), as in the reference. The act stripe takes 0.28 em plus 0.35 em of extra left padding.
- **Stroke:** Stroke width is in px at 1080p, drawn as a centred stroke under the fill (outer edge = width), matching the reference's 16-direction text-shadow outline.
- **Shadows:** Several shadows are allowed; `em` lengths scale with the font size, `px` with the frame height.
- **Safe area:** Text is kept inside the style's safe area: a 5% margin for `youtube16x9`; away from the bottom 20% and the right 15% for `shorts9x16`.
- **Guide:** The Studio draws the safe-area guide as an overlay on the viewer, never into the video. Hatched for Shorts and dashed title-safe for 16:9, as in the reference.

### 2026-11-28: Custom styles save in this browser

- **Decision:** Changing any setting of a preset makes "Custom (based on X)", which becomes the active style for that aspect. Custom styles can be named, deleted, exported as JSON and imported (validated by a Zod schema in core). They are saved to `localStorage`, so they survive a reload.
- **Reason:** M5 must show that "a custom style saves and reloads", while project autosave is M7. `localStorage` gives a small per-browser style library; JSON export carries a style to another browser. In M7 the styles also go into the project file.
- **Import:** Missing required keys take Clean pill's values, and optional keys stay unset. An id that clashes with a preset or an existing style gets a new one.
- **User fonts:** TTF, OTF and WOFF2 files register through the FontFace API under their file name. Storing them in the project comes in M7.
- **Fonts before drawing:** When the active style changes, its font faces load before the canvases redraw.

### 2026-11-28: Subtitle golden frames

- **Decision:** There are 14 goldens: 7 presets × 2 aspects (`apps/studio/e2e/__screenshots__/m5.spec.ts/`). Each comes from `renderFrame` on an OffscreenCanvas at 960×540 or 540×960. The scene is the demo with the quadrants logo and word timings, at 2.2 s into beat 1, which has the 1871 label. They use the same one-golden-for-every-platform tolerance as the M4 reveal.

### 2026-11-28: Smaller choices

- **Prompts step:** It has a button for the sample style block, plus a per-beat scene and override editor next to the live preview. Composed prompts update as you type.
- **Voiceover step:** Clicking an unmatched passage jumps to its beat. Timing-file fixes (SRT clean-up) show in a dismissible notice.
- **Bundle:** About 580 kB (180 kB gzipped) in one chunk, plus the image worker. The warning limit is raised rather than splitting a single offline page.

## M6: Export

### 2026-11-28: Mediabunny muxes the video (MPL-2.0, approved)

- **Decision:** Mediabunny 1.66 (MPL-2.0) muxes the export: H.264 in MP4, or VP9 in WebM. The licence check allows MPL-2.0 for `mediabunny` only, as a shipped exception. The Studio build ships its licence and a source link as `licenses/mediabunny.txt`. It is used unmodified. **Approved by the owner on 2026-11-28.**
- **Reason:** SPEC §6 asks for a small MIT-licensed MP4 muxer whose licence and maintenance are confirmed at build time. The MIT options (mp4-muxer, webm-muxer) are deprecated in favour of Mediabunny, which is maintained.
- **Alternatives:** Writing our own MP4 and WebM muxers (about 400 lines), or the deprecated MIT packages.

### 2026-11-28: The export pipeline

- **Worker:** The export runs in a Web Worker with an OffscreenCanvas (SPEC §14). It gets the derived data (structured clone), copies of the preview mips (transferred ImageBitmaps), the original image files and the font files.
- **Frames:** For each frame: `renderFrame` at `quality: 'final'`, then `CanvasSource.add`, which waits on encoder and writer backpressure. There's a key frame every 2 s, and the bitrate is passed as `new Quality(bits per second)`.
- **Frame times:** Frame i shows t = start + i/fps, and the frame count is round(seconds × fps).
- **Full-size images:** Decoded only for tiles shown larger than their biggest mip would cover, at most 24 at a time, least recently used first (SPEC §14: about 24). `visibleTiles` (render) uses the same culling as `renderFrame`.
- **Fonts in the worker:** A worker's canvas can't see the page's `@font-face` rules, so the worker loads the same bundled woff2 files (Latin, weights 400–900) and any user fonts the active style uses.
- **Codec:** H.264 when `canEncodeVideo('avc')` passes at the chosen size and bitrate; otherwise VP9 in WebM; otherwise a message to use Chrome or Edge. The Export step shows which one will be used. Playwright's Chromium on Windows encodes H.264 up to 4K. CI on Linux may only have VP9, and the e2e tests accept either.
- **Disk or memory:** With `showSaveFilePicker`, the default is to stream into the chosen file as it renders (MP4 with the index at the end). Otherwise the file is built in memory (MP4 fast start) and downloaded. A warning shows above 1.5 GB in memory: "Export a range instead".
- **Cancel:** It cancels the output, aborts the writable, removes the partial file where the browser allows it (Chromium), closes every bitmap and terminates the worker. If the worker doesn't answer within 5 s, it's terminated anyway.
- **Aspect:** The export uses the preview's aspect (`export.aspect`), so what you preview is what you export.
- **Range:** The range is chosen in seconds, starting from the playhead (5 s long by default) and clamped to the video. Sizes: 720p is 1280×720 in 16:9 and 720×1280 in 9:16; likewise up to 2160p.

### 2026-11-28: Checking exported frames

- **Decision:** The e2e test reads the exported file back with Mediabunny (`Input` with `CanvasSink`) and compares frames with `renderFrame` at the same t and size, with subtitles on, by PSNR.
- **Frame lookup:** Each frame is read at the middle of its interval, (k + 0.5)/fps. Asking for exactly k/fps sometimes returned the previous frame, because container timestamps are rounded.
- **Measured:** 16 frames of a 5 s 720p export scored 40–43 dB. As a control, the same frames compared one second off scored 13–23 dB. The test requires more than 36 dB, and the control at least 5 dB less.
- **Disk path:** It is tested by swapping `showSaveFilePicker` for a file in the origin-private file system. That checks the streamed file and that cancel removes it.

### 2026-11-28: Export speed

- **Measured:** In the Studio (Chromium, Windows, hardware encoder), with the demo script and placeholder tiles: 720p30 at about 7× real time, and 1080p30 at 8.3× real time (10 s in 1.2 s). The budget is 1× (SPEC §16).

### 2026-11-28: Slot map PNG

- **Decision:** The director's view at 4096 px on the long side, at the pull-back start, so every tile counts as visited and the whole path is drawn. Every tile shows its beat number, and there's no camera frame. In this mode, act badges sit in the tile's top-left corner so they don't cover the number.

### 2026-11-28: Export step

- **Layout:** Video settings (aspect, resolution, frame rate, bitrate), the range and subtitle burn-in, and output (frames, length, codec, estimated size, disk or memory, progress with time left, Cancel).
- **Secondary exports:** The beat sheet, slot map, SRT, VTT, ASS, `prompts.jsonl`, `mapping.csv` and the renamed images. The project file comes with saving in M7.
- **Audio sync test:** Its sampling bound was loosened to 0.1 s of real time. That bound includes the test's own reading latency, which reached 55 ms while export tests ran in parallel. The one-frame check is the in-app one: every frame's time came from the audio clock, and the clock moved by 0 during a draw.

## M7: Persistence, polish, release

### 2026-11-28: The project file and the autosave share one format

- **Decision:** `project.json` (`format: "hindsight"`, `version: 1`) holds the project. Binary files sit beside it: the script and timing file as imported, the logo, images by id (including history), the voiceover and fonts.
  - In a `.hindsight` zip, they are entries in the zip.
  - In the autosave, `project.json` goes in IndexedDB, and the files go in the Origin Private File System (IndexedDB where OPFS can't write).
  - The Studio uses one snapshot and one restore for Save, Open and reload, so they can't drift apart.
- **Derived data is not stored:** palette, layout, path, timeline and cues are recomputed from the project and its seed. That is deterministic, so a restored project renders identical frames. The e2e tests compare pixels.
- **Migrations:** `MIGRATIONS[n]` turns version n into n + 1, and is applied step by step on open (core `project-file.ts`). Newer versions are refused ("Update the Studio"), as are files without a valid version and damaged files, each with the part that's wrong. Settings go through `parseSettings`, so keys added later get defaults.
- **Autosave:** 1 s after the last change, ignoring playback time and other transient state. Binary files are written once per content (images by id, the logo and audio by object URL, texts by a hash), and files no longer referenced are removed.
- **Sample URLs:** `?sample=…` neither restores nor writes the autosave, so tests and demos never overwrite a user's project.
- **Custom styles:** a restored project's custom styles join the browser's style library. New project keeps the library.
- **Alternatives:** Storing the derived layout and path (bigger files that can disagree with the code), or one IndexedDB store for everything (SPEC §15 prefers OPFS for files).

### 2026-11-28: Confirmations and errors

- **Confirmations:** New project and Open (when a project is loaded) ask in a native `<dialog>`. Re-import and Renumber all already ask in the page (M5).
- **Errors:** Each step panel and the preview have an error boundary. It shows the message and offers Save a copy, Try again and Reload, since the project is autosaved anyway.
- **Messages:** Restore problems (a missing file, an unreadable image) and Save and Open results show in a dismissible banner under the header.

### 2026-11-28: Camera presets and tooltips

- **Presets:** Calm, Default and Lively bundle the move timings, lifts, push-in, easing and `timing.maxMoveShare`. Default is the spec's defaults. The tile fill is the user's framing, so it is kept when a preset is applied and ignored when matching one. Anything else shows as Custom.
- **Tooltips:** `SETTING_HELP` in core holds the "What it does" text from SPEC §13. Fields take a `setting` key and show the text as a tooltip (`title`).

### 2026-11-28: Accessibility gate (Lighthouse, approved)

- **Decision:** `pnpm a11y` serves the built Studio and runs Lighthouse's accessibility category through Playwright's Chromium on ten pages: the empty Studio and every step with the demo loaded. It fails below 90, and runs in CI after e2e.
- **Result:** 100 on every page.
- **Licences:** Lighthouse is a dev dependency. Its axe-core (MPL-2.0), five BlueOak-1.0.0 file utilities and a Sentry SDK (FSL-1.1-Apache-2.0, for Lighthouse's opt-in error reporting, which stays off) are build-time exceptions. **Approved by the owner on 2026-11-28.**
- **Contrast:** The image badges were darkened to at least 6.4:1 for white text. The old green was 3.2:1, below AA for small text, on a page the audit doesn't load with images.

### 2026-11-28: Release

- **Version:** Every package is at 1.0.0, and the Studio shows `v1.0.0`.
- **npm:** `hindsight-cli` is not published for v1.0.0 (owner's decision). The README says to build it from the repo.
- **Notices:** `THIRD_PARTY_NOTICES.md` is generated at build time from `pnpm licenses list --prod` (`scripts/notices.mjs`), with each licence's text. It's in the Studio's `dist` and next to the CLI bundle. Font and Mediabunny licence files also ship separately.
- **Reveal GIF:** `docs/reveal.gif` is rendered from the built Studio with `pnpm --filter @hindsight/studio gif`. It shows the ring sample through the pull-back and reveal at 480×270, 12 fps, with one palette. It uses gifenc (MIT, dev-only).
- **Code of Conduct:** It summarises the Contributor Covenant 2.1, links to the full text, and gives the CC BY 4.0 attribution. Reports go through GitHub private reporting or a private message to the maintainer; there's no email address in the repo.
- **Good first issues:** The SPEC §19 items are listed in CONTRIBUTING.md. No GitHub issues or labels were created.

## After v1.0.0

### 2026-11-28: Vercel instead of GitHub Pages

- **Decision:** The GitHub Pages workflow and site are removed, at the owner's request. `vercel.json` builds the Studio with pnpm and serves `apps/studio/dist`, with immutable caching for hashed assets. The Vite base path defaults to `/`; `HINDSIGHT_BASE` remains for hosting under a sub-path.
- **Reason:** The owner deploys on Vercel. GitHub Pages also needed Actions, which the account's billing lock blocks.

### 2026-11-28: User guide and in-app help

- **Decision:** `docs/guide.md` explains the Studio step by step: every control, saving, shortcuts and troubleshooting. Each step panel opens with a collapsible "How to use this step" (`apps/studio/src/help.ts`) that links to the matching section of the guide, and the header has a Guide link.
- **Alternatives:** Rendering the guide inside the Studio would need a Markdown renderer dependency for little gain.

### 2026-11-28: MCP server drives the real Studio

- **Decision:** `packages/mcp` (`hindsight-mcp`) is a stdio MCP server. It serves the built Studio on 127.0.0.1 and drives it in a headless Chrome or Edge (playwright-core, Apache-2.0) through an automation API that `?automation=1` switches on (`apps/studio/src/automation.ts`).
  - Files go to the page through a hidden file input (Playwright `setInputFiles`), so images and audio never pass through JSON.
  - Videos and projects come back through the browser's download event.
- **Reason:** Previews and videos then come from exactly the renderer, fonts and WebCodecs encoder the Studio uses. Rendering in Node would need a native canvas and an encoder (ffmpeg or similar), and would drift from the web app. The CLI stays text-only.
- **Tools:** 22 tools covering the whole pipeline: project, script and beats, style block, logo, images, timing and voiceover, camera, settings, subtitle styles, fonts, preview frames (returned as images Claude can see), slot map, text exports, video rendering (with MCP progress notifications) and save and open. There is also a `make_video` prompt, and the guides as resources.
- **Safety:** Relative paths resolve against `HINDSIGHT_WORKDIR` (by default the server's working folder). Inputs must exist. Outputs refuse existing files unless `overwrite: true`, and refuse any file the session has read, which keeps "never modify user files in place".
- **Browser:** It tries `HINDSIGHT_BROWSER`, then installed Chrome, then Edge, then Playwright's Chromium, and gives a clear message if none starts. Automation mode never reads or writes the browser autosave.
- **Servers rule:** CLAUDE.md said "no servers". That still holds for network services. The MCP server is a local process the user's own Claude client starts, and its only listener is the Studio's own page on 127.0.0.1. It's the owner's explicit request.
- **Dependencies:** `@modelcontextprotocol/sdk` (MIT) and `playwright-core` (Apache-2.0); all 360 packages pass the licence check. The MCP bundle ships `THIRD_PARTY_NOTICES.md`.
- **Tests:** `packages/mcp/test/mcp.e2e.ts` starts the built server through the MCP SDK's stdio client and makes a video from the samples. The steps are: script, style block, logo, 60 images placed by embedded prompt, timing (100% match), voiceover, Lively camera, Karaoke, wordmark, a rejected invalid setting, the reveal preview, all text exports, a 3 s 720p render (90 frames, with progress), save, new and open. It also checks the overwrite and input protections. CI runs it after the a11y gate.

### 2026-11-28: A real logo

- **Decision:** The header mark was a strip of red, yellow, green and blue, with a plain dark rectangle as the favicon. Both are replaced by one mark: an "H" built from six brick-laid tiles, with a seventh, amber tile lit in the middle, the camera's current scene, on an ink rounded square (`apps/studio/public/logo.svg`, inline in the header).
- **Reason:** The stripe didn't read as a logo at 22 px, and its four colours echoed a well-known brand. The new mark says what Hindsight does (tiles that form a shape) and stays legible from 256 px down to a 16 px favicon, on light and dark backgrounds.

### 2026-11-28: Help section in the Studio

- **Decision:** **Help** (in the sidebar and the header) opens the repository's guides (`docs/guide.md`, `mcp.md`, `pipeline.md`, `formats.md`) inside the Studio. They're bundled with `?raw` and rendered by a small in-house Markdown renderer (`apps/studio/src/help/markdown.tsx`) that outputs React elements, never raw HTML. The page has a table of contents and a search across all four guides.
- **Routes:** Hashes (`#help/guide/step-5-images`), so sections can be linked and Back and Forward work. Links between guides stay in the app; other repository links open on GitHub. Each step's "How to use this step" links to its section. Keyboard shortcuts pause while Help is open.
- **Reason:** One source of truth: the guides on GitHub and in the app are the same files, so they can't drift. A Markdown library would be a dependency for a few hundred lines of known content.
- **Accessibility:** Lighthouse covers `#help/guide` and `#help/mcp` too, and both score 100. Links in the guides use #1d5fc4 (6:1 on white); the act blue was 4:1.

### 2026-11-28: A vercel.json in apps/studio as well

- **Decision:** Added `apps/studio/vercel.json` next to the root one. Its commands run from `apps/studio`: `pnpm install --frozen-lockfile`, `pnpm run build`, output `dist`.
- **Reason:** The Vercel project ("studio") has its Root Directory set to `apps/studio`, and Vercel reads `vercel.json` only from the Root Directory. The root file was ignored and builds failed with "No Output Directory named dist found". With a file in each place, the deploy works whichever Root Directory a project uses.
- **Alternatives:** Ask for the Root Directory to be changed to the repository root (a dashboard setting outside the repo, easy to undo by accident), or keep only the `apps/studio` file (breaks imports that use the root).

### 2026-11-28: Sound in the export, mixed in the worker

- **Decision:** The export now carries the voiceover and an optional music bed. The worker decodes both with Mediabunny (WebCodecs), resamples them to 48 kHz stereo with a streaming cubic resampler (`core/audio/mix.ts`), applies the levels, ducking and fades, and encodes AAC (Opus where AAC isn't available), 192 kbps, in 0.5 s blocks kept just ahead of the frames.
- **Reason:** Muxing in an editor was the last manual step between Hindsight and a finished video. Decoding in blocks keeps memory flat for long videos; a whole-file `decodeAudioData` of a 15-minute voiceover would use hundreds of MB. Ducking uses the timing file's words (merged into phrases), so the preview and the export make the same mix without analysing the audio.
- **Alternatives:** OfflineAudioContext on the main thread (simple, but holds the whole mix in memory); ffmpeg after export (an external tool, and outside the browser).

### 2026-11-28: Ten built-in image styles, shaped for Krea 2 Turbo

- **Decision:** `core/image-styles.ts` holds 10 styles. Each is a prose block whose first sentence is the medium; the image-style template is `{medium} {scene}` then `{look}` and a fixed framing sentence. `settings.prompts.imageStyle` picks one or `custom` (the project's block). Scenes stay style-neutral, so switching styles never touches them. prompts.jsonl gains a per-beat `seed` (FNV-1a of the beat id mixed with `seedSalt`), `width`/`height` (2048×1152) and `style`.
- **Reason:** Krea 2 guides agree on natural sentences, the medium first, a style shorter than the subject, and no negative prompts at CFG 1. Seeds from beat ids make re-runs reproducible and survive re-ordering.
- **Alternatives:** Keyword-list styles (weaker on prose-trained models); random seeds in the batch script (not reproducible); styles as editable data files (more moving parts for the same result).

### 2026-11-28: The Uniform reveal cuts the tiles to the logo at render time

- **Decision:** `reveal.shape: 'uniform'` does two things. The layout uses straight rows (brick offset 0). At the reveal, the renderer draws the tiles on their own layer, masks them with the logo (fading the mask in with the pull-back), tints them with the logo's palette colours per pixel, and draws the logo itself underneath to fill the gaps. `free` (the default) is unchanged, and so is its golden frame.
- **Reason:** With an exact tile count N, no arrangement of identical 16:9 tiles can trace an arbitrary logo, so a layout-only fix still leaves ragged edges and missing corners (the Microsoft-style four squares showed it). Cutting and tinting at render time gives the exact mark for any N and any logo, while the tiles still read as a mosaic.
- **Alternatives:** Only a stricter layout (better rows, still not the real outline); cross-fading to the logo image at the end (loses the "made of the scenes" effect).

### 2026-11-28: Channel profiles, recipes and a visible Studio for the MCP

- **Decision:** A channel profile is a JSON of setting groups plus an optional style block and custom subtitle styles, minus per-video settings (wordmark text, range, anchor beat, colour count). A recipe JSON names a video's inputs and outputs, and `runRecipe` builds it through the same Studio session the MCP tools use: `build_video`, `hindsight-mcp render` and `hindsight render` (which hands off to the MCP bundle). `show_studio` relaunches the browser headed (or headless), carrying the project over through a saved `.hindsight` file.
- **Reason:** "Make the next episode" should be repeatable: the profile fixes the look, the recipe fixes the steps, and the user can still watch and adjust in a real Studio window. Reusing the MCP session keeps one renderer for everything.
- **Alternatives:** A Node-only renderer (a second code path to keep identical); a chat panel inside the Studio or a hosted MCP server for claude.ai (both break the no-AI and no-server rules).

### 2026-11-28: Sample images for the image styles

- **Decision:** Each built-in style has a sample image (`apps/studio/public/styles/<id>.webp`, 640×360, about 35 KB each), shown as picker cards in the Prompts step, in the writing guide and by `list_image_styles` with `previews: true`. All ten show one style-neutral scene (`STYLE_SAMPLE_SCENE` in `core/image-style-sample.ts`) with one seed (20261128), composed by Hindsight's own prompt builder and generated locally with Krea 2 Turbo in ComfyUI at 2048×1152 (8 steps, CFG 1, euler, simple). The paper cut-out style's medium sentence was strengthened after its first sample read as a photographed set.
- **Reason:** Style names alone don't show the difference between, say, ligne claire and risograph. The same scene and seed isolate the style. The generation script stays out of the repo (no AI generation in the codebase); the prompts can be rebuilt from `styleSamplePrompts()`.
- **Alternatives:** Text descriptions only; a different scene per style (less comparable); full-size PNGs (about 3 MB each).

### 2026-11-28: A scene check before prompts go out

- **Decision:** `core/scene-check.ts` reviews every beat's scene. Errors: missing, or under 35 words. Warnings: over 120 words, rendering or camera words, negatives, readable text or logos, person-like names (two or more capitalised words in a row, or a capitalised possessive, unless the run ends in a place word such as Park or Valley), a near-copy of another scene (word overlap above 0.7) or of the spoken line (above 0.6). Beats with a full prompt override are skipped. It shows in the Prompts step and as the MCP tool `check_scenes`; the `write_script` prompt runs it until it passes.
- **Reason:** Image quality depends most on the scenes, and Claude writes 150+ of them per episode. A mechanical check catches thin or rule-breaking scenes before any GPU time is spent, and gives Claude a loop to close.
- **Alternatives:** Flagging every capitalised word (too noisy: places and periods are useful in scenes); a model-based review (outside the repo's no-AI rule, and not deterministic).

### 2026-11-29: Tall tiles and tall images for 9:16 videos

- **Decision:** the tile shape follows the video format. A new setting `layout.tileShape` (`auto`, `16:9`, `9:16`; default `auto`) picks it, and `auto` follows `export.aspect`. A 9:16 video gets tall tiles, a layout fitted to tall tiles, `prompts.jsonl` rows with `"aspect":"9:16"` and 1152×2048, and prompts whose composition sentence is "Tall 9:16 portrait" (a new `{composition}` placeholder in the built-in template; the 16:9 text is word for word what it was). The camera is unchanged for matching shapes; a tall tile in a 16:9 frame (only possible by pinning the shape) is fitted by its height. The "will be cropped" flag checks images against the tile shape. In recipes, `video.aspect` is applied right after the profile, before the layout and images.
- **Reason:** a 16:9 tile in a 9:16 frame fills about a third of the screen, so a Short looked like small boxes on a pale canvas, and the images were generated wide only to be shown small. Tall images fill the phone screen, and the logo is built from the same tall tiles.
- **Alternatives:** keep 16:9 tiles and only change the image size (images get cropped to wide boxes, which defeats the point); a separate `Short` mode in the app (two code paths); a project-file version bump with a migration that pins old projects to `16:9` (heavy for one setting). Opening an older 9:16 project therefore re-lays it with tall tiles and flags its wide images as "will be cropped"; set Tile shape to Wide 16:9 to keep the old look.
- **Also:** `prompts.width` and `prompts.height` keep their 2048×1152 default, and only a size changed from that default overrides the shape's size, so no schema change was needed.

### 2026-11-29: A mosaic reveal and a freeze ending for two-part Shorts

- **Decision:** a third reveal shape, `mosaic`. `core/logo/mosaic.ts` plans a seeded grid of cells in the tile shape over the logo's bounds (sized so about `mosaicCells` fall inside), each with its parent tile (for the shatter), a story image (least used, never equal to a neighbour) and its mask coverage. The renderer shatters the tiles into those cells, crossfades each to its own image, and then reuses the Uniform cut and tint, so the last frame is the exact mark. The tint is capped at 55% so the images stay visible. Separately, `reveal.ending: "freeze"` replaces the pull-back with a final hold that pushes in and darkens, and `reveal.endCardText` draws an end card from a spoken cue word. The end-card settings live in the `reveal` group rather than a new group, so profiles, recipes and the MCP need no new plumbing.
- **Reason:** a Short has 12–24 tall tiles, too few for the tiles themselves to draw a legible logo, so the Uniform cut mostly showed the logo's outline over a few large images. Small cells decouple legibility from the beat count. Two-part Shorts need a Part I that ends on a cliffhanger, without spending the reveal.
- **Alternatives:** more images per beat (twice the generation for the same story); one layout shared by both parts with sealed tiles (needs project-level parts, and Part I's half logo reads poorly); an end card burned in after rendering with ffmpeg (outside the project, so previews and recipes wouldn't show it).

### 2026-11-29: Row-by-row paths and end-card templates

- **Decision:** `path.order: "rows"` replaces nearest neighbour, 2-opt and hop jitter with a raster order (rows are tiles whose centres are within half a tile height, top to bottom, each left to right; not a snake). Pins still swap into place but the local 2-opt after them is skipped, so the rest keeps row order; a chosen start tile rotates the raster. The wraps back to a row's start are ordinary glides, so the timeline's continuity guard lengthens them as needed; they don't count as long moves and the director doesn't flag them. End cards become templates (`render/src/endcard-templates.ts`), one per built-in image style id; each draws around the origin and declares its extent in font sizes, so one placement routine handles `center` (unchanged size and spot) and `bottom-right` (5.5% of the short side, at most 64% of the width at 9:16 or 40% at 16:9, right edge 2% inside the safe area, bottom 2% above the subtitle band: the active style's offset plus two lines). The subtitle style is resolved for placement even when subtitles aren't drawn, so the card sits in the same spot with or without burned-in captions. Colours and font settings override a template only when they differ from the schema defaults (compared case-insensitively).
- **Reason:** for Shorts whose logo is a plain grid, the zoom-out only feels earned if the story visibly went through the images in reading order; a shortest-path tour wanders. A brush arrow that suits noir clashes with pixel art or blueprint images, and a centred card covers the last image. Defaults keep existing output: `auto` order, `center` position, and a custom image style (the default) resolves to the noir template, which is today's drawing code moved as is. A project that already uses a built-in image style and an end card gets that style's template; set `reveal.endCardTemplate` to `noir` for the old look.
- **Alternatives:** a snake (boustrophedon) order (shorter moves, but the user asked for reading order and the snake reads as wandering at the pull-back); a separate end-card group in settings (more plumbing in profiles and recipes for no gain); asking each template for a measured bounding box at draw time (more code; the declared extents are checked by a test).
