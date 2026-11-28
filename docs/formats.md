# File formats

Every file Hindsight reads or writes. Text files are UTF-8. Hindsight never changes your files: it always writes new ones.

- [script.md](#scriptmd)
- [beats.csv](#beatscsv)
- [tts.txt](#ttstxt)
- [prompts.jsonl and prompts.txt](#promptsjsonl-and-promptstxt)
- [Timing files](#timing-files)
- [Images](#images)
- [mapping.csv](#mappingcsv)
- [Subtitles: SRT, VTT and ASS](#subtitles-srt-vtt-and-ass)
- [Subtitle style JSON](#subtitle-style-json)
- [The project file (.hindsight)](#the-project-file-hindsight)
- [Channel profile](#channel-profile)
- [recipe.json](#recipejson)
- [Video, thumbnail and slot map](#video-thumbnail-and-slot-map)

## script.md

```markdown
# The Lamp at Gull Point ← optional title (the first H1)

## The rock ← act break; the text is the act name

In 1871, a stone tower rose on a bare rock off the coast of Gull Point. [[1871]]
← a blank line starts a new beat
The village counted **thirty-one** wrecks in a single century.

> A wooden hull splintering on black rocks at night. ← a note, not spoken
```

| Markup                     | Meaning                                                               |
| -------------------------- | --------------------------------------------------------------------- |
| blank line                 | starts a new beat                                                     |
| `## Name`                  | starts a new act (without any, the whole script is one act)           |
| `[[text]]`                 | a label (a year or place) shown as a subtitle chip; not spoken        |
| `**word**`                 | emphasis; the markers are removed and the range is kept for subtitles |
| `> line`                   | a note for the beat; not spoken                                       |
| other Markdown, `<!-- -->` | reduced to plain text; comments are ignored                           |

Beat ids are stable: editing a beat's wording keeps its id, so its images, pins and scene stay attached when you re-import the script.

## beats.csv

RFC 4180 CSV with a header row. Hindsight writes these columns:

| Column           | Contents                                                                     |
| ---------------- | ---------------------------------------------------------------------------- |
| `beat_id`        | stable id, e.g. `b_7f3a2c`                                                   |
| `number`         | display and filename number: `37`, or `37a` for a beat inserted while frozen |
| `act`            | act name                                                                     |
| `act_colour_hex` | the act's colour                                                             |
| `text`           | spoken text, markup removed                                                  |
| `label`, `notes` | from `[[…]]` and `>` lines                                                   |
| `scene`          | what the image shows (you fill this in)                                      |
| `prompt`         | a full prompt that overrides the template for this beat (optional)           |
| `words`          | spoken word count (numbers count as spoken: 1871 is 4 words)                 |
| `est_seconds`    | estimated duration                                                           |
| `start`, `end`   | seconds in the voiceover; blank until a timing file is loaded                |
| `image_file`     | the image placed on this beat                                                |
| `tile_id`        | the tile this beat sits on                                                   |

On import, Hindsight reads `scene`, `prompt` and `image_file` into existing beats, matching rows by `beat_id`, or by `number` when there are no ids. With no script loaded, `text`, `act`, `label` and `notes` create the beats. **Any extra columns are kept** and written back on export.

## tts.txt

The spoken text of each beat, one beat per paragraph, with an extra blank line between acts. There are no labels, notes or markup. Give exactly this text to the voice tool so the timings align.

## prompts.jsonl and prompts.txt

One JSON object per line, in beat order:

```json
{
  "beat_id": "b_7f3a2c",
  "number": "37",
  "filename_prefix": "beat_037",
  "prompt": "…",
  "aspect": "16:9",
  "act": "The garage",
  "act_colour_hex": "#f0b429",
  "seed": 3021840721,
  "width": 2048,
  "height": 1152,
  "style": "documentary"
}
```

- `seed`: a 32-bit seed fixed per beat (from its id and the project's seed salt), so generating again gives the same image. **New seeds** changes the salt, and so every seed.
- `aspect`, `width`, `height`: the image shape and the suggested size. They follow the tile shape, which follows the video format: `16:9` and 2048×1152 for a 16:9 video, `9:16` and 1152×2048 for a 9:16 video (a Short). Set the video format **before** you export the prompts. A size you set yourself under `prompts.width` and `prompts.height` is kept.
- `style`: the built-in image style in use, or `custom`.

With your own style block the prompt comes from the template (`{style}\n\n{scene}` by default); a built-in style uses `{medium} {scene}` then `{look}` and a framing sentence, unless you changed the template. The placeholders are `{style}`, `{medium}` (the style's first sentence), `{look}` (the rest), `{scene}`, `{text}`, `{label}`, `{act}`, `{act_colour_hex}`, `{act_colour_name}`, `{number}` and `{notes}`. A beat with no scene uses `{text}`.

`prompts.txt` has the same prompts, one per line. `prompts.md` is a readable brief: per act, each beat's number, label, file name, seed, spoken line, scene and full prompt.

## Timing files

| Kind                 | Shape                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Character timestamps | `{ "characters": [...], "character_start_times_seconds": [...], "character_end_times_seconds": [...] }`, bare or inside an `alignment` object |
| WhisperX words       | `{ "segments": [ { "words": [ { "word", "start", "end" } ] } ] }` (or `word_segments`)                                                        |
| Plain word array     | `[ { "word" or "text", "start", "end" } ]`                                                                                                    |
| SRT or VTT           | cue timings; word times inside a cue are interpolated by character                                                                            |

SRT and VTT may use `,` or `.` before the milliseconds, a BOM, CRLF, multi-line cues and tags. Hindsight cleans them up (sorting cues, clipping overlaps, dropping empty cues) and reports what it fixed.

## Images

PNG, JPEG or WebP. Hindsight reads each image's name, size, modified time, SHA-1 and PNG text chunks:

- ComfyUI's `prompt` chunk (the prompt graph; the text of the text-encode nodes);
- A1111 or Forge's `parameters` chunk (the text before `Negative prompt:`).

Names it understands:

- `beat_037.png`, `beat-37a.png`, `037_lighthouse.png`: a beat number;
- `Name_00042_.png`: a generator counter, which is never read as a beat number.

## mapping.csv

```
beat_id,number,image_file,order_mode,confidence
b_7f3a2c,37,render_xkq.png,promptMatch,high
,,extra.png,unassigned,
```

`order_mode` is one of `filenameBeat`, `promptMatch`, `counter`, `modifiedTime` or `manual`. Unassigned images are listed at the end.

## Subtitles: SRT, VTT and ASS

- **SRT:** plain text with emphasis markers removed, one entry per cue. Cues never cross a beat boundary.
- **VTT:** `WEBVTT`; emphasis may be kept as `<b>`.
- **ASS:** the active style as an ASS style (font, size, colours, outline, shadow, alignment, margins). Emphasis becomes inline colour overrides, and Karaoke adds `\k` timings that sum to each cue's length.

## Subtitle style JSON

A custom style exported from step 7. It is a JSON object (or an array of them) with the properties of SPEC §12.3. Sizes are percentages of the frame height. Colours are hex values, or `"act"` for the current act's colour. Values that differ between 16:9 and 9:16 are written `{ "16:9": 4.6, "9:16": 2.55 }`. A file that leaves out a required property gets Clean pill's value for it, so short or older files still import.

```json
{
  "id": "custom-1",
  "name": "Loud pill",
  "basedOn": "clean-pill",
  "font": "DM Sans",
  "weight": 700,
  "case": "upper",
  "…": "…"
}
```

## The project file (.hindsight)

A zip archive:

```
project.json              the project (below)
script/script.md          the script (or beats.csv) as imported
logo/logo.png             the logo as uploaded (SVG, PNG or WebP)
images/img_1a2b3c.png     every image, by id, including replaced images kept in history
timing/timings.json       the timing file as loaded
audio/voiceover.mp3       the voiceover, if loaded
audio/music.mp3           the music bed, if loaded
fonts/MyFont.ttf          uploaded fonts
```

`project.json` has `format: "hindsight"` and `version: 1`. It also holds:

- the name, the seed and every setting;
- the beats and acts, the style block, pins, the act order and act colours;
- the images (id, file name, beat, size, time, SHA-1, ordering mode and confidence, history);
- the timing words, custom subtitle styles and font names;
- the view (step, time and toggles).

Paths in `file` fields point into the zip. Layout, path, timeline and cues are not stored: they're recomputed from the project and its seed, so they come out identical.

**Versions:** files from older versions are upgraded step by step when opened. Files from a newer Hindsight are refused with a message to update. A damaged file is refused with the part that's wrong.

**Autosave:** the same project lives in your browser. `project.json` is kept in IndexedDB, and the files in the Origin Private File System (or IndexedDB where that isn't available). It saves one second after each change. **New** clears it, after asking.

## Channel profile

A JSON file that carries a channel's look from project to project (header → **Save profile** and **Apply profile**, or `save_profile` and `apply_profile` from Claude):

```json
{
  "format": "hindsight-profile",
  "version": 1,
  "name": "Rise and Fall",
  "description": "Company stories, documentary look",
  "settings": {
    "camera": { "fill": 0.78 },
    "reveal": { "shape": "uniform", "washStrength": 0.95 },
    "prompts": { "imageStyle": "documentary" },
    "audio": { "musicGain": -18, "duck": 12 },
    "subtitles": { "style16x9": "clean-pill" },
    "export": { "resolution": "1080p", "fps": 30 }
  },
  "styleBlock": "Only when prompts.imageStyle is custom…",
  "subtitleStyles": []
}
```

`settings` holds any setting groups, partly or fully; applying a profile changes only the keys it has. Per-video settings are never saved in or applied from a profile: `reveal.wordmarkText`, `reveal.anchorBeat`, `export.range` and `palette.colourCount`. `subtitleStyles` carries the custom subtitle styles the settings use. Invalid values are refused with the setting that's wrong.

## recipe.json

Everything needed to build one video, for `build_video` (Claude) or `hindsight render recipe.json` (no Claude). Relative paths resolve against the recipe's folder.

```json
{
  "name": "Google: the rise",
  "profile": "../channel/profile.json",
  "script": "script.md",
  "logo": "logo.svg",
  "images": "renders/",
  "voiceover": "voice.mp3",
  "timing": "voice.json",
  "music": "../channel/music/bed-01.mp3",
  "image_style": "documentary",
  "camera": "calm",
  "subtitles": { "16:9": "clean-pill" },
  "settings": { "reveal": { "wordmarkText": "Google", "shape": "free" } },
  "files": { "dir": "out", "include": ["subtitles.vtt", "prompts.md"] },
  "thumbnail": { "path": "out/thumbnail.png", "layout": "left", "title": "How Google won the web" },
  "video": { "path": "out/google.mp4", "resolution": "1080p", "fps": 30 },
  "project": "out/google.hindsight",
  "strict": true,
  "overwrite": false
}
```

Only `script` and `logo` are required. The steps run in this order: new project, profile, script, logo, image style, images, voiceover, timing, music, camera, subtitles, settings; then the checks, the text files, the thumbnail, the video and the project. With `strict`, it stops before writing anything if beats have no image, the voice matches under 90% of the script, or the logo reads poorly; otherwise those are reported as warnings (exit code 1 on the command line). `images` can be one path or a list; `image_order` picks the ordering mode (default `auto`). `video` also takes `aspect`, `bitrate_mbps`, `start`, `end` and `burn_subtitles`.

## Video, thumbnail and slot map

- **Video:** H.264 in MP4 (or VP9 in WebM where the browser has no H.264 encoder). It has a key frame every 2 seconds. Frame _i_ of a range starting at _s_ shows the moment _s + i/fps_. The sound is the voiceover and the music bed, mixed with the `audio` settings, as AAC (Opus where AAC isn't available) at 48 kHz stereo, 192 kbps; with neither loaded, or both switched off, the video is silent.
- **Thumbnail:** a PNG (1280×720 by default) of the finished reveal, with the logo on the left, right or centre and an optional title in the wordmark font.
- **Slot map:** a PNG of the director's view, 4096 px on the long side, with every tile's beat number, the acts and the whole path.
