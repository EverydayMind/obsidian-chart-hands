# Changelog

## 0.19.0

- `build_chart`: when the averages of `source.analysis` count in a value that stands apart from the scale, or when the same condition on several listed columns dropped rows with valid answers, the chart is held back once. The answer gives the counts and the condition to use. The same call again draws the chart.
- The sentence about a value that stands apart from the scale gives the mean or median without it and the number of answers left, except in averages by group.
- When the selected rows do not show the whole scale, it is looked for in the whole column.
- A condition on `*` outside a summary is refused with a sentence that says where it belongs.

## 0.18.0

- `eda_analyze` summary: a filter condition on the column `*` tests each listed column on its own and leaves out the cells that do not meet it, such as a code for "no answer" in every question of a survey. `leftOutCells` gives their number for each column. It works with `by`, with conditions that select rows, and in `source.analysis` of `build_chart`.
- When a condition takes a code out of one listed column only, the result names the listed columns that still contain it, with the number of cells and the condition that leaves it out everywhere. Averages are not calculated when the code stands clearly apart from the scale of those columns: the refusal gives the condition to use instead. Charts that are already in notes are redrawn as before.
- When the numbers of a summary or of an average by group count in a value that stands apart from a scale, such as 9 beside 1 to 5, the result names the column, the value and how often it occurs, with the condition that leaves it out.
- When the same condition on several listed columns drops whole rows that have an answer in another of them, the result gives their number and the condition that keeps those answers. A column in which the value can be an answer, such as 9 on a scale from 0 to 10, is named so that it is asked for separately.
- A column that holds several choices in one cell (`email;website`) is counted choice by choice: `eda_profile` gives `itemCounts` in place of `top`, and counts by that column in `eda_analyze` and `build_chart` come with the count of each choice.
- The description of `filter` changed; tool names are unchanged.

## 0.17.0

- The tool definitions are a quarter shorter. Every argument keeps its name; limits that the tools check themselves and repeated explanations are gone.
- Calls with one sensible reading are drawn that way, and the result says so: the columns of a single row become the bars of a bar chart, a waterfall that begins with a total starts at its value, names in `labels` become the names of the points of a scatter or bubble chart, a comparison of two periods whose `series` name what is compared draws both periods, and an order given by a field of the result orders the analysis.
- `gauge` is accepted as a chart type: an `indicator` with its dial.
- Shares of a stacked count (`normalize`) add up to 100 % in each bar and are told bar by bar.
- The totals of a waterfall are told and stored as they are drawn. A given total that differs from the sum of its steps is pointed out.
- Up to 30 point names are shown in a scatter or bubble chart, also in its `chart-hands-static` form. More names are shown when a point is pointed at.
- The coordinate ranges of scatter and bubble charts name the column of each axis and of the circles.
- A period selected by the text it starts with ends with that text; when the column goes on, the result names the condition that selects everything after it as well.
- `rows` brings the columns that name its rows (`nameColumns`) when neither the columns asked for nor the conditions tell the rows of the table apart. Added columns stand in front in the order of the table.
- Refusals name the fields of an analysis result with what each one holds, and the arguments they give work as they stand.
- Lists given in the call are limited by the tools: 2,000 values in a series, 200 labels, 100 characters in the name of a point.
- `rebuild` keeps the look of charts made by earlier versions, except a waterfall that began with an empty `total` bar: it now starts at the level of that bar.
- Tool descriptions changed; tool names are unchanged.

## 0.16.0

- `eda_analyze` has a type `check`: it takes the values of a document, slide or web page (`written`) row by row and returns only those that differ from the data, with the values that are the same after rounding, the keys on one side only and the values that are not one number. A short `rows` result ends with the matching `check` call.
- Results state the course of a series over at least five periods (first to last, rises and falls, longest run each way with its rate), the columns in which two to four groups differ most, the items below a reference line in each series, and for an average over several periods those periods and the values of the last one.
- `rows` shows the filter column in front when the selected rows differ in it, and gives the row of the period before when a filter leaves one row by its period.
- Several `eq` on one column, or one `contains` with `A|B`, select the rows with any of those values; a filter takes up to 8 conditions. A filter without any row names similar values, or what the column holds.
- Conditions and sorting on a period column follow the order of the periods in every notation (`9월`, `2026-9`, `2026.9`, `Sep 2026`); a cell that is neither a period nor a number is left out and named. A column with values such as `2007.3` is read by its place in the call, and the result says how.
- Sums, means, medians, differences and rounding use decimal.js; amounts over a trillion keep all their digits.
- A title that names a range, the latest so many periods or two periods decides what is drawn when the call selects none. The latest periods picked with a limit are drawn in time order.
- A pie or donut over several columns of one row draws each column as a slice, also in stored blocks. A column that is the sum of the others is recognised by its numbers.
- `suggest_chart` puts a line per item first when the data has a value for every item in at least four periods; it draws one line per item when a request names items or the item column. In Korean requests "이 노트의 표로" names the source, not a wish for a table.
- Missing arguments that the data settles are filled in and named; the corrected call in an error keeps the filter, order, limit and function of the call. Column names that differ from the header in marks only are accepted. One result under two series names, and two number columns that can mean two charts, are asked back with a ready call for each.
- `build_chart` returns a short id for each chart (`chart-…`), which a tool of another plugin can take in place of the block.
- `read_charts` names `from_chart` for edits, so a chart is replaced instead of added again.
- The path of a workbook is refused with how to chart its values.
- Tool descriptions changed; tool names are unchanged.

## 0.15.1

- `build_chart` asks once, with the corrected arguments, when the title names a period that the filter left out, when the chart begins before the period in the title, or when a money unit in the title, the caption, a series name or an axis title names another scale than the source column. The same call again builds the chart.
- `eda_profile` states the first and last period of a period column. The filter description says which periods `prefix` and `gte` select.
- One-column aggregates are computed as a summary; top-level labels that repeat the source and months listed in `labels` are read as the matching filter; a title for the right-hand axis alone puts the matching series on that axis. The result says how the arguments were read.
- A copied chart block that cannot be read is answered with the series and the number of values, or with the place where the JSON breaks. An unknown analysis key is answered with the arguments without that key.
- Blocks without values are reported as empty by `check_chart` and the block image API.
- A comparison of periods that differ in length says so first.
- Tool descriptions changed; tool names are unchanged.

## 0.15.0

- `plotly` and `chart-hands-static` blocks can be drawn to a PNG in memory for other plugins (`Symbol.for('dev.chart-hands.block-image-v1')`: `check` and `render`), without the note being open. Maps, WebGL traces, images and anything that would load a resource are refused with the reason. The static chart API v1 is unchanged.
- `compare` with `period` takes the value columns of a wide table, periods inside a column, ranges and larger periods; it reports how many periods each side covers, each group's share of both periods and the change in percentage points. Overlapping periods and columns with different units are refused.
- `source.join` (`join` in `eda_analyze`) puts the columns of a second CSV or note table next to the first by a key column. Months match in any spelling. A key that occurs in several rows of the joined table is refused.
- Date axes for months and days, category axes for labels Plotly would misread. Charts in notes with such labels are switched to categories after drawing unless the author set the axis.
- Static images are laid out at 700×420 and exported at 10/7 scale (still 1000×600 pixels), without a range slider. Static heatmaps take up to 30 rows.
- Title, legend and axis-title spacing, target label position, value labels of narrow bars, negative horizontal bars and outer scatter labels. Long source captions wrap to the figure width.
- Drafted titles and fact lines name the period, the series, the drawn field and the target in words. The visible source line is written in words; the comment line keeps the exact arguments.
- `build_chart` says how an axis unit and a column unit convert when they differ, reads analysis arguments that have only one meaning and says how it read them.
- `read_charts` lists, checks and compares `chart-hands-static` blocks.
- Heatmap suggestions use two independent axes; a new target recomputes the emphasized bars.
- Tool descriptions changed; tool names are unchanged.

## 0.14.0

- Data view in the right sidebar: profile a note table or CSV (rows and columns, column summaries, rows whose cell count differs from the header, total-row candidates, jump to the line) and chart it.
- Chart candidates come from the data's shape without a goal; a goal, columns, aggregation and periods can be set. Each candidate can be previewed, copied or inserted as an interactive or static block.
- Insert puts the block below the source table, or at the cursor of the last edited note for a CSV, as one undoable edit. It re-locates the table when lines moved, refuses when the table changed or appears more than once, and reuses an open editing tab of the note.
- Entry points: editor menu items with the cursor in a table, two commands, note file menu items when the note has a table, CSV file menu items.
- The view restores without reading data or loading chart libraries; a view restored behind another tab loads before it shows a new request.
- Agent tool results and tool descriptions are unchanged.

## 0.13.0

- `eda_analyze` `summary` takes `by` (a category column): the function's value for each column in each group, ranked within each group and overall, with fact lines and `chartArgs`; `build_chart` draws it as bar, barh, line, area or heatmap. A one-column `summary` with `by` charts the groups as categories. `summary` takes 1–20 columns and ranks same-unit columns by function.
- `pivot` with `count` reports each group's total, shares, competition ranks, ranked lines (ties kept), the rows left out for a blank answer or group, and chart arguments for a share bar chart. `summary` on a column with no numeric values is refused with a ready `pivot` or `aggregate` call.
- New `states` analysis `[group, period, state]`: runs, changes, gaps, conflicts and the last observed state per group, paged by group.
- `eda_analyze` and `build_chart` accept a call without `analysis.type` when exactly one type accepts the given keys and columns (first result line says what was filled); `build_chart` without `type` uses the type in `chartArgs`. Otherwise the error lists that call's valid forms; the examples include `pivot [answer, by column]` for a `by` column and put `rows` last, each checked against its own columns.
- Pivot errors: too many series suggests swapping the first two columns when the swapped pivot fits the series and cell limits; a one-column pivot shows a retry call and the period and category columns.
- `aggregate` with three or more columns points to `summary` with `by`. `build_chart` fills `series` when the analysis has one chartable field.
- Display values: floating-point noise removed, values equal at 12 significant digits share one display, averages keep the same decimals in charts, facts and static blocks, `eda_analyze` means between 1 and 10 show two decimals.
- Chart categories drop a prefix every column name shares; `highlight.labels` and `read_charts` `compare` accept either name.
- Long titles wrap to two lines when wider than the note or image, with room kept above a top legend; left-aligned report titles get a small left pad.
- Multi-series maximum and minimum fact lines name the series. Source captions count a column list too long for one line and are placed again for a chart drawn before it had a size or redrawn during placement.
- `build_chart` text, next step and `staticBlockUse` say to insert `staticBlock` in a note that will be exported to HWPX, otherwise `reportSnippet`.
- `eda_profile` returns as many columns as fit the result budget, up to 40.
- Tool descriptions changed; tool names are unchanged.

## 0.12.6

- Builder source captions (the `caption` annotation from `build_chart`) are placed after each draw: `y: 0` with a pixel `yshift` below the lowest visible text under the plot area, the legend and the range slider, and `margin.b` grows to fit, in up to three passes per draw. Static renders run the same placement before the image is taken. The block text is unchanged and other annotations are not touched.
- `check_chart` and `read_charts` hints: `QUOTE_MISMATCH` names a line whose value opens with one quote and ends with the other, with the corrected line, only when correcting all such lines makes the block parse. CR, LF and CRLF line breaks are treated alike.
- A note that cannot draw a block shows its hints under the error, one element per hint.
- `describe()` tool names and arguments are unchanged.

## 0.12.5

- `suggest_chart`: inferred filter conditions past the 4-condition limit, or whose combination matches no rows, are returned in `inferredFilter` (`applied`, `dropped[{condition, reason}]`) and named in the text. Results that drop nothing are unchanged.
- Comparison analysis and `build_chart` state `rank_by` requested → applied (with the mode) and the `source.x` → `source.labels` alias.
- The next step names the key the final result has (`reportSnippet`, or `block` when the snippet is omitted) and counts toward the size check; a pivot still too large stays `RESULT_TOO_LARGE`.
- Summary results tell omitted `minAt`/`maxAt` labels apart from omitted extremes. `nextFrom`/`nextOffset` are unchanged.
- Chart source and build-argument conflicts are collected into one result; the first problem keeps its message.
- `describe()` tool names and arguments are unchanged.

## 0.12.4

- `suggest_chart`: a change-rate request (`증감률`, `growth rate`, `rate of change` and similar) suggests a horizontal bar of `rate` and ranks the analysis by rate; waterfall is left out. With an amount word as well, `difference` comes first. A `%` value column keeps `difference` (%p) and notes it in `cautions`. Items whose base is 0 get `null`. "X 대비 Y" takes Y as the value and X as the reference only when each matches one numeric column; explicit `values`/`reference` are not changed. A period comparison ranked by rate (`result.rankedBy`) puts `rate` in `chartArgs.series`.
- Comparison charts add `target: {value: 100}` only when the reference column name contains `목표`/`계획` or the word `target`, `goal`, `plan` or `planned`. Other references show the ratio without a target line. A `target` given by the caller or stored in a chart is kept.
- `eda_analyze`: a percent column without a function is averaged (it used to be summed), the result says so, and `chartArgs` carries the function used.
- Note and Markdown tables: a row with more nonempty cells than the header is refused with its line; `eda_profile` reports those rows.
- Summary-row candidates are searched in every column and returned with a filter that matches the original cell.
- `build_chart` `from_chart` replaces the previous target line and redraws the facts title.
- `data-insight-chart` Skill (ko, en): checks before analysis, the Excel range to chart path, and triggers for note and Markdown tables.
- `describe()` output is byte-identical to 0.12.3.

## 0.12.3

- Update `plotly.js-dist-min` 4.1.1 → 4.3.1 (4.3.0 prototype pollution fix #8168, 4.2.0 MathJax `javascript:` XSS fix #8051, 4.1.2 responsive sizing through ResizeObserver) and `d3` 7.9.0 → 7.9.2 (entry point `dist/d3.mjs`). Exact pins are kept. `scripts/plotly-no-global.mjs` still finds its end marker; d3 and Plotly are still initialised on first use inside `main.js`. Print fitting reads the same Plotly DOM (`.svg-container > .main-svg` viewBox). `main.js` 5,795,489 → 5,741,291 bytes.

## 0.12.2

- Turning Chart Hands off, reloading it or updating it no longer keeps the previous copy in memory. The build removes Plotly's own `window.Plotly` assignment, so the loader is the only code that sets `window.Plotly` and `window.d3`, and unload removes only what this copy set. Chart render children that Obsidian keeps after unload no longer reach the plugin. Saved library and render functions reject after unload, and a static chart render still running is cancelled.
- `build_chart` with `source.analysis`: every refusal shows a runnable `source: {path, table?, analysis}` plus a series that fits the analysis and chart type, keeps the caller's table, and merges a `source.filter` array into `analysis.filter` (up to 4 conditions).
- `build_chart` without an analysis: refusals about `labels` or `series` come after the file is read, name each problem in this call, list the numeric columns and give a corrected `source`/`series` built from the caller's arguments. File errors come first. A `series[].kind` equal to the chart type (line, bar, area) is ignored and reported in `ignoredArgs`. A non-array `series` no longer ends in `INTERNAL`.
- `eda_analyze`: rejections are bilingual; a one-column aggregate with sum/mean/min/max/median shows the equivalent `summary` call. `summary` statistics gain `minAt`/`maxAt` (row number, line and a label from a period or category column other than the one described).

## 0.12.1

- A Bases file (`.base`) passed as a data source gets its own refusal (`UNSUPPORTED_FORMAT`, not retryable) that points to the host's `render_base` with `summaries` for group totals, instead of the generic CSV/Markdown message with an empty candidate list.

## 0.12.0

- Add `summary` (one value or share per column) and `pivot` (long table to a heatmap grid or one series per category) to `eda_analyze` and to `build_chart` `source.analysis`. A `count` pivot fills combinations without rows with 0; other functions keep `null`. Pivot blocks are written as YAML and fall back to one-line JSON only when the result would exceed the result size limit.
- Draw `indicator` as a gauge (`gauge: true`) with `target` as the threshold and delta reference; percentage gaps are shown in %p.
- `read_charts`: `chart` plus `compare` lists the values that differ from the source data; charts built by `build_chart` carry a `# chart-hands build v1:` recipe line, so `read_charts` returns `rebuild` arguments and the `snippet` line range (block plus fact lines).
- `build_chart` `from_chart` restyles an existing block (style, target line, title, caption) without changing its data, including hand-written blocks.
- `check_chart` adds line hints for blocks that do not parse (unquoted colours, unknown top-level keys, tabs); an empty `fit: {}` no longer stops rendering.
- `suggest_chart` reads chart forms, column names, order words and a single filter value from the request, and returns up to three overview candidates when no goal is given. ISO weeks (`2026-W45`, `주차`, `week`) are period columns by default.
- Name scatter and bubble points from `source.labels`. With a source, `series[].text` must have one label per point; a mismatched length is an error that points to `source.labels`.
- Chronological sort for period columns, ranked `barh` with the first item on top, raw decimals from the data, `normalizedArgs` for repaired arguments, errors with the file's own column names, `source.x` read as the category column on category charts, and folderless file names resolved when unique.
- `get_chart_guide` `dataviewjs` starts with the Dataview state line and adds a note-count example. The `data-insight-chart` Skill (ko, en) covers existing charts, vault note counts, live charts and HWPX export.
- README and README.ko: request examples for wide and long tables, gauges, existing charts, vault counts and live charts.

## 0.11.5

- Ship the `data-insight-chart` Skill (Korean and English) with the plugin. An AI host that supports `host-capabilities-v1` (Verbex, latest version) reads it through the new `describeAssets()` and `readAsset()` provider members. The tool descriptor is unchanged, so older hosts keep working.
- Show on the settings tab whether an enabled AI host can read the plugin's Skills.

## 0.11.4

- Sort ties and labels with one fixed collation instead of the machine locale, so `eda_profile` top values and aggregate group order are the same on every computer (an en-US machine used to order Latin before Hangul).
- First published release of the 0.11.3 changes below (the 0.11.3 tag never got a release because its CI failed on this ordering).

## 0.11.3

- Match English requests in `suggest_chart` at parity with Korean: English negation (`except`, `without`, `not`, `n't`, …), direction phrases (`compared with/to`, `against`, `relative to`, `from A to B`, `as the base/baseline`), prior-period comparison phrases (`year over year`, `YoY`, `MoM`, `QoQ`, …), highlight/display/table wording, English number words (`one`–`ten`), rank and delta quantities, target values (`target of N`, `90% target`, …), and expanded goal keywords.
- Parse English numeric units and currency codes (`K`, `k`, `M`, `B`, `bn`, `mn`, `thousand`, `million`, `billion`, `USD`, `EUR`, `KRW`, `JPY`, `GBP`, `pp`, `pcs`, `units`, `people`, `cases`, `items`, including prefix currency codes and parenthesized negatives) in EDA and charts, with consistent unit spacing (`3 million`, `1,200 USD`, `12 pp` vs `1.2K`, `10kg`) shared between `chart-facts` and `chart-builder`.
- Recognize English month names (`Jan 2025`, `January 2025`, `Jan. 2025`, `Jan-2025`, `2025 Jan`, and standalone month names in period columns) and half-years (`H1 2025`, `2025 H1`, `2025-H1`, `H1`, `H2`) in `periodKey`, column role classification, and `suggest_chart` requests.
- Read a currency symbol with a scale suffix (`$120K`, `€2.5M`, `$3 million`, `($1.2K)`) as one additive unit, shown as `$120K` / `$3 million`.
- Separate the unit in automatic English axis titles (`Change ($K)`); Korean titles are unchanged (`증감(억원)`).
- README and README.ko: new "Better with Verbex" section with plain-language requests and a real `suggest_chart` → `build_chart` output.
- Add side-by-side period comparison candidates to `suggest_chart` when `goal` is `compare` on repeated categories with a period column (and warn when no period is specified so the aggregate combines periods).

## 0.11.2

- Keep each series' own colour on `highlight.labels` categories in multi-series bar charts and pale it elsewhere, instead of painting every series the same highlight colour (series were indistinguishable).
- When `highlight.labels` is given beside `top`, `bottom`, `below_target` or `above_target`, use the labels and report the other selector in `ignoredArgs`; two rank selectors now fail with the received selector names.
- On a chart type without bars, the highlight error now names the type and says to change it to `bar` or `barh` or omit `highlight`.
- End the `build_chart` text result with an explicit next step: when the user asked for the chart in a note, insert `reportSnippet` (or `block`) with an edit tool, because a chart shown only in the reply is not saved. The `staticBlock` line now only says it is for HWPX/PPTX export.

## 0.11.1

- Run full `Plotly.validate` schema checks directly inside `build_chart` when Plotly is available, update `build_chart` and provider instructions accordingly, and let `check_chart` strip surrounding ` ```plotly ` / ` ~~~plotly ` fences.
- Allow `table: 1` on CSV paths (ignoring it) while still rejecting `table` ≥ 2, and treat `title` + `title_from` as using `title` with `title_from` reported in `ignoredArgs`.
- Return ready-to-run `chartArgs` from `eda_analyze` aggregate and compare results (preserved through result-size trimming), and mark `build_chart` `staticBlock` outputs as HWPX/PPTX export only (`staticBlockUse`).
- Omit empty `filter` arrays from provenance comments and automatic captions, format fact scopes with ` · ` instead of nested parentheses, remove inner parentheses in trend title drafts, and add a `Highlighted:` / `강조:` title draft template for `highlight.labels`.
- Report `referenceCandidates` and `needs: ["reference"]` for `suggest_chart` target goals when same-unit numeric columns exist, name actual conflicting keys with a concrete example on `source.analysis` errors, allow `highlight.labels` on multi-series `bar`, `barh` and `combo` charts (including static blocks), and accept prior-period comparison phrases (`전년 대비`, `전년 동기 대비`, `작년 대비`, `전월 대비`, `전기 대비`) with two explicit periods as chronological in `suggest_chart`.
- The tool descriptor changes (build_chart and check_chart wording, provider instructions), so hosts must reapprove the provider.

## 0.11.0

- Parse formatted numbers with units, currency symbols and negative notations (`12%`, `3억원`, `△5`, `(1,234)`), and refuse columns or comparisons that mix units.
- Read pipe tables from Markdown notes (`.md` with 1-based `table`) in `eda_profile`, `eda_analyze`, `build_chart` and `suggest_chart`, and flag summary-row candidates.
- Add `compare` analysis to `eda_analyze` for two-period comparisons and value-against-plan comparisons with common-group totals and unit checks.
- Add report-ready charting to `build_chart`: `report`, `print` and `slides` styles, `target`, `highlight`, `unit`, `caption`, `source.analysis`, `title_from`, provenance comments (`# chart-hands source:`), and deterministic `facts`, `titleDraft`, `factLines` and `reportSnippet` outputs.
- Add non-blocking presentation `advice` to `check_chart` and `build_chart`, report provenance and advice counts in `read_charts`, and add the `report` topic to `get_chart_guide`.
- Add the `suggest_chart` tool to recommend chart types and ready-to-run `build_chart` arguments from a dataset's shape and user request, and raise data tool result limits to 16,000 characters (returning `RESULT_TOO_LARGE` instead of truncating oversized chart outputs).
- The tool descriptor changes (new suggest_chart tool, new arguments and result limits), so hosts must reapprove the provider.

## 0.10.16

- The "New Plotly chart" commands keep the code fence on its own lines, so inserting mid-sentence or above a heading no longer breaks the chart.
- The Dataviewjs command tells you when Dataview is not enabled.
- Add "Insert Plotly chart" to the editor right-click menu.
- The settings tab starts with how to add a chart.

## 0.10.14

- Build charts directly from vault CSV columns with shared EDA filters, numeric validation and frozen values for HWPX export.
- Return EDA JSON once, report matched filter ranges and unlisted numeric columns, and cap row pages at 100 with continuation guidance.
- Suggest CSV paths and column names on errors; profile ten columns per page.
- The updated tool descriptor declares CSV reads and changes its digest, so hosts must reapprove the provider.

## 0.10.9

- Clarify when to use summary and return overall values for non-additive grouped aggregates.
- The updated tool descriptor changes its digest, so hosts must reapprove the provider.

## 0.10.8

- Clarify multi-column summary shares and remind agents to check notes for column meanings and units.
- The updated tool descriptor changes its digest, so hosts must reapprove the provider.

## 0.10.7

- Clarify row sorting errors and show the sort direction in results.

## 0.10.6

- Support summaries of multiple columns and sorted row inspection.
- The updated tool descriptor changes its digest, so hosts must reapprove the provider.

## 0.10.5

- Add filtered CSV analysis, summary sums, and paginated row inspection.
- The updated tool descriptor changes its digest, so hosts must reapprove the provider.

## 0.10.4

- Raise the aggregate default limit to 60 and explain truncated results and their limits.
- The updated tool descriptor changes its digest, so hosts must reapprove the provider.
