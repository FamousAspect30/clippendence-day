# Clippendence Day 0.10.0 performance review

The Work Is Ours · 20 paired cuts · 40 fresh runs

**Pass 20** went from 16.70 s to 2.77 s (83.4% less time). Preview time went from 9.57 s to 1.66 s.
MCP traffic went from 302 to 264 tool calls and 377,930 to 232,805 bytes.

**Across 20 pairs** the results were 19 faster, 1 slower, 0 tied. The median paired change was 42.2% less time.

We ran each cut twice in fresh profiles on one server build, first with the original workflow and then with all client optimizations through that pass. The results measure cumulative changes. Each cut has a different workload. Run order and machine load can affect small differences.

| Pass | Control ms | Candidate ms | Saved % | Result | Optimization introduced |
| ---: | ---: | ---: | ---: | --- | --- |
| 1 | 15083.7 | 15273.9 | -1.3 | Slower | Count actual PDF pages in one request. |
| 2 | 16046.8 | 15550.1 | 3.1 | Faster | Save the outline and link in one transaction. |
| 3 | 15306.7 | 12985.2 | 15.2 | Faster | Prefetch the ten Visio frames. |
| 4 | 15916.7 | 13757.6 | 13.6 | Faster | Read the outline with its structural check. |
| 5 | 15221.2 | 10536.6 | 30.8 | Faster | Prefetch the ten presentation frames. |
| 6 | 15275.6 | 10627.6 | 30.4 | Faster | Apply the closing script line on first save. |
| 7 | 15493.9 | 10548.4 | 31.9 | Faster | Use two complete ten-frame reports. |
| 8 | 15535.2 | 10667.4 | 31.3 | Faster | Read the recording script with its page check. |
| 9 | 15608.5 | 10309.7 | 33.9 | Faster | Overlap the two print checks. |
| 10 | 15702.8 | 9864.3 | 37.2 | Faster | Read just native drawing labels. |
| 11 | 15670.5 | 7982.5 | 49.1 | Faster | Preview two independent sources together. |
| 12 | 16091 | 8257.4 | 48.7 | Faster | Add the final Visio page in the first transaction. |
| 13 | 15878.2 | 8391.3 | 47.2 | Faster | Balance the preview queue. |
| 14 | 15818.3 | 7971.2 | 49.6 | Faster | Transfer the drawing and apply slide edits atomically. |
| 15 | 15763.1 | 5715.9 | 63.7 | Faster | Run the independent format checks concurrently. |
| 16 | 15809.2 | 5455.7 | 65.5 | Faster | Return just the ten notes from the deck. |
| 17 | 16130.7 | 4969.4 | 69.2 | Faster | Use a third preview worker on large hosts. |
| 18 | 15867.3 | 4952.4 | 68.8 | Faster | Export the show and PDF independently. |
| 19 | 15999.5 | 4241 | 73.5 | Faster | Overlap the final checks with preview work. |
| 20 | 16703.1 | 2773.7 | 83.4 | Faster | Check the two timed packages concurrently. |

Time saved is the control time minus candidate time, divided by control time. A negative value means the candidate took longer.

## Pass 20 in detail

| Measurement | Control | Candidate |
| --- | ---: | ---: |
| Author files (ms) | 1024.9 | 965.8 |
| Verify files (ms) | 1238.6 | 1023 |
| Render previews (ms) | 9565.7 | 1660.9 |
| Whole campaign (ms) | 14376.5 | 2773.7 |
| Format sweep (ms) | 2326.5 | 2464.1 |
| Tool calls | 302 | 264 |
| Requests (bytes) | 108235 | 104336 |
| Replies (bytes) | 269695 | 128469 |
| P50 per call (ms) | 2.4 | 3.1 |
| P95 per call (ms) | 385.7 | 353.3 |

P50 is the median. P95 is the nearest-rank 95th percentile. Per-call figures include expected refusals and exclude connection setup.

## Fillable PDF and timed media

Each cut included a six-field feedback PDF, looping GIF and WebP animations, an H.264 MP4 and a VP9 WebM. Each silent export ran for 60 seconds at 640 × 360. The verification checked slide timings, container duration and frame counts. Each video had 600 frames. Each animation had ten timed frames.

We compared the feedback form render and both animation files by SHA-256. For videos the digest covers encoded frame payloads so container metadata can vary. The export timer covers source reads, slide rendering and encoding through the last save. Checks after save are included in the full run time.

| Pass | Before ms | After ms | Saved ms | Matches | Media workflow change |
| ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 2157.5 | 2137.7 | 19.8 | 5 | Kept the previous export settings. |
| 2 | 2229.7 | 2180.5 | 49.2 | 5 | Set the cut number in the first PDF save. |
| 3 | 2170.9 | 2198.3 | -27.4 | 5 | Kept the previous export settings. |
| 4 | 2371 | 2181 | 190 | 5 | Verify the form and read its fields together. |
| 5 | 2165.5 | 2216.2 | -50.7 | 5 | Kept the previous export settings. |
| 6 | 2219.2 | 2213.8 | 5.4 | 5 | Reuse a single revision check for all four exports. |
| 7 | 2192.2 | 2208.7 | -16.5 | 5 | Kept the previous export settings. |
| 8 | 2226.3 | 2213.8 | 12.5 | 5 | Schedule the longer video encodes first. |
| 9 | 2257.1 | 2218.4 | 38.7 | 5 | Kept the previous export settings. |
| 10 | 2252.8 | 1623 | 629.8 | 5 | Overlap two independent encodes. |
| 11 | 2269.3 | 1645.8 | 623.5 | 5 | Kept the previous export settings. |
| 12 | 2295.5 | 1654.8 | 640.7 | 5 | Check the four media files with two workers. |
| 13 | 2250.3 | 1679.7 | 570.6 | 5 | Kept the previous export settings. |
| 14 | 2258.8 | 1659.2 | 599.6 | 5 | Run the feedback preview alongside the encodes. |
| 15 | 2252.5 | 1666.2 | 586.3 | 5 | Kept the previous export settings. |
| 16 | 2283.4 | 1420.3 | 863.1 | 5 | Use three encoding workers on larger hosts. |
| 17 | 2297 | 1442.1 | 854.9 | 5 | Kept the previous export settings. |
| 18 | 2266.4 | 1445.5 | 820.9 | 5 | Verify all independent media files concurrently. |
| 19 | 2304.8 | 1448.6 | 856.2 | 5 | Kept the previous export settings. |
| 20 | 2307.5 | 1613 | 694.5 | 5 | Overlap slide inspection and media production. |

## Refactored server

We alternated the two builds across 6 pairs using the same optimized pass 20 workload. All preview hashes, tool counts and inventories matched.

Median run time went from 3.04 s to 3.11 s. Listing 49 files took 5.5 ms before and 6.9 ms after.

The listing test ran separately. Each row reports the median of ten calls after one warmup. Small differences in total time may be noise.

| Pair | Order | Server | Calls | Total ms | List 49 files (ms) |
| ---: | ---: | --- | ---: | ---: | ---: |
| 1 | 1 | Checkpoint | 264 | 3177 | 7.1 |
| 1 | 2 | Refactor | 264 | 4348.8 | 9.3 |
| 2 | 1 | Refactor | 264 | 3615.1 | 8.5 |
| 2 | 2 | Checkpoint | 264 | 3373.8 | 7.9 |
| 3 | 1 | Checkpoint | 264 | 3287.9 | 5.3 |
| 3 | 2 | Refactor | 264 | 3196.9 | 7.9 |
| 4 | 1 | Refactor | 264 | 3029.6 | 5.2 |
| 4 | 2 | Checkpoint | 264 | 2906.8 | 4.9 |
| 5 | 1 | Checkpoint | 264 | 2860.7 | 5.8 |
| 5 | 2 | Refactor | 264 | 2799.7 | 5.9 |
| 6 | 1 | Refactor | 264 | 2798.5 | 5.1 |
| 6 | 2 | Checkpoint | 264 | 2811.7 | 5 |

Refactored server SHA-256 452719a10c0850488d71de127aa7100c1863776183858617040359242551f561

## Measurement and coverage

- Windows x64 · Node.js v24.19.0 · 20 available logical processors
- Each run created eleven campaign files, exercised 48 writable formats, checked 32 expected refusals and imported ODT as DOCX.
- All 700 preview pairs matched, including 20 forms. All 80 media pairs matched by SHA-256. Both presentations used the same ten timed slides for a one-minute show.
- Elapsed time includes MCP connections, creation, saves, conversion, verification, previews and the format sweep. Phase and tool times may overlap. Builds, reports, final delivery, desktop launch and cleanup are outside the clock.
- Traffic counts UTF-8 JSON tool requests and replies, excluding protocol framing and connection handshakes.
- 207 automated tests passed separately from the timed runs.
- Measured server SHA-256 811a548e9a4d439496313852c188c64ef125566b8755e1aa4ca7be175da79d82

## Reproducing the measurements

1. Use a local checkout with Node.js, the locked dependencies and ONLYOFFICE Desktop Editors. Open the editor once to initialize its fonts. Record the operating system, CPU allocation, Node and editor versions when comparing machines.
2. Set `CLIPPENDENCE_BENCH_MEDIA=1` and point `CLIPPENDENCE_FFMPEG` to an absolute FFmpeg executable with libwebp, GIF, libx264 and libvpx-vp9. Build the pre-refactor 0.10.0 commit `ac66d60` and the final commit separately with `npm run build`. Keep both bundles. Run `npm test`.
3. Point `CLIPPENDENCE_TEST_SERVER` at the checkpoint bundle and `CLIPPENDENCE_BENCH_LOG` at a new private NDJSON file. Run `node examples/the-work-is-ours/anthem-profile.mjs 1 20`. This measures the 20 cumulative workflow changes against the original workflow.
4. Set `CLIPPENDENCE_COMPARE_LOG` to a separate new private NDJSON file. Run `node examples/the-work-is-ours/compare-builds.mjs OLD_BUNDLE NEW_BUNDLE 6` with both bundle paths. Run order alternates across pairs.
5. Run `node examples/the-work-is-ours/release-report.mjs TEST_COUNT --markdown` with the actual passing test count to verify the logs and print the tables. Inspect the two associated `.profiles.ndjson` journals before recycling the temporary profiles. They contain local paths and should remain private.

To create a final set of documents, set `CLIPPENDENCE_TEST_SERVER` to the refactored bundle and `CLIPPENDENCE_DELIVERY` to a new, empty folder. Run the last command without `--markdown`. It checks the campaign previews and any media fingerprints against the last optimized pass, then verifies all saved files. Run on the same machine and with the same fonts used for profiling.
