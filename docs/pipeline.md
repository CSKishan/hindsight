# The Hindsight pipeline

This guide takes one video from script to MP4. Hindsight does the parts in the middle: beats, prompts, matching images to beats, timing, the camera and subtitles. You bring the words, a voice and the images, from whichever tools you like.

```
script.md ─► beats ─► tts.txt ─► voice tool ─► voiceover + timestamps ─┐
              │                                                         ├─► Hindsight ─► MP4 + subtitles
              └─► scenes ─► prompts.jsonl ─► image generator ─► images ─┘
```

Everything below can be done in the Studio, with the `hindsight` CLI for the text steps, or from Claude through the [MCP server](mcp.md).

## 1. Write the script

Write `script.md` in the [script format](formats.md#scriptmd):

- one paragraph per beat;
- `## Act name` to start an act;
- `[[1998]]` for a label;
- `**bold**` for emphasis;
- `> lines` for notes to yourself.

Aim for beats of 3–6 seconds: one image per thought. The Script step shows every beat's estimated length and flags any that flash by or hold too long, with **Split** and **Merge** buttons.

Export `tts.txt` (Studio step 1, or `hindsight beats script.md -o beats.csv --tts tts.txt`). It is exactly the text to give the voice tool: no labels, notes or markup, so the timings line up with the script later.

## 2. Record or generate the voiceover, with timestamps

Hindsight times the camera from word timestamps. The browser can't work them out from raw audio, so get them from your voice tool or from an aligner:

- **Text-to-speech with timestamps.** Many TTS services can return character or word timestamps with the audio, for example an `alignment` object with `characters`, `character_start_times_seconds` and `character_end_times_seconds`. Turn that option on and save the JSON next to the audio. Hindsight reads it directly.
- **Your own recording, or TTS without timestamps.** Run an external forced aligner. With [WhisperX](https://github.com/m-bain/whisperX) (run locally):

  ```sh
  whisperx voiceover.wav --model large-v3 --align_model WAV2VEC2_ASR_LARGE_LV60K_960H --output_format json
  ```

  Load the resulting `voiceover.json` (`segments[].words[]`). Other aligners work if they output a plain word array `[{ "word": "…", "start": 1.2, "end": 1.5 }]`.

- **Only subtitles?** An SRT or VTT file works too. Word times inside each cue are then interpolated, which is less precise but usable.

In Studio step 6, load the audio for preview and the timing file. Hindsight aligns the script's words to the timed words. It reports the match rate and lists any passages that don't match: a skipped sentence, or an ad-lib. Above about 90% you're fine. It also measures the voice's real speaking rate and offers to use it for future estimates.

## 3. Describe the scenes and write the prompts

Each beat needs a picture. Fill in the `scene` column, either by hand in the Prompts step or by exporting `beats.csv` and filling it in elsewhere (a spreadsheet, or an LLM of your choice), then importing it back. A beat without a scene uses its spoken text. Write scenes style-neutral, as the [writing guide](writing.md#scenes-what-each-image-shows) describes, so any style can draw them.

Pick an **image style**: one of the 15 built-in styles (documentary photo, archival, mid-century, editorial vector, clay diorama, oil painting, ligne claire, noir, risograph, paper cut-out, ukiyo-e, blueprint, pixel art, watercolour sketch, Art Deco), or your own **style block**. Switching the style re-renders every prompt with the same scenes. Export `prompts.jsonl` and the readable `prompts.md` (Studio step 2, or `hindsight prompts beats.csv -o prompts.jsonl --md prompts.md --image-style documentary`). Each line looks like this:

```json
{
  "beat_id": "b_7f3a2c",
  "number": "37",
  "filename_prefix": "beat_037",
  "prompt": "Cinematic documentary photograph, shot on a full-frame camera with a 35mm lens. Two young men lean over a desk… Natural, motivated light…",
  "aspect": "16:9",
  "act": "The garage",
  "act_colour_hex": "#f0b429",
  "seed": 3021840721,
  "width": 2048,
  "height": 1152,
  "style": "documentary"
}
```

`seed` is fixed per beat (re-running gives the same image; **New seeds** changes them all), and `width`/`height` are the suggested size (2048×1152 for a 16:9 video, 1152×2048 for a 9:16 video; the image shape follows the video format, so set it before exporting the prompts).

## 4. Generate the images

Generate one image per beat, in any tool, in the shape of the video: 16:9 for a 16:9 video, 9:16 for a 9:16 video. Hindsight can place them automatically in several ways:

1. **By filename.** `beat_037.png`, `037_lighthouse.png` and similar names are matched by beat number. The simplest way is to have your generator use each line's `filename_prefix`.
2. **By the prompt inside the image.** ComfyUI and A1111 or Forge store the prompt in the PNG. Hindsight reads it and matches it to the beat whose prompt it is.
3. **By generator counter.** `Krea2_turbo_00042_.png` files are taken in counter order.
4. **By file time**, as a last resort. Ties are flagged.

### Example: a ComfyUI batch from prompts.jsonl

This script queues one ComfyUI job per beat through ComfyUI's HTTP API. It sets the prompt text, the seed and image size from `prompts.jsonl`, and the `SaveImage` filename prefix, so the files come back as `beat_037_00001_.png` and match by name. Export your workflow with **Save (API format)** first (for Krea 2 Turbo, start from ComfyUI's "Text to Image (Krea-2 Turbo)" template), then set the node ids below.

```python
# comfy_batch.py: queue one ComfyUI job per line of prompts.jsonl
# Usage: python comfy_batch.py prompts.jsonl [beat_037 beat_052 …]  (optional: only these beats)
import json, sys, urllib.request

COMFY = "http://127.0.0.1:8188"
WORKFLOW = json.load(open("workflow_api.json"))
PROMPT_NODE = "6"   # your positive prompt (text encoder) node id
SAVE_NODE = "9"     # your SaveImage node id
LATENT_NODE = "5"   # your empty latent image node id (width/height), or None
only = set(sys.argv[2:])

for line in open(sys.argv[1] if len(sys.argv) > 1 else "prompts.jsonl", encoding="utf-8"):
    beat = json.loads(line)
    if only and beat["filename_prefix"] not in only:
        continue
    wf = json.loads(json.dumps(WORKFLOW))  # a fresh copy per job
    wf[PROMPT_NODE]["inputs"]["text"] = beat["prompt"]
    wf[SAVE_NODE]["inputs"]["filename_prefix"] = beat["filename_prefix"]
    if LATENT_NODE:
        wf[LATENT_NODE]["inputs"]["width"] = beat.get("width", 2048)
        wf[LATENT_NODE]["inputs"]["height"] = beat.get("height", 1152)
    for node in wf.values():  # the beat's own seed: re-running gives the same image
        if "seed" in node.get("inputs", {}):
            node["inputs"]["seed"] = beat["seed"]
        if "noise_seed" in node.get("inputs", {}):
            node["inputs"]["noise_seed"] = beat["seed"]
    body = json.dumps({"prompt": wf}).encode()
    req = urllib.request.Request(f"{COMFY}/prompt", body, {"Content-Type": "application/json"})
    print(beat["filename_prefix"], urllib.request.urlopen(req).read().decode())
```

For Krea 2 Turbo use 8 steps, CFG 1.0 and no negative prompt; the [writing guide](writing.md#generating-with-krea-2-turbo-in-comfyui) has the rest. To redo a few images, pass their names (`beat_037`); for a whole fresh batch, click **New seeds** in the Prompts step and export again.

Even without the prefix, ComfyUI embeds the prompt in each PNG, so Hindsight can match the images by prompt.

### Importing

Drop the whole folder on the Images step. The review screen shows how each image was placed, with a confidence badge, and flags ties, gaps, duplicates and images that will be cropped. Drag images to fix anything. Dropping a file on a beat replaces its image, and the old one stays in that beat's history. Import in several batches if you like: later batches fill the gaps, or start at a beat you choose.

**Download renamed set** gives you copies named `beat_037.png` and so on. Your originals are never touched. The CLI does the same: `hindsight images ./renders --beats beats.csv -o mapping.csv --copy-to ./renamed`.

## 5. Logo, layout and camera

Upload the logo. Hindsight finds its shape (from transparency, or from the background colour) and its colours, then fits exactly one tile per beat into the shape. If the legibility score is low, the shape is too thin for this many tiles: use fewer beats or a bolder version of the logo.

**Acts** come from the logo's colours (each colour region is one act, so write the script to fit the counts shown) or from the script's `##` headings. The camera visits every tile in script order. **Re-plan** tries a different path, and dragging one tile onto another in the director's view swaps them and pins both beats.

Pick a camera feel (Calm, Default or Lively), how tiles the camera hasn't reached look (already there, appearing on arrival, or sealed grey cards), the wash and the wordmark.

## 6. Subtitles

Pick a preset per aspect: Clean pill, Outline bold, Karaoke, Pop words, Lower third, Typewriter or Minimal. Any change makes it a custom style, which you can name and save, and export or import as JSON. Turn on the safe-area guide for Shorts.

For long-form video, upload the **VTT** to YouTube as captions: viewers can turn them off, and search indexes them. For Shorts, **burn them in** at export instead. Don't do both, or viewers see the text twice. ASS keeps the full style for editors that support it.

## 7. Export

Choose the aspect, resolution (720p to 2160p), frame rate, bitrate and range, and whether to burn in subtitles. Chrome and Edge can write straight into the file as it renders, which is best for long videos. Other browsers build the file in memory, so export a long video in ranges there.

The MP4 carries the sound: the voiceover, plus a **music bed** if you load one in step 6. The music loops, dips while the voice speaks, and fades in and out with the video; set the levels under **Mix**. Untick **Voice in the video** or **Music in the video** to leave either out (for example, to mix in an editor instead).

Export a **thumbnail** too (Export step): the finished reveal at 1280×720, with the logo on one side and your title on the other.

To repeat the same look on every video of a channel, **Save profile** in the header and **Apply profile** on the next project (or `apply_profile` from Claude). A profile carries the camera, subtitles, reveal shape, image style, sound mix and export settings, but not per-video things like the wordmark.

Also export the **slot map PNG** (every tile with its beat number, which is handy for planning) and keep the **`.hindsight` project file** (header → Save). It holds everything you need to come back and change a beat later.

## When something doesn't line up

| Symptom                                  | Likely cause                                                  | Fix                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Match rate well under 90%                | The voiceover doesn't follow the script, or the wrong file    | Check the unmatched passages; re-record, or edit the script to match and re-import it                 |
| Images land one beat off from a point on | A missing or extra image in a counter or time-ordered batch   | On the review screen, "shift right" or "shift left" from the first wrong beat                         |
| "Order uncertain" ties                   | Files copied or downloaded together, so their times are equal | Use beat-numbered filenames or the embedded prompts instead of file times                             |
| Beats flash by or hold too long          | A sentence that's too short or too long                       | Merge or split in the Script step before generating images; beat ids stay stable                      |
| The logo is hard to read at the reveal   | Too many tiles for a thin shape                               | Fewer beats or a bolder logo; the Layout step shows the score and how wide each tile is at the reveal |
