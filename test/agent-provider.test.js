// Run: node --test test/agent-provider.test.js
// Loads the plugin bundle outside Obsidian. Sources are JSON, which is valid YAML, so the
// 'obsidian' stub can parse them without a YAML library. Plotly itself is not loaded here,
// so Plotly.validate (the attribute-level check) is not covered by this test.
'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const { chartBlock } = require('./helpers/chart-block');

const load = Module._load;
Module._load = function (request, ...rest) {
    if (request === 'obsidian') {
        return {
            Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' },
            // An unquoted # starts a YAML comment, which leaves the value null.
            parseYaml: (text) => JSON.parse(text.replace(/^\s*#.*$/gm, '').replace(/#[0-9a-fA-F]{3,8}/g, 'null')),
            stringifyYaml: (value) => JSON.stringify(value, null, 2) + '\n'
        };
    }
    return load.call(this, request, ...rest);
};
const bundle = new Module(path.join(__dirname, 'plugin-under-test.js'), module);
bundle.filename = bundle.id;
bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
const { default: Plugin, createAgentProvider } = bundle.exports;
Module._load = load;

const MANIFEST = { id: 'chart-hands', name: 'Chart Hands', version: '0.9.3' };
const provide = (markdown, locale) => createAgentProvider({
    app: {
        vault: {
            getAbstractFileByPath: (file) => file === 'notes/chart.md' ? { path: file, extension: 'md' }
                : file === 'doc.pdf' ? { path: file, extension: 'pdf' }
                : file === 'data.base' ? { path: file, extension: 'base' }
                : /^data\.(xlsx|xlsm|xls|ods)$/.test(file) ? { path: file, extension: file.split('.').pop() } : null,
            cachedRead: async () => markdown
        }
    },
    manifest: MANIFEST
}, locale);
const text = (result) => result.content.map(part => part.text).join('\n');
const errorCode = (result) => result._meta && result._meta['dev.agentinterop/error'] && result._meta['dev.agentinterop/error'].code;

test('Markdown tables work through all data providers and tilde fences hide charts', async () => {
    const note = '| name | value |\n|---|---|\n| A | 1 |\n\n| name | value |\n|---|---|\n| B | 2 |';
    const p = provide(note);
    const prof = await p.callTool('eda_profile', { path: 'notes/chart.md', table: 2 });
    assert.equal(prof.structuredContent.table.startLine, 5);
    const rows = await p.callTool('eda_analyze', { path: 'notes/chart.md', table: 2, analysis: { type: 'rows', columns: ['name'] } });
    assert.equal(rows.structuredContent.rows[0].line, 7);
    const chart = await p.callTool('build_chart', { type: 'bar', source: { path: 'notes/chart.md', table: 2, labels: 'name' }, series: [{ column: 'value' }] });
    assert.equal(chart.structuredContent.source.table.index, 2);
    const fenced = provide('~~~ text `code`\n```plotly\n{}\n```\n~~~');
    const read = await fenced.callTool('read_charts', { path: 'notes/chart.md' });
    assert.equal(read.structuredContent.charts, 0);
});

test('data source paths reject Bases with guidance across all entry points', async () => {
    const note = '```plotly\n{"data": [{"y": [1]}]}\n```';
    const messages = {
        ko: 'Bases 파일(.base)은 Chart Hands가 읽는 자료가 아닙니다. 호스트의 render_base로 Base를 렌더링하고(그룹 합계는 summaries로), 그 수를 labels와 series 값으로 넘기세요.',
        en: "Bases files (.base) are not a data source for Chart Hands. Render the Base with the host's render_base (with summaries for group totals), then pass the numbers as labels and series values."
    };
    for (const locale of ['ko', 'en']) {
        const provider = provide(note, locale);
        const calls = [
            ['eda_profile', { path: 'data.base' }],
            ['eda_analyze', { path: 'data.base', analysis: { type: 'rows' } }],
            ['suggest_chart', { path: 'data.base' }],
            ['build_chart', { type: 'bar', source: { path: 'data.base' }, series: [{ column: 'value' }] }],
            ['read_charts', { path: 'notes/chart.md', chart: 1, compare: { path: 'data.base' } }]
        ];
        for (const [name, args] of calls) {
            const result = await provider.callTool(name, args);
            assert.equal(text(result), messages[locale], `${locale} ${name}`);
            assert.deepEqual(result.structuredContent, { code: 'UNSUPPORTED_FORMAT', retryable: false });
            assert.deepEqual(result._meta['dev.agentinterop/error'], { code: 'UNSUPPORTED_FORMAT', retryable: false });
        }
        const pdf = await provider.callTool('eda_profile', { path: 'doc.pdf' });
        assert.equal(text(pdf), locale === 'ko'
            ? 'CSV 파일(.csv) 또는 표가 있는 Markdown 노트(.md)만 분석할 수 있습니다. 이 폴더의 CSV(같은 자료일 때만 쓰세요): (없음).'
            : 'Only CSV files (.csv) or Markdown notes (.md) containing tables can be analyzed. CSV files in this folder (use one only if it holds the same data): (none).');
        assert.deepEqual(pdf.structuredContent, { code: 'UNSUPPORTED_FORMAT', retryable: true });
        for (const ext of ['xlsx', 'xlsm', 'xls', 'ods']) {
            const result = await provider.callTool('suggest_chart', { path: `data.${ext}` });
            assert.equal(text(result), locale === 'ko'
                ? `엑셀 파일(.${ext})은 Chart Hands가 읽는 자료가 아닙니다. 엑셀을 읽는 도구로 필요한 시트의 값을 읽거나 집계한 뒤, 그 수를 build_chart의 labels와 series 값으로 넘기세요.`
                : `Excel files (.${ext}) are not a data source for Chart Hands. Read or aggregate the sheet you need with a tool that reads workbooks, then pass the numbers to build_chart as labels and series values.`);
            assert.deepEqual(result.structuredContent, { code: 'UNSUPPORTED_FORMAT', retryable: false });
            // Said before any complaint about the other arguments, and for a file that is not in the vault too.
            const wrongArguments = await provider.callTool('build_chart', { type: 'bar', title: 't', source: { path: `없는 폴더/data.${ext}`, labels: '담당', analysis: { type: 'summary', columns: ['예산액', '집행액'], function: 'sum' } } });
            assert.equal(text(wrongArguments), text(result));
        }
    }
});

// What an agentinterop host accepts: JSON only, no undefined, no class instances.
const assertPlainJson = (value, where = '$') => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
    if (typeof value === 'number') return assert.ok(Number.isFinite(value), `${where}: non-finite number`);
    assert.equal(typeof value, 'object', `${where}: ${typeof value} is not JSON`);
    if (Array.isArray(value)) return value.forEach((item, index) => assertPlainJson(item, `${where}[${index}]`));
    assert.equal(Object.getPrototypeOf(value), Object.prototype, `${where}: not a plain object`);
    for (const [key, item] of Object.entries(value)) assertPlainJson(item, `${where}.${key}`);
};

test('the plugin class is still the module export', () => {
    assert.equal(typeof Plugin, 'function');
    assert.equal(typeof Plugin.prototype.onload, 'function');
});

test('descriptor follows the agentinterop v1 subset', async () => {
    const provider = provide('');
    assert.equal(provider.protocol, 'agentinterop');
    assert.equal(provider.protocolVersion, 1);
    const descriptor = await provider.describe();
    assertPlainJson(descriptor);
    assert.deepEqual(descriptor.provider, { id: 'chart-hands', name: 'Chart Hands', version: '0.9.3', description: descriptor.provider.description });
    assert.ok(descriptor.instructions.length <= 2000);
    assert.ok(descriptor.instructions.includes('Use filter to select rows and rows to inspect paginated cells. Column meanings and units are not in the CSV: before reading values as amounts or ratios, check the notes the host lists as mentioning the file.'));
    assert.ok(descriptor.instructions.includes('quote its computed numbers instead of doing arithmetic yourself.'));
    assert.ok(descriptor.instructions.includes('summary for one overall total or average of a column (with filter for a period), summary with by to compare several columns across groups, aggregate for one value per group'));
    assert.ok(descriptor.instructions.includes('For values from a vault CSV, use build_chart with source; never copy the numbers by hand. Write a block yourself only for types build_chart lacks.'));
    for (const locale of ['ko', 'en']) {
        const localized = await provide('', locale).describe();
        assert.ok(localized.instructions.length <= 1950, `${locale}: instructions length`);
        assert.ok(localized.instructions.includes('compare for two periods or a value against its plan'), locale);
        assert.ok(localized.instructions.includes('suggest_chart picks chart types for the question from the data; for a report chart call get_chart_guide report.'), locale);
        assert.ok(localized.instructions.includes('build_chart checks the blocks it builds; run check_chart on any block you write or edit yourself, and fix every problem it reports; advice items are optional notes.'), locale);
        assert.ok(localized.tools.find(tool => tool.name === 'build_chart').description.includes("Build a plotly block and check it against Plotly's schema."), locale);
        for (const tool of localized.tools) {
            assert.ok(tool.description.length <= 1000, `${locale} ${tool.name}: description length`);
        }
    }
    const description = descriptor.tools.find(tool => tool.name === 'eda_analyze').description;
    for (const phrase of [
        'stats and shares for 1–20 numeric columns', '"op":"gte","value":"2025-01"',
        'aggregate groups by columns[0], reduces columns[1] (sum, mean, count, min, max, median)',
        'count may omit columns[1]', 'overall reduces all matching rows', 'label or original for change from the previous group'
    ]) assert.ok(description.includes(phrase));
    const build = descriptor.tools.find(tool => tool.name === 'build_chart').inputSchema;
    assert.deepEqual(build.required ?? [], []);
    assert.match(build.properties.series.items.properties.values.description, /Indicator: \[value, reference\?\]/);
    assert.ok(descriptor.tools.find(tool => tool.name === 'eda_analyze').description.length <= 1024);
    assert.deepEqual(descriptor.tools.map(tool => [tool.name, tool._meta['dev.agentinterop/effect']]), [['eda_profile', 'read'], ['eda_analyze', 'read'], ['check_chart', 'pure'], ['read_charts', 'read'], ['get_chart_guide', 'pure'], ['build_chart', 'read'], ['suggest_chart', 'read']]);
    assert.deepEqual(descriptor.tools.map(tool => [tool.name, tool._meta['dev.agentinterop/maxResultChars']]), [['eda_profile', 16000], ['eda_analyze', 16000], ['check_chart', 8000], ['read_charts', 8000], ['get_chart_guide', 8000], ['build_chart', 16000], ['suggest_chart', 16000]]);
    for (const tool of descriptor.tools) {
        assert.match(tool.name, /^[a-z][a-z0-9_]{1,40}$/);
        assert.ok(`plg__chart-hands__${tool.name}`.length <= 64);
        assert.ok(tool.description.length <= 1024);
        assert.equal(tool.inputSchema.additionalProperties, false);
        // A host shows a non-core tool only on a keyword match; without keywords it is never shown.
        assert.notEqual(tool._meta['dev.agentinterop/group'], 'core');
        assert.ok(tool._meta['dev.agentinterop/keywords'].length > 0);
    }
});

test('public input schemas accept calls with omitted types', async () => {
    const Ajv = require('ajv');
    const ajv = new Ajv();
    const { tools } = await provide('').describe();
    const analysis = { by: 'group', columns: ['value'], function: 'mean' };
    const path = 'data.csv';
    for (const [name, args] of [
        ['eda_analyze', { path, analysis }],
        ['build_chart', { source: { path, analysis } }],
        ['build_chart', { from_chart: { path: 'note.md', chart: 1 } }]
    ]) {
        const schema = tools.find(tool => tool.name === name).inputSchema;
        const valid = ajv.compile(schema);
        assert.ok(valid(args), JSON.stringify(valid.errors));
        if (name === 'eda_analyze') assert.equal(valid({ path, analysis: { by: 'group' } }), false);
        if (args.source) assert.equal(valid({ source: { path, analysis: { type: 'states', columns: ['group', 'period', 'state'] } } }), false);
    }
});

test('all descriptor tool keywords satisfy the Verbex limits without duplicates or encoding damage', async () => {
    const descriptor = await provide('').describe();
    // Verbex src/provider/interop/descriptorSchema.ts strings(): at most 32 strings, each 1-64 characters.
    // Duplicates and question-mark-only entries are additional regression guards for our metadata.
    for (const tool of descriptor.tools) {
        const keywords = tool._meta['dev.agentinterop/keywords'];
        assert.ok(Array.isArray(keywords), `${tool.name}: keywords must be an array`);
        assert.ok(keywords.length <= 32, `${tool.name}: at most 32 keywords`);
        assert.equal(new Set(keywords).size, keywords.length, `${tool.name}: no duplicate keywords`);
        for (const keyword of keywords) {
            assert.equal(typeof keyword, 'string', `${tool.name}: keyword must be a string`);
            assert.ok(keyword.length >= 1 && keyword.length <= 64, `${tool.name}: keyword length must be 1-64`);
            assert.doesNotMatch(keyword, /^\?+$/, `${tool.name}: keyword must not be corrupted to question marks`);
        }
    }
});

test('EDA tools expose the dedicated 32-keyword vocabulary', async () => {
    const expected = [
        'eda', 'data', 'csv', 'statistics', 'correlation', 'dataset', 'aggregate',
        '데이터', '분석', '통계', '집계', '합계', '평균', '상관', '분포', '추이', '인사이트', '계산', '누계',
        'chart', 'graph', 'plot', 'visuali', 'histogram', 'heatmap', 'dashboard',
        '차트', '그래프', '시각화', '히트맵', '산점도', '대시보드'
    ];
    assert.equal(expected.length, 32);
    const descriptor = await provide('').describe();
    const edaTools = descriptor.tools.filter(tool => tool.name.startsWith('eda_'));
    assert.ok(edaTools.length >= 2);
    for (const tool of edaTools) {
        assert.deepEqual(tool._meta['dev.agentinterop/keywords'], expected, tool.name);
    }
});

test('check_chart applies the code block rules', async () => {
    const provider = provide('');
    const good = await provider.callTool('check_chart', { source: '{"data": [{"x": [1, 2, 3], "y": [2, 4, 8], "type": "bar", "name": "sales"}], "layout": {"title": {"text": "Q1"}, "yaxis": {"title": {"text": "KRW"}}}, "fit": "fill"}' });
    assert.notEqual(good.isError, true);
    assertPlainJson(good);
    assert.equal(text(good), 'No problems · traces: 1(bar "sales" 3 points) · title "Q1"');
    assert.deepEqual(good.structuredContent, { valid: true, problems: 0, traces: 1 });

    const bad = await provider.callTool('check_chart', { source: '{"data": {"x": [1]}, "options": {}, "fit": "wide", "layout": []}' });
    assert.notEqual(bad.isError, true, 'a chart with problems is a successful check');
    assert.equal(bad.structuredContent.valid, false);
    assert.equal(bad.structuredContent.problems, 4);
    assert.match(text(bad), /Unsupported top-level keys: options/);
    assert.match(text(bad), /fit must be one of: off, shrink, fill/);
    assert.match(text(bad), /data must be a list of traces/);
    assert.match(text(bad), /layout must be an object/);

    assert.match(text(await provider.callTool('check_chart', { source: '{"data": [' })), /Cannot parse as YAML\/JSON/);
    assert.match(text(await provider.callTool('check_chart', { source: '{"layout": {}}' })), /data is missing/);
    // YAML reads `fit: off` as false; the block processor accepts booleans.
    assert.equal((await provider.callTool('check_chart', { source: '{"data": [{"y": [1]}], "fit": false}' })).structuredContent.valid, true);
    // F1: fenced plotly blocks (```plotly and ~~~plotly) are stripped before checking.
    assert.equal((await provider.callTool('check_chart', { source: '```plotly\n{"data": [{"y": [1]}]}\n```' })).structuredContent.valid, true);
    assert.equal((await provider.callTool('check_chart', { source: '~~~plotly\n{"data": [{"y": [1]}]}\n~~~' })).structuredContent.valid, true);
});

test('F1/F2: build_chart runs Plotly.validate when available and CSV allows table: 1', async () => {
    let validated = 0;
    const files = { 'data.csv': 'name,value\nA,1\nB,2' };
    const make = (validate) => createAgentProvider({
        app: { vault: { getAbstractFileByPath: p => Object.hasOwn(files, p) ? { path: p, extension: 'csv' } : null, cachedRead: async f => files[f.path] } },
        manifest: MANIFEST,
        ...(validate ? { ensureLibraries: async () => ({ validate }) } : {})
    }, 'en');
    const ok = await make(() => { validated++; return []; }).callTool('build_chart', { type: 'bar', labels: ['A'], series: [{ values: [1] }] });
    assert.equal(validated, 1);
    assert.equal(ok.structuredContent.valid, true);
    assert.equal(text(ok).split('\n')[0], "Built and checked a plotly block against Plotly's schema: no problems.");
    const bad = await make(() => [{ msg: 'Bad schema attribute' }]).callTool('build_chart', { type: 'bar', labels: ['A'], series: [{ values: [1] }] });
    assert.equal(bad.structuredContent.valid, false);
    assert.match(text(bad), /Bad schema attribute/);
    const noPlotly = await make(null).callTool('build_chart', { type: 'bar', labels: ['A'], series: [{ values: [1] }] });
    assert.equal(text(noPlotly).split('\n')[0], 'Built a plotly block. Basic checks found no problems; call check_chart for full Plotly schema validation.');
    // F2: CSV table: 1 is accepted (ignored), table >= 2 is rejected.
    const csvProvider = make(null);
    const prof1 = await csvProvider.callTool('eda_profile', { path: 'data.csv', table: 1 });
    assert.notEqual(prof1.isError, true);
    assert.equal(prof1.structuredContent.rowCount, 2);
    assert.equal(errorCode(await csvProvider.callTool('eda_profile', { path: 'data.csv', table: 2 })), 'INVALID_ARGUMENT');
});

test('read_charts finds plotly blocks, reports line ranges and pages without gaps', async () => {
    const note = [
        '# note', '',
        '```plotly', '{"data": [{"y": [1, 2]}]}', '```', '',
        '~~~plotly', '{"data": [], "extra": 1}', '~~~', '',
        '```js', 'const plotly = 1', '```', '',
        '```dataviewjs', 'window.renderPlotly(this.container, [], {}, {})', '```', '',
        '```plotly', '{"data": [{"y": [1]}]}'
    ].join('\r\n');
    const result = await provide(note).callTool('read_charts', { path: 'notes/chart.md' });
    assert.notEqual(result.isError, true);
    assertPlainJson(result);
    assert.deepEqual(result._meta, { 'dev.agentinterop/resource': { path: 'notes/chart.md' } });
    const { items, ...summary } = result.structuredContent;
    assert.deepEqual(summary, { charts: 3, from: 1, to: 3, withProblems: 1, dataviewBlocks: 1, complete: true, advice: [{ chart: 1, count: 2 }, { chart: 3, count: 2 }] });
    assert.deepEqual(items.map(({ chart, snippet, closed, rebuild }) => [chart, snippet, closed, rebuild]), [
        [1, { startLine: 3, endLine: 5 }, true, null],
        [2, { startLine: 7, endLine: 9 }, true, null],
        [3, { startLine: 19, endLine: 20 }, false, null]
    ]);
    const lines = text(result).split('\n');
    assert.equal(lines[0], 'Note notes/chart.md · 3 plotly chart(s) · showing 1-3 · 1 dataviewjs chart block(s), not checked');
    assert.match(lines[1], /from_chart:\{"path":"notes\/chart\.md","chart":/);
    assert.equal(lines[2], 'Chart 1 · lines 3-5 · traces: 1(scatter 2 points) · no problems · 2 advice');
    assert.equal(lines[3], 'Chart 2 · lines 7-9 · traces: 0 · 2 problem(s)');
    assert.equal(lines[6], 'Chart 3 · lines 19-20 · no closing fence · traces: 1(scatter 1 points) · no problems · 2 advice');

    const many = provide(Array.from({ length: 45 }, (_, index) => `\`\`\`plotly\n{"data": [{"y": [${index}]}]}\n\`\`\`\n`).join('\n'));
    let from = 1, seen = 0, pages = 0;
    for (;;) {
        const page = await many.callTool('read_charts', { path: 'notes/chart.md', from });
        assert.notEqual(page.isError, true);
        assert.equal(page.structuredContent.from, from);
        assert.ok(text(page).length + 1 + JSON.stringify(page.structuredContent).length <= 8000, 'a page must fit the declared maxResultChars');
        seen += page.structuredContent.to - page.structuredContent.from + 1;
        pages++;
        if (page.structuredContent.complete) break;
        assert.ok(text(page).endsWith(`… continue with from=${page.structuredContent.nextFrom} (${45 - page.structuredContent.to} more chart(s))`));
        from = page.structuredContent.nextFrom;
    }
    assert.equal(seen, 45);
    assert.equal(pages, 3);
    assert.equal(errorCode(await many.callTool('read_charts', { path: 'notes/chart.md', from: 46 })), 'INVALID_ARGUMENT');

    const empty = await provide('no charts here').callTool('read_charts', { path: 'notes/chart.md' });
    assert.equal(text(empty), 'Note notes/chart.md · 0 plotly chart(s)');
    assert.equal(empty.structuredContent.complete, true);
});

test('invalid calls return a typed error instead of throwing', async () => {
    const provider = provide('');
    assert.equal(errorCode(await provider.callTool('read_charts', { path: '../outside.md' })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('read_charts', { path: 'C:/absolute.md' })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('read_charts', { path: 'notes/none.md' })), 'NOT_FOUND');
    assert.equal(errorCode(await provider.callTool('read_charts', { path: 'doc.pdf' })), 'UNSUPPORTED_FORMAT');
    assert.equal(errorCode(await provider.callTool('draw_chart', {})), 'UNKNOWN_TOOL');
    assert.equal(errorCode(await provider.callTool('constructor', {})), 'UNKNOWN_TOOL');
    provider.dispose();
    assert.equal(errorCode(await provider.callTool('check_chart', { source: '{}' })), 'DISPOSED');
});

test('check_chart catches mistakes that parse but draw nothing useful', async () => {
    const provider = provide('');
    const unquoted = await provider.callTool('check_chart', { source: '{"data": [{"y": [1], "line": {\n"color": #2563EB}}]}' });
    assert.match(text(unquoted), /Line 2: unquoted colour/);
    const quoted = await provider.callTool('check_chart', { source: '{"data": [{"y": [1], "line": {"color": "#2563EB"}}]}' });
    assert.equal(quoted.structuredContent.valid, true);
    const nullColour = await provider.callTool('check_chart', { source: '{"data": [{"y": [1], "marker": {"color": null}}]}' });
    assert.match(text(nullColour), /marker\.color is empty/);
    const script = await provider.callTool('check_chart', { source: '{"data": [{"y": [1], "name": "${series}"}]}' });
    assert.match(text(script), /looks like JavaScript/);
    const mismatch = await provider.callTool('check_chart', { source: '{"data": [{"x": [1, 2, 3], "y": [1, 2]}], "layout": {"barmode": "group"}}' });
    assert.match(text(mismatch), /x has 3 points but y has 2/);
    assert.match(text(mismatch), /barmode only affects bar/);
    const stringTitle = await provider.callTool('check_chart', { source: '{"data": [{"y": [1]}], "layout": {"title": "Sales", "xaxis": {"title": "Month"}}}' });
    assert.match(text(stringTitle), /layout\.title is a plain string/);
    assert.match(text(stringTitle), /layout\.xaxis\.title is a plain string/);
    const advanced = [
        ['{"type": "scattermapbox", "lat": [1], "lon": [2]}', /use scattermap with layout\.map/],
        ['{"type": "treemap", "labels": ["A", "B"], "parents": [""]}', /labels and parents arrays of the same length/],
        ['{"type": "sunburst", "labels": ["A", "B"], "parents": ["", "C"]}', /every parent must be one of the labels/],
        ['{"type": "sankey", "node": {"label": ["A", "B"]}, "link": {"source": [0], "target": [1, 0], "value": [1]}}', /link\.source, link\.target and link\.value/],
        ['{"type": "sankey", "node": {"label": ["A", "B"]}, "link": {"source": [0], "target": [2], "value": [1]}}', /0-based indexes into node\.label \(0 to 1\)/],
        ['{"type": "candlestick", "x": [1, 2], "open": [1, 2], "high": [2, 3], "low": [0, 1]}', /open, high, low and close/],
        ['{"type": "waterfall", "x": ["a", "b"], "y": [1, 2], "measure": ["relative"]}', /measure has 1 items but there are 2 values/],
        ['{"type": "surface", "z": [1, 2, 3]}', /z must be a list of rows/]
    ];
    for (const [trace, pattern] of advanced) {
        assert.match(text(await provider.callTool('check_chart', { source: `{"data": [${trace}]}` })), pattern, trace);
    }
    const sankey = '{"type": "sankey", "node": {"label": ["A", "B"]}, "link": {"source": [0], "target": [1], "value": [1]}}';
    assert.equal((await provider.callTool('check_chart', { source: `{"data": [${sankey}]}` })).structuredContent.valid, true);
    assert.equal((await provider.callTool('check_chart', { source: '{"data": [{"type": "heatmap", "x": [1, 2], "y": [1, 2], "z": [3, 4]}]}' })).structuredContent.valid, true);
    assert.match(text(await provider.callTool('check_chart', { source: '{"data": [{"y": [1]}], "frames": []}' })), /Animations \(frames\) are not available/);
});

test('get_chart_guide returns each topic and rejects unknown ones', async () => {
    const provider = provide('');
    const descriptor = await provider.describe();
    const tool = descriptor.tools.find(item => item.name === 'get_chart_guide');
    assert.ok(tool.inputSchema.properties.topic.enum.includes('report'));
    for (const topic of tool.inputSchema.properties.topic.enum) {
        const result = await provider.callTool('get_chart_guide', { topic });
        assert.notEqual(result.isError, true, topic);
        assertPlainJson(result);
        assert.ok(text(result).length > 200 && text(result).length <= 8000, `${topic} fits one result`);
        assert.equal(result.structuredContent.topic, topic);
    }
    assert.ok(text(await provider.callTool('get_chart_guide', { topic: 'report' })).startsWith('Report charts: a chart for a report, briefing or approval document, built from vault data so every number can be traced.'));
    assert.match(text(await provider.callTool('get_chart_guide', {})), /top-level keys/);
    assert.equal(errorCode(await provider.callTool('get_chart_guide', { topic: 'nope' })), 'INVALID_ARGUMENT');
});

test('build_chart makes checked blocks for every chart type', async () => {
    const provider = provide('');
    const labels = ['Jan', 'Feb', 'Mar'];
    const cases = [
        { type: 'line', labels, series: [{ name: 'A', values: [1, 2, 3] }, { name: 'B', values: [3, 2, 1] }], title: 'Trend', x_title: 'Month', y_title: 'Sales (KRW)' },
        { type: 'bar', labels, series: [{ values: [1, 2, 3] }] },
        { type: 'bar', labels, series: [{ values: [1, 2, 3] }, { values: [3, 2, 1] }], stacked: true },
        { type: 'barh', labels, series: [{ values: [1, 2, 3] }], y_title: 'Category', x_title: 'Amount' },
        { type: 'pie', labels, series: [{ values: [1, 2, 3] }] },
        { type: 'scatter', series: [{ name: 'S', x: [1, 2], values: [3, 4] }] },
        { type: 'line', labels, series: [{ values: [1, 2, 3] }], style: 'plain' },
        { type: 'area', labels, series: [{ values: [1, 2, 3] }, { values: [2, 2, 2] }], stacked: true, range_slider: true },
        { type: 'combo', labels, series: [{ name: 'Revenue', values: [10, 12, 15] }, { name: 'Margin', values: [8, 9, 11], secondary: true }], y2_title: 'Margin (%)' },
        { type: 'donut', labels, series: [{ values: [1, 2, 3] }] },
        { type: 'bubble', series: [{ x: [1, 2, 3], values: [3, 1, 2], size: [10, 40, 90], text: ['a', 'b', 'c'] }] },
        { type: 'treemap', labels: ['All', 'A', 'B'], parents: ['', 'All', 'All'], series: [{ values: [5, 2, 3] }] },
        { type: 'sunburst', labels: ['All', 'A', 'B'], parents: ['', 'All', 'All'], series: [{ values: [0, 2, 3] }] },
        { type: 'waterfall', labels: ['Start', 'Up', 'End'], measure: ['absolute', 'relative', 'total'], series: [{ values: [10, 5, 0] }] },
        { type: 'funnel', labels: ['Visit', 'Cart', 'Buy'], series: [{ values: [100, 40, 12] }, { values: [80, 35, 15] }] },
        { type: 'histogram', series: [{ values: [1, 2, 2, 3, 3, 3] }], bins: 3 },
        { type: 'box', series: [{ values: [1, 2, 2, 3, 9] }, { values: [2, 3, 4] }] },
        { type: 'violin', series: [{ values: [1, 2, 2, 3, 9] }] },
        { type: 'heatmap', labels, series: [{ name: 'Row A', values: [1, -2, 3] }, { name: 'Row B', values: [4, 5, -6] }] },
        { type: 'radar', labels, series: [{ values: [3, 4, 5] }] },
        { type: 'indicator', series: [{ name: 'Revenue', values: [120, 100] }] }
    ];
    for (const args of cases) {
        const result = await provider.callTool('build_chart', args);
        assert.notEqual(result.isError, true, JSON.stringify(args));
        assertPlainJson(result);
        assert.equal(result.structuredContent.valid, true, text(result));
        assert.match(chartBlock(result), /^```plotly\n[\s\S]+\n```$/);
        const body = JSON.parse(chartBlock(result).split('\n').slice(1, -1).join('\n'));
        assert.deepEqual(Object.keys(body).filter(key => !['data', 'layout', 'config'].includes(key)), []);
    }
    const built = async args => JSON.parse(chartBlock(await provider.callTool('build_chart', args)).split('\n').slice(1, -1).join('\n'));
    const stacked = await built(cases[2]);
    assert.equal(stacked.layout.barmode, 'stack');
    const horizontal = await built(cases[3]);
    assert.equal(horizontal.data[0].orientation, 'h');
    assert.equal(horizontal.layout.yaxis.title.text, 'Category');
    const plain = await built(cases[6]);
    assert.equal(plain.data[0].marker, undefined);
    const area = await built(cases[7]);
    assert.equal(area.data[1].stackgroup, 'one');
    assert.deepEqual(area.layout.xaxis.rangeslider, { visible: true });
    const combo = await built(cases[8]);
    assert.deepEqual(combo.data.map(trace => [trace.type, trace.yaxis]), [['bar', undefined], ['scatter', 'y2']]);
    assert.equal(combo.layout.yaxis2.overlaying, 'y');
    assert.equal(combo.layout.yaxis2.title.text, 'Margin (%)');
    // Parent values that equal the sum of their children are totals; zero parents fall back to remainder.
    assert.equal((await built(cases[11])).data[0].branchvalues, 'total');
    assert.equal((await built(cases[12])).data[0].branchvalues, undefined);
    const heatmap = await built(cases[18]);
    assert.deepEqual(heatmap.data[0].z, [[1, -2, 3], [4, 5, -6]]);
    assert.deepEqual(heatmap.data[0].y, ['Row A', 'Row B']);
    assert.equal(heatmap.data[0].zmid, 0);
    const radar = await built(cases[19]);
    assert.deepEqual(radar.data[0].theta, ['Jan', 'Feb', 'Mar', 'Jan']);
    const indicator = await built(cases[20]);
    assert.equal(indicator.data[0].mode, 'number+delta');
    assert.equal(indicator.data[0].delta.reference, 100);
    assert.match(text(await provider.callTool('build_chart', { type: 'treemap', labels: ['All', 'A'], parents: ['', 'All'], series: [{ values: [1, 1] }, { values: [2, 2] }] })), /treemap에는 계열 하나만 들어갑니다\. 첫 계열\(#1\)만 그렸고 #2은\(는\) 그리지 않았습니다/);
});

test('bar and waterfall labels retain fractional values', async () => {
    const { format } = await import('d3-format');
    const provider = provide('');
    const getTrace = async (type, extra = {}) => {
        const result = await provider.callTool('build_chart', { type, labels: ['A', 'B'], series: [{ values: [0.125, 0.42] }], ...extra });
        assert.notEqual(result.isError, true, text(result));
        return JSON.parse(chartBlock(result).split('\n').slice(1, -1).join('\n')).data[0];
    };
    for (const type of ['bar', 'barh']) {
        const trace = await getTrace(type);
        assert.equal(trace.texttemplate, '%{text}');
        assert.deepEqual(trace.text, ['0.125', '0.420']);
    }
    const waterfall = await getTrace('waterfall', { measure: ['relative', 'total'] });
    assert.equal(format(waterfall.texttemplate[0].match(/:([^}]+)}/)[1])(0.125), '+0.125');
    assert.equal(format(waterfall.texttemplate[1].match(/:([^}]+)}/)[1])(0.42), '0.42');
});

test('build_chart offers a data-only static block for compatible report inputs', async () => {
    const provider = provide('', 'en');
    const args = { type: 'bar', title: 'Rates', labels: ['Q1', 'Q2'], series: [{ values: [0.125, 0.42] }] };
    const result = await provider.callTool('build_chart', args);
    assert.match(result.structuredContent.staticBlock, /^```chart-hands-static\n/);
    assert.equal(result.structuredContent.staticBlockUse, 'renders in notes too; put it in place of reportSnippet in a note an agent will export to HWPX; for PPTX pass chartId instead, to create_deck as slides[].chart');
    assert.ok(text(result).split('\n').includes('staticBlock also renders as a chart in notes. In a note that will be exported to HWPX insert staticBlock: it is short and easy to copy exactly. HWPX Exporter also draws plotly blocks as images (check_export tells which). For PPTX, give create_deck or check_deck the id only, without copying the chart: slides[].chart = "' + result.structuredContent.chartId + '". A note takes the block, not the id.'));
    assert.ok(text(result).endsWith('Next: if the user asked for the chart in a note, insert it into that note with an edit tool: staticBlock if that note will be exported to HWPX, otherwise reportSnippet. A chart shown only in the reply is not saved.'));
    const koResult = await provide('', 'ko').callTool('build_chart', args);
    assert.equal(koResult.structuredContent.staticBlockUse, 'renders in notes too; put it in place of reportSnippet in a note an agent will export to HWPX; for PPTX pass chartId instead, to create_deck as slides[].chart');
    assert.ok(text(koResult).split('\n').includes('staticBlock도 노트에서 차트로 그려집니다. HWPX로 내보낼 노트에는 staticBlock을 넣으세요. 짧아서 그대로 옮기기 쉽습니다. plotly 블록도 HWPX Exporter가 그림으로 담습니다(check_export로 확인). PPTX의 create_deck·check_deck에는 차트 내용을 옮겨 적지 않고 번호만 줍니다: slides[].chart = "' + koResult.structuredContent.chartId + '". 노트에는 번호가 아니라 블록을 넣습니다.'));
    assert.ok(text(koResult).endsWith('다음 단계: 노트에 넣으라는 요청이면 편집 도구로 그 노트에 넣으세요. 그 노트를 HWPX로 내보낼 계획이면 staticBlock을, 아니면 reportSnippet을 넣습니다. 답에만 보인 차트는 노트에 저장되지 않습니다.'));
    const source = result.structuredContent.staticBlock.split('\n')[1];
    assert.deepEqual(JSON.parse(source), args);
    const markup = await provider.callTool('build_chart', { ...args, title: '<b>Rates</b>' });
    assert.match(markup.structuredContent.staticBlock, /^```chart-hands-static\n/);
});

test('build_chart rejects data that does not fit the chart type', async () => {
    const provider = provide('');
    const labels = ['a', 'b'];
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'bar', series: [{ values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'bar', labels, series: [{ values: [1, 2, 3] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'scatter', series: [{ values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'gantt', labels, series: [{ values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'bubble', series: [{ x: [1, 2], values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'treemap', labels, series: [{ values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'treemap', labels, parents: ['', 'x'], series: [{ values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'waterfall', labels, measure: ['total'], series: [{ values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'radar', labels, series: [{ values: [1, 2] }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'pie', labels, series: [{ values: [1, 2], secondary: true }] })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'pie', labels, series: [{ values: [1, 2] }], range_slider: true })), 'INVALID_ARGUMENT');
    assert.equal(errorCode(await provider.callTool('build_chart', { type: 'bar', labels, series: [] })), 'INVALID_ARGUMENT');
});
