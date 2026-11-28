# Hindsight — Build Spec v1.1

> Every scene makes sense in hindsight.

Hindsight is an open-source tool that turns a logo into a hidden storyboard. A script is split into beats, one beat becomes one tile (wide 16:9 for a 16:9 video, tall 9:16 for a 9:16 video), and the tiles together form the logo. Hindsight plans a camera path that travels from tile to tile in script order, previews the video with styled subtitles, and exports it. Viewers only ever see one scene at a time. At the end, the camera pulls back and the logo appears.

It is also the backbone of a video pipeline: script → beat sheet → image prompts → images → voiceover → timings → subtitles → video. Hindsight owns the files that connect those steps (section 3).

This document is the handoff for building v1. The file `reference/hindsight-mockup.html` is a working wireframe of the intended look and camera feel. Open it in a browser before you start.

**Changes in v1.1:**
- Beats now come from the **script**, not from the subtitle file.
- New **beat sheet** file as the pipeline contract, with duration estimates.
- **Voiceover timing alignment** from word timestamps.
- **Subtitles** are generated from the script, with a **style designer** and SRT, VTT and ASS export.
- **Bulk image import** with automatic ordering (prompt metadata, beat numbers, generation counter or file time).
- A small **text-only command-line tool** for the pipeline steps.
- Stable beat IDs, so script edits don't scramble images.

---

## 0. Instructions for the builder (Claude Code)

- Build milestone by milestone (section 17). Don't start a milestone until the previous one's acceptance checks pass.
- Keep `packages/core` free of DOM and browser APIs so it runs in Node, in tests, in the CLI and in the Studio.
- Port the camera maths from the reference mockup (section 10). The mockup's feel is the target, so match it before changing it.
- Everything must be deterministic for a given input and seed: same layout, same path, same frames, same files.
- At M0, create a `CLAUDE.md` recording repo conventions (commands, layout, test approach).
- When this spec is ambiguous, choose the simplest option that keeps the acceptance checks passing, and record it in `docs/decisions.md`.
- Don't add AI generation, accounts, servers or telemetry. The Studio is a static web app, and the CLI only reads and writes local files.

---

## 1. Product summary

**Who it's for:** faceless YouTube creators who make long narrated videos (around 20 minutes, around 250–300 scenes) from AI-generated stills.

**Why it works:** stills plus camera moves avoid AI-video artifacts. The hidden logo gives the video a payoff and a reason to rewatch. Beats sized from the script keep every image on screen for the right length of time.

---

## 2. Goals and non-goals for v1

### Goals

- **Script import** with lightweight markup (acts, beats, labels, emphasis, notes) and a clean `tts.txt` export for the voice generator.
- A **beat sheet** CSV that round-trips: Hindsight writes it, an LLM or person fills in the scene and prompt columns, and Hindsight reads it back.
- **Duration estimates** from word count before any audio exists, with warnings for beats that would show an image too briefly or too long.
- **Prompt composition** from a locked style block plus each beat's scene, exported as text and JSONL.
- **Bulk image import** with automatic ordering and a review screen.
- **Voiceover alignment** from word or character timestamps (TTS output, WhisperX JSON), or from SRT/VTT as a fallback.
- **Subtitles** generated from script text plus timings, with 7 style presets, a full style editor, live preview, burn-in, and SRT, VTT and ASS export.
- Logo in, exact tile count out, with a legibility warning. Acts from logo colours or from the script. Camera path with pins.
- Live preview at 16:9 and 9:16 synced to the voiceover. In-browser MP4 export (video only), including range export for Shorts.
- Save, load and autosave. A text-only CLI for the pipeline steps. MIT licence, CI, docs, sample shapes.

### Non-goals for v1 (see section 19)

- No image, voice or LLM generation inside Hindsight.
- No in-browser forced alignment from raw audio. Use TTS timestamps or an external aligner.
- No muxing audio into the export.
- No rendering from the command line, and no keyframe export to editing software.
- No variable tile sizes ("hero tiles").

---

## 3. The pipeline and where Hindsight sits

```
 1. Script (script.md)                      you / LLM
 2. hindsight beats      → beats.csv, tts.txt   + duration estimates and warnings
 3. Voiceover from tts.txt                  TTS tool, ideally with timestamps
 4. hindsight align      → beats.csv (timed), subs.srt/.vtt/.ass
 5. Scene descriptions into beats.csv       LLM fills the "scene" column
 6. hindsight prompts    → prompts.jsonl / prompts.txt
 7. Generate images                         image tool (e.g. ComfyUI batch)
 8. hindsight images     → mapping.csv (+ optional renamed copies)
 9. Studio: logo, layout, path, subtitle style, preview, export MP4
```

**Recommended order: voiceover before images (steps 3–4 before 5–7).** TTS is fast and cheap, and images are the expensive step. Real timings show which beats are too short or too long while it's still free to split or merge them. If you generate images first, step 2's estimates are typically within about ±20%. That's fine for most beats, but a few will need re-cutting, and that means regenerating their images.

**Subtitles come from the script, not from transcription.** The text is exactly what you wrote, with no transcription errors, and cue breaks can follow beats and emphasis. Only the timing comes from the audio.

**Images are named at generation time where possible.** Use the `filename_prefix` field in `prompts.jsonl` (for example `beat_037`). When that isn't possible, step 8 orders them by prompt metadata, generation counter or file time (section 8.8).

Each step's output is a plain file, so any step can be done by hand or by another tool.

---

## 4. Glossary

| Term | Meaning |
|---|---|
| Script | `script.md`: the narration with markup (section 8.1). |
| Beat | One unit of narration, usually 1–3 sentences. One beat maps to one tile and one image. Has a stable `id` and a display number. |
| Beat sheet | `beats.csv`: one row per beat. The contract between pipeline steps. |
| Act | A contiguous run of beats sharing a colour and a region of the logo. |
| Timing source | Where beat times come from: word timings, SRT/VTT, estimates or fixed durations. |
| Cue | One subtitle on screen (1–2 lines). Several cues can make up one beat. |
| Board | The canvas the tiles sit on, in board units (bu). |
| Tile / slot | One rectangle on the board, 16:9 for a 16:9 video and 9:16 for a 9:16 video (`layout.tileShape`). A slot is the position. A tile shows one image. |
| Path | The ordered list of slots the camera visits. Path position *k* holds beat *k*. |
| Hold / move | The camera resting on a tile, or travelling between tiles: **nudge** (neighbour), **glide** (a few tiles away) or **swoop** (act change). |
| Pull-back / reveal / wash | The final move out to the whole board, with a colour overlay so the logo reads. |
| Pin | A rule: "beat *b* must sit on slot *s*". |
| Pitch | The distance between neighbouring tile centres (`pitchX`, `pitchY`). |

---

## 5. User flow (Studio)

The Studio is a single page with a left step sidebar. Every step can be revisited, and changes cascade downstream.

1. **Script.**
   - Import `script.md`, or import `beats.csv` directly.
   - Show the beat sheet table: number, act, text, word count, estimated or real duration bar, label, scene, prompt, image.
   - Duration warnings appear inline, with **Split** (at a sentence boundary) and **Merge with next** actions.
   - Export `beats.csv` and `tts.txt`.
   - Re-importing a changed script shows a diff of added, removed and changed beats before applying it (section 8.3).
2. **Prompts.**
   - Edit the style block and the template. Preview the composed prompt for any beat.
   - Import a `beats.csv` with the scene column filled in.
   - Export `prompts.jsonl` and `prompts.txt`.
3. **Logo.**
   - Upload SVG, PNG or WebP, or paste SVG. URL input is allowed, but if the fetch fails, say: "That site doesn't allow downloads from other pages. Save the image and upload it instead."
   - Show the mask and palette. Let the user pick the background colour and the colour count (2–8).
4. **Layout and path.**
   - The tile count equals the beat count.
   - Show the legibility score and warnings, the act source (logo colours or script), act order, pins, path quality and **Re-plan**.
   - In logo-colour mode, show the beats each act gets ("Act 1: 24 beats"), since the script should be written to fit.
5. **Images.**
   - Bulk select or drop a folder. Ordering mode is Auto by default (section 8.8).
   - A review filmstrip shows a confidence badge per beat and highlights ties, gaps, duplicates and count mismatches.
   - Drag an image onto a beat to assign it. Drop a single file on a beat to replace it (the old image is kept in history).
   - Bulk "shift right from here" and "shift left from here" handle a missing or extra image.
   - Export `mapping.csv`, or download renamed copies as a zip (`beat_037.png`…).
6. **Voiceover and timing.**
   - Load the voiceover audio (for preview) and a timing file (word or character timestamps JSON, or SRT/VTT).
   - Show the match rate and any unmatched passages, plus actual words per minute with an offer to update the estimate setting.
7. **Subtitles.** Presets, style editor, live preview on the viewer, chunking settings, and export of SRT, VTT and ASS (section 12).
8. **Camera and reveal.** Settings for camera fill, move durations, visibility mode, wash, wordmark and end hold.
9. **Export.** Choose resolution, fps, aspect, range, bitrate and subtitle burn-in, then export. Secondary exports: beat sheet, slot map PNG, subtitle files and the project file.

The viewer and director's view are visible from step 3 onward.

**Keyboard shortcuts:** Space plays or pauses. ← and → jump to the previous or next beat. Shift+← and Shift+→ jump to the previous or next act. Home jumps to the start, End to the reveal.

---

## 6. Architecture and stack

```
hindsight/
  packages/
    core/        # pure TS: schema, script, beats, estimate, timings+align, subtitles(chunk+formats),
                 #   images(order+png metadata), prompts, mask, colour, layout, acts, path, timeline, camera
    render/      # renderFrame() + subtitle renderer on Canvas2D / OffscreenCanvas; asset cache; mips
    cli/         # Node CLI over core (text and file commands only)
  apps/
    studio/      # Vite + React app: UI, state, preview player, export worker
  samples/       # generic shapes, demo script.md, timings JSON, SRT, placeholder images, style block
  docs/          # user guide, pipeline.md, decisions.md, formats.md
  reference/     # hindsight-mockup.html
```

- **Language:** TypeScript (strict). **Package manager:** pnpm workspaces.
- **UI:** React with Vite. **State:** a small store such as Zustand. **Schema validation:** Zod or equivalent.
- **Rendering:** Canvas 2D, with one `renderFrame` function for preview and export. Export runs in a Web Worker with `OffscreenCanvas`.
- **Video encoding:** WebCodecs `VideoEncoder` plus a small MIT-licensed MP4 muxer. Confirm the licence and maintenance status at build time.
- **Archives:** JSZip or equivalent. **CSV:** an RFC 4180-compliant parser such as Papa Parse.
- **PNG metadata:** a pure-JS chunk reader (`tEXt`, `zTXt`, `iTXt`). It's small enough to write in-house.
- **Fonts:** bundled OFL fonts (section 12.4), self-hosted.
- **Tests:** Vitest for `core`, `render` and `cli`, Playwright (Chromium) for end-to-end tests.
- **CI:** GitHub Actions running lint, typecheck, test, build and e2e. Deploy the Studio to GitHub Pages and publish the CLI to npm on tags.
- **Licence:** MIT. Dependencies must be MIT, Apache-2.0, BSD or ISC. Flag anything else before adding it.

### Data flow

```
script.md ─► beats (ids, text, acts, labels) ─► estimates ─┐
timings.json/SRT ─► word timeline ─► alignment ─► beat times ┼─► timeline ─► camera(t) ─┐
                                              └─► subtitle cues ─────────────────────────┤
logo ─► mask + palette ─► layout (N = beats) ─► acts ─► path (+pins) ──────────────────┤
images ─► ordering ─► beat ↔ image mapping ─► assets ───────────────────────────────────┤
                                       renderFrame(project, derived, assets, t, target) ◄┘
                                            ├─► preview   └─► export worker ─► MP4
```

Every stage is a pure function of its inputs plus settings plus the seed, and stages are memoised.

---

## 7. Data model

Projects save as `.hindsight`, a zip containing `project.json`, `script.md`, `logo.*`, the timing file, an optional `voiceover.*` and `images/*`.

```ts
// packages/core/src/schema.ts  (illustrative; validate with Zod)
export interface Project {
  version: 1;
  name: string;
  seed: number;
  script: { fileName: string; title?: string } | null;
  beats: Beat[];
  acts: Act[];
  timing: { source: 'words' | 'cues' | 'estimate' | 'fixed'; fileName?: string; matchRate?: number; wpmActual?: number };
  subtitles: { cues: SubtitleCue[]; styleId: string; customStyles: SubtitleStyle[] };
  prompts: { styleBlock: string; template: string };
  logo: LogoSource | null;
  palette: PaletteEntry[];
  layout: LayoutResult | null;
  path: PathResult | null;
  pins: Pin[];
  images: ImageRef[];
  audio?: AudioRef;
  settings: Settings;                       // section 13
}

export interface Beat {
  id: string;                               // stable: e.g. "b_7f3a2c", survives script edits
  number: string;                           // display/filename number: "37", or "37a" if inserted while frozen
  index: number;                            // 0-based current order
  actId: string;
  text: string;                             // spoken text, markup removed
  emphasis: Array<[number, number]>;        // char ranges in text from **…**
  label?: string;                           // from [[…]], e.g. "1998"; not spoken
  notes?: string;                           // from > lines; not spoken
  scene?: string;                           // filled by LLM/user (beat sheet column)
  prompt?: string;                          // composed or overridden
  words: number;
  estSeconds: number;
  start?: number; end?: number;             // seconds, from the timing source
  timingConfidence?: 'aligned' | 'interpolated' | 'estimated';
}

export interface Act { id: string; name: string; colourHex: string; }
export interface WordTiming { text: string; start: number; end: number; }
export interface SubtitleCue { id: number; beatId: string; start: number; end: number; lines: string[];
  words?: WordTiming[]; emphasis: Array<[number, number]>; label?: string; }

export interface ImageRef {
  id: string; fileName: string; beatId: string | null;
  width: number; height: number; lastModified: number; sha1: string;
  meta?: { promptText?: string; generator?: 'comfyui' | 'a1111' | 'other'; counter?: number };
  order: { mode: OrderMode; confidence: 'high' | 'medium' | 'low' };
  history?: string[];                        // replaced image ids
}
export type OrderMode = 'filenameBeat' | 'promptMatch' | 'counter' | 'modifiedTime' | 'manual';

// Layout types (unchanged from v1)
export interface LogoSource { fileName: string; mime: string; width: number; height: number; backgroundHex?: string; }
export interface PaletteEntry { id: string; hex: string; share: number; }
export interface Tile { id: number; x: number; y: number; w: number; h: number; coverage: number; colourId: string; }
export interface LayoutResult { tiles: Tile[]; pitchX: number; pitchY: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number }; iou: number; revealTilePx: number; warnings: Warning[]; }
export interface Pin { beatId: string; tileId: number; }
export interface PathResult { order: number[]; moves: MoveKind[];
  quality: { meanMovePitch: number; longMoves: number; totalPitch: number }; }
export type MoveKind = 'nudge' | 'glide' | 'swoop';
export interface AudioRef { fileName: string; duration: number; }
```

Pins and images refer to `beatId`, never the index. That's what keeps everything attached when beats are inserted.

---

## 8. Algorithms: text, timing and images

### 8.1 Script format (`script.md`)

```markdown
# Google: The Garage Years            ← optional title (first H1)

## Stanford                            ← act break; text is the act name
In 1996, two Stanford students set out to download the entire web. [[1996]]
                                       ← blank line = new beat
Larry Page called it **BackRub**.
> Close-up: a cluttered dorm desk, CRT glowing.   ← director note, not spoken

## The garage
...
```

**Rules:**

- A blank line separates beats. A line starting `## ` starts a new act, and the act name is its text. Without any `##`, everything is one act.
- `[[text]]` is a label shown as a chip in some subtitle styles (years, places). It's removed from the spoken text.
- `**word**` marks emphasis. The markers are removed, and the character range is kept.
- A line starting `> ` is a note. It goes to the beat's `notes` and is not spoken.
- Other Markdown (`*`, `_`, links) is reduced to plain text. HTML comments are ignored.

**`tts.txt` export:** the spoken text of each beat, beats separated by a blank line, acts by two blank lines, with no labels, notes or markup. This is exactly what the voice generator should read, so alignment matches.

### 8.2 Duration estimates and beat sizing

- `words` counts whitespace tokens in the spoken text. A number counts as its spoken length ("1998" counts as 4 words), using a simple English number-to-words rule.
- `estSeconds = words / wpm · 60 + pauseAfterSentence · sentences`, with `wpm` = 155 and `pauseAfterSentence` = 0.25 s by default.
- Duration bands, applied to real duration when timings exist and to the estimate otherwise:
  - **Ideal:** `beats.idealMin`–`beats.idealMax` (3–6 s).
  - **Warning:** below `beats.warnMin` (2 s): "Image flashes by. Merge with the next beat?" Above `beats.warnMax` (8 s): "Image holds too long. Split at a sentence?"
- **Split** suggests the sentence boundary nearest the middle. **Merge** joins with the next beat in the same act. Both keep `id`s stable: the first part keeps the id and the new part gets a new one.
- **Calibration:** after timings are aligned, compute `wpmActual` and offer "Use 162 wpm for future estimates."

### 8.3 Stable beat IDs and script re-import

- New beats get `id` = a short hash of `(act name, text, occurrence)` the first time they're seen.
- On re-import, align old beats to new beats with a sequence alignment on normalised text (token Jaccard similarity ≥ 0.6 counts as the same beat, marked "changed" if the text differs). Matched beats keep their `id`, so images, pins, scene and prompt stay attached. Unmatched new beats get new ids, and removed beats' images go to the Unassigned tray.
- The diff is shown before applying: "3 changed, 2 added, 1 removed. Images stay with changed beats."
- **Numbering** (setting `beats.numbering`):
  - `renumber` (default before any images exist): numbers follow the index.
  - `frozen` (default once images exist): existing numbers stay, and an inserted beat gets a letter suffix (`37a`, `37b`) so filenames on disk stay valid. A "Renumber all" action re-sequences numbers and offers a renamed-copies zip.

### 8.4 Beat sheet (`beats.csv`)

UTF-8, RFC 4180, header row. Columns:

`beat_id, number, act, act_colour_hex, text, label, notes, scene, prompt, words, est_seconds, start, end, image_file, tile_id`

- Hindsight writes every column it knows. On import, it reads `scene`, `prompt` and `image_file` (and `text`, `act`, `label` and `notes` when no script is loaded), matching rows by `beat_id`. If there's no `beat_id`, it matches by `number`.
- Unknown extra columns are preserved on round-trip.
- `start` and `end` are blank until timings exist.

### 8.5 Prompt composition

- **Style block:** one locked paragraph shared by every image (for example the mid-century flat style). Stored in the project and in `samples/style-blocks/`.
- **Template:** default `{style}\n\n{scene}`. Placeholders: `{style}`, `{scene}`, `{text}`, `{label}`, `{act}`, `{act_colour_hex}`, `{act_colour_name}`, `{number}`, `{notes}`. `{act_colour_name}` is a plain colour name from a small built-in table (red, mustard, teal…).
- If a beat's `prompt` column is filled, it overrides the template. Otherwise the prompt is composed. A beat with an empty `scene` falls back to `{text}`, with a warning.
- **`prompts.jsonl`:** one JSON object per beat, `{"beat_id","number","filename_prefix":"beat_037","prompt","aspect":"16:9" or "9:16","act","act_colour_hex","seed","width","height","style"}`. The image shape and size follow the tile shape: 2048×1152 for 16:9 and 1152×2048 for 9:16, and the prompt's composition sentence says "Wide 16:9" or "Tall 9:16 portrait" (`{composition}`). `docs/pipeline.md` includes a short example of feeding this to a ComfyUI API batch script that sets `filename_prefix`. That script lives in the docs, not in the app.
- **`prompts.txt`:** one prompt per line, in beat order.

### 8.6 Timing sources and alignment

**Accepted inputs:**

1. **Character timestamps JSON**, as returned by TTS services with timestamps enabled (arrays of characters with start and end times). Words are built by grouping characters between whitespace.
2. **Word timestamps JSON:** WhisperX-style `segments[].words[] {word,start,end}`, or a plain array `[{word|text,start,end}]`.
3. **SRT or VTT:** cue-level timings only. Inside each cue, word times are interpolated by character position (`timingConfidence = 'interpolated'`).
4. **None:** estimates (`'estimated'`), laid end to end from 0. **Fixed** mode uses `timing.fixedHold` per beat.

**Alignment of the script's spoken tokens to the timed words:**

- **Normalise:** lowercase, remove punctuation, unify apostrophes and hyphens, and expand digits to words on both sides (1998 → "nineteen ninety eight") so number styles match.
- **Global sequence alignment** (Needleman–Wunsch on tokens):
  - Scores: match +2, near-match (edit distance ≤ 1 on tokens of 4 or more letters) +1, mismatch −1, gap −1.
  - Use a banded implementation for long scripts (band ±200 tokens around the diagonal of estimated position) so a 3,500-word script aligns in under 1 second.
- A beat's `start` is the start of its first matched token, and its `end` is the end of its last matched token. When a beat's first or last token is unmatched, interpolate from the nearest matched neighbours.
- **Report:**
  - The match rate. Warn below 90%: "The voiceover doesn't match the script in 4 places".
  - The unmatched passages, each with a jump-to link.
- **Sanity checks:** beat starts must be non-decreasing. Clamp tiny inversions (under 50 ms) and flag larger ones.

**Raw audio with no timestamps:** not handled in the browser in v1. `docs/pipeline.md` recommends enabling timestamps in the TTS tool, or running an external aligner (WhisperX, or another forced aligner) and importing its JSON.

### 8.7 SRT/VTT parsing (input and output)

- **Input:** accept `,` or `.` as the millisecond separator. Strip the BOM. Accept CRLF and LF and multi-line cues. Ignore indices that don't parse, using order of appearance. Strip tags (`<i>`, `{\an8}`, VTT cue settings). Sort cues, clip overlaps and drop zero-length cues. Report the fixes in a dismissible notice.
- **Output:** see section 12.5.

### 8.8 Bulk image import and ordering

The user selects any number of files, or drops a folder. Hindsight reads, for each file, the name, size, `lastModified`, dimensions, a SHA-1 hash and PNG text chunks.

**Ordering modes.** **Auto** (the default) uses the first mode below that applies to at least 90% of the files, then fills the rest with the next mode:

1. **`filenameBeat`: a beat number in the name** (high confidence). Patterns: `beat[_-]?(\d+[a-z]?)` anywhere, or `^(\d{1,4}[a-z]?)[_\-. ]` at the start. Trailing generator counters such as `name_00042_.png` don't count as beat numbers.
2. **`promptMatch`: prompt text embedded in the image** (high confidence). Parse ComfyUI's `prompt` chunk (a JSON graph: collect `inputs.text` of text-encode nodes) and A1111/Forge's `parameters` chunk (the text before `Negative prompt:`). Match it to the beat prompts by normalised token Jaccard similarity. Accept the best match when it's at least 0.8 and leads the runner-up by at least 0.1. When several images match one beat, the newest `lastModified` wins and the others go into history.
3. **`counter`: a generator counter** (medium confidence). A shared prefix with a trailing number (`Krea2_turbo_00002_.png`) is sorted by the number. This is generation order for ComfyUI-style saves.
4. **`modifiedTime`: file time** (low confidence). Sort by `lastModified` ascending.
   - Browsers expose the last-modified time, not the creation time. Downloading, unzipping or copying can reset it.
   - Files less than 1 s apart are flagged as a tie ("order uncertain").
   - Parallel batches (for example 4 images per run) can land out of order within the batch.
5. **`manual`:** the order the user drags into.

The user can force any single mode. In counter, time and manual modes, the sorted list maps to the beats in order, starting at the first beat without an image or at a beat the user picks ("Start at beat 37"). That supports importing in several batches.

**The review screen must show:**

- The order mode and confidence per beat.
- Ties, gaps (beats without images), extras (unassigned), duplicates (same SHA-1) and the wrong aspect ratio (outside the tile shape ±3%, with a "will be cropped" note).
- Bulk actions: shift right or left from here, swap two, send to tray, replace (keeps history).

**Renamed copies:** "Download renamed set" zips copies as `beat_{number}.{ext}`. It never modifies the user's originals. The CLI can write renamed copies into a folder (section 9).

### 8.9 Logo to mask and palette

1. Rasterise the logo so its longest side is 1024 px.
2. **Mask:** if the image has meaningful alpha (more than 2% of pixels with alpha below 250), a pixel is inside when alpha ≥ 128. Otherwise, estimate the background from the median border colour (or the user's choice), and a pixel is inside when its Lab distance from the background exceeds 12. Remove specks smaller than 0.1% of the logo area.
3. **Palette:** seeded k-means in Lab on a 64k-pixel sample of inside pixels. Choose k by elbow (2–8) unless the user fixes it. Merge clusters smaller than 3% into their nearest neighbour.
4. Keep a per-pixel palette index map for tile colour voting.

### 8.10 Fitting exactly N tiles (N = beat count)

1. For a tile width `w`: `h = w·9/16`, `pitchX = w(1+gapX)`, `pitchY = h(1+gapY)`. Shift alternate rows by `brickOffset·pitchX`.
2. A cell's coverage is the share of the tile area inside the mask (12×7 point samples, or an integral image). Cells with coverage ≥ `minCoverage` are candidates.
3. **Phase search:** at each `w`, try 4×4 sub-pitch offsets and keep the one with the best IoU against the mask.
4. **Size search:** binary-search `w` for the smallest candidate count ≥ N, then scan ±3% locally.
5. **Trim to exactly N:** remove the lowest-coverage candidates first, breaking ties by distance from the centroid (farthest first). Never leave an island of fewer than 3 tiles.
6. **Output:** tiles in board units (1 bu = 1 mask pixel at 1024 px), the IoU, and `revealTilePx` at 1920×1080 using the final frame (section 10.4).
7. **Warnings:**
   - IoU below `layout.legibilityWarn` (0.65): "This logo won't read clearly at N tiles. Try more beats, a bolder mark, or fewer colours."
   - `revealTilePx` below 24: "Tiles will be tiny at the reveal."
   - Any colour with fewer than 3 tiles: "Colour #… only gets 2 tiles and will barely show."
8. When N changes (beats added or removed), re-fit. Pins persist, and the director's view highlights tiles that moved.

### 8.11 Acts

- **From logo colours (default):** one act per palette colour that holds tiles. The default order is clockwise by tile-centroid angle, starting at 12 o'clock, and the user can reorder. Each act's beat count is fixed by its tile count, and the Studio shows the mismatch between the script's `##` acts and the logo regions ("Script act 'The garage' has 31 beats; region 2 holds 27"), with "Use script acts" as a one-click switch.
- **From script:** plan one global path, then cut it into contiguous segments sized by the script's acts. An act's colour is the majority tile colour or the user's choice. The wash still uses each tile's own logo colour (`reveal.washSource`).

### 8.12 Path planning

1. **Start tile:** for the first act, the tile nearest the region's top-left, or the user's choice. For each later act, the tile nearest the previous act's last tile.
2. Nearest-neighbour ordering, measuring distance in pitch units.
3. 2-opt improvement on the open path (start fixed), up to 2000 iterations.
4. **Hop jitter:** shuffle windows of `path.hopWindow` (4) with the seeded RNG. Run one more 2-opt pass that only accepts swaps that don't increase `longMoves`.
5. **Pins:** swap each pinned tile into its beat's position, then run a local 2-opt that never moves a pinned position. Reject conflicting pins with a message.
6. **Move kinds:** `swoop` on an act change, `nudge` if `d ≤ path.nudgeMax` (1.7), otherwise `glide`.
7. **Quality metrics:** mean move, total, and `longMoves` (`d > path.maxMove`, default 4). Show long moves as dashed red lines in the director's view.

All randomness comes from one seeded PRNG (mulberry32), consumed in a fixed order.

---

## 9. CLI (`packages/cli`)

Text and file commands only, in Node 20 or later, wrapping `core`. The same functions run in the Studio.

```
hindsight beats   script.md            -o beats.csv  [--tts tts.txt] [--wpm 155]
hindsight prompts beats.csv            -o prompts.jsonl [--txt prompts.txt] --style style.txt [--template tpl.txt]
hindsight align   beats.csv timings.json|subs.srt  -o beats.csv  [--srt out.srt] [--vtt out.vtt] [--ass out.ass --style clean-pill]
hindsight images  ./images  --beats beats.csv  -o mapping.csv  [--mode auto|filename|prompt|counter|time] [--start 37] [--copy-to ./renamed]
hindsight check   beats.csv            # duration bands, missing scenes/prompts/images, timing gaps
```

- Exit code 0 means OK, 1 means warnings were printed, 2 means an error.
- `--json` prints machine-readable reports.
- The CLI never modifies source files in place. `--copy-to` writes copies.

---

## 10. Timeline and camera

### 10.1 Timeline

- **Arrival at beat *k*:** `A_k = max(0, start_k + timing.arriveOffset)`, with a default offset of −0.15 s. With estimates or fixed timing, beats are laid end to end.
- **Move into *k*:** `D_k = min(kindDuration, timing.maxMoveShare · (A_k − A_{k−1}))`, with `maxMoveShare` = 0.4. Holds fill the remaining time, and gaps between beats extend the hold.
- **Minimum hold:** `timing.minHold` (0.6 s). Shorten the move first, down to a floor of 0.25 s. If the hold is still too short, flag the beat.
- **Pull-back start:** `lastBeat.end + reveal.tailPad` (0.5 s), or anchored to a chosen beat's start for narration that continues over the reveal.

**Durations:**

| Move | Duration |
|---|---|
| nudge | 0.8 s |
| glide | `0.9 + 0.12·d` s, capped at 1.8 s |
| swoop | 2.0 s |
| pull-back | 8 s |
| end hold | 4 s |

### 10.2 Hold

- The centre stays fixed on the tile, and `w` goes linearly from `w₀` to `w₀(1 − camera.holdPush)`, with `holdPush` = 0.05.
- `w₀ = tileW / camera.fill` for 16:9 output, or `tileW / camera.fillVertical` for 9:16. A tall tile in a 16:9 frame (a pinned tile shape) is fitted by its height: `tileW` is then `tileH × 16 / 9`.

### 10.3 Moves

With `u ∈ [0,1]` and `e = ease(u)` (in-out cubic by default):

```
cx = lerp(a.x, b.x, e);  cy = lerp(a.y, b.y, e)
log w = lerp(log w_a, log w_b, e) + log(dip) · sin(π·u)
```

The dip values are nudge = 1.0, glide = 1.3 and swoop = 2.3. There is no rotation.

### 10.4 Pull-back and reveal

- **Final width:** `w_F = max(boardW · reveal.margin, boardH · (1 + reveal.wordmarkSpace) · aspect)`, with `margin` = 1.18 and `wordmarkSpace` = 0.32.
- **Final centre:** the board centre, shifted down by `0.075 · visibleHeight`.
- **Motion:** the move formula with `dip = 1` over `reveal.pullDuration`.
- **Wash:** `smoothstep(clamp((u − 0.4)/0.5, 0, 1)) · reveal.washStrength`, then held at full.
- **Wordmark:** fades in over 1.2 s, starting 0.4 s before the pull-back ends.
- **Subtitles:** fade out at the start of the pull-back unless narration continues (anchored mode).

### 10.5 Continuity

Over any frame at 60 fps, the centre moves by at most `0.2·pitchX` and `w` changes by at most 5%, except during a seek.

---

## 11. Rendering

```ts
renderFrame(ctx, project, derived, assets, t, target: { width; height; quality: 'preview' | 'final'; subtitles: boolean }): void
```

Draw in this order:

1. **Board:** `look.boardColour`, plus the dot grid when the on-screen spacing is at least 9 px.
2. **Tiles in view** (with a culling margin):
   - The image is cover-fit into the tile, with corner radius `look.radius`, a hairline border and an optional shadow.
   - A beat without an image shows a placeholder: the act colour at 35%, the beat number and the first 60 characters of the text.
   - **Visibility mode for tiles not yet reached:**
     - `all`: shown as normal.
     - `appear`: fades in, ending 0.1 s before arrival.
     - `sealed`: a grey card until 0.25 s before arrival.
   - **Wash:** during the reveal, all tiles are visible with the wash.
3. **Optional mid-video peek** (`reveal.peek`): a 3-second mini pull-back at `reveal.peekAt`, with the wash at 50%.
4. **Screen layer:** subtitles (section 12) and the wordmark.
5. **Mip levels:** full size (final quality only), 512 px and 128 px. Use the smallest level that is at least 1.25× the on-screen width.

**Preview:** the clock comes from the audio element's `currentTime` when audio is loaded, otherwise from the wall clock times the speed. Device pixel ratio is capped at 2.

**Director's view:**
- Tiles coloured by act (pale until visited), with the travelled path solid and the path ahead dashed.
- The camera rectangle, act badges, pin locks and long-move flags.
- Clicking a tile seeks to its beat. Dragging a tile onto another swaps their slots and creates pins.

---

## 12. Subtitles

### 12.1 Cue generation (chunking)

**Source:** each beat's spoken text plus word timings (from section 8.6). Without word timings, distribute the beat's duration over its characters.

**Chunking per beat:** cues never cross a beat boundary, so a subtitle never straddles a scene change.

- Break into cues of at most `subtitles.maxLines` lines of at most `subtitles.maxChars` characters.
- Prefer breaks after `. ? ! ; : ,`, then before conjunctions (and, but, so, because, which), then at the space nearest the middle.
- Never split inside an emphasis span or a number group.
- Line balance: when a cue has 2 lines, make the bottom line the longer one if possible.
- Durations are clamped to `[minCue, maxCue]` (0.8–6 s). A cue that would be too short merges with its neighbour within the beat.

**Word mode** (for the *Pop words* style): cues of `wordsPerCue` (1–3) words, each lasting from its first word's start to its last word's end, with gaps under 150 ms bridged.

Cues store their word timings so karaoke and word-by-word styles can highlight the current word.

### 12.2 Style presets

| Preset | Look | Best for |
|---|---|---|
| **Clean pill** (default) | White text on a dark rounded pill, bottom centre. Label chip (year) on the left in the accent colour. Fade in and out. | Long-form, the mockup look |
| **Outline bold** | Heavy white sans with a black stroke and no box, bottom centre. | Busy images, classic YouTube |
| **Karaoke** | Clean pill. The current word lights up in the act colour as it's spoken. | Long-form with word timings |
| **Pop words** | 1–3 words at a time, very large, centred in the lower third, uppercase, stroke. Each cue pops in (scale 0.85→1, 120 ms). Emphasis words in the accent colour. | Shorts (9:16) |
| **Lower third** | Left-aligned dark bar with a 6 px act-colour stripe. The label chip sits above the bar. Slides up 12 px on entry. | Documentary feel, dates and places |
| **Typewriter** | Mono font. Characters appear in sync with word timings. Small blinking caret. | Tech and era-flavoured scenes |
| **Minimal** | Small regular weight, no box, soft shadow. | When the images should dominate |

The exact default property bundle for every preset, in both aspects, is the `PRESETS` array in `reference/hindsight-subtitles.html`. Treat it as the source of truth for preset defaults, and match its rendering in the M5 golden frames.

### 12.3 Style properties (the style editor)

Every preset is a bundle of these properties. Changing any property turns the preset into "Custom (based on X)". Custom styles can be named, saved in the project, and exported and imported as JSON.

| Group | Property | Values |
|---|---|---|
| Text | `font`, `weight`, `sizePct` (of frame height), `case`, `letterSpacing`, `lineHeight`, `colour` | Bundled fonts. `case`: as written, UPPER or Title |
| Emphasis | `emphasisStyle`, `emphasisColour` | `colour` \| `underline` \| `scale` \| `none`. Colour can be a fixed value or `act` |
| Highlight | `highlightMode`, `highlightColour` | `none` \| `word` (karaoke) \| `wordFill` (sweep). Colour fixed or `act` |
| Stroke and shadow | `strokeWidth` (px at 1080p), `strokeColour`, `shadowBlur`, `shadowColour`, `shadowOffset` | |
| Box | `box`, `boxColour`, `boxOpacity`, `boxRadius`, `boxPaddingX/Y`, `stripe` | `none` \| `pill` \| `bar` \| `fullWidth`. `stripe`: none or act colour, left edge |
| Label chip | `showLabel`, `labelPosition`, `labelColour`, `labelFont` | Position: `inline-left` \| `above` |
| Layout | `position`, `offsetPct`, `align`, `maxWidthPct`, `maxChars`, `maxLines` | Position: `bottom` \| `middle` \| `top`. Align: left, centre or right |
| Animation | `animIn`, `animOut`, `animMs` | `none` \| `fade` \| `pop` \| `slideUp` \| `typewriter` \| `wordByWord` |
| Safe area | `safeArea` | `none` \| `youtube16x9` \| `shorts9x16` |

- **`act` colour** means the current act's colour, so subtitles pick up the logo's palette.
- **`shorts9x16` safe area** keeps text inside the region not covered by the Shorts interface: away from roughly the bottom 20% and right 15% of the frame. Draw it as an overlay guide in the editor.
- **Sizes are relative** to frame height, so one style works at every resolution and for both aspects. The Studio keeps a separate active style for 16:9 and for 9:16 (defaults: Clean pill and Pop words).

### 12.4 Fonts

Bundle a small set of OFL-licensed fonts: DM Sans, Inter, Montserrat, Bebas Neue, Archivo Black, Lora and IBM Plex Mono. Also allow a user-uploaded TTF, OTF or WOFF2 file, stored in the project. Wait for the fonts to load before rendering a preview or export.

### 12.5 Subtitle export

- **SRT and VTT:** plain text with emphasis markers removed (VTT may keep `<b>`), one entry per cue. Upload these to YouTube as captions for accessibility and search, even when captions are burned in.
- **ASS:** the active style mapped to ASS styles (font, size, colours, outline, shadow, alignment, margins). Karaoke styles become `\k` tags, and emphasis becomes inline colour overrides. This is for editors and players that support styled subtitles.
- **Burn-in:** in the MP4 export, rendered by the same subtitle renderer as the preview.
- **Note:** don't upload burned-in captions as YouTube captions as well. Viewers would see the text twice, so the docs recommend burn-in for Shorts and uploaded VTT for long-form.

---

## 13. Settings

Every setting lives in `project.settings`, has a default, and is validated. Settings are grouped by Studio step, and tooltips use the "What it does" text.

| Group | Key | Default | Range | What it does |
|---|---|---|---|---|
| beats | `wpm` | 155 | 90–240 | Speaking speed used for estimates |
| beats | `pauseAfterSentence` | 0.25 s | 0–1 | Pause added per sentence in estimates |
| beats | `idealMin` / `idealMax` | 3 / 6 s | 1–15 | The ideal time an image stays on screen |
| beats | `warnMin` / `warnMax` | 2 / 8 s | 0.5–30 | Flag beats outside these limits |
| beats | `numbering` | `renumber` → `frozen` once images exist | `renumber` \| `frozen` | Keep beat numbers stable for filenames |
| prompts | `template` | `{style}\n\n{scene}` | text | How each prompt is built |
| timing | `fixedHold` | 4.5 s | 1–30 | Hold per beat with no timing |
| timing | `arriveOffset` | −0.15 s | −1–1 | When the camera lands relative to the beat start |
| timing | `maxMoveShare` | 0.4 | 0.1–0.8 | Most of a beat's time a move may take |
| timing | `minHold` | 0.6 s | 0.2–3 | Shortest allowed hold |
| timing | `alignWarn` | 0.9 | 0.5–1 | Warn when less of the script than this matches the audio |
| images | `orderMode` | `auto` | `auto` \| `filenameBeat` \| `promptMatch` \| `counter` \| `modifiedTime` \| `manual` | How imported images are ordered |
| images | `promptMatchMin` | 0.8 | 0.5–1 | How closely embedded prompts must match |
| images | `tieWindow` | 1 s | 0–10 | File times closer than this count as a tie |
| layout | `gapX` / `gapY` | 0.075 / 0.11 | 0–0.5 | Space between tiles |
| layout | `brickOffset` | 0.5 | 0 \| 0.5 | Shift alternate rows like bricks |
| layout | `minCoverage` | 0.35 | 0.1–0.9 | How much of a tile must sit inside the logo |
| layout | `legibilityWarn` | 0.65 | 0.3–0.95 | Warn when the tile shape matches the logo less than this |
| layout | `tileShape` | `auto` | `auto` \| `16:9` \| `9:16` | Shape of each tile and image. `auto` follows the video format (`export.aspect`) |
| palette | `colourCount` | auto | auto \| 2–8 | Number of logo colours to detect |
| acts | `source` | `logoColours` | `logoColours` \| `script` | Where acts come from |
| path | `hopWindow` / `nudgeMax` / `maxMove` | 4 / 1.7 / 4 | — | Higher hop means more glides. Nudge limit and long-move limit in pitch units |
| camera | `fill` / `fillVertical` | 0.78 / 0.92 | 0.55–1 | How much of the frame width a tile fills |
| camera | `holdPush` | 0.05 | 0–0.15 | Slow push-in during a hold |
| camera | `nudgeDuration`, `glideBase`, `glidePerPitch`, `glideMax`, `swoopDuration` | 0.8, 0.9, 0.12, 1.8, 2.0 s | — | Move timing |
| camera | `glideDip` / `swoopDip` | 1.3 / 2.3 | 1–4 | How far the camera lifts out mid-move |
| camera | `easing` | `inOutCubic` | `inOutCubic` \| `inOutQuad` \| `inOutSine` | Move easing |
| visibility | `mode` | `all` | `all` \| `appear` \| `sealed` | How tiles the camera hasn't reached look |
| reveal | `pullDuration` / `endHold` / `tailPad` | 8 / 4 / 0.5 s | — | Reveal timing |
| reveal | `anchorBeat` | none | beat id | Start the pull-back at this beat |
| reveal | `washStrength` / `washSource` | 0.95 / `logo` | 0–1, `logo` \| `act` | How tiles take on colour at the reveal |
| reveal | `margin` / `wordmarkSpace` | 1.18 / 0.32 | — | Final framing |
| reveal | `wordmarkText`, `wordmarkFont`, `wordmarkWeight`, `wordmarkColour` | "", DM Sans, 700, `#151a22` | — | Empty text hides the wordmark |
| reveal | `peek` / `peekAt` | off / 0.5 | 0.1–0.9 | Optional 3-second mid-video glimpse |
| subtitles | `enabled` | on in preview, off in export | bool | Show subtitles |
| subtitles | `style16x9` / `style9x16` | Clean pill / Pop words | preset id or custom | Active style per aspect |
| subtitles | `maxChars` / `maxLines` | 42 / 2 (9:16: 16 / 1) | 10–60, 1–3 | Cue size |
| subtitles | `minCue` / `maxCue` | 0.8 / 6 s | — | Cue duration limits |
| subtitles | `wordsPerCue` | 2 | 1–3 | For word-mode styles |
| look | `boardColour`, `dotGrid`, `radius`, `borderOpacity`, `shadow` | `#fafbfc`, on, 5 bu, 0.15, off | — | Board look |
| export | `aspect`, `resolution`, `fps`, `bitrate`, `range`, `burnSubtitles` | 16:9, 1080p, 30, 8 Mbps, full, off | — | Video output |
| — | `seed` | random at creation | int | Re-plan changes it |

**Camera presets:** *Calm*, *Default* and *Lively*, as named bundles of camera and timing values. Changing a value shows "Custom".

---

## 14. Exports

1. **Video (MP4, H.264, video only).**
   - Runs in a worker with `OffscreenCanvas`. For each frame: `renderFrame` → `VideoFrame` → `VideoEncoder` → muxer, with a keyframe every 2 s and backpressure on `encodeQueueSize`.
   - Check `isConfigSupported` first. Fall back to VP9 in WebM, then to a clear message suggesting Chrome or Edge.
   - Stream to disk through the File System Access API when available. Otherwise build in memory, and warn above about 1.5 GB ("Export a range instead").
   - Show progress, estimated time left and Cancel.
   - At final quality, decode full-size images lazily with an LRU cache of about 24 bitmaps.
2. **Beat sheet** `beats.csv` and **spoken text** `tts.txt`.
3. **Prompts** `prompts.jsonl` and `prompts.txt`.
4. **Subtitles** `.srt`, `.vtt` and `.ass`.
5. **Image mapping** `mapping.csv` (`beat_id,number,image_file,order_mode,confidence`), plus the renamed-copies zip.
6. **Slot map PNG:** the director's view at 4096 px with beat numbers on each tile.
7. **Project file:** `.hindsight`.

Audio isn't muxed in v1. The voiceover is laid in the editor, and the video timings already match it.

---

## 15. Persistence

- Autosave `project.json` to IndexedDB (debounced by 1 s). Store images, audio and fonts in the Origin Private File System, falling back to IndexedDB.
- **Save** downloads `.hindsight`, and **Open** loads it.
- Migrations are versioned. An unknown schema version is refused with a clear message.
- Destructive actions (new project, script re-import, renumber all) use in-page confirmation dialogs.

---

## 16. Performance budgets

| Task | Budget |
|---|---|
| Script parse and beats for 3,500 words | < 50 ms |
| Alignment of 3,500 script words to timings | < 1 s |
| Subtitle chunking | < 100 ms |
| Image import (metadata, hash, mips in a worker) | ≥ 10 images/s |
| Layout fit, N = 300 | < 400 ms (in a worker if needed) |
| Path planning, N = 300 | < 200 ms |
| Preview | 60 fps at 1080p preview with 300 images and subtitles, memory under 1.5 GB |
| Export | ≥ 1× real time for 1080p30 on Chromium with hardware encoding |

---

## 17. Milestones and acceptance checks

### M0: Scaffold

- pnpm monorepo, TypeScript strict, lint and format, Vitest, Playwright, CI, MIT licence, `CLAUDE.md`, `docs/decisions.md`.
- `samples/` contains:
  - generic shapes: ring with a gap and a bar, four quadrants, star, bold "H", two-colour wave, and a hairline ring for warning tests;
  - a demo `script.md` (60 beats, 4 acts, with labels, emphasis and notes);
  - a matching `timings.words.json` (synthetic), a matching SRT, and a character-timestamps JSON for a 10-beat excerpt;
  - 60 placeholder images in three naming variants: `beat_###`, a ComfyUI-style counter, and a set with ComfyUI `prompt` chunks;
  - one style block.
- **Accept:** CI passes. The Studio shell is live on GitHub Pages. `npx hindsight --help` runs.

### M1: Text pipeline in core and CLI

- Script parser, beats, stable IDs and re-import diff, estimates and bands, split and merge, beat sheet read and write, prompt composition, timing parsers (characters, words, SRT/VTT), alignment, subtitle chunking, SRT/VTT/ASS writers, image ordering (all modes plus PNG chunk reader), and the CLI commands.
- **Accept:**
  - The demo script gives 60 beats and 4 acts.
  - `tts.txt` contains no markup.
  - The beat sheet round-trips with an extra column preserved.
  - Alignment against `timings.words.json` gives a 100% match, and beat starts within 1 ms of the truth.
  - Against the SRT, starts are within 150 ms of the truth.
  - With 5% of words deleted from the timings, the match rate is ≥ 95% and every beat still gets a start.
  - Re-import with 2 inserted beats keeps the existing ids, and frozen numbering produces `a` suffixes.
  - Image ordering: `beat_###` → filenameBeat with high confidence. Counter names → counter order. PNG chunk set → promptMatch with all 60 correct. Shuffled `lastModified` with ties → ties flagged.
  - The CLI end-to-end on the samples produces identical files to the core functions.

### M2: Layout and acts

- Mask, palette, exact-N fit, warnings, acts from colours and from the script, re-fit on N change.
- **Accept:**
  - Exactly N tiles for every shape and N ∈ {50, 100, 290, 500}.
  - IoU ≥ 0.6 for the ring and the "H" at N ≥ 100.
  - The hairline ring triggers the warning.
  - Deterministic per seed, and within budget.

### M3: Path, timeline, camera

- Path with jitter, 2-opt and pins (by beat id), move kinds, quality, timeline from every timing source, camera.
- **Accept:**
  - The path is a permutation of all tiles. Acts are contiguous. Pins are honoured and conflicts rejected.
  - Continuity holds (section 10.5).
  - Golden camera trajectory snapshot for the ring at N = 101 with seed 11.

### M4: Studio parity with the mockup

- Viewer, director's view, transport, jump-to, visibility modes, Logo and Layout steps, placeholders.
- **Accept:**
  - The ring sample at N = 101 looks and moves like `reference/hindsight-mockup.html`.
  - The reveal shows the wash and the wordmark.
  - Playwright golden screenshot at the reveal.

### M5: Script, prompts, images, voiceover and subtitles in the Studio

- Steps 1, 2, 5, 6 and 7.
- **Accept:**
  - The demo script, prompts and images go end to end in the UI with no manual mapping.
  - The review screen shows confidence and flags.
  - Replace keeps history.
  - Preview stays within one frame of the audio over 5 minutes.
  - All 7 subtitle presets render, and the style editor changes reflect live.
  - A custom style saves and reloads.
  - The Shorts safe-area guide is shown.
  - SRT, VTT and ASS exports open correctly (ASS validated by a parser test).

### M6: Export

- MP4 (full and range), both aspects, resolutions, fps, bitrate, subtitle burn-in, progress and cancel, streaming to disk, VP9 fallback, slot map PNG, renamed-images zip.
- **Accept:**
  - A Playwright 5-second, 720p range export has the correct duration and frame count.
  - Its frames match `renderFrame` at the same `t`, with subtitles on.
  - Cancel cleans up.

### M7: Persistence, polish, release

- Autosave, save and open, migrations, camera presets, tooltips, empty and error states, accessibility, README with a reveal GIF, `docs/pipeline.md` (including the ComfyUI batch example and the external aligner notes), `docs/formats.md`, CONTRIBUTING, Code of Conduct, issue templates, and `v1.0.0` on GitHub Pages and npm.
- **Accept:**
  - Reload restores everything.
  - Save and open in a fresh profile restores it exactly.
  - Lighthouse accessibility score of at least 90.
  - The README quickstart works from a clean clone.

---

## 18. Test cases (minimum)

**Script**
- Acts, beats, labels, emphasis ranges after markup removal, notes, no `##`, stray Markdown, CRLF.

**Estimates**
- Number words counted.
- Bands and warnings.
- Split at the sentence nearest the middle.
- Merge only within an act.

**Re-import**
- Insert, delete, edit and reorder beats. IDs kept on changes. Frozen suffix numbering. Renumber all.

**Beat sheet**
- Commas, quotes and newlines in text.
- Unknown columns preserved.
- Match by `beat_id`, falling back to `number`.

**Timing**
- Character-to-word grouping.
- WhisperX and plain arrays.
- SRT and VTT edge cases (BOM, overlaps, tags).
- Alignment with insertions, deletions, number variants and a 3,500-word performance case.

**Subtitles**
- `maxChars` and `maxLines` respected.
- No cue crosses a beat. No split inside emphasis.
- `minCue` merges.
- Word mode grouping.
- SRT, VTT and ASS output validity.
- Karaoke `\k` totals equal the cue duration.

**Images**
- Every naming pattern, including counters that must not be treated as beat numbers.
- PNG chunk parsing for ComfyUI and A1111.
- Prompt match ambiguity rejected.
- Ties flagged.
- Duplicates by SHA-1.
- Start-at-beat batches.
- Aspect warnings.

**Layout, path, timeline, camera and render**
- As in M2–M4: exact N, warnings, permutation, acts, pins, continuity, golden frames.
- Golden frames for each subtitle preset at 16:9 and 9:16.

**Export**
- Duration and frame count. The first and last frames match `renderFrame`.

---

## 19. Later (not in v1)

- In-browser forced alignment from raw audio (for example a WASM speech model).
- A direct ComfyUI API client in the Studio (send prompts, watch outputs, auto-import).
- Muxing the voiceover into the export.
- A subtitles-only transparent overlay export (WebM with alpha).
- Hero tiles: variable tile sizes for key beats.
- Rendering from the command line, and keyframe export for After Effects, DaVinci Resolve or Blender.
- Stroke-order paths for letterforms. Several logos per video.

---

## 20. Open-source hygiene

- MIT licence. `THIRD_PARTY_NOTICES.md` generated at build time. Font licences included.
- Samples are generic shapes only, never real company logos. The README notes that users are responsible for their own use of trademarks.
- No telemetry. Fonts are self-hosted, so the app works offline after the first load.
- Semantic versioning, a CHANGELOG, and "good first issue" labels for section 19 items.

---

## 21. The reference mockup

`reference/hindsight-mockup.html` is a single-file prototype. From it, port:

- the brick-laid grid idea (`buildTiles`). Section 8.10 replaces the hard-coded G.
- the segment builder and camera interpolation (`build`, `camAt`, `revealAt`), as the reference for section 10. Its durations are compressed for the demo, so use this spec's defaults.
- the director's view styling, the three visibility modes, the jump-to controls and the caption pill, which is the *Clean pill* subtitle preset.
- the overall look: light board, dot grid, rounded tiles, dark screen-layer chips.

Don't port its scene labels. They're placeholders.

`reference/hindsight-subtitles.html` is the subtitle preset reference. It plays one beat with synthetic word timings in all 7 presets, at 16:9 and 9:16, over scene, busy and light backgrounds, with safe-area guides. Port its `PRESETS` bundles as the defaults (section 12.2). Its chunker is a simplified version of section 12.1, so follow the spec where they differ. Its DOM rendering is only a reference: the product renders subtitles on canvas through `renderFrame`.
