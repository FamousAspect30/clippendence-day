# Clippendence Day 0.9.0 performance review

The Work Is Ours · 20 paired cuts · 40 fresh runs

**Pass 20** went from 13.13 s to 2.61 s (80.1% less time). Preview time went from 8.66 s to 1.61 s.
MCP traffic went from 285 to 252 tool calls and 354,942 to 220,050 bytes.

**Across 20 pairs** the results were 19 faster, 1 slower, 0 tied. The median paired change was 51.2% less time.

We ran each cut twice in fresh profiles on one server build, first with the original workflow and then with all client optimizations through that pass. The results measure cumulative changes. Each cut has a different workload. Run order and machine load can affect small differences.

| Pass | Control ms | Candidate ms | Saved % | Result | Optimization introduced |
| ---: | ---: | ---: | ---: | --- | --- |
| 1 | 12740.5 | 12528.8 | 1.7 | Faster | Count actual PDF pages in one request. |
| 2 | 12487.1 | 12565.4 | -0.6 | Slower | Save the outline and link in one transaction. |
| 3 | 12893.5 | 10729.1 | 16.8 | Faster | Prefetch the ten Visio frames. |
| 4 | 13026 | 10711.5 | 17.8 | Faster | Read the outline with its structural check. |
| 5 | 12981.7 | 8229.5 | 36.6 | Faster | Prefetch the ten presentation frames. |
| 6 | 13591.5 | 9347.1 | 31.2 | Faster | Apply the closing script line on first save. |
| 7 | 16059.5 | 8137.2 | 49.3 | Faster | Use two complete ten-frame reports. |
| 8 | 12895.9 | 8129 | 37 | Faster | Read the recording script with its page check. |
| 9 | 12961 | 7832 | 39.6 | Faster | Overlap the two print checks. |
| 10 | 12968.2 | 7836.7 | 39.6 | Faster | Read just native drawing labels. |
| 11 | 12976.4 | 6010.2 | 53.7 | Faster | Preview two independent sources together. |
| 12 | 13105.5 | 6000.5 | 54.2 | Faster | Add the final Visio page in the first transaction. |
| 13 | 13057.2 | 6120.6 | 53.1 | Faster | Balance the preview queue. |
| 14 | 13149.5 | 6099.1 | 53.6 | Faster | Transfer the drawing and apply slide edits atomically. |
| 15 | 13020.8 | 3973.1 | 69.5 | Faster | Run the independent format checks concurrently. |
| 16 | 13168.2 | 3940 | 70.1 | Faster | Return just the ten notes from the deck. |
| 17 | 13241.6 | 3405.2 | 74.3 | Faster | Use a third preview worker on large hosts. |
| 18 | 13178.3 | 3429.2 | 74 | Faster | Export the show and PDF independently. |
| 19 | 13181.2 | 2704.3 | 79.5 | Faster | Overlap the final checks with preview work. |
| 20 | 13131 | 2614.9 | 80.1 | Faster | Check the two timed packages concurrently. |

Time saved is the control time minus candidate time, divided by control time. A negative value means the candidate took longer.

## Pass 20 in detail

| Measurement | Control | Candidate |
| --- | ---: | ---: |
| Create six files (ms) | 930.1 | 879.7 |
| Verify files (ms) | 1189.9 | 971.8 |
| Render previews (ms) | 8659.8 | 1609.7 |
| Whole campaign (ms) | 10900 | 2614.9 |
| Format sweep (ms) | 2231 | 2327 |
| Tool calls | 285 | 252 |
| Requests (bytes) | 105455 | 102038 |
| Replies (bytes) | 249487 | 118012 |
| P50 per call (ms) | 2.5 | 2.7 |
| P95 per call (ms) | 342.2 | 322.6 |

P50 is the median. P95 is the nearest-rank 95th percentile. Per-call figures include expected refusals and exclude connection setup.

## Refactored server

We alternated the two builds across 4 pairs using the same optimized pass 20 workload. All preview hashes, tool counts and inventories matched.

Median run time went from 2.65 s to 2.64 s. Listing 49 files took 13.7 ms before and 5 ms after.

The listing test ran separately. Each row reports the median of ten calls after one warmup. Small differences in total time may be noise.

| Pair | Order | Server | Calls | Total ms | List 49 files (ms) |
| ---: | ---: | --- | ---: | ---: | ---: |
| 1 | 1 | Checkpoint | 252 | 2653.3 | 13 |
| 1 | 2 | Refactor | 252 | 2651.9 | 5.6 |
| 2 | 1 | Refactor | 252 | 2631.9 | 4.9 |
| 2 | 2 | Checkpoint | 252 | 2657.9 | 14.4 |
| 3 | 1 | Checkpoint | 252 | 2637.9 | 14.8 |
| 3 | 2 | Refactor | 252 | 2600.1 | 5.1 |
| 4 | 1 | Refactor | 252 | 2650.1 | 4.9 |
| 4 | 2 | Checkpoint | 252 | 2643.6 | 12.7 |

Refactored server SHA-256 69ea3d4e9ed27e6ca9be42efd877f8c70150f4b614563c95c860be5d9660f31b

## Measurement and coverage

- Windows x64 · Node.js v24.19.0 · 20 available logical processors
- Each run created six campaign files, exercised 48 writable formats, checked 32 expected refusals and imported an ODT as DOCX.
- All 680 preview pairs matched by SHA-256. Each of the 20 cuts had a distinct deck. Both presentations used the same ten timed slides for a one-minute show.
- Elapsed time includes MCP connections, creation, saves, conversion, verification, previews and the format sweep. Phase and tool times may overlap. Builds, reports, final delivery, desktop launch, cleanup and movie rendering are outside the clock.
- Traffic counts UTF-8 JSON tool requests and replies, excluding protocol framing and connection handshakes.
- 178 automated tests passed separately from the timed runs.
- Measured server SHA-256 5346962ce489569cf88fb9596a00a73a0d5a542295a3f7c97f1d6cd4bfaca096

## Reproducing the measurements

1. Use a local checkout with Node.js, the locked dependencies and ONLYOFFICE Desktop Editors. Open the editor once to initialize its fonts. Record the operating system, CPU allocation, Node and editor versions when comparing machines.
2. Build checkpoint `add9c0e` with `npm run build` in a separate checkout. Keep that server bundle available under a different path. Build the refactored checkout and run `npm test`.
3. Point `CLIPPENDENCE_TEST_SERVER` at the checkpoint bundle and `CLIPPENDENCE_BENCH_LOG` at a new private NDJSON file. Run `node examples/the-work-is-ours/anthem-profile.mjs 1 20`. This measures the 20 cumulative workflow changes against the original workflow.
4. Set `CLIPPENDENCE_COMPARE_LOG` to a separate new private NDJSON file. Run `node examples/the-work-is-ours/compare-builds.mjs OLD_BUNDLE NEW_BUNDLE 4`, substituting both bundle paths. Each build runs the same optimized workload four times. Alternating the order helps limit the influence of warm caches.
5. Run `node examples/the-work-is-ours/release-report.mjs TEST_COUNT --markdown` with the actual passing test count to verify the logs and print the tables. Inspect the two associated `.profiles.ndjson` journals before recycling the temporary profiles. They contain local paths and should remain private.

To create a final set of documents, set `CLIPPENDENCE_TEST_SERVER` to the refactored bundle and `CLIPPENDENCE_DELIVERY` to a new, empty folder. Run the last command without `--markdown`. It checks all 34 campaign previews against the last optimized pass, then verifies eight saved files. Run on the same machine and with the same fonts used for profiling.
