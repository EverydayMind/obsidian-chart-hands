import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import buildPlugin from './helpers/build-plugin.js';
import { loadHarness } from './helpers/locale-harness.js';
import { parseStaticChart } from '../src/static-chart.js';
import { invalidStaticChartMessage } from '../src/block-image.js';

const code = buildPlugin();
const plain = value => JSON.parse(JSON.stringify(value));
const text = result => result.content.map(part => part.text).join('\n');
const resultSize = result => text(result).length + 1 + JSON.stringify(result.structuredContent).length;
const plotlyBlock = definition => ['```plotly', typeof definition === 'string' ? definition : JSON.stringify(definition), '```'].join('\n');
const staticBlock = args => ['```chart-hands-static', typeof args === 'string' ? args : JSON.stringify(args), '```'].join('\n');

function makeProvider(files, { locale = 'en', onLoadLibraries } = {}) {
    const { exports } = loadHarness(code, locale, { parse, stringify });
    const entries = Object.keys(files).map(path => ({ path, extension: path.split('.').at(-1) }));
    const plugin = {
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: {
            vault: {
                getAbstractFileByPath: path => entries.find(file => file.path === path) ?? null,
                getFiles: () => entries,
                cachedRead: async file => files[file.path]
            }
        }
    };
    if (onLoadLibraries) {
        plugin.ensureLibraries = async () => {
            onLoadLibraries();
            return { validate: () => [] };
        };
    }
    return exports.createAgentProvider(plugin, locale, { now: () => new Date(2026, 10, 28) });
}

test('read_charts lists mixed plotly, static, dataviewjs and unclosed static blocks with both summary forms', async () => {
    const mixed = [
        '# Report',
        '',
        plotlyBlock({ data: [{ type: 'bar', x: ['A', 'B'], y: [1, 2] }], layout: { title: { text: 'Plotly title' } } }),
        '',
        staticBlock({
            type: 'bar',
            title: 'R&D < $100 & > 50',
            labels: ['Q1', 'Q2'],
            series: [{ name: 'Cost & $', values: [10, 20] }],
            caption: 'Internal ledger 2026'
        }),
        '',
        '- Q2 is highest at 20.',
        '- Q1 is 10.',
        '',
        'Source: Internal ledger 2026',
        '',
        '```dataviewjs',
        'window.renderPlotly(this.container, [], {}, {})',
        '```',
        '',
        '```chart-hands-static',
        JSON.stringify({ type: 'line', labels: ['Jan', 'Feb'], series: [{ values: [3, 4] }] })
    ].join('\n');
    const plotlyOnly = plotlyBlock({ data: [{ type: 'bar', x: ['A'], y: [1] }] });
    const p = makeProvider({
        'reports/mixed.md': mixed,
        'reports/plotly.md': plotlyOnly,
        'reports/empty.md': 'No charts here.'
    }, { locale: 'en' });

    const descriptor = await p.describe();
    const readTool = descriptor.tools.find(tool => tool.name === 'read_charts');
    assert.equal(readTool.title, 'Read the charts in a note');
    assert.equal(readTool.description, 'List and check the plotly and chart-hands-static blocks in a note, with line ranges and, for plotly, rebuild arguments. To verify numbers against source data, pass chart and compare; do not compare by eye. Dataviewjs charts are counted. Up to 20 per page.');
    assert.ok(descriptor.instructions.includes('read_charts lists and checks the chart blocks already in a note.'));
    assert.ok(descriptor.instructions.length <= 2000);

    const res = await p.callTool('read_charts', { path: 'reports/mixed.md' });
    assert.notEqual(res.isError, true, text(res));
    assert.ok(resultSize(res) <= 8000);
    const sc = plain(res.structuredContent);
    assert.equal(sc.charts, 3);
    assert.equal(sc.from, 1);
    assert.equal(sc.to, 3);
    assert.equal(sc.withProblems, 0);
    assert.equal(sc.dataviewBlocks, 1);
    assert.equal(sc.complete, true);
    assert.deepEqual(sc.sources, [{ chart: 2, source: 'Internal ledger 2026' }]);
    assert.deepEqual(sc.items.map(({ chart, language, startLine, endLine, closed, snippet, rebuild }) => (
        { chart, language, startLine, endLine, closed, snippet, rebuild }
    )), [
        { chart: 1, language: 'plotly', startLine: 3, endLine: 5, closed: true, snippet: { startLine: 3, endLine: 5 }, rebuild: null },
        { chart: 2, language: 'chart-hands-static', startLine: 7, endLine: 9, closed: true, snippet: { startLine: 7, endLine: 14 }, rebuild: null },
        { chart: 3, language: 'chart-hands-static', startLine: 20, endLine: 21, closed: false, snippet: { startLine: 20, endLine: 21 }, rebuild: null }
    ]);

    const lines = text(res).split('\n');
    assert.equal(lines[0], 'Note reports/mixed.md · 3 chart(s): 1 plotly, 2 chart-hands-static · showing 1-3 · 1 dataviewjs chart block(s), not checked');
    assert.match(lines[1], /^When asked to add a chart, .* call build_chart without source, with from_chart:\{"path":"reports\/mixed\.md","chart":number\} and/);
    assert.match(lines[2], /^Chart 1 · lines 3-5 · traces: 1\(bar 2 points\) · title "Plotly title" · no problems/);
    assert.equal(lines[3], 'Chart 2 · lines 7-9 · chart-hands-static · traces: 1(bar "Cost & $" 2 points) · title "R&D < $100 & > 50" · source "Internal ledger 2026" · no problems');
    assert.equal(lines[4], 'Chart 3 · lines 20-21 · chart-hands-static · no closing fence · traces: 1(scatter 2 points) · no problems');

    const onlyPlotly = await p.callTool('read_charts', { path: 'reports/plotly.md' });
    assert.equal(text(onlyPlotly).split('\n')[0], 'Note reports/plotly.md · 1 plotly chart(s) · showing 1-1');
    assert.equal(plain(onlyPlotly.structuredContent).items[0].language, 'plotly');

    const empty = await p.callTool('read_charts', { path: 'reports/empty.md' });
    assert.equal(text(empty), 'Note reports/empty.md · 0 plotly chart(s)');
});

test('read_charts reports a refused static block with the shared block-image sentence', async () => {
    const note = [
        staticBlock({ type: 'bar', labels: ['A'], series: [{ values: [1] }], unsupportedKey: true }),
        '',
        staticBlock('{not json')
    ].join('\n');
    for (const locale of ['ko', 'en']) {
        const p = makeProvider({ 'notes/bad.md': note }, { locale });
        const res = await p.callTool('read_charts', { path: 'notes/bad.md' });
        assert.notEqual(res.isError, true);
        assert.ok(resultSize(res) <= 8000);
        const sc = plain(res.structuredContent);
        assert.equal(sc.charts, 2);
        assert.equal(sc.withProblems, 2);
        assert.deepEqual(sc.items.map(item => item.language), ['chart-hands-static', 'chart-hands-static']);
        const lines = text(res).split('\n');
        assert.equal(lines[0], 'Note notes/bad.md · 2 chart(s): 0 plotly, 2 chart-hands-static · showing 1-2');
        assert.equal(lines[1], 'Chart 1 · lines 1-3 · chart-hands-static · traces: 0 · 1 problem(s)');
        assert.equal(lines[2], `  - ${invalidStaticChartMessage(locale)}`);
        assert.equal(lines[3], 'Chart 2 · lines 5-7 · chart-hands-static · traces: 0 · 1 problem(s)');
        assert.equal(lines[4], `  - ${invalidStaticChartMessage(locale, '{not json')}`);
        assert.ok(lines[4].length > lines[2].length + 40, 'broken JSON is named as such');
    }
});

test('read_charts pages cleanly over mixed plotly and static blocks within the size limit', async () => {
    const blocks = Array.from({ length: 45 }, (_, i) => i % 2 === 0
        ? staticBlock({ type: 'bar', title: `Static ${i + 1}`, labels: ['A', 'B'], series: [{ values: [i + 1, i + 2] }] })
        : plotlyBlock({ data: [{ type: 'bar', x: ['A', 'B'], y: [i + 1, i + 2] }], layout: { title: { text: `Plotly ${i + 1}` } } })
    );
    const p = makeProvider({ 'notes/many.md': blocks.join('\n\n') }, { locale: 'en' });
    let from = 1;
    const seen = [];
    let pages = 0;
    for (;;) {
        const page = await p.callTool('read_charts', { path: 'notes/many.md', from });
        assert.notEqual(page.isError, true, text(page));
        assert.ok(resultSize(page) <= 8000, `page ${pages + 1} exceeded 8000 chars`);
        const sc = plain(page.structuredContent);
        assert.equal(sc.from, from);
        assert.equal(sc.charts, 45);
        assert.match(text(page).split('\n')[0], /^Note notes\/many\.md · 45 chart\(s\): 22 plotly, 23 chart-hands-static · showing /);
        for (const item of sc.items) {
            seen.push([item.chart, item.language]);
        }
        pages++;
        if (sc.complete) break;
        from = sc.nextFrom;
    }
    assert.ok(pages >= 3);
    assert.equal(seen.length, 45);
    assert.deepEqual(seen, Array.from({ length: 45 }, (_, i) => [i + 1, i % 2 === 0 ? 'chart-hands-static' : 'plotly']));
});

test('read_charts compare works on static bar, barh and line with &, < and $ in labels, names and titles', async () => {
    const csv = [
        'item,Cost & <$>,Rate ($)',
        'R&D,10,1',
        'A<B,20,2',
        '$100,30,3',
        'Missing,40,4'
    ].join('\n');
    const barArgs = {
        type: 'bar',
        title: 'Bar: R&D < $100',
        labels: ['R&D', 'A<B', '$100', 'Extra<1'],
        series: [{ name: 'Cost & <$>', values: [10, 99, 30, 5] }]
    };
    const barhArgs = {
        type: 'barh',
        title: 'Barh: A<B & $100',
        labels: ['R&D', 'A<B', '$100'],
        series: [{ name: 'Cost & <$>', values: [10, 20, 35] }]
    };
    const lineArgs = {
        type: 'line',
        title: 'Line: Cost & <$>',
        labels: ['R&D', 'A<B', '$100'],
        series: [{ name: 'Cost & <$>', values: [10, 20, 30] }, { name: 'Rate ($)', values: [1, 2, 9] }]
    };
    const unclosedArgs = { type: 'bar', labels: ['R&D'], series: [{ name: 'Cost & <$>', values: [10] }] };
    const note = [
        staticBlock(barArgs),
        staticBlock(barhArgs),
        staticBlock(lineArgs),
        staticBlock('{}'),
        '```chart-hands-static\n' + JSON.stringify(unclosedArgs)
    ].join('\n\n');

    // Default parseStaticChart still encodes HTML/math characters for Plotly rendering.
    const encoded = parseStaticChart(JSON.stringify(barArgs));
    assert.deepEqual(encoded.data[0].x, ['R&amp;D', 'A&lt;B', '&#36;100', 'Extra&lt;1']);
    assert.equal(encoded.data[0].name, 'Cost &amp; &lt;&#36;&gt;');
    assert.equal(encoded.layout.title.text, 'Bar: R&amp;D &lt; &#36;100');
    const unencoded = parseStaticChart(JSON.stringify(barArgs), { encodeText: false });
    assert.deepEqual(unencoded.data[0].x, ['R&D', 'A<B', '$100', 'Extra<1']);
    assert.equal(unencoded.data[0].name, 'Cost & <$>');
    assert.equal(unencoded.layout.title.text, 'Bar: R&D < $100');

    const p = makeProvider({ 'reports/compare.md': note, 'data/items.csv': csv }, { locale: 'en' });
    const barRes = await p.callTool('read_charts', {
        path: 'reports/compare.md', chart: 1, compare: { path: 'data/items.csv', labels: 'item' }
    });
    assert.notEqual(barRes.isError, true, text(barRes));
    assert.ok(resultSize(barRes) <= 8000);
    const barSc = plain(barRes.structuredContent);
    assert.deepEqual(barSc.compare.traces, [{
        trace: 1,
        column: 'Cost & <$>',
        compared: 3,
        mismatchCount: 1,
        mismatches: [{ label: 'A<B', chart: 99, data: 20 }],
        chartOnly: { count: 1, labels: ['Extra<1'] },
        dataOnly: { count: 1, labels: ['Missing'] }
    }]);
    assert.ok(text(barRes).includes('title "Bar: R&D < $100"'));

    const barhRes = await p.callTool('read_charts', {
        path: 'reports/compare.md', chart: 2, compare: { path: 'data/items.csv', labels: 'item' }
    });
    assert.notEqual(barhRes.isError, true, text(barhRes));
    assert.deepEqual(plain(barhRes.structuredContent).compare.traces, [{
        trace: 1,
        column: 'Cost & <$>',
        compared: 3,
        mismatchCount: 1,
        mismatches: [{ label: '$100', chart: 35, data: 30 }],
        chartOnly: { count: 0, labels: [] },
        dataOnly: { count: 1, labels: ['Missing'] }
    }]);
    assert.ok(text(barhRes).includes('title "Barh: A<B & $100"'));

    const lineRes = await p.callTool('read_charts', {
        path: 'reports/compare.md', chart: 3, compare: { path: 'data/items.csv', labels: 'item' }
    });
    assert.notEqual(lineRes.isError, true, text(lineRes));
    assert.deepEqual(plain(lineRes.structuredContent).compare.traces.map(t => ({
        column: t.column, compared: t.compared, mismatchCount: t.mismatchCount, mismatches: t.mismatches, dataOnly: t.dataOnly
    })), [
        { column: 'Cost & <$>', compared: 3, mismatchCount: 0, mismatches: [], dataOnly: { count: 1, labels: ['Missing'] } },
        { column: 'Rate ($)', compared: 3, mismatchCount: 1, mismatches: [{ label: '$100', chart: 9, data: 3 }], dataOnly: { count: 1, labels: ['Missing'] } }
    ]);
    assert.ok(text(lineRes).includes('title "Line: Cost & <$>"'));

    const badCompare = await p.callTool('read_charts', {
        path: 'reports/compare.md', chart: 4, compare: { path: 'data/items.csv', labels: 'item', columns: ['Cost & <$>'] }
    });
    assert.equal(badCompare.isError, true);
    assert.equal(badCompare.structuredContent.code, 'INVALID_ARGUMENT');
    assert.equal(text(badCompare), invalidStaticChartMessage('en'));

    const unclosedCompare = await p.callTool('read_charts', {
        path: 'reports/compare.md', chart: 5, compare: { path: 'data/items.csv', labels: 'item', columns: ['Cost & <$>'] }
    });
    assert.equal(unclosedCompare.isError, true);
    assert.equal(unclosedCompare.structuredContent.code, 'INVALID_ARGUMENT');
    assert.match(text(unclosedCompare), /Close the chart fence first\./);
});

test('build_chart with from_chart refuses static blocks in both languages with and without caption', async () => {
    const longCaption = '자료: ' + '가'.repeat(130);
    const note = [
        plotlyBlock({ data: [{ y: [1, 2] }] }),
        '',
        staticBlock({ type: 'bar', labels: ['A'], series: [{ values: [1] }] }),
        '',
        staticBlock({ type: 'bar', labels: ['A'], series: [{ values: [1] }], caption: '통계청 2026' }),
        '',
        staticBlock({ type: 'bar', labels: ['A'], series: [{ values: [1] }], caption: longCaption })
    ].join('\n');

    for (const locale of ['ko', 'en']) {
        const p = makeProvider({ 'reports/note.md': note }, { locale });
        const noCaption = await p.callTool('build_chart', { from_chart: { path: 'reports/note.md', chart: 2 }, title: 'New' });
        assert.equal(noCaption.isError, true);
        assert.equal(noCaption.structuredContent.code, 'INVALID_ARGUMENT');
        assert.equal(text(noCaption), locale === 'ko'
            ? '차트 2(5-7줄)는 chart-hands-static 블록이라 from_chart로 고치지 않습니다. build_chart에 source와 원하는 설정을 주어 다시 만들고, 그 블록 전체를 새 staticBlock으로 바꾸세요.'
            : 'Chart 2 (lines 5-7) is a chart-hands-static block, which from_chart does not edit. Call build_chart with source and the settings you want, then replace the whole block with the new staticBlock.');

        const withCaption = await p.callTool('build_chart', { from_chart: { path: 'reports/note.md', chart: 3 }, style: 'print' });
        assert.equal(withCaption.isError, true);
        assert.equal(withCaption.structuredContent.code, 'INVALID_ARGUMENT');
        assert.equal(text(withCaption), locale === 'ko'
            ? '차트 3(9-11줄)는 chart-hands-static 블록이라 from_chart로 고치지 않습니다. build_chart에 source와 원하는 설정을 주어 다시 만들고, 그 블록 전체를 새 staticBlock으로 바꾸세요. 블록에 적힌 출처: "통계청 2026"'
            : 'Chart 3 (lines 9-11) is a chart-hands-static block, which from_chart does not edit. Call build_chart with source and the settings you want, then replace the whole block with the new staticBlock. Source written in the block: "통계청 2026"');

        const clipped = await p.callTool('build_chart', { from_chart: { path: 'reports/note.md', chart: 4 }, title: 'New' });
        assert.equal(clipped.isError, true);
        assert.equal(clipped.structuredContent.code, 'INVALID_ARGUMENT');
        assert.ok(resultSize(clipped) <= 16000);
        const match = /"([^"]+)"$/.exec(text(clipped));
        assert.ok(match, text(clipped));
        assert.equal(match[1].length, 120);
        assert.ok(match[1].endsWith('…'));
    }
});

test('read_charts does not load Plotly when the page has only static blocks', async () => {
    let loads = 0;
    const staticOnly = [
        staticBlock({ type: 'bar', labels: ['A', 'B'], series: [{ name: 'v', values: [1, 2] }] }),
        staticBlock({ type: 'line', labels: ['A', 'B'], series: [{ name: 'v', values: [2, 3] }] })
    ].join('\n\n');
    const staticThenPlotly = [
        ...Array.from({ length: 20 }, (_, i) => staticBlock({ type: 'bar', labels: ['A'], series: [{ values: [i + 1] }] })),
        plotlyBlock({ data: [{ type: 'bar', x: ['A'], y: [21] }] })
    ].join('\n\n');
    const p = makeProvider({
        'notes/static-only.md': staticOnly,
        'notes/paged.md': staticThenPlotly,
        'data/v.csv': 'label,v\nA,1\nB,2'
    }, { locale: 'en', onLoadLibraries: () => { loads++; } });

    const r1 = await p.callTool('read_charts', { path: 'notes/static-only.md' });
    assert.notEqual(r1.isError, true);
    assert.equal(loads, 0);

    const r2 = await p.callTool('read_charts', { path: 'notes/static-only.md', chart: 1, compare: { path: 'data/v.csv', labels: 'label' } });
    assert.notEqual(r2.isError, true);
    assert.equal(loads, 0);

    const page1 = await p.callTool('read_charts', { path: 'notes/paged.md', from: 1 });
    assert.notEqual(page1.isError, true);
    const page1Sc = plain(page1.structuredContent);
    assert.ok(page1Sc.items.length > 0 && page1Sc.items.every(item => item.language === 'chart-hands-static'));
    assert.equal(page1Sc.complete, false);
    assert.equal(loads, 0);

    const singleStatic = await p.callTool('read_charts', { path: 'notes/paged.md', chart: 1 });
    assert.notEqual(singleStatic.isError, true);
    assert.equal(loads, 0);

    const page2 = await p.callTool('read_charts', { path: 'notes/paged.md', from: page1Sc.nextFrom });
    assert.notEqual(page2.isError, true);
    assert.equal(plain(page2.structuredContent).items.at(-1).language, 'plotly');
    assert.equal(loads, 1);
});

test('a block that lost a value in copying says which series and how many', async () => {
    const months = Array.from({ length: 22 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
    const chart = { type: 'line', labels: months, series: [{ name: '가격', values: months.map((_, i) => i) }, { name: 'Exports', values: months.slice(1).map((_, i) => i) }, { values: [1, 2] }] };
    assert.equal(invalidStaticChartMessage('ko', JSON.stringify(chart)), '잘못되었거나 지원하지 않는 chart-hands-static 데이터입니다. 값의 수가 labels 22개와 다릅니다: "Exports" 21, series[2] 2. '
        + '옮길 때 빠지거나 더해진 것을 고치거나, build_chart를 다시 불러 staticBlock을 그대로 넣으세요.');
    assert.equal(invalidStaticChartMessage('en', JSON.stringify(chart)), 'Invalid or unsupported chart-hands-static data. Values differ in number from the 22 labels: "Exports" 21, series[2] 2. '
        + 'Fix what was lost in copying, or call build_chart again and insert its staticBlock as is.');
    const broken = '{"type":"bar","labels":["A","B"],"series":[{"values":[1,2]}],"title":"Water" "unit":"m"}';
    assert.match(invalidStaticChartMessage('ko', broken), /JSON으로 읽을 수 없습니다\(".*Water.*" 근처\)\. 옮길 때/);
    assert.match(invalidStaticChartMessage('en', broken), /It is not valid JSON \(near ".*Water.*"\)\. Fix what/);
    const p = makeProvider({ 'notes/lost.md': staticBlock({ ...chart, series: chart.series.slice(0, 2) }) }, { locale: 'ko' });
    assert.match(text(await p.callTool('read_charts', { path: 'notes/lost.md' })), /"Exports" 21\./);
});
