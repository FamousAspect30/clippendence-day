# One ad, five editor families

## Acceptance criteria

Build a single 30-second Clippendence Day spot called “Zoom into shot five”. The only production interface is the installed or bundled server over MCP stdio. The driver may hold content, call tools, compare replies and show returned previews. It may not write production files, patch their packages, drive a desktop or call an outside converter. All rendering, editing and saving must happen in the server. Use local test data.

1. Start with an empty, isolated workspace. Discover the server tools and format catalog. Check that no original or shared user document is touched.
2. Create an XLSX outline for eight shots and a blank filming tab. Revise the fifth camera cue through MCP. Include a native hyperlink. Read the result back. Check 30 seconds, the fifth cue at 15 seconds and the untouched F2 note.
3. Use the returned times to build a DOCX recording script. Edit a line. Read the exact spoken lines back from the saved script.
4. Draw eight editable Visio pages. Use the returned cues and words for the shots, including the second zoom. Read the actual VSDX labels back and check the order and eight page names.
5. Transfer the visual pages to PPTX. Add the matching voiceover, action and sound cues as speaker notes. Apply automatic timing. Save an editable deck and a PPSX show. Check each saved duration against the outline and total the timeline.
6. Export a PDF review copy. Confirm the actual PDF has eight pages and that notes are absent from the visuals. Inspect returned previews for all eight frames and the other work products. Check for clipped copy, unreadable type, shifted framing or a missing call to action.
7. Separately exercise every native and converter-backed extension in the catalog with content from this same spot. Create, edit, reopen and check the saved results. Validate representative input conversions on a configured source. For view-only, import-only and pointer formats, check the capability and rejection of unsupported output. A negative check is not evidence of a successful conversion.
8. Check that existing files cannot be overwritten by a new file, that stale edits fail and that user changes made outside the server survive. Restart the server and check saved content again. A manually run desktop smoke test is separate from the headless acceptance run.

## Restart rule

Stop at the first missing capability, unexpected error or visual defect. Keep the failure observation, fix the server or plugin and add a regression check. Discard only that attempt’s synthetic outputs. Begin the next attempt with a new empty directory, without using previous files as inputs. Deliver only a full passing run. Write a Word report afterward through the same MCP server. Record what changed, limitations and exactly what passed.

## Profiling and verification

Build the server first. Run `npm run profile -- 1-before` in the project directory. Make one focused improvement, rebuild and run `npm run profile -- 1-after`. Use a new pair for each round, even when the previous round's candidate becomes the next baseline. Use the same local editor, fonts and machine. An optional `CLIPPENDENCE_BENCH_LOG` path appends one JSON record per successful run. This includes synthetic workspace paths, per-tool metrics and extensions. Keep it private.

Measure until the fresh server connections close, including actual saves, renders, structural checks, 32 expected input-only rejections, the ODT copy and reopened model checks. The profiler excludes the build, desktop launch, human review, reporting and cleanup. Request and response bytes refer to serialized SDK tool parameters and results. Concurrent tool times overlap. Compare wall times directly and keep slower pairs in the results. Treat small differences as observations from this machine.

Independent profiles may run concurrently. Label, revision, shape, duration and rendering assertions must stay in place. The driver requests image summaries for 20 previews. Inspect actual images separately with `preview_file`, including the completed PDF with `savedPdf` enabled. Model readback checks persistence and a matching file hash. It does not parse the entire content of each format through a desktop editor.

After review, move only the printed test profiles to the Recycle Bin. For the standard production test, the two emitted profiles are separate. For the profiler, the sweep lives inside the top-level trial directory. Never recycle a profile containing user work.

## Free yourself from Microsoft

Use `node examples/invasion-profile.mjs 1 20` for the 48-second version. Each cut changes one or more visible frames. The ten shots start at 0, 4, 8, 12, 17, 21, 27, 32, 36 and 42 seconds. Read the flight plan, use the saved cues in the narration, draw the Visio pages, export those objects to PowerPoint and apply the cues as speaker notes and timing. Check the separate PPSX show and the PDF proof. A fake $1,996 rental appears twice and the corrected amount is one rental. This is a demonstration. The offer is a free plugin with separately priced models or services.

For every cut, run one sequential control and a separate cumulative optimization candidate from empty profiles. Exercise the same 48 writable and 32 input-only extensions in each. Compare the 34 PNG digests per pair, consisting of three sheets, one script, ten Visio pages, ten slides and ten actual PDF pages. Verify both presentations have ten notes and advance for 48 seconds in total. Stop on a mismatch. A repeated creative cut must be distinct from each other cut. New operations on create and export must remain atomic. The delivery uses the last successful cut followed by a report and workbook through MCP. The motion graphics pass comes after the twentieth pair.

`examples/invasion-report.mjs` reads the private measurement log and validates all 40 records, checksums and slide durations before it sends either report through the server. The helper only accepts a caller-provided MCP connection. The delivery run is excluded from timing. Automatic frame checks are separate from reviewing the creative work.
