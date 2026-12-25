'use strict';
// Display precision for computed values, column ranking in summary, summary with by, and the aggregate redirect.
const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const load = Module._load;
Module._load = function (name, ...args) {
    if (name === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' }, parseYaml: text => JSON.parse(text.replace(/^\s*#.*$/gm, '')), stringifyYaml: value => JSON.stringify(value, null, 2) + '\n' };
    return load.call(this, name, ...args);
};
const bundle = new Module(path.join(__dirname, 'grouped-summary-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const { createAgentProvider } = bundle.exports;
const provider = (csv, locale = 'ko') => createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: { getAbstractFileByPath: p => p === 'data.csv' ? { path: p, extension: 'csv' } : null, cachedRead: async () => csv } } }, locale);
const text = result => result.content.map(part => part.text).join('\n');
const size = result => [...result.content.map(item => item.text), JSON.stringify(result.structuredContent)].join('\n').length;
const analyzeCsv = (csv, analysis, locale = 'ko') => provider(csv, locale).callTool('eda_analyze', { path: 'data.csv', analysis });

// 기업 ties A and B; 전문가 leads with A; D has no value for 기업; one row has a blank group.
const SURVEY = ['구분,A,B,C,D', '기업,4,5,3,', '기업,4,3,3,', '전문가,5,2,4,2', '전문가,5,4,4,4', ',1,1,1,1'].join('\n');
const BY = { type: 'summary', columns: ['A', 'B', 'C', 'D'], by: '구분', function: 'mean' };

test('D1a: computed values equal to 12 significant digits share one display in both paths; raw values stay exact', async () => {
    const { displayGroup, analysisPresentation } = await import('../src/chart-facts.js');
    assert.deepEqual(displayGroup([3.8, 3.8000000000000003], { rawValues: [] }).strings, ['3.8', '3.8']);
    assert.deepEqual(displayGroup([3.8000000000000003, 3.8, 4.2], { rawValues: [] }).strings, ['3.8', '3.8', '4.2']);
    // Raw source values that really differ are not merged.
    assert.deepEqual(displayGroup([3.8, 3.8000000000000003]).strings, ['3.8', '3.8000000000000003']);
    // More than 24 distinct values takes the large-axis path.
    const groups = Array.from({ length: 30 }, (_, i) => ({ group: `g${i}`, rows: 1, value: i === 0 ? 3.8000000000000003 : i === 1 ? 3.8 : 10 + i }));
    const presented = analysisPresentation({ type: 'aggregate', columns: ['g', 'v'], function: 'sum', unit: '', sort: 'desc', groups }, 'ko');
    assert.equal(presented.display.value[0], '3.8');
    assert.equal(presented.display.value[1], '3.8');
});

test('D1b: analysis results drop float noise at the exit; integers are untouched', async () => {
    // The incremental mean of 1, 1, 5, 1, 5 is 2.5999999999999996.
    const noisy = await analyzeCsv('g,v\na,1\na,1\na,5\na,1\na,5\nb,12345678901234567', { type: 'aggregate', columns: ['g', 'v'], function: 'mean', sort: 'label' });
    assert.equal(noisy.structuredContent.groups[0].value, 2.6);
    assert.equal(noisy.structuredContent.groups[1].value, 12345678901234567);
    const summary = await analyzeCsv('v\n1\n1\n5\n1\n5', { type: 'summary', columns: ['v'] });
    const stats = summary.structuredContent.statistics;
    assert.equal(stats.mean, 2.6);
    assert.deepEqual([stats.count, stats.sum, stats.min, stats.max, stats.median], [5, 13, 1, 5, 1]);
});

test('D1c: eda_analyze and build_chart means between 1 and 10 show two decimals; sums keep the decimals of their data', async () => {
    const csv = 'g,v\n기업,4.158\n전문가,3.956';
    const mean = await analyzeCsv(csv, { type: 'aggregate', columns: ['g', 'v'], function: 'mean' });
    assert.deepEqual(mean.structuredContent.display.value, ['4.16', '3.96']);
    const sum = await analyzeCsv(csv, { type: 'aggregate', columns: ['g', 'v'], function: 'sum' });
    assert.deepEqual(sum.structuredContent.display.value, ['4.16', '3.96']);
    const chart = await provider(csv).callTool('build_chart', mean.structuredContent.chartArgs);
    assert.ok(chart.structuredContent.factLines.some(line => line.includes('4.16')), chart.structuredContent.factLines.join(' / '));
});

test('D2a: summary with by ranks the columns within each group and overall', async () => {
    const result = await analyzeCsv(SURVEY, BY);
    const r = result.structuredContent;
    assert.equal(result.isError, undefined, text(result));
    assert.deepEqual(r.columns, ['A', 'B', 'C', 'D']);
    assert.equal(r.by, '구분'); assert.equal(r.function, 'mean'); assert.equal(r.missingGroupRows, 1);
    assert.deepEqual(r.groups.map(g => g.group), ['기업', '전문가']);
    assert.deepEqual(r.groups[0], { group: '기업', rows: 2, values: [4, 4, 3, null], counts: [2, 2, 2, 0], ranks: [1, 1, 3, null],
        ranking: ['A 4.00', 'B 4.00', 'C 3.00', 'D'], top: ['A', 'B'] });
    assert.deepEqual(r.groups[1].ranking, ['A 5.00', 'C 4.00', 'B 3.00', 'D 3.00']);
    assert.deepEqual(r.groups[1].ranks, [1, 3, 2, 3]);
    // Overall counts the four rows with a group; ties keep the columns order (1, 2, 2, 4).
    assert.deepEqual(r.overall, { rows: 4, values: [4.5, 3.5, 3.5, 3], counts: [4, 4, 4, 2], ranks: [1, 2, 2, 4],
        ranking: ['A 4.50', 'B 3.50', 'C 3.50', 'D 3.00'], top: ['A'] });
    assert.equal(r.sameTop, false);
    assert.deepEqual(r.chart, { labels: ['A', 'B', 'C', 'D'], series: [{ name: '기업', values: [4, 4, 3, null] }, { name: '전문가', values: [5, 3, 4, 3] }] });
    assert.deepEqual(r.chartArgs, { type: 'bar', style: 'report', source: { path: 'data.csv', analysis: BY }, series: [{ column: 'value' }] });
    for (const key of ['shareOf', 'unlistedNumericColumns', 'note', 'perColumn', 'shares']) assert.equal(Object.hasOwn(r, key), false, key);
    assert.equal(text(result), [
        'CSV data.csv: summary 분석, 전체 5행 중 5행을 선택했습니다. by 열(구분)이 빈 1행은 뺐습니다.',
        '집단별 1위가 다릅니다: 기업 A 4.00 · B 4.00, 전문가 A 5.00',
        '전체(4행): 1위 A 4.50, 2위 B 3.50, 2위 C 3.50',
        '집단 사이 차이가 큰 열(가장 큰 집단 − 가장 작은 집단): 1위 A 1.00(전문가 5.00, 기업 4.00), 1위 B 1.00(기업 4.00, 전문가 3.00), 1위 C 1.00(전문가 4.00, 기업 3.00)',
        '기업(2행): 1위 A 4.00, 1위 B 4.00, 3위 C 3.00',
        '전문가(2행): 1위 A 5.00, 2위 C 4.00, 3위 B 3.00, 3위 D 3.00',
        '이 결과를 차트로 그리려면 chartArgs를 그대로 build_chart에 주세요.'
    ].join('\n'));
    const en = await analyzeCsv(SURVEY, BY, 'en');
    assert.equal(text(en).split('\n').slice(1, 3).join('\n'), ['Top differs by group: 기업 A 4.00 · B 4.00, 전문가 A 5.00', 'Overall (4 rows): #1 A 4.50, #2 B 3.50, #2 C 3.50'].join('\n'));
});

test('D2a: same top, one group, count, filter, natural group order and period-free defaults', async () => {
    const same = await analyzeCsv('구분,A,B\n가,5,1\n나,4,2', { type: 'summary', columns: ['A', 'B'], by: '구분' });
    assert.equal(same.structuredContent.function, 'mean');
    assert.equal(same.structuredContent.sameTop, true);
    // The overall means (4.50, 1.50) need two decimals, so every group shows two.
    assert.equal(text(same).split('\n')[1], '모든 집단의 1위: A (가 5.00, 나 4.00)');
    const one = await analyzeCsv(SURVEY, { ...BY, filter: [{ column: '구분', op: 'eq', value: '기업' }] });
    assert.equal(one.structuredContent.overall.rows, 2);
    assert.equal(one.structuredContent.sameTop, true);
    assert.equal(text(one).split('\n')[1], '기업의 1위: A 4 · B 4');
    const count = await analyzeCsv(SURVEY, { ...BY, function: 'count' });
    assert.deepEqual(count.structuredContent.groups[0].values, [2, 2, 2, null]);
    assert.equal(Object.hasOwn(count.structuredContent, 'unit'), false);
    const natural = await analyzeCsv('구분,A\n그룹10,1\n그룹2,2\n그룹1,3', { type: 'summary', columns: ['A'], by: '구분' });
    assert.deepEqual(natural.structuredContent.groups.map(g => g.group), ['그룹1', '그룹2', '그룹10']);
    const units = await analyzeCsv('구분,A,B\n가,10%,20%\n나,30%,40%', { type: 'summary', columns: ['A', 'B'], by: '구분' });
    assert.equal(units.structuredContent.unit, '%');
    assert.deepEqual(units.structuredContent.groups[0].ranking, ['B 20%', 'A 10%']);
});

test('D2a: input errors', async () => {
    const message = async (csv, analysis, locale = 'ko') => {
        const result = await analyzeCsv(csv, analysis, locale);
        assert.equal(result.isError, true, JSON.stringify(analysis));
        return text(result);
    };
    assert.equal(await message(SURVEY, { ...BY, columns: ['A', 'A'] }), 'analysis.columns에 A 열이 두 번 있습니다. 열마다 한 번만 주세요.');
    assert.equal(await message(SURVEY, { ...BY, columns: ['A', '구분'] }), 'by 열 구분이(가) analysis.columns에도 있습니다. columns에서 빼세요.');
    assert.match(await message(SURVEY, { ...BY, by: '없음' }), /^모르는 열: 없음\./);
    assert.match(await message(SURVEY, { type: 'aggregate', columns: ['구분', 'A'], by: '구분' }), /by/);
    assert.equal(await message('구분,A,B\n가,1kg,2%', { type: 'summary', columns: ['A', 'B'], by: '구분' }),
        'analysis.columns: summary 열의 단위가 다릅니다(A(kg), B(%)). 같은 단위의 열을 고르세요.');
    const thirteen = 'g,A\n' + Array.from({ length: 13 }, (_, i) => `그룹${i + 1},1`).join('\n');
    assert.equal(await message(thirteen, { type: 'summary', columns: ['A'], by: 'g' }), 'analysis.by: by 열 g의 그룹이 13개입니다. 그룹은 12개까지이므로 analysis.filter로 그룹을 줄이세요.');
    assert.equal(await message(thirteen, { type: 'summary', columns: ['A'], by: 'g' }, 'en'), 'analysis.by: the by column g has 13 groups; at most 12 are allowed. Use analysis.filter to select fewer groups.');
    assert.equal(await message(SURVEY, { ...BY, filter: [{ column: '구분', op: 'eq', value: '없음' }] }), 'analysis.by: by 열 구분에 값이 있는 행이 없습니다. analysis.filter와 by 열을 확인하세요.');
});

test('D2a: grouped results trim chart, then values, then ranking values, then refuse', async () => {
    const wide = (groups, nameLength) => {
        const names = Array.from({ length: 20 }, (_, i) => `c${String(i).padStart(2, '0')}_${'x'.repeat(nameLength - 4)}`);
        const rows = [];
        for (let g = 0; g < groups; g++) for (let k = 0; k < 3; k++) rows.push([`g${g}`, ...names.map((_, i) => String(1 + ((g * 7 + i * 3 + k) % 5)))].join(','));
        return analyzeCsv([['grp', ...names].join(','), ...rows].join('\n'), { type: 'summary', columns: names, by: 'grp', function: 'mean' }, 'en');
    };
    const omitted = r => ['chartOmitted', 'valuesOmitted', 'rankingValuesOmitted'].filter(key => r.structuredContent[key] === 'too_long');
    const chart = await wide(10, 20);
    assert.deepEqual(omitted(chart), ['chartOmitted']);
    assert.ok(chart.structuredContent.groups[0].values);
    const values = await wide(12, 20);
    assert.deepEqual(omitted(values), ['chartOmitted', 'valuesOmitted']);
    assert.equal(values.structuredContent.groups[0].values, undefined);
    assert.match(values.structuredContent.groups[0].ranking[0], / \d\.\d\d$/);
    const names = await wide(12, 23);
    assert.deepEqual(omitted(names), ['chartOmitted', 'valuesOmitted', 'rankingValuesOmitted']);
    assert.ok(names.structuredContent.groups[0].ranking.every(item => /^c\d\d_x+$/.test(item)));
    for (const result of [chart, values, names]) assert.ok(size(result) <= 15000, `size ${size(result)}`);
    const refused = await wide(12, 26);
    assert.equal(refused.isError, true);
    assert.equal(text(refused), 'The result exceeds the size limit (15,000 characters). Use analysis.filter to select fewer groups, or list fewer columns.');
});

test('D2b: summary of several same-unit columns ranks them by function', async () => {
    const r = (await analyzeCsv('A,B,C,D\n5,4,4,3\n5,4,4,3', { type: 'summary', columns: ['A', 'B', 'C', 'D'] })).structuredContent;
    assert.equal(r.rankedBy, 'mean');
    assert.deepEqual(r.ranks, [1, 2, 2, 4]);
    assert.deepEqual(r.ranking, ['A 5', 'B 4', 'C 4', 'D 3']);
    assert.deepEqual(r.top, ['A']);
    assert.ok(r.perColumn && r.shares);
    const sum = (await analyzeCsv('A,B\n1,10\n2,20', { type: 'summary', columns: ['A', 'B'], function: 'sum' })).structuredContent;
    assert.deepEqual(sum.ranking, ['B 30', 'A 3']);
    const mixed = (await analyzeCsv('A,B\n1kg,2%', { type: 'summary', columns: ['A', 'B'] })).structuredContent;
    assert.equal(Object.hasOwn(mixed, 'ranking'), false);
});

test('D2c: summary takes up to 20 columns; build_chart bar 20, pie 8', async () => {
    const names = Array.from({ length: 21 }, (_, i) => `c${i}`);
    const csv = `${names.join(',')}\n${names.map((_, i) => i + 1).join(',')}`;
    const twenty = await analyzeCsv(csv, { type: 'summary', columns: names.slice(0, 20) });
    assert.equal(twenty.isError, undefined, text(twenty));
    const over = await analyzeCsv(csv, { type: 'summary', columns: names });
    assert.equal(text(over), 'summary의 analysis.columns에 열 이름을 1~20개 주세요.');
    const p = provider(csv);
    const bar = await p.callTool('build_chart', { type: 'bar', source: { path: 'data.csv', analysis: { type: 'summary', columns: names.slice(0, 20) } }, series: [{ column: 'value' }] });
    assert.equal(bar.isError, undefined, text(bar));
    const pie = await p.callTool('build_chart', { type: 'pie', source: { path: 'data.csv', analysis: { type: 'summary', columns: names.slice(0, 9) } }, series: [{ column: 'value' }] });
    assert.match(text(pie), /2–8/);
    const descriptor = await p.describe();
    const eda = descriptor.tools.find(tool => tool.name === 'eda_analyze');
    assert.equal(eda.inputSchema.properties.analysis.properties.columns.maxItems, 20);
    const build = descriptor.tools.find(tool => tool.name === 'build_chart');
    assert.equal(build.inputSchema.properties.source.properties.analysis.properties.columns.maxItems, 20);
});

test('D2d: build_chart draws a grouped summary as bar, barh or heatmap with a static block', async () => {
    const columns = Array.from({ length: 12 }, (_, i) => `Q1_항목${i + 1}`);
    const csv = [`응답자구분,${columns.join(',')}`, `기업,${columns.map((_, i) => 1 + (i % 5)).join(',')}`, `기업,${columns.map((_, i) => 1 + ((i + 2) % 5)).join(',')}`, `전문가,${columns.map((_, i) => 1 + ((i + 1) % 5)).join(',')}`].join('\n');
    const p = provider(csv);
    const analysis = await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns, by: '응답자구분', function: 'mean' } });
    assert.equal(analysis.structuredContent.chartArgs.type, 'barh');
    for (const type of ['bar', 'barh', 'heatmap']) {
        const chart = await p.callTool('build_chart', { ...analysis.structuredContent.chartArgs, type });
        assert.equal(chart.isError, undefined, text(chart));
        assert.equal(chart.structuredContent.valid, true, text(chart));
        assert.ok(chart.structuredContent.staticBlock, `${type} staticBlock`);
        assert.equal(chart.structuredContent.source.analysis.by, '응답자구분');
        assert.match(chart.structuredContent.staticBlock, /응답자구분/);
    }
    // Three groups of twelve long Korean names still fit the static block.
    const three = provider(`${csv}\n정부기관,${columns.map((_, i) => 1 + ((i + 3) % 5)).join(',')}`);
    const threeArgs = (await three.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns, by: '응답자구분', function: 'mean' } })).structuredContent.chartArgs;
    for (const type of ['bar', 'barh', 'heatmap']) assert.ok((await three.callTool('build_chart', { ...threeArgs, type })).structuredContent.staticBlock, `three groups ${type}`);
    const share = await p.callTool('build_chart', { ...analysis.structuredContent.chartArgs, series: [{ column: 'share' }] });
    const [, source, series] = /^series: summary에는 column이 value인 계열 하나를 주세요\. 예: source:(\{.*\}),series:(\[.*\])$/.exec(text(share));
    const retried = await p.callTool('build_chart', { ...analysis.structuredContent.chartArgs, source: JSON.parse(source), series: JSON.parse(series) });
    assert.equal(retried.structuredContent.valid, true, text(retried));
    const pie = await p.callTool('build_chart', { ...analysis.structuredContent.chartArgs, type: 'pie' });
    assert.match(text(pie), /bar, barh, line, area, heatmap/);
});

test('D2e: aggregate with three or more columns points to summary with by', async () => {
    const columns = ['응답자구분', 'Q1_핵심광물수출통제', 'Q1_특수가스수급', 'Q1_미국품목관세', 'Q1_장비기술수출통제', 'Q1_HBM쏠림', 'Q1_메모리가격변동', 'Q1_전문인력부족'];
    const csv = `${columns.join(',')}\n기업,${columns.slice(1).map(() => 3).join(',')}`;
    const ko = await analyzeCsv(csv, { type: 'aggregate', columns, function: 'mean' });
    assert.equal(text(ko), 'aggregate는 [그룹 열, 값 열] 두 개(count는 그룹 열 하나도 됨)만 받습니다. 여러 값 열을 그룹별로 견주려면 summary에 by를 주세요. 예: {"type":"summary","columns":["Q1_핵심광물수출통제","Q1_특수가스수급","Q1_미국품목관세","Q1_장비기술수출통제","Q1_HBM쏠림","Q1_메모리가격변동","Q1_전문인력부족"],"by":"응답자구분","function":"mean"}');
    assert.deepEqual(ko.structuredContent, { code: 'INVALID_ARGUMENT', retryable: true });
    const en = await analyzeCsv('g,"a""b",c\nx,1,2', { type: 'aggregate', columns: ['g', 'a"b', 'c'] }, 'en');
    assert.equal(text(en), 'aggregate takes only [group column, value column] (count also takes the group column alone). To compare several value columns by group, use summary with by. Example: {"type":"summary","columns":["a\\"b","c"],"by":"g","function":"mean"}');
    // Following the example works.
    const follow = await analyzeCsv(csv, JSON.parse(text(ko).slice(text(ko).indexOf('{'))));
    assert.equal(follow.isError, undefined, text(follow));
});

test('D2f: descriptor strings', async () => {
    const descriptor = await provider('').describe();
    const eda = descriptor.tools.find(tool => tool.name === 'eda_analyze');
    assert.ok(eda.description.includes("summary: stats and shares for 1–20 numeric columns, ranked by function when they share a unit; with by (a category column), the function's value for each column in each group, ranked within each group (e.g. mean rating per respondent type)."));
    const props = eda.inputSchema.properties.analysis.properties;
    assert.equal(props.by.description, 'summary only. Category column: rank the listed columns by function within each group.');
    assert.equal(props.function.description, 'aggregate or pivot reducer; for summary, the value that ranks the columns and is charted (summary also returns all statistics without by).');
    assert.ok(descriptor.instructions.includes('summary with by to compare several columns across groups'));
});

test('review follow-ups: near-equal ties, period groups, decimals, long names, line breaks, captions, ordinary size limit', async () => {
    // 0.1 and 0.2 average to 0.15000000000000002: equal to 0.15 at 12 significant digits, so both rank first.
    const tie = (await analyzeCsv('g,A,B\nx,0.1,0.15\nx,0.2,0.15', { type: 'summary', columns: ['A', 'B'], by: 'g' })).structuredContent;
    assert.deepEqual(tie.groups[0].ranks, [1, 1]);
    assert.deepEqual(tie.groups[0].top, ['A', 'B']);
    // Period labels keep period order, not name order.
    const period = await analyzeCsv('분기,A\nQ4 2025,1\nQ1 2026,2\nQ3 2025,3', { type: 'summary', columns: ['A'], by: '분기' });
    assert.deepEqual(period.structuredContent.groups.map(g => g.group), ['Q3 2025', 'Q4 2025', 'Q1 2026']);
    // One decimal count for the result; a group that still collides falls back to exact values without raising it.
    const digits = (await analyzeCsv('g,A,B\nG,1.000001,1.000002\nH,2,3', { type: 'summary', columns: ['A', 'B'], by: 'g' })).structuredContent;
    assert.deepEqual(digits.groups[0].ranking, ['B 1.000002', 'A 1.000001']);
    assert.deepEqual(digits.groups[1].ranking, ['B 3.00000', 'A 2.00000']);
    // Distinct long group names are fine in the analysis; build_chart refuses them once shortened to the same label.
    const long = `g,A\n${'a'.repeat(100)}X,1\n${'a'.repeat(100)}Y,2`;
    const longResult = await analyzeCsv(long, { type: 'summary', columns: ['A'], by: 'g' });
    assert.equal(longResult.isError, undefined, text(longResult));
    assert.equal(longResult.structuredContent.groups.length, 2);
    const longChart = await provider(long).callTool('build_chart', longResult.structuredContent.chartArgs);
    assert.equal(longChart.isError, true);
    // Line breaks in group names stay inside their fact line.
    const breaks = 'g,A,B\n' + Array.from({ length: 12 }, (_, i) => `"G${i}\nZ",${i % 3},${(i + 1) % 3}`).join('\n');
    for (const locale of ['ko', 'en']) {
        const lines = text(await analyzeCsv(breaks, { type: 'summary', columns: ['A', 'B'], by: 'g' }, locale)).split('\n');
        assert.equal(lines.length, 10, lines.join(' / '));
    }
    // A long path is shortened before "by" leaves the caption.
    const path = `${'p'.repeat(190)}.csv`;
    const pathProvider = createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: { getAbstractFileByPath: p => p === path ? { path: p, extension: 'csv' } : null, cachedRead: async () => SURVEY } } }, 'en');
    const built = await pathProvider.callTool('build_chart', { type: 'bar', style: 'report', source: { path, analysis: BY }, series: [{ column: 'value' }] });
    assert.equal(built.isError, undefined, text(built));
    assert.match(built.structuredContent.staticBlock, /… · mean of 4 columns by 구분"/);
    // Short column lists are named; long ones are counted (the caption is one unwrapped line under the plot).
    const wideNames = ['구분', 'Q1_핵심광물수출통제', 'Q1_특수가스수급', 'Q1_미국품목관세', 'Q1_장비기술수출통제', 'Q1_전문인력부족'];
    const wideCsv = [wideNames.join(','), '기업,4,5,3,2,3', '전문가,5,2,4,4,4'].join('\n');
    const caption = async (columns, by) => provider(wideCsv).callTool('build_chart', { type: 'bar', style: 'report', source: { path: 'data.csv', analysis: { type: 'summary', columns, ...(by ? { by } : {}) } }, series: [{ column: 'value' }] });
    const named = await caption(wideNames.slice(1, 3), '구분');
    assert.match(named.structuredContent.staticBlock, /자료: data\.csv · 구분별 Q1_핵심광물수출통제·Q1_특수가스수급 평균/, text(named));
    const counted = await caption(wideNames.slice(1));
    assert.match(counted.structuredContent.staticBlock, /자료: data\.csv · 5개 열 평균/, text(counted));
    // With several series the maximum and minimum lines name the series they describe.
    const factsOf = async type => (await provider(SURVEY).callTool('build_chart', { type, style: 'report', source: { path: 'data.csv', analysis: BY }, series: [{ column: 'value' }] })).structuredContent.factLines;
    assert.deepEqual((await factsOf('bar')).filter(line => /^최(댓|솟)값/.test(line)), ['최댓값: 기업 · A 4 · 표시 4항목 중 유효 3항목', '최솟값: 기업 · C 3 · 표시 4항목 중 유효 3항목']);
    assert.ok((await factsOf('heatmap')).some(line => /^최댓값: 전문가 · A 5 · /.test(line)));
    const single = await provider(SURVEY).callTool('build_chart', { type: 'bar', style: 'report', source: { path: 'data.csv', analysis: { type: 'summary', columns: ['A', 'B', 'C'] } }, series: [{ column: 'value' }] });
    assert.ok(single.structuredContent.factLines.some(line => /^최댓값: A /.test(line)), single.structuredContent.factLines.join(' / '));
    // An ordinary summary that is still too large after trimming is refused instead of returned over the limit.
    const valCols = Array.from({ length: 8 }, (_, i) => `v${i}_${'a'.repeat(97)}`);
    const extra = Array.from({ length: 91 }, (_, i) => `u${i}_${'b'.repeat(96)}`);
    const wide = [['L', ...valCols, ...extra].join(','), ['X', ...valCols.map(() => '1'), ...extra.map(() => '1')].join(','), ['Y', ...valCols.map(() => '2'), ...extra.map(() => '2')].join(',')].join('\n');
    const refused = await analyzeCsv(wide, { type: 'summary', columns: valCols });
    assert.equal(text(refused), 'summary 결과가 크기 한도(15,000자)를 넘습니다. columns를 줄이거나 analysis.filter로 행을 줄이세요.');
});
