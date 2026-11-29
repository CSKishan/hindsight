# Writing for Hindsight

How to write a script and its scenes so Hindsight, the voice and the image model all do their best work. Claude reads this guide through the MCP server (`hindsight://docs/writing`, and the **write_script** prompt) and checks its work with **check_script**. The same rules work if you write by hand.

## How a script becomes a video

Every paragraph of the script is one **beat**: one image on screen while the voice speaks it. The images are laid out as tiles in the shape of the logo; the camera visits them in order, timed to the voice; at the end it pulls back and the logo appears. So:

- **One beat = one thought = one picture.** If a paragraph needs two pictures, it's two beats.
- **3–6 seconds per beat** is the sweet spot (about 8–16 spoken words). Under 2 s the image flashes by; over 8 s it holds too long.
- **More beats make a clearer logo.** 60–250 beats reads well; a 12-minute video is about 150–180 beats.

## The script format

```markdown
# Google

## The library of everything

[[1996]] Two Stanford students were stuck on a simple question: which pages on the web matter most?

Their answer was to count the links pointing at a page, and the links pointing at those.

> Note to self: keep the BackRub name for the next beat.

They called the program **BackRub**, and it lived on a pile of borrowed computers.

## The garage

…
```

- `# Title` once, at the top (optional).
- `## Act name` starts an act: 4 or 5 acts of at least 4 beats each. Acts become the video's chapters and the regions of the logo.
- A blank line separates beats. Keep each paragraph to one or two short sentences.
- `[[1998]]` adds a label to the tile (a year, a place). It isn't spoken.
- `**bold**` marks emphasis in the subtitles. Use it rarely.
- `> lines` are notes to yourself. They're never spoken or shown.
- Write numbers the way they should be said if it matters ("nineteen ninety-eight" vs "1998" both work; Hindsight aligns either).

## A structure that works for company stories

1. **Hook (beats 1–3):** the most surprising fact or the turning point, before any background. "In 2004, a search company gave away a gigabyte of email for free. Nobody believed it was real."
2. **Origin:** who, where, what problem.
3. **Rise:** the key decisions, each one a beat with a concrete consequence.
4. **Peak or turn:** the moment everything changed: a launch, a deal, a scandal.
5. **Legacy or fall:** where it stands now, and the one sentence the viewer should remember.

Keep every claim checkable. Keep a list of sources while researching, never invent quotes, numbers or dates, and say "reportedly" or "according to" when a fact is disputed. Stories about failures need extra care: stick to what courts, filings and reputable reporting established.

## Checking the script

Before recording anything, run **check_script** (or load the script in the Studio, step 1). It reports the beat count, the estimated length, beats per act, and every beat that will flash by or hold too long, with suggestions. Fix until it says `"ok": true`. Changing the script after the voice is recorded means recording again.

Then export **tts.txt**: exactly what the voice tool should read, with labels, notes and markup removed, so the timings line up with the beats.

## Pacing: room to breathe

- **One idea per beat**, in one or two short sentences. Join the beats with small words ("So", "But", "Now") so each one leads to the next, and the story reads as one thought from the first beat to the last.
- **Give every sentence a clear break.** `tts.txt` has one blank line between beats and an extra blank line between acts, so a voice tool can turn them into pauses (about 0.7 s after a beat and 1.4 s between acts). A voice read with no pauses feels rushed even when each line is short.
- **Don't cut a story to hit a length.** `check_script` reports an estimated length so you know what you have; it is not a limit. Write what the story needs.

## Scenes: what each image shows

Each beat gets a **scene**: a description of the picture, written so that any image style can draw it. The style (photo, painting, comic…) is added separately, so switching styles never means rewriting scenes.

**Write scenes like this:**

- **Concrete and visual:** a subject, what it's doing, where, and the composition. "Two young men in a cramped dorm room lean over a desk stacked with mismatched computer towers, cables spilling onto the floor; seen from the doorway, warm desk-lamp light."
- **40–90 words**, in plain sentences. Lead with the subject.
- **One focal point.** Keep the lower third of the frame calm: subtitles sit there.
- **Period-accurate details:** clothes, technology, cars, interiors of the year in question.
- **Show the idea, not the words:** a growth story is a crowded new office, not a chart.

**Don't put in scenes:**

- **The medium or style** ("photo", "illustration", "cinematic", "4K"): that's the style's job.
- **Brand names, logos or readable text.** Image models garble text and logos, and real marks invite trouble. Say "a plain unmarked storefront", "a search box on a monitor", "a stack of newspapers".
- **Real people's names.** Describe them instead ("a young man with curly dark hair in a grey sweater"), and keep the same description every time they appear, so they look consistent across beats.
- **Negatives** ("no people", "without text"). The image model ignores them at its settings, or draws the thing anyway. Describe what _is_ there.

### Checking the scenes

Before exporting the prompts, run the **scene check**: **check_scenes** from Claude, or the **Scene check** panel at the bottom of the Prompts step. It lists, beat by beat:

- **To fix:** a missing scene, or a thin one (under 35 words).
- **To look at:** a scene over 120 words, style or camera words ("cinematic", "35mm", "highly detailed"), negatives, readable text or logos, person names, a near-copy of another scene, or a scene that only repeats the spoken line.

Click a beat in the panel to open it. Claude fixes them with `edit_beats` and checks again until everything passes. Writing the scenes one act at a time keeps the detail even across a long video.

## Image styles

Hindsight has 15 built-in styles; pick one per video in the Prompts step or with **set_image_style**:

| Id                   | Style                              | Good for                        |
| -------------------- | ---------------------------------- | ------------------------------- |
| `documentary`        | Cinematic documentary photo        | Serious, modern stories         |
| `archival`           | Black-and-white press photo        | Early history, the 1900s–1980s  |
| `mid-century`        | 1950s flat poster illustration     | Light, explanatory tone         |
| `editorial-vector`   | Modern magazine vector             | Business explainers             |
| `clay-diorama`       | Tilt-shift clay miniature          | Playful, product stories        |
| `oil-painting`       | Classical oil painting             | Epic rises and dramatic falls   |
| `ligne-claire`       | Clean-line European comic          | Adventure-like narratives       |
| `noir`               | Noir graphic novel, one red accent | Scandals and collapses          |
| `risograph`          | Three-ink risograph print          | Indie, retro, startup culture   |
| `paper-cut`          | Layered paper cut-out              | Warm, storybook explainers      |
| `ukiyo-e`            | Edo woodblock print                | Old trades, the sea, calm epics |
| `blueprint`          | White linework on cyanotype blue   | Engineering and inventions      |
| `pixel-art`          | 16-bit game scene                  | Software, games, tech history   |
| `watercolour-sketch` | Ink and watercolour sketchbook     | Human, personal stories         |
| `art-deco`           | 1920s poster glamour               | Finance, luxury, boom and bust  |

Each style is written for **Krea 2 Turbo** (and works with other modern models): natural sentences, the medium first, the style shorter than the scene, no negative phrasing. The prompt is built as **medium → scene → look**: for example "Cinematic documentary photograph, shot on a full-frame camera with a 35mm lens. _Your scene._ Natural, motivated light… Wide 16:9 composition with one clear focal point and a calm, uncluttered lower third."

You can also write your own style ("custom"): start with the medium in the first sentence, then the light, palette and texture, in fewer words than a scene. In templates, `{medium}` is that first sentence and `{look}` the rest.

### What each style looks like

Every sample below is the same scene, drawn in each style with the same seed (20261128) by Krea 2 Turbo at 2048×1152 (8 steps, CFG 1, euler, simple scheduler). Only the style changed:

> Two young founders work late in a cramped suburban garage turned office in the late 1990s. One leans over a workbench crowded with beige computer towers and tangled cables, pointing at a glowing monitor; the other stands beside him holding a coffee mug, studying a corkboard covered in pinned paper notes. A single bare bulb hangs overhead, the roll-up door is half open to a quiet street at dusk, and cardboard boxes are stacked along the walls. Seen from the doorway at eye level.

The Studio shows the same samples as cards in the Prompts step (**View** opens them full size), and Claude can show them with `list_image_styles` (`previews: true`). Click a sample below for the full 2048×1152 image.

[![Documentary photo (documentary)](../apps/studio/public/styles/documentary.webp)](../apps/studio/public/styles/full/documentary.webp)

[![Archival black and white (archival)](../apps/studio/public/styles/archival.webp)](../apps/studio/public/styles/full/archival.webp)

[![Mid-century flat (mid-century)](../apps/studio/public/styles/mid-century.webp)](../apps/studio/public/styles/full/mid-century.webp)

[![Editorial vector (editorial-vector)](../apps/studio/public/styles/editorial-vector.webp)](../apps/studio/public/styles/full/editorial-vector.webp)

[![Clay diorama (clay-diorama)](../apps/studio/public/styles/clay-diorama.webp)](../apps/studio/public/styles/full/clay-diorama.webp)

[![Oil painting (oil-painting)](../apps/studio/public/styles/oil-painting.webp)](../apps/studio/public/styles/full/oil-painting.webp)

[![Ligne claire comic (ligne-claire)](../apps/studio/public/styles/ligne-claire.webp)](../apps/studio/public/styles/full/ligne-claire.webp)

[![Noir graphic novel (noir)](../apps/studio/public/styles/noir.webp)](../apps/studio/public/styles/full/noir.webp)

[![Risograph print (risograph)](../apps/studio/public/styles/risograph.webp)](../apps/studio/public/styles/full/risograph.webp)

[![Paper cut-out (paper-cut)](../apps/studio/public/styles/paper-cut.webp)](../apps/studio/public/styles/full/paper-cut.webp)

[![Ukiyo-e woodblock (ukiyo-e)](../apps/studio/public/styles/ukiyo-e.webp)](../apps/studio/public/styles/full/ukiyo-e.webp)

[![Blueprint drawing (blueprint)](../apps/studio/public/styles/blueprint.webp)](../apps/studio/public/styles/full/blueprint.webp)

[![16-bit pixel art (pixel-art)](../apps/studio/public/styles/pixel-art.webp)](../apps/studio/public/styles/full/pixel-art.webp)

[![Watercolour sketch (watercolour-sketch)](../apps/studio/public/styles/watercolour-sketch.webp)](../apps/studio/public/styles/full/watercolour-sketch.webp)

[![Art Deco poster (art-deco)](../apps/studio/public/styles/art-deco.webp)](../apps/studio/public/styles/full/art-deco.webp)

## Generating with Krea 2 Turbo in ComfyUI

Export **prompts.jsonl** (and **prompts.md**, a readable brief to review first). Each line carries `prompt`, `filename_prefix` (`beat_037`), `seed` (fixed per beat, so a re-run gives the same image), and `aspect` and `width`/`height` (2048×1152 for a 16:9 video, 1152×2048 for a 9:16 video such as a Short: the tile and the image shape follow the video format). Suggested sampler settings for Krea 2 Turbo:

- 8 steps, CFG 1.0 (not 0), no negative prompt (it has no effect at CFG 1).
- Euler sampler with the simple scheduler (the samples above), or beta; ComfyUI's Krea 2 Turbo template works as it is, with the text encoder (`qwen3vl_4b`, type `krea2`) and the Qwen image VAE.
- Generate at the full 2048×1152 (or 1152×2048 for a vertical video) rather than upscaling from 1024.

If an image comes out wrong on several seeds, fix the scene; if only on one, use **New seeds** (or `set_image_style` with `new_seeds`) and re-run that beat. The batch script in the [pipeline guide](pipeline.md#example-a-comfyui-batch-from-promptsjsonl) sets the prompt, seed, size and file name for each beat, so the images place themselves when you add the folder.
