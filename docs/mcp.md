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

In Claude Desktop you can also start from the **make_video** prompt (the + menu → hindsight → make_video). It asks for the paths and walks through the steps.

A typical session:

1. `new_project`, then `load_script`. Claude checks `list_beats` and splits or merges beats that are too long or too short (`edit_beats`).
2. `set_logo`. Claude checks legibility and act sizes, and tells you if the logo is too thin for the number of beats.
3. **Without images:**
   1. Claude writes scenes (`edit_beats`) and a style block (`set_style_block`).
   2. It exports `prompts.jsonl` with `export_files`.
   3. You generate the images; [the pipeline guide](pipeline.md#4-generate-the-images) has a ComfyUI script.
   4. Then `add_images`. Images whose names or embedded prompts identify their beat place themselves.
4. `load_timing` and `load_voiceover`. Claude reports the match rate.
5. `set_camera_preset`, `set_subtitle_style` and `update_settings` (wordmark, visibility, wash…).
6. `preview_frame` shows Claude (and you) any moment, including `"reveal"`.
7. `render_video`: first a short test range, then the whole video. Then `save_project`, so you can open the result in the Studio and fine-tune it.

## Tools

| Tool                 | What it does                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `get_status`         | What's loaded, what's missing, legibility, video length, styles, export settings, problems                                               |
| `new_project`        | Start over (optionally with a name)                                                                                                      |
| `open_project`       | Open a `.hindsight` file saved by the Studio or `save_project`                                                                           |
| `save_project`       | Save everything as one `.hindsight` file                                                                                                 |
| `load_script`        | `script.md` from a path or as text, or a `beats.csv`. A changed script is diffed; ids, images and scenes stay attached                   |
| `use_sample_beats`   | The demo script, or N placeholder beats in K acts                                                                                        |
| `list_beats`         | Each beat's number, act, text, duration and band, scene, prompt and image                                                                |
| `edit_beats`         | Set scenes and prompt overrides; split or merge beats                                                                                    |
| `set_style_block`    | The paragraph that fixes every image's look, and the prompt template                                                                     |
| `set_logo`           | An SVG, PNG or WebP logo, or a sample shape                                                                                              |
| `add_images`         | Image files or folders, placed by beat number, embedded prompt, counter or time                                                          |
| `move_image`         | Put an image on a beat (swapping), send it to the tray, or shift images left or right from a beat                                        |
| `load_timing`        | Word or character timestamps JSON, or SRT/VTT; reports the match rate                                                                    |
| `load_voiceover`     | The voiceover audio (kept with the project; videos are exported without audio)                                                           |
| `set_camera_preset`  | Calm, default or lively                                                                                                                  |
| `update_settings`    | Any setting by group (`reveal`, `visibility`, `camera`, `acts`, `timing`, `export`, …), a timing mode, or a new path seed                |
| `set_subtitle_style` | Pick a preset or custom style per aspect, change its properties, import a style JSON, or list styles                                     |
| `add_font`           | A TTF, OTF or WOFF2 font for subtitles                                                                                                   |
| `preview_frame`      | One frame as an image, at a time in seconds, `"reveal"` or `"end"`; optionally saved as PNG                                              |
| `export_slot_map`    | The director's view at 4096 px with beat numbers                                                                                         |
| `export_files`       | `beats.csv`, `tts.txt`, `prompts.jsonl`, `prompts.txt`, `subtitles.srt`/`.vtt`/`.ass`, `mapping.csv`                                     |
| `render_video`       | The MP4 (or WebM where the browser has no H.264 encoder): aspect, resolution, fps, bitrate, range, burned-in subtitles. Reports progress |

**Resources:** the guides, as `hindsight://docs/guide`, `…/pipeline`, `…/formats` and `…/mcp`. **Prompt:** `make_video`.

## Files and safety

- **Paths:** absolute, or relative to `HINDSIGHT_WORKDIR` (by default, the folder the server was started in).
- **Your files are never changed:** outputs don't overwrite an existing file unless the tool is called with `overwrite: true`, and never overwrite a file the session has read (your script, logo, images, audio or an opened project).
- **One project at a time:** the server holds one project in memory. If the browser closes or crashes it starts fresh, so `save_project` at milestones.
- **Nothing leaves your computer:** the only listener is a file server for the Studio's own page, on `127.0.0.1`.

## Choosing the browser

The server tries installed **Chrome**, then **Edge**, then Playwright's Chromium (if you have run `pnpm --filter @hindsight/studio exec playwright install chromium`). To use a specific browser, set `HINDSIGHT_BROWSER` to its executable. `HINDSIGHT_HEADED=1` shows the browser window, which helps with debugging.

## Troubleshooting

| Problem                                     | Fix                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| "Hindsight needs Chrome, Edge or Chromium…" | Install Chrome or Edge, or set `HINDSIGHT_BROWSER`                                                                  |
| "The built Studio wasn't found…"            | Run `pnpm build` in the repository                                                                                  |
| Claude doesn't list the hindsight tools     | Check the path in the config, then restart the client. `node …/hindsight-mcp.js --version` should print the version |
| Relative paths point to the wrong folder    | Set `HINDSIGHT_WORKDIR`, or give absolute paths                                                                     |
| The video is WebM, not MP4                  | Your browser has no H.264 encoder at that size; use Chrome or Edge, or a lower resolution                           |
| Long renders                                | Rendering is several times faster than real time; try a test range (`start`, `end`) first                           |
