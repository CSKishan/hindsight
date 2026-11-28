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

Each beat needs a picture. Fill in the `scene` column, either by hand in the Prompts step or by exporting `beats.csv` and filling it in elsewhere (a spreadsheet, or an LLM of your choice), then importing it back. A beat without a scene uses its spoken text.

Write one **style block**, a paragraph that fixes the look of every image, and keep the template `{style}\n\n{scene}` or adjust it. Export `prompts.jsonl` (Studio step 2, or `hindsight prompts beats.csv -o prompts.jsonl --style style.txt`). Each line looks like this:

```json
{
  "beat_id": "b_7f3a2c",
  "number": "37",
  "filename_prefix": "beat_037",
  "prompt": "…",
  "aspect": "16:9",
  "act": "The garage",
  "act_colour_hex": "#f0b429"
}
```

## 4. Generate the images

Generate one 16:9 image per beat, in any tool. Hindsight can place them automatically in several ways:

1. **By filename.** `beat_037.png`, `037_lighthouse.png` and similar names are matched by beat number. The simplest way is to have your generator use each line's `filename_prefix`.
2. **By the prompt inside the image.** ComfyUI and A1111 or Forge store the prompt in the PNG. Hindsight reads it and matches it to the beat whose prompt it is.
3. **By generator counter.** `Krea2_turbo_00042_.png` files are taken in counter order.
4. **By file time**, as a last resort. Ties are flagged.

### Example: a ComfyUI batch from prompts.jsonl

This script queues one ComfyUI job per beat through ComfyUI's HTTP API. It sets the prompt text and the `SaveImage` filename prefix, so the files come back as `beat_037_00001_.png` and match by name. Export your workflow with **Save (API format)** first, then set the two node ids below to your positive-prompt `CLIPTextEncode` node and your `SaveImage` node.

```python
# comfy_batch.py: queue one ComfyUI job per line of prompts.jsonl
import json, random, urllib.request

COMFY = "http://127.0.0.1:8188"
WORKFLOW = json.load(open("workflow_api.json"))
PROMPT_NODE = "6"   # your positive CLIPTextEncode node id
SAVE_NODE = "9"     # your SaveImage node id

for line in open("prompts.jsonl", encoding="utf-8"):
    beat = json.loads(line)
    wf = json.loads(json.dumps(WORKFLOW))  # a fresh copy per job
    wf[PROMPT_NODE]["inputs"]["text"] = beat["prompt"]
    wf[SAVE_NODE]["inputs"]["filename_prefix"] = beat["filename_prefix"]
    for node in wf.values():  # a new seed per image, if the workflow has a sampler
        if "seed" in node.get("inputs", {}):
            node["inputs"]["seed"] = random.randrange(2**32)
    body = json.dumps({"prompt": wf}).encode()
    req = urllib.request.Request(f"{COMFY}/prompt", body, {"Content-Type": "application/json"})
    print(beat["filename_prefix"], urllib.request.urlopen(req).read().decode())
```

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

The MP4 has no audio track, but its timing matches the voiceover exactly. Put the two together in your editor, start both at 0, and add music there.

Also export the **slot map PNG** (every tile with its beat number, which is handy for planning) and keep the **`.hindsight` project file** (header → Save). It holds everything you need to come back and change a beat later.

## When something doesn't line up

| Symptom                                  | Likely cause                                                  | Fix                                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Match rate well under 90%                | The voiceover doesn't follow the script, or the wrong file    | Check the unmatched passages; re-record, or edit the script to match and re-import it                 |
| Images land one beat off from a point on | A missing or extra image in a counter or time-ordered batch   | On the review screen, "shift right" or "shift left" from the first wrong beat                         |
| "Order uncertain" ties                   | Files copied or downloaded together, so their times are equal | Use beat-numbered filenames or the embedded prompts instead of file times                             |
| Beats flash by or hold too long          | A sentence that's too short or too long                       | Merge or split in the Script step before generating images; beat ids stay stable                      |
| The logo is hard to read at the reveal   | Too many tiles for a thin shape                               | Fewer beats or a bolder logo; the Layout step shows the score and how wide each tile is at the reveal |
