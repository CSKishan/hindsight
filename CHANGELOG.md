# Changelog

All notable changes to Hindsight. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Row-by-row camera path** (`path.order: "rows"`, Studio: Layout and path → Order → Row by row): the top row left to right, then each next row from its leftmost tile, with beat 1 on the top-left tile. Pins still win; the seed is not used. The default (`auto`) is unchanged.
- **End-card templates:** one "To be continued…" design per image style (15), in the bundled fonts, chosen by `reveal.endCardTemplate` (`auto` follows `prompts.imageStyle`; a custom style keeps the red brush arrow, now the `noir` template). `reveal.endCardColour`, `endCardAccent` and `endCardFont` override a template only when changed from their defaults.
- **End-card position:** `reveal.endCardPosition: "bottom-right"` puts a smaller card in the corner, inside the safe area and above the subtitle band, at 9:16 and 16:9. The default stays `center`.
- **Five more image styles:** ukiyo-e woodblock, blueprint drawing, 16-bit pixel art, watercolour sketch and Art Deco poster, each with a sample image (15 in all).
- **Mosaic reveal** (`reveal.shape: "mosaic"`): at the pull-back the tiles shatter into small cells (`reveal.mosaicCells`, default 220), each crossfading to one of the story's images, then cut to the logo's exact outline and tinted, with `reveal.mosaicOutside` around it. The logo reads sharply however few tiles there are, which suits Shorts.
- **Freeze ending and end card:** `reveal.ending: "freeze"` ends on the last beat with a slow push and a darken, and no pull-back (for a Part I). `reveal.endCardText` (for example "To be continued…") draws a brush-style card with a red arrow from the moment `reveal.endCardCue` is spoken, or when the voice ends. Both are under Ending in step 5.
- **Sound in the video:** the voiceover and an optional **music bed** are mixed into the export (AAC, 48 kHz stereo). The music loops, dips under the voice using the timing file, and fades in and out. Levels are set under Mix in step 6, and the preview plays the same mix.
- **Scene check:** every beat's scene is checked for detail (35–90 words) and the scene rules (no style words, negatives, readable text, names or near-copies), in the Prompts step and with the MCP tool `check_scenes`.
- **Style samples:** a picture of each image style (the same scene and seed, made with Krea 2 Turbo) on picker cards in the Prompts step, in the writing guide, and from `list_image_styles` with `previews: true`. **View** (or a double-click) opens a sample at full size (2048×1152), with ← and → to compare styles and **Use this style**.
- **10 built-in image styles** (documentary, archival, mid-century, editorial vector, clay diorama, oil painting, ligne claire, noir, risograph, paper cut-out), written for Krea 2 Turbo: medium, then scene, then look. Switching the style redraws every prompt from the same scenes.
- **prompts.jsonl** now carries a fixed `seed` per beat, the suggested `width` and `height` (2048×1152) and the `style`; **New seeds** changes them all. There's also a readable **prompts.md** brief.
- **Uniform reveal:** straight rows of tiles, cut to the logo's exact outline and tinted with its exact colours as the camera pulls back, for straight-edged logos. **Free** (the original) stays the default.
- **Thumbnail export:** the finished reveal at 1280×720 with a title beside or below the logo.
- **Channel profiles:** save a project's look and apply it to any other project (header, or `save_profile` and `apply_profile`).
- **Writing guide** (`docs/writing.md`): the script format, a structure for company stories, scene rules and the image styles.
- **MCP:** `check_script`, `list_image_styles`, `set_image_style`, `load_music`, `save_profile`, `apply_profile`, `export_thumbnail`, `show_studio` (the Studio in a window you can watch and edit) and `build_video` (a whole video from a recipe); the `write_script` and `make_episode` prompts; the writing guide as a resource.
- **One-command builds:** `hindsight render recipe.json` (or `hindsight-mcp render`) makes the video, thumbnail, captions and project from a recipe, without Claude.
- **CLI:** `hindsight prompts --image-style <id> --md prompts.md --seed-salt N`.
- **MCP server** (`packages/mcp`, `hindsight-mcp`): make videos from Claude Desktop, Claude Code or any MCP client. It has 22 tools (script to rendered MP4, frame previews as images, save and open), a `make_video` prompt, and the guides as resources. It renders with the real Studio in a headless Chrome or Edge, entirely on your computer.
- **User guide** (`docs/guide.md`) and **MCP guide** (`docs/mcp.md`).
- **Help section in the Studio:** the guides, with search and a table of contents, under Help in the sidebar and header. Sections can be linked (`#help/guide/step-5-images`).
- A "How to use this step" panel on every step, linking to its Help section.
- **New logo:** an "H" of brick-laid tiles with the camera's tile lit, in the header and as the favicon.
- **`vercel.json`** (at the root and in `apps/studio`) for deploying the Studio on Vercel, live at <https://studio-hindsight.vercel.app>.

### Changed

- **Tall tiles for 9:16 videos:** the tile shape follows the video format, so a Short's scenes fill the phone screen instead of sitting in small wide boxes. `prompts.jsonl` carries `"aspect":"9:16"` and 1152×2048, and the built-in prompts ask for a "Tall 9:16 portrait" composition (new `{composition}` placeholder). **Tile shape** in the Layout step (`layout.tileShape`) follows the video by default, or pins 16:9 or 9:16. Recipes set `video.aspect` before the layout and images. An older 9:16 project opens with tall tiles; pick Wide 16:9 to keep its look.

### Removed

- GitHub Pages deployment (the workflow and the site). The Studio deploys on Vercel.

### Fixed

- **Video bitrate:** the Bitrate setting (and the 192 kbps audio) was handed to the encoder as a relative quality factor, so exports came out near maximum quality whatever was chosen: an 80 s, 1080p Short was 651 MB at 8 Mbps. The setting is now honoured (the same Short is 64 MB), and a test checks it.

## [1.0.0] - 2026-11-28

The first release: the Studio on GitHub Pages, and the CLI built from source.

### Studio

- **Script:** import script.md or beats.csv, the beat sheet table with real or estimated durations, inline split and merge, the re-import diff with stable beat ids, frozen numbering, and beats.csv and tts.txt exports.
- **Prompts:** the style block, the template, per-beat scenes and overrides, a live preview, a scene import from beats.csv, and prompts.jsonl and prompts.txt exports.
- **Logo:** SVG, PNG or WebP by upload, paste or URL; the mask, the palette, the colour count and the background colour.
- **Layout and path:** exactly one tile per beat in the logo's shape, legibility warnings, acts from logo colours or the script, act order, pins by drag-and-swap, path quality and Re-plan.
- **Images:**
  - bulk import with automatic ordering (beat numbers in names, embedded ComfyUI and A1111 prompts, generator counters, file times);
  - a review screen with confidence badges and flags;
  - drag to assign or swap, replace with history, shifts and an unassigned tray;
  - mapping.csv and a zip of renamed copies.
- **Voiceover and timing:**
  - character, word, SRT or VTT timings aligned to the script, with the match rate and unmatched passages;
  - speaking-rate calibration;
  - the audio clock drives the preview.
- **Subtitles:**
  - seven presets (Clean pill, Outline bold, Karaoke, Pop words, Lower third, Typewriter, Minimal) for 16:9 and 9:16;
  - a full style editor, custom styles saved in the browser and as JSON, and user fonts;
  - the safe-area guide;
  - SRT, VTT and ASS exports.
- **Camera and reveal:**
  - Calm, Default and Lively presets, and move timings;
  - visibility modes (all, appear, sealed);
  - the wash, the wordmark and the mid-video peek.
- **Export:**
  - H.264 MP4 (or VP9 WebM) from 720p to 2160p at 24–60 fps, the whole video or a range;
  - subtitle burn-in;
  - streaming to disk, progress and cancel;
  - the slot map PNG.
- **Projects:** autosave in the browser, Save and Open as `.hindsight` files, versioned migrations, and New project with confirmation.
- **Interface:** keyboard shortcuts, tooltips from the settings reference, error recovery, and a Lighthouse accessibility score of 100 on every step.

### CLI

- `hindsight beats`, `prompts`, `align`, `images` and `check`, sharing the Studio's core. The CLI writes new files and never changes its inputs.
