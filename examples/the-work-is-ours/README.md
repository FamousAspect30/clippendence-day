# The Work Is Ours

[Watch the film](final/The%20Work%20Is%20Ours.mp4) · [Review the ten scenes](final/06%20Screening%20copy.pdf) · [Explore all eight production documents](final/)

Thirty children are coming to school on Monday. The classroom has twenty-seven desks. This independent concept by FamousAspect, LLC follows the teacher, parent and student who help close the gap.

The [call sheet](final/01%20Call%20sheet.xlsx) lists the US prices and assumptions used in the story. The example counts Microsoft 365 Personal once for all three Office apps. The savings depend on replacing both personal subscriptions. Check current vendor prices and required features before reusing the figures.

## Replay the document benchmark

Use the [project setup](../../README.md) and an installed ONLYOFFICE Desktop Editors converter with its font cache. Run the following from the repository root.

```sh
npm ci
npm run build
npm test
node examples/the-work-is-ours/anthem-profile.mjs 1 20
```

To try just the last pair, use `20` instead of `1 20`. Each pair builds the same cut in two fresh profiles using one server build. The driver checks slide timings, runs the format sweep and compares 34 previews. The [results workbook](final/08%20Twenty%20passes.xlsx) records the original run. Video rendering is timed separately from document production.

The logs in `dist/anthem-log.ndjson` and `dist/anthem-log.ndjson.profiles.ndjson` contain local paths. Keep them private. After review, recycle the trial folders printed by the driver as described in the [test plan](../../test/production-plan.md).

To recreate the eight documents after all 20 pairs, set `CLIPPENDENCE_DELIVERY` to a new, empty directory. Run `node examples/the-work-is-ours/anthem-deliver.mjs build COUNT`, replacing `COUNT` with the number of tests that passed locally. Use `verify` or `open` in place of `build COUNT` to check the files or launch them in ONLYOFFICE. The reports preserve the original campaign date and release context.

## Render the film

The [film sources](film/) include an original synthesized score, classroom sound effects, the synthetic Kokoro narration track and the caption timings. The renderer uses the last cut's timeline. Editing a slide does not automatically redraw the animated artwork.

Use a separate Python environment with NumPy and SciPy, plus FFmpeg with libx264 on your PATH. The original used Arial and Georgia. Other fonts may change the layout. Run from the repository root. The optional canvas dependency stays local to the example.

```sh
npm install --prefix examples/the-work-is-ours/film --no-save --no-package-lock @napi-rs/canvas@0.1.100
python examples/the-work-is-ours/film/anthem-score.py
python examples/the-work-is-ours/film/anthem-mix.py
node examples/the-work-is-ours/film/anthem-reel.mjs contact 2 8 14 20 25 32 37 45 52 58
node examples/the-work-is-ours/film/anthem-reel.mjs render
ffmpeg -i dist/anthem/silent.mp4 -i dist/anthem/anthem-mix.wav -i dist/anthem/anthem-captions.srt -map 0:v -map 1:a -map 2:s -c:v copy -af loudnorm=I=-14.5:TP=-1.7:LRA=7 -ar 48000 -c:a aac -b:a 256k -c:s mov_text -metadata:s:s:0 language=eng -disposition:s:0 0 -movflags +faststart dist/anthem/preview.mp4
```

These commands create a preview in `dist/anthem/` and leave the published movie untouched. The original master used two-pass loudness normalization.
