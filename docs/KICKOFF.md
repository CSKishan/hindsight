# Building Hindsight with Claude Code

## 1. Set up the repo

1. Create an empty GitHub repo named `hindsight`.
2. Copy this starter folder into it and make the first commit.
3. Open the folder in Claude Code.
4. Optional: open `reference/hindsight-mockup.html` and `reference/hindsight-subtitles.html` in a browser, so you know what "done" looks like.

## 2. First prompt (M0)

```
Read CLAUDE.md and SPEC.md fully, and open both files in reference/.
Then plan M0 from SPEC section 17 and show me the plan before writing code.
After I approve, build M0, run its acceptance checks, update CLAUDE.md with the real
commands and layout, and stop with a summary of what passed and what's open.
```

## 3. Prompt for every later milestone

```
Start M<n> from SPEC section 17. Re-read the spec sections it depends on first.
Plan, then build. Write the tests from SPEC section 18 that belong to this milestone
before or alongside the code. Run the acceptance checks, record judgement calls in
docs/decisions.md, and stop with a summary.
```

**Milestone order:**

| Milestone | What it delivers |
|---|---|
| M0 | Scaffold |
| M1 | Text pipeline and CLI |
| M2 | Layout and acts |
| M3 | Path, timeline, camera |
| M4 | Studio parity with the mockup |
| M5 | Script, prompts, images, voiceover and subtitles in the Studio |
| M6 | Export |
| M7 | Persistence, polish, release |

## 4. Checks to do yourself after each milestone

| After | Check |
|---|---|
| M1 | Run `hindsight beats` on `samples/script-format-example.md`, then open `beats.csv` and `tts.txt`. |
| M3 | Look at the golden camera snapshot. Does the motion feel like the mockup? |
| M4 | Put the Studio next to `reference/hindsight-mockup.html`. They should look and move alike. |
| M5 | Run a real 10-beat test: your script, a real voiceover with timestamps, and real Krea images. |
| M6 | Export a 30-second range and watch it on your phone. |

## 5. Tips

- Commit at the end of each milestone, so you can roll back.
- If Claude Code proposes changing something the spec decided, ask it to explain why. Then either approve it and have it recorded in `docs/decisions.md`, or say no.
- Keep real company logos out of the repo. Test with them locally only.
