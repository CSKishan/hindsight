# User guide

How to make a video with the Hindsight Studio, step by step. For how Hindsight fits with your voice and image tools, see [the pipeline guide](pipeline.md). For file formats, see [formats](formats.md). To drive Hindsight from Claude instead, see [the MCP guide](mcp.md).

- [Getting started](#getting-started)
- [The screen](#the-screen)
- [Step 1: Script](#step-1-script)
- [Step 2: Prompts](#step-2-prompts)
- [Step 3: Logo](#step-3-logo)
- [Step 4: Layout and path](#step-4-layout-and-path)
- [Step 5: Images](#step-5-images)
- [Step 6: Voiceover and timing](#step-6-voiceover-and-timing)
- [Step 7: Subtitles](#step-7-subtitles)
- [Step 8: Camera and reveal](#step-8-camera-and-reveal)
- [Step 9: Export](#step-9-export)
- [Saving and opening projects](#saving-and-opening-projects)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Tips and troubleshooting](#tips-and-troubleshooting)

## Getting started

Open the Studio (the hosted copy, or `pnpm dev` and http://localhost:5173). Use a recent Chrome or Edge, which can export H.264 MP4. Other browsers work for everything except possibly the export.

To look around first, click **Load the ring sample** in the empty viewer. It loads a ring-shaped logo with 101 placeholder beats, and plays like the reference mockup. Press Space to play.

To make your own video, work through the nine steps in the sidebar, top to bottom. You can go back to any step at any time, and later steps update straight away.

Your work saves itself in this browser. To keep a copy or move it to another computer, use **Save** in the header.

## The screen

- **Header:** the project name, **Save**, **Open** and **New**, and when the project was last saved.
- **Sidebar:** the nine steps.
- **Step panel:** the controls for the current step.
- **What the viewer sees** (from step 3): the video as it will look. Below it are play and pause, Restart, the seek bar and the speed (1×, 2×, 4×). The chips at the top show the current act and camera move; they aren't in the video.
- **Director's view:** the whole board. Tiles are coloured by act and pale until visited. The travelled path is solid and the path ahead dashed, and the black rectangle is the camera. Click a tile to jump to its beat. Drag a tile onto another to swap them.
- **Preview controls:** how unreached tiles look, the tile fill, and Jump to (Opening, Nudge, Glide, Act change, Pull-back, Reveal).

Hover over a setting to see what it does. **Help** (in the sidebar and the header) opens these guides inside the Studio, with search. Each step's **How to use this step** panel links to its section here.

## Step 1: Script

1. Click **Import script.md or beats.csv**, or drop the file on the panel.
   - Write the script as one paragraph per beat, with `## Act name` to start each act. Add `[[1998]]` for a year or place label, `**word**` for emphasis, and `> note` for notes to yourself. The [format](formats.md#scriptmd) has the details.
   - No script yet? Use **Use the demo script**, or placeholder beats (for example 101 beats in 4 acts) to try a logo first.
2. Check the beat table. Each row shows the beat's number, act, text, word count and duration: estimated (marked "est.") until a voiceover is aligned, real after.
3. Fix the warnings. A beat under 2 s flashes by: click **Merge with next**. A beat over 8 s holds too long: click **Split**, which splits at the sentence nearest the middle. Aim for 3–6 s per beat.
4. Export **tts.txt** for your voice tool, and **beats.csv** if you want to fill in scenes in a spreadsheet.

**Changing the script later:** import the new version. Hindsight shows what changed (changed, added and removed beats) before applying it. Beats keep their identity through edits, so their images, pins and scenes stay attached. Images of removed beats go to the Unassigned tray.

**Numbers:** once images arrive, beat numbers freeze, so `beat_037.png` keeps matching beat 37. A beat inserted later becomes `37a`. **Renumber all** re-sequences them, after asking.

## Step 2: Prompts

1. Pick an **image style**: one of the 15 built-in styles (documentary photo, archival black and white, mid-century flat, editorial vector, clay diorama, oil painting, ligne claire comic, noir graphic novel, risograph print, paper cut-out, ukiyo-e woodblock, blueprint drawing, 16-bit pixel art, watercolour sketch, Art Deco poster), or **My own style block**. The built-in styles are written for Krea 2 Turbo: the medium first, then the scene, then the look. **Edit a copy as my own** turns a built-in style into your own block to adjust.
2. With your own block, write one paragraph that fixes the look of every image: the medium first, then light, palette and texture. **Use the sample style block** shows an example.
3. Adjust the **template** if you like. Placeholders are listed above the field; `{medium}` is the style's first sentence and `{look}` the rest.
4. Pick a beat under **Preview beat**, write its **scene** (what the image shows), and watch the composed prompt update. Scenes say _what_ is in the picture, never _how_ it's drawn, so switching the style redraws the whole video; the [writing guide](writing.md#scenes-what-each-image-shows) has the rules. A beat without a scene uses its spoken text, and gets flagged.
5. Use **Prompt override** to replace the template for a single beat.
6. Already have scenes in `beats.csv`? **Import beats.csv with scenes**: rows are matched by beat id, else by number.
7. Open **Scene check** at the bottom: it lists beats whose scene is missing or thin (under 35 words), or that use style words, negatives, readable text, names or near-copies. Click a beat to open it.
8. Export **prompts.jsonl** (for batch generation: per beat a `filename_prefix` such as `beat_037`, a fixed `seed`, and the image size), **prompts.md** (a readable brief to review before generating) or **prompts.txt**. **New seeds** gives every beat a fresh seed for a new batch from the same prompts.

## Step 3: Logo

1. **Upload a logo** (SVG, PNG or WebP), drop it on the panel, paste SVG markup, or load it from a URL. Some sites block downloads from other pages; save the image and upload it instead.
2. Check the **mask**: dark is inside the logo. Hindsight uses transparency when the logo has it, otherwise the colour around the edge as the background.
   - Wrong background? Pick the right one with **Background**.
3. Check the **palette**. With **Colours** on Auto, Hindsight finds the logo's colours itself; set a number if it merges or splits colours wrongly.

## Step 4: Layout and path

- **Tiles:** there is exactly one tile per beat, in the shape of the logo.
- **Tile shape:** **Follow the video** (the default) makes the tiles, and the images you generate, wide 16:9 for a 16:9 video and tall 9:16 for a 9:16 video, so a Short's scenes fill the phone screen. Pick **Wide 16:9** or **Tall 9:16** to keep one shape whatever the video format. Choose the video format (step 8 or 9) before you export the prompts.
- **Legibility:** how well the tiles trace the logo. Below the warning level, the logo will be hard to read at the reveal: use fewer beats or a bolder logo. The panel also says how wide each tile is at the reveal in 1080p.
- **Acts come from:**
  - **Logo colours:** each colour region is one act, in clockwise order from 12 o'clock. The panel lists how many beats each act gets ("Act 1: 13 beats"). Write the script to fit, or reorder the acts with the arrows.
  - **The script:** your `##` acts in order along one path. Each act takes the colour most of its tiles have, and you can change it.
- **Path:** the camera visits every tile once, in script order. **Re-plan** tries another path (new seed). The quality line shows the average move and the number of long moves (drawn red with a flag in the director's view). **Order:** **Auto** finds the shortest path; **Row by row** reads the board like a page (the top row left to right, then each next row from its left end, so beat 1 is the top-left tile), which makes the final pull-back show the order the story took. Row by row ignores the seed, keeps your pins, and doesn't flag the jump back to the start of each row as a long move.
- **Pins:** drag a tile onto another in the director's view to swap them; both beats are then pinned. Remove pins here.

## Step 5: Images

1. Click **Select images** or **Select a folder**, or drop files or a folder on the panel.
2. Leave **Order by** on Auto. Hindsight tries, in turn:
   - a beat number in the file name (`beat_037.png`);
   - the prompt saved inside the image (ComfyUI, A1111 or Forge);
   - a generator counter (`Name_00042_.png`);
   - the file time.
     To import a batch for beats 37 onward, set **Start at beat**.
3. Review the filmstrip:
   - **Badges** show how each image was placed and how sure Hindsight is: name, prompt, counter, time or manual, with high, medium or low confidence.
   - **Flags:** _tie_ (file times too close to be sure of the order), _duplicate_ (same file as another), _unclear_ (prompt matched no beat clearly), _will be cropped_ (not the tile shape, 16:9 or 9:16).
   - **Gaps** are beats without an image, with a dashed red border.
4. Fix anything:
   - Drag an image onto a beat; dragging between beats swaps them.
   - Drop a new file on a beat, or click ⟳, to **replace** its image. The old one stays in the beat's history (⏱), where **Restore** brings it back.
   - **→ / ←** shifts every image after a beat right or left, which fixes a batch that's off by one.
   - **⤓** sends an image to the Unassigned tray. Tray images have a "Place on beat" menu.
5. Export **mapping.csv**, or **Download renamed set** for copies named `beat_037.png` and so on. Your originals are never changed.

## Step 6: Voiceover and timing

1. **Load audio** (MP3, WAV, M4A…). Playback then follows the audio exactly, and the voiceover goes into the exported video.
2. **Load timing file:** word or character timestamps (JSON) from your voice tool or an aligner, or SRT or VTT subtitles. The [pipeline guide](pipeline.md#2-record-or-generate-the-voiceover-with-timestamps) explains how to get them.
3. Read the report:
   - The **match rate** should be above about 90%.
   - **Unmatched passages** are listed; click one to jump to its beat.
   - Hindsight also measures the voice's real speed and offers **Use N wpm for future estimates**.
4. **Load music** for a music bed. It loops under the voice, dips while the voice speaks (it uses the timing file to know when), and fades in at the start and out at the end.
5. Under **Mix**, set the voice and music levels, how far the music dips under the voice, and the fades. The preview plays the same mix. Untick **Voice in the video** or **Music in the video** to leave one out of the export.

Without a timing file, beats are timed from estimates (or a fixed hold, set in step 8).

## Step 7: Subtitles

1. Choose **16:9** or **9:16**. Each aspect keeps its own style.
2. Pick a preset:
   - **Clean pill:** white on a dark pill, with the year chip.
   - **Outline bold:** heavy outlined text.
   - **Karaoke:** each word lights up as it's spoken.
   - **Pop words:** 1–3 big words at a time, for Shorts.
   - **Lower third:** a bar with an act-colour stripe.
   - **Typewriter:** mono text typed in sync.
   - **Minimal:** small text with a soft shadow.
3. Open **Style editor** to change anything: font, weight, size, case, emphasis, highlight, stroke and shadow, box, label chip, position, safe area, cue length and animation. The first change makes a **custom style** ("Custom (based on Clean pill)"). Name it, export it as JSON, or import one. Custom styles are kept in this browser.
4. **Add a font** to use your own TTF, OTF or WOFF2.
5. Turn on **Show the safe-area guide** to see the area the Shorts interface covers (9:16) or the 5% title-safe margin (16:9).
6. Export **SRT**, **VTT** or **ASS**. For YouTube long-form, upload the VTT as captions. For Shorts, burn subtitles in at export. Don't do both.

## Step 8: Camera and reveal

- **Camera feel:** Calm, Default or Lively set the move timings together. Changing any of them makes it Custom.
- **Camera:**
  - tile fill (how much of the frame a tile fills; lower shows neighbours at the edges);
  - push-in during holds;
  - easing;
  - preview aspect.
- **Moves:** how long nudges (to a neighbour), glides (a few tiles) and swoops (between acts) take, and how far the camera lifts out mid-move.
- **Tiles the camera hasn't reached:**
  - already on the board;
  - appearing on arrival;
  - sealed grey cards until visited.
- **Reveal:**
  - **Logo shape:** **Free** lets the tiles alone make the shape, in brick-laid rows; it suits curved logos. **Uniform** lays the tiles in straight rows and, as the camera pulls back, cuts them to the logo's exact outline and tints them with its exact colours, over the logo itself, so the end frame is the real mark. Use it for straight-edged logos (squares, bars, letters). **Mosaic** shatters the tiles into small cells of the story's images at the pull-back, cut to the exact logo; it reads sharply with few tiles (Shorts). Mosaic cells sets how many.
  - **Ending:** **Logo reveal**, or **Freeze** (no pull-back: the last beat holds and darkens, for a Part I). **End card** shows text such as "To be continued…", from the moment the **Cue word** is spoken (or when the voice ends) to the end of the video, through any pull-back. **Template** picks its design: **Auto** matches the image style (a pixel banner for pixel art, a white-line stamp for blueprint, a red cartouche and seal for ukiyo-e, a gold plaque with sunburst fans for Art Deco, a wash and pencil outline for watercolour, and so on; a custom style gets the red brush arrow), or choose any of the 15. **Position**: **Centre**, or **Bottom right**, in the corner: above the subtitles while they show, then gliding down into the corner as they fade, in both formats. **Accent** overrides the template's accent colour once you change it. All 15 at 9:16, bottom right: [docs/endcard-templates.png](endcard-templates.png).
  - **Pull-back** and **End hold** set how long the camera takes to rise and how long the whole logo stays up.
  - **Wash** sets how strongly tiles take on the logo's colours (or the act colours).
  - **Margin** sets the space around the logo.
- **Wordmark:** text shown under the logo at the end, with its colour and weight. Leave the text empty to hide it.
- **Peek and timing:**
  - an optional 3-second glimpse of the logo mid-video;
  - how beats are timed without a voiceover (estimated from the words, or a fixed hold).

## Step 9: Export

1. Choose the **aspect**, **resolution** (720p to 2160p), **frame rate** and **bitrate**.
2. Choose **The whole video** or **A range** (in seconds; it starts at the playhead). A range is handy for checking a passage.
3. Tick **Burn in subtitles** if you want them in the picture.
4. With **Write straight to a file as it renders** (Chrome or Edge), pick where to save, and the video streams to disk. Otherwise it's built in memory and downloaded; for long videos in that case, export in ranges.
5. Click **Export video**. Progress shows the frame count and the time left, and **Cancel** stops cleanly.

The video has sound: the voiceover and the music bed from step 6, mixed as set there (AAC in MP4, 48 kHz stereo). The summary above the button says what's included.

Under **Other exports**: the beat sheet, a **slot map PNG** (every tile numbered, at 4096 px), subtitles, prompts, the image mapping and the renamed images.

Under **Thumbnail**: the finished reveal at 1280×720, with the logo on the left, right or centre and an optional **title** beside or below it.

## Channel profiles

A channel's videos should look and sound alike. **Save profile** (in the header) saves this project's look as a JSON file: camera, subtitles (including custom styles), reveal shape, image style or style block, sound mix, visibility and export settings. **Apply profile** puts it on another project. Per-video things (the wordmark text, the export range, the anchor beat, the logo's colour count) are never saved in or overwritten by a profile.

## Saving and opening projects

- **Autosave:** everything is saved in this browser a second after each change, including images, audio and fonts. Reopening the Studio brings it all back.
- **Save** downloads a `.hindsight` file containing the whole project. **Open** loads one on any computer, and asks first if a project is already loaded.
- **New** starts over, after asking. Your saved subtitle styles stay.
- Links that load samples (`?sample=…`) never touch your autosaved project.

## Keyboard shortcuts

| Key           | Does                                                                       |
| ------------- | -------------------------------------------------------------------------- |
| Space         | Play or pause                                                              |
| ← / →         | Previous or next beat (← first goes back to the start of the current beat) |
| Shift + ← / → | Previous or next act                                                       |
| Home / End    | Start / the reveal                                                         |

Shortcuts are off while you type in a field.

## Tips and troubleshooting

- **Write to the logo.** In logo-colour mode, each colour region holds a fixed number of beats. Check step 4's act sizes before writing the script.
- **Bold logos read best.** Thin strokes need many small tiles; the legibility score tells you early.
- **Generate images after the beats settle.** Split and merge first. Ids stay stable, but numbers in filenames are easiest when nothing moves.
- **Images one off?** Use shift → / ← from the first wrong beat.
- **Low match rate?** The voiceover doesn't follow the script. Check the unmatched passages, then fix the script and re-import it, or re-record.
- **Export fails or says the browser can't encode video?** Use a recent Chrome or Edge. The Export step says which codec your browser will use.
- **Something broke?** The panel offers **Save a copy** and **Reload**. Your work is autosaved.
