# Using Hindsight from Claude (MCP)

Hindsight includes an MCP server, so Claude can make videos for you: load your script and logo, write scene descriptions and prompts, place your images, sync to the voiceover, choose the look, show you frames, and render the MP4. It works with Claude Desktop, Claude Code and any other MCP client.

Everything runs on your computer. The server is a local process that Claude talks to over stdio. It renders with the real Studio inside a headless Chrome or Edge, so frames and videos are exactly what the web app would make. It sends nothing over the internet.

## Set up

You need:

- Node 20.19 or later;
- Chrome or Edge installed (or Chromium; see [Choosing the browser](#choosing-the-browser));
- this repository, built.

```sh
git clone https://github.com/CSKishan/hindsight.git
cd hindsight
pnpm install
pnpm build          # builds the Studio, the CLI and packages/mcp/dist/hindsight-mcp.js
```

The server is `packages/mcp/dist/hindsight-mcp.js`, with the built Studio next to it in `packages/mcp/studio/`. In the examples below, replace `/path/to/hindsight` with where you cloned the repository.

### Claude Code

```sh
claude mcp add hindsight -- node /path/to/hindsight/packages/mcp/dist/hindsight-mcp.js
```

Add `--scope user` to use it in every project. To have relative paths resolve against a particular folder, add `-e HINDSIGHT_WORKDIR=/path/to/your/video-folder` (by default they resolve against the folder Claude Code was started in).

### Claude Desktop

Open **Settings → Developer → Edit Config** (`claude_desktop_config.json`) and add:

```json
{
  "mcpServers": {
    "hindsight": {
      "command": "node",
      "args": ["/path/to/hindsight/packages/mcp/dist/hindsight-mcp.js"],
      "env": { "HINDSIGHT_WORKDIR": "/path/to/your/video-folder" }
    }
  }
}
```

On Windows, write paths with forward slashes or doubled backslashes, for example `"C:/Users/you/hindsight/packages/mcp/dist/hindsight-mcp.js"`. Restart Claude Desktop, and **hindsight** appears in the tools list.

### Other MCP clients

Run `node /path/to/hindsight/packages/mcp/dist/hindsight-mcp.js` as a stdio server.

## Making a video

Ask Claude in plain words, for example:

> Make a Hindsight video from `script.md` and `logo.svg` in my Videos folder. I don't have images yet. Write a scene for each beat in a mid-century flat style and give me the prompts.

…and later:

> The images are in `renders/`, the voiceover is `vo.mp3` with timestamps in `vo.json`. Finish the video: Lively camera, Karaoke subtitles, wordmark "Gull Point". Show me the reveal before rendering.

In Claude Desktop you can also start from a prompt (the + menu → hindsight):

- **write_script**: researches a topic and writes `script.md` in Hindsight's format, checks it with `check_script` until it's clean, then writes a scene for every beat and exports the prompts.
- **make_episode**: from a folder with the script, logo, images, voiceover, timestamps and music to the finished MP4 with sound, thumbnail and captions.
- **make_video**: the original walk-through from a script and a logo.

A typical session:

0. For a vertical video (a Short), `update_settings` `export.aspect` `9:16` first: the tiles and the images follow the video format, so `export_files` then writes 1152×2048 prompts (2048×1152 for 16:9).
1. `apply_profile` (your channel's look), `new_project`, then **write the script**: Claude follows `hindsight://docs/writing`, runs `check_script` until it's clean, and `load_script`s it.
2. `set_image_style` (one of 15 built-in styles, or your own with `set_style_block`), then a scene for every beat with `edit_beats`, one act at a time; `check_scenes` until every scene passes.
3. `export_files`: `prompts.jsonl` for ComfyUI (prompt, file name, seed and size per beat), `prompts.md` to review, `tts.txt` for the voice.
4. You generate the voice and the images; [the pipeline guide](pipeline.md#4-generate-the-images) has a ComfyUI script.
5. `set_logo`, `add_images` (images named `beat_037…` place themselves), `load_voiceover`, `load_timing` (Claude reports the match rate), `load_music`.
6. `update_settings`: the wordmark, and `reveal.shape` **uniform** for a straight-edged logo. For a Short, `reveal.shape` **mosaic** keeps the logo sharp with few tiles; a two-part Short ends Part I with `reveal.ending` **freeze** and `reveal.endCardText` "To be continued…" (`reveal.endCardCue`: the spoken word that brings it in). The card's design follows the image style (`reveal.endCardTemplate` **auto**, or a template id such as `pixel-art`, `blueprint`, `ukiyo-e`, `art-deco`, `noir`), and `reveal.endCardPosition` **bottom-right** puts it in the bottom-right corner (above the subtitles while they show). `path.order` **rows** moves the camera row by row from the top-left tile, so the zoom-out shows the order of the story. `show_studio` opens the Studio in a window so you can watch and adjust.
7. `preview_frame` at a few moments and `"reveal"`, then `render_video` (a short test range first). The MP4 includes the voice and the music.
8. `export_thumbnail`, `export_files` (`subtitles.vtt` for YouTube) and `save_project`.

Once a channel's look is settled, a **recipe** does steps 5–8 in one call (`build_video`), or without Claude: `node packages/mcp/dist/hindsight-mcp.js render recipe.json` (or `hindsight render recipe.json`). The format is in [formats.md](formats.md#recipejson).

## Watching it in the Studio

`show_studio` opens the Studio in its own browser window with the current project. Every change Claude makes appears there, and anything you change there (a tile swap, a subtitle tweak) is part of the project Claude sees in `get_status`. `show_studio` with `visible: false` hides it again; the project is kept. Closing the window loses its unsaved project, so `save_project` first.

## Tools

| Tool                 | What it does                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `get_status`         | What's loaded, what's missing, legibility, video length, styles, sound, export settings, problems                                  |
| `new_project`        | Start over (optionally with a name)                                                                                                |
| `open_project`       | Open a `.hindsight` file saved by the Studio or `save_project`                                                                     |
| `save_project`       | Save everything as one `.hindsight` file                                                                                           |
| `show_studio`        | Show the Studio in a window you can watch and use (or hide it), keeping the project                                                |
| `save_profile`       | Save the project's look as a channel profile (`.json`)                                                                             |
| `apply_profile`      | Apply a channel profile; per-video settings stay                                                                                   |
| `check_scenes`       | Review every beat's scene: missing or thin scenes, style words, negatives, readable text, names, near-copies                       |
| `check_script`       | Review a script (text or file) without loading it: beats, length, acts, beats that flash by or hold too long, suggestions          |
| `load_script`        | `script.md` from a path or as text, or a `beats.csv`. A changed script is diffed; ids, images and scenes stay attached             |
| `use_sample_beats`   | The demo script, or N placeholder beats in K acts                                                                                  |
| `list_beats`         | Each beat's number, act, text, duration and band, scene, prompt and image                                                          |
| `edit_beats`         | Set scenes and prompt overrides; split or merge beats                                                                              |
| `list_image_styles`  | The 15 built-in image styles with their text                                                                                       |
| `set_image_style`    | Switch every prompt to a built-in style or back to your own; `new_seeds` for a fresh batch                                         |
| `set_style_block`    | Your own style paragraph, and the prompt template                                                                                  |
| `set_logo`           | An SVG, PNG or WebP logo, or a sample shape                                                                                        |
| `add_images`         | Image files or folders, placed by beat number, embedded prompt, counter or time                                                    |
| `move_image`         | Put an image on a beat (swapping), send it to the tray, or shift images left or right from a beat                                  |
| `load_timing`        | Word or character timestamps JSON, or SRT/VTT; reports the match rate                                                              |
| `load_voiceover`     | The voiceover audio, mixed into the video                                                                                          |
| `load_music`         | A music bed that loops under the voice, dips while it speaks and fades in and out                                                  |
| `set_camera_preset`  | Calm, default or lively                                                                                                            |
| `update_settings`    | Any setting by group (`reveal`, `visibility`, `camera`, `acts`, `timing`, `export`, `audio`, …), a timing mode, or a new path seed |
| `set_subtitle_style` | Pick a preset or custom style per aspect, change its properties, import a style JSON, or list styles                               |
| `add_font`           | A TTF, OTF or WOFF2 font for subtitles                                                                                             |
| `preview_frame`      | One frame as an image, at a time in seconds, `"reveal"` or `"end"`; optionally saved as PNG                                        |
| `export_slot_map`    | The director's view at 4096 px with beat numbers                                                                                   |
| `export_thumbnail`   | A 1280×720 thumbnail: the finished reveal, logo left, right or centre, with an optional title                                      |
| `export_files`       | `beats.csv`, `tts.txt`, `prompts.jsonl`, `prompts.md`, `prompts.txt`, `subtitles.srt`/`.vtt`/`.ass`, `mapping.csv`                 |
| `render_video`       | The MP4 with sound (or WebM where the browser has no H.264 encoder): aspect, resolution, fps, bitrate, range, burned-in subtitles  |
| `build_video`        | A whole video from a recipe: inputs, look, then video, thumbnail, captions and project                                             |

**Resources:** the guides, as `hindsight://docs/writing`, `…/guide`, `…/pipeline`, `…/formats` and `…/mcp`. **Prompts:** `write_script`, `make_episode`, `make_video`.

## Files and safety

- **Paths:** absolute, or relative to `HINDSIGHT_WORKDIR` (by default, the folder the server was started in).
- **Your files are never changed:** outputs don't overwrite an existing file unless the tool is called with `overwrite: true`, and never overwrite a file the session has read (your script, logo, images, audio or an opened project).
- **One project at a time:** the server holds one project in memory. If the browser closes or crashes it starts fresh, so `save_project` at milestones.
- **Nothing leaves your computer:** the only listener is a file server for the Studio's own page, on `127.0.0.1`.

## Choosing the browser

The server tries installed **Chrome**, then **Edge**, then Playwright's Chromium (if you have run `pnpm --filter @hindsight/studio exec playwright install chromium`). To use a specific browser, set `HINDSIGHT_BROWSER` to its executable. `HINDSIGHT_HEADED=1` shows the browser window from the start; the `show_studio` tool does the same at any time, keeping the project.

## Troubleshooting

| Problem                                     | Fix                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| "Hindsight needs Chrome, Edge or Chromium…" | Install Chrome or Edge, or set `HINDSIGHT_BROWSER`                                                                  |
| "The built Studio wasn't found…"            | Run `pnpm build` in the repository                                                                                  |
| Claude doesn't list the hindsight tools     | Check the path in the config, then restart the client. `node …/hindsight-mcp.js --version` should print the version |
| Relative paths point to the wrong folder    | Set `HINDSIGHT_WORKDIR`, or give absolute paths                                                                     |
| The video is WebM, not MP4                  | Your browser has no H.264 encoder at that size; use Chrome or Edge, or a lower resolution                           |
| Long renders                                | Rendering is several times faster than real time; try a test range (`start`, `end`) first                           |
