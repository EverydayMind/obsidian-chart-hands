'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const { buildHead, captureExtended, loadHarness } = require('./helpers/locale-harness');
const buildPlugin = require('./helpers/build-plugin');
const { createChartIds } = require('../src/chart-ids.js');
const golden = path.join(__dirname, 'fixtures', 'locale-ko-coverage.json');
const bytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const dataEntries = [
    { kind: 'command', values: ['profile-table-at-cursor', '커서가 있는 표 살펴보기'] },
    { kind: 'command', values: ['chart-table-at-cursor', '커서가 있는 표로 차트 만들기'] },
    { kind: 'menu', values: ['표 살펴보기'] },
    { kind: 'menu', values: ['이 표로 차트 만들기'] },
    { kind: 'menu', values: ['표 살펴보기'] },
    { kind: 'menu', values: ['이 표로 차트 만들기'] }
];
const hangul = /[가-힣ᄀ-ᇿ㄰-㆏ꥠ-꥿ힰ-퟿]/u;
// No authored English output needs a Korean literal. User content is outside this check.
const allowances = [];
function assertPure(producer, value) {
    let text = JSON.stringify(value);
    for (const entry of allowances.filter(item => item.producer === producer)) {
        assert.ok(entry.literal && entry.reason && text.includes(entry.literal), `unused allowance: ${producer}`);
        text = text.split(entry.literal).join('');
    }
    assert.doesNotMatch(text, hangul, producer);
}

function assertRuntimeGolden(capture, saved, label) {
    if (saved.equals(bytes(capture))) return;
    // The six entries also work as a separate golden while the runtime fixture is read-only.
    assert.deepEqual(bytes(capture.ui.slice(-dataEntries.length)), bytes(dataEntries), `${label}: data menu and command additions`);
    assert.deepEqual(bytes({ ...capture, ui: capture.ui.slice(0, -dataEntries.length) }), saved, `${label}: original Korean output`);
}

test('expanded Korean golden matches HEAD and current runtime without normalization', async () => {
    const { headSource } = require('./helpers/locale-harness');
    // Keep each full snapshot paired with its own capture cases, including after a future commit.
    const filename = path.join(__dirname, 'helpers', 'locale-harness.js');
    const baseline = new Module(filename, module);
    baseline.filename = filename;
    baseline.paths = Module._nodeModulePaths(path.dirname(filename));
    baseline._compile(headSource('test/helpers/locale-harness.js'), filename);
    const head = headSource('test/fixtures/locale-ko-coverage.json');
    assertRuntimeGolden(await baseline.exports.captureExtended(await buildHead(), 'ko'), Buffer.from(head), 'HEAD baseline');
    const capture = await captureExtended(buildPlugin(), 'ko');
    const previous = JSON.parse(head);
    assert.deepEqual(bytes(capture.descriptor), bytes(previous.descriptor), 'agent descriptor');
    const unchangedCalls = calls => calls.filter(call => !(call.name === 'build_chart' && !call.result.isError));
    assert.deepEqual(bytes(unchangedCalls(capture.calls)), bytes(unchangedCalls(previous.calls)), 'other agent results');
    assert.deepEqual(bytes(capture.ui.slice(0, previous.ui.length)), bytes(previous.ui), 'existing UI');
    const current = bytes(capture);
    if (process.env.UPDATE_LOCALE_GOLDEN === '1') fs.writeFileSync(golden, current);
    else assertRuntimeGolden(capture, fs.readFileSync(golden), 'current');
});

test('English checks all guide topics, chart types, analysis families, empty results, errors and rendered UI', async () => {
    const en = await captureExtended(buildPlugin(), 'en');
    assertPure('descriptor', en.descriptor);
    for (const [i, call] of en.calls.entries()) assertPure(`call[${i}].${call.name}`, call.result);
    for (const [i, item] of en.ui.entries()) assertPure(`ui[${i}].${item.kind}`, item.values);
    // Ensure fixture mistakes cannot silently replace successful paths with errors.
    for (const tool of en.descriptor.tools) assert.ok(en.calls.some(c => c.name === tool.name && !c.result.isError), tool.name);
    const built = en.calls.filter(c => c.name === 'build_chart' && !c.result.isError);
    const types = en.descriptor.tools.find(t => t.name === 'build_chart').inputSchema.properties.type.enum;
    assert.deepEqual(built.slice(0, types.length - 1).map(c => c.args.type), Array.from(types).filter(type => type !== 'radar'));
    // The golden's two-axis radar deliberately records its validation error.
    const h = loadHarness(buildPlugin(), 'en');
    const radar = await h.exports.createAgentProvider({ manifest: en.descriptor.provider, app: {} }, 'en').callTool('build_chart', {
        type: 'radar', labels: ['A', 'B', 'C'], series: [{ values: [1, 2, 3] }]
    });
    assert.ok(!radar.isError);
    assertPure('build_chart.radar', radar);
    assert.equal(en.calls.filter(c => c.name === 'eda_analyze' && c.args.path === 'empty.csv' && !c.result.isError).length, 5);
    assert.ok(en.calls.some(c => c.name === 'read_charts' && c.result.structuredContent.charts === 0));
    const markdownCompare = en.calls.find(c => c.name === 'eda_analyze' && c.args.path === 'compare.md');
    assert.equal(markdownCompare.result.structuredContent.mode, 'reference');
    assert.equal(markdownCompare.result.structuredContent.groups[0].difference, -1);
    assert.equal(en.ui.filter(item => item.kind === 'command').length, 4);
    assert.equal(en.ui.filter(item => item.kind === 'name').length, 3);
    assert.ok(en.ui.some(item => item.kind === 'notice' && item.values[0].includes('could not load')));
    assert.ok(en.ui.some(item => item.kind === 'render-error'));
});

test('every authored Korean source literal is exercised by the Korean output fixtures', async () => {
    const ts = require('typescript');
    const ko = await captureExtended(buildPlugin(), 'ko');
    const strings = [];
    function collect(value) {
        if (typeof value === 'string') strings.push(value);
        else if (value && typeof value === 'object') Object.values(value).forEach(collect);
    }
    collect(ko);
    const h = loadHarness(buildPlugin(), 'ko');
    const provider = h.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault: {
        getAbstractFileByPath: p => ({ path: p, extension: 'base' })
    } } }, 'ko');
    collect(await provider.callTool('eda_profile', { path: 'data.base' }));
    try { createChartIds().resolve('chart-00000000', 'ko'); } catch (error) { collect(error.message); }
    const files = {
        'ragged.md': '| name | value |\n|---|---|\n| A | 1 | 2 |',
        'percent.csv': 'year,group,value\n2025,A,10%\n2026,A,20%',
        'rates.csv': 'year,group,value\n2025,A,0\n2025,B,10\n2026,A,20\n2026,B,30',
        'plan.csv': 'group,value,plan\nA,8,12\nB,20,10',
        'plan-duplicate.csv': 'group,value,plan\nA,8,12\nA,10,12\nB,20,10',
        'inferred.csv': 'month,value\n2026-01,10\n2026-02,20\n2026-03,30',
        'edit.md': ''
    };
    const localized = h.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault: {
        getAbstractFileByPath: path => ({ path, extension: path.split('.').at(-1) }),
        cachedRead: async file => files[file.path]
    } } }, 'ko');
    const call = async (name, args) => {
        const result = await localized.callTool(name, args);
        collect(result);
        return result;
    };
    const yamlProvider = loadHarness(buildPlugin(), 'ko', require('yaml')).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: {} }, 'ko');
    collect(await yamlProvider.callTool('check_chart', { source: `data: []\nlayout:\n  title:\n    text: 'broken"` }));
    collect(await yamlProvider.callTool('check_chart', { source: `data: []\nlayout:\n  title:\n    text: "broken'` }));
    for (const analysis of [
        { type: 'compare', columns: ['group', 'value'], period: { column: 'year', base: '2025', target: '2026' }, rank_by: 'ratio' },
        { type: 'compare', columns: ['group', 'value', 'plan'], rank_by: 'rate' }
    ]) {
        const sourcePath = analysis.period ? 'percent.csv' : 'plan.csv';
        await call('eda_analyze', { path: sourcePath, analysis });
        await call('build_chart', { type: 'bar', source: { path: sourcePath, analysis }, series: [{ column: analysis.period ? 'rate' : 'ratio' }] });
    }
    await call('build_chart', { type: 'bar', source: { path: 'plan.csv', labels: 'group', analysis: { type: 'aggregate', columns: ['value'], function: 'sum' } } });
    // Chosen rows with nothing but a code.
    files['only-code.csv'] = 'size,Q1\nbig,9\nbig,9\nsmall,1\nsmall,2\nsmall,3\nsmall,4';
    await call('eda_analyze', { path: 'only-code.csv', analysis: { type: 'summary', columns: ['Q1'], filter: [{ column: 'size', op: 'eq', value: 'big' }] } });
    // Several choices in one cell.
    files['choices.csv'] = 'id,route\n1,mail\n2,mail;web\n3,web\n4,mail;web';
    await call('eda_profile', { path: 'choices.csv' });
    // A code for "no answer" left out of one column only, and a condition for each column where one cannot be used.
    files['codes.csv'] = 'group,q1,q2\nA,1,2\nA,9,3\nB,4,9';
    await call('eda_analyze', { path: 'codes.csv', analysis: { type: 'summary', columns: ['q1', 'q2'], filter: [{ column: 'q1', op: 'ne', value: '9' }] } });
    await call('eda_analyze', { path: 'codes.csv', analysis: { type: 'aggregate', columns: ['group', 'q1'], function: 'mean', filter: [{ column: '*', op: 'ne', value: '9' }] } });
    files['scale.csv'] = 'group,q1\nA,1\nA,2\nB,3\nB,9';
    files['nps.csv'] = 'q1,q2,nps\n1,1,6\n2,2,7\n3,3,8\n9,2,9\n2,9,5';
    for (const names of [[], ['q1'], ['q1', 'q2']]) await call('eda_analyze', { path: 'nps.csv', analysis: { type: 'summary', columns: ['q1', 'q2', 'nps'], filter: names.map(column => ({ column, op: 'ne', value: '9' })) } });
    await call('eda_analyze', { path: 'scale.csv', analysis: { type: 'aggregate', columns: ['group', 'q1'], function: 'mean' } });
    files['written.csv'] = 'key,value,note\nA,-8,x\nB,20.04,\n' + Array.from({ length: 60 }, (_, i) => `K${i},${i},n${i}`).join('\n');
    for (const written of [undefined, [['A', '']], [['A', '8', 'y'], ['B', '20.0', 'z'], ['C', '1', ''], ['K1', '1~2', '']], Array.from({ length: 60 }, (_, i) => [`K${i}`, '-1', `n${i}`]),
        Array.from({ length: 12 }, (_, i) => [`K${i}`, '1~2', ''])]) {
        await call('eda_analyze', { path: 'written.csv', analysis: { type: 'check', columns: ['key', 'value', 'note'], ...(written ? { written: written.map(row => row.length < 3 ? [...row, ''] : row) } : {}) } });
    }
    files['units.csv'] = '월,금액\n2026-01,"1,500 USD"\n2026-02,"2,000 USD"\n2026-03,"3,000 USD"\n2026-04,"4,000 USD"';
    for (const written of [[['2026-01', '1,500 EUR'], ['2026-03', '—'], ['2026-12', '1']]]) await call('eda_analyze', { path: 'units.csv', analysis: { type: 'check', columns: ['월', '금액'], written } });
    files['signed.csv'] = '월,증감\n2026-01,-3\n2026-02,4';
    await call('eda_analyze', { path: 'signed.csv', analysis: { type: 'check', columns: ['월', '증감'], written: [['2026-01', '3 감소'], ['2026-02', '4']] } });
    for (const columns of [['group', 'value'], ['value', 'group']]) await call('eda_analyze', { path: 'rates.csv', analysis: { type: 'check', columns: columns.slice(), written: [['A', '1']] } });
    await call('eda_analyze', { path: 'written.csv', analysis: { type: 'rows', columns: ['key', 'value'], limit: 3, offset: 59 } });
    files['weeks.csv'] = `week,item,value,memo\n${Array.from({ length: 20 }, (_, i) => `2026-W${10 + Math.floor(i / 2)},item${i % 2},${i},`).join('\n')}`;
    for (const filter of [[['week', '2026-W12'], ['item', 'item1']], [['week', 'W12']], [['week', '2027-W01'], ['item', 'other']], [['memo', 'x']]]) {
        await call('eda_analyze', { path: 'weeks.csv', analysis: { type: 'rows', columns: ['value'], filter: filter.map(([column, value]) => ({ column, op: 'eq', value })) } });
    }
    files['names.csv'] = `name,value\n${Array.from({ length: 10 }, (_, i) => `n${i},${i}`).join('\n')}`;
    for (const [op, value] of [['eq', 'x'], ['contains', 'x'], ['prefix', 'x']]) await call('eda_analyze', { path: 'names.csv', analysis: { type: 'rows', columns: ['value'], filter: [{ column: 'name', op, value }, { column: 'value', op: 'gte', value: '0' }] } });
    // The row of the week before holds no memo.
    await call('eda_analyze', { path: 'weeks.csv', analysis: { type: 'rows', columns: ['memo'], filter: [{ column: 'week', op: 'eq', value: '2026-W12' }, { column: 'item', op: 'eq', value: 'item1' }] } });
    // A course with runs both ways and a tie, and conditions on parts of a text.
    files['course.csv'] = `week,value,memo\n${[3, 4, 5, 5, 4, 3, 4, 3, 2].map((value, i) => `2026-W${10 + i},${value},${i % 2 ? 'red' : 'blue'}${i > 4 ? ' green' : ''}`).join('\n')}`;
    for (const values of [['blue', 'green'], ['blue|green']]) await call('eda_analyze', { path: 'course.csv', analysis: { type: 'rows', columns: ['week', 'value'], filter: values.map(value => ({ column: 'memo', op: 'contains', value })) } });
    for (const columns of [['week', 'value'], ['value']]) await call('eda_analyze', { path: 'course.csv', analysis: { type: 'rows', columns } });
    await call('eda_analyze', { path: 'course.csv', analysis: { type: 'aggregate', columns: ['week', 'value'], sort: 'label', filter: [{ column: 'memo', op: 'contains', value: 'blue|green' }] } });
    files['same-rows.csv'] = 'group,value\nA,1\nA,1';
    await call('eda_analyze', { path: 'same-rows.csv', analysis: { type: 'check', columns: ['group', 'value'], written: [['A', '1']] } });
    await call('build_chart', { type: 'bar', source: { path: 'plan.csv', limit: 5, filter: 'x', analysis: { type: 'pivot', columns: ['group', 'plan', 'value'] } }, series: [{ column: 'value' }] });
    files['long.csv'] = `월,품목,값\n${['2026-01', '2026-02', '2026-03'].flatMap(month => ['가', '나', '다'].map((item, i) => `${month},${item}품,${i + 1}`)).join('\n')}`;
    files['many.csv'] = `월,지역,금액\n${['2026-01', '2026-02', '2026-03'].flatMap(month => Array.from({ length: 13 }, (_, i) => `${month},R${i},${i + 1}원`)).join('\n')}`;
    const several = ['가품', '나품'].map(value => ({ column: '품목', op: 'eq', value }));
    await call('eda_analyze', { path: 'long.csv', analysis: { type: 'pivot', columns: ['월', '품목', '값'], function: 'mean', sort: 'original', filter: several } });
    await call('eda_analyze', { path: 'long.csv', analysis: { type: 'compare', columns: ['품목', '값'], period: { column: '월', base: '2026-01', target: '2026-02' }, sort: 'label', rank_by: 'rate' } });
    await call('suggest_chart', { path: 'long.csv', request: '값 추이' });
    const perItem = { type: 'line', source: { path: 'long.csv', labels: '월' } };
    await call('build_chart', { ...perItem, series: [{ column: '값', name: '가품' }, { column: '값', name: '나품' }] });
    await call('build_chart', { ...perItem, series: [{ column: '값' }] });
    await call('build_chart', { ...perItem, source: { ...perItem.source, analysis: { type: 'pivot', columns: ['값'] } }, series: [{ column: 'value' }] });
    files['months.csv'] = '월,값\n2026-01,1\n2026-02,2\n2026-03,3';
    await call('build_chart', { type: 'bar', source: { path: 'months.csv', labels: '월', sort: { column: '월', order: 'desc' }, limit: 2 }, series: [{ column: '값' }] });
    // One row is left, so its columns are the slices; one column is the sum of two others.
    files['areas.csv'] = '월,가,나\n2026-01,5,6\n2026-02,7,9';
    files['shares.csv'] = '월,전체,가,나\n2026-01,1000.5,400.2,600.3\n2026-02,2000.1,500.1,1500\n2026-03,3000.7,1000.4,2000.3';
    files['columns.csv'] = `월,${Array.from({ length: 21 }, (_, i) => `열${i}`).join(',')}\n2026-01,${Array.from({ length: 21 }, (_, i) => i + 1).join(',')}`;
    for (const path of ['areas.csv', 'shares.csv']) for (const columns of [undefined, ['가'], ['가', '나'], ['전체', '가', '나']]) {
        if (path === 'areas.csv' && columns?.length > 2) continue;
        await call('build_chart', { type: 'pie', source: { path, labels: '월', filter: [{ column: '월', op: 'eq', value: '2026-01' }] }, ...(columns ? { series: columns.map(column => ({ column })) } : {}) });
    }
    await call('build_chart', { type: 'pie', source: { path: 'areas.csv', labels: '월' }, series: [{ column: '가' }, { column: '나' }] });
    await call('build_chart', { type: 'pie', labels: ['가'], series: [{ values: [1] }] });
    // A sum that not every row shows, with an amount beside it; and columns that divide nothing together.
    files['gap.csv'] = `${files['shares.csv'].split('\n').map((row, i) => `${row},${i ? 700 * i : '별도'}`).join('\n')}\n2026-04,5000.2,,2600.6,620`;
    files['sizes.csv'] = '월,무게(kg),거리(km)\n2026-01,10,30\n2026-02,12,41';
    const january = path => ({ path, labels: '월', filter: [{ column: '월', op: 'eq', value: '2026-01' }] });
    await call('build_chart', { type: 'pie', source: january('gap.csv'), series: [{ column: '가' }, { column: '나' }, { column: '별도' }] });
    await call('build_chart', { type: 'pie', source: january('sizes.csv'), series: [{ column: '무게(kg)' }, { column: '거리(km)' }] });
    for (const path of ['shares.csv', 'columns.csv']) await call('suggest_chart', { path, goal: 'share' });
    // An aggregate of two columns of amounts: with an axis beside it, without one, and where several rows share a year.
    files['amounts.csv'] = '연도,계획,실적\n2026,10,9\n2027,12,13\n2028,15,14';
    files['plants.csv'] = '공장,연도,계획,실적\n동,2026,10,9\n동,2027,12,13\n서,2026,20,18\n서,2027,24,25';
    const pair = { type: 'aggregate', columns: ['계획', '실적'], function: 'sum' };
    for (const source of [{ path: 'amounts.csv', labels: '연도' }, { path: 'amounts.csv' }, { path: 'plants.csv' }, { path: 'plants.csv', labels: '공장' }]) await call('build_chart', { type: 'line', source: { ...source, analysis: pair } });
    await call('build_chart', { type: 'line', source: { path: 'long.csv', labels: '월', analysis: { type: 'aggregate', columns: ['품목', '값'], function: 'mean' } } });
    // The same amounts where two rows share one.
    files['repeats.csv'] = '연도,계획,실적\n2026,10,9\n2027,12,13\n2028,12,14\n2029,15,16\n2030,18,17';
    await call('build_chart', { type: 'line', source: { path: 'repeats.csv', analysis: pair } });
    // More rows than a chart without an analysis takes.
    files['rows.csv'] = `날짜,계획,실적\n${Array.from({ length: 201 }, (_, i) => `${new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)},${i + 10},${i % 15 + 1}`).join('\n')}`;
    await call('build_chart', { type: 'line', source: { path: 'rows.csv', analysis: pair } });
    for (const path of ['amounts.csv', 'plants.csv', 'repeats.csv', 'rows.csv']) await call('eda_analyze', { path, analysis: pair });
    // A range that no value meets.
    await call('eda_analyze', { path: 'amounts.csv', analysis: { type: 'summary', columns: ['실적'], filter: [{ column: '계획', op: 'gte', value: '1000' }] } });
    // A survey that writes 9 for no answer, drawn without leaving it out, and the condition for it where it does not apply.
    files['survey.csv'] = '규모,Q1\n대,1\n대,2\n소,3\n소,9';
    await call('build_chart', { type: 'bar', source: { path: 'survey.csv', analysis: { type: 'aggregate', columns: ['규모', 'Q1'], function: 'mean' } }, series: [{ column: 'value' }] });
    await call('suggest_chart', { path: 'survey.csv', goal: 'compare', label: '규모', values: ['Q1'], filter: [{ column: '*', op: 'ne', value: '9' }] });
    // Rows that a range over months or numbers cannot place.
    files['unplaced.csv'] = '월,실적\n7월,3\n8월,별도\n9월,4\n미정,5';
    for (const [column, value] of [['월', '8월'], ['실적', '3']]) await call('eda_analyze', { path: 'unplaced.csv', analysis: { type: 'rows', columns: ['월'], filter: [{ column, op: 'gte', value }] } });
    // Rows that months and numbers pick or order differently.
    files['mixed.csv'] = '구분,금액,개수\n가,2007.3,1\n나,2007.12,2\n다,2007.10,3';
    // A column name with other marks than the header.
    await call('eda_analyze', { path: 'mixed.csv', analysis: { type: 'summary', columns: ['개 수'] } });
    await call('eda_analyze', { path: 'mixed.csv', analysis: { type: 'rows', columns: ['구분'], sort_by: '금액', filter: [{ column: '금액', op: 'gte', value: '2007.3' }] } });
    await call('build_chart', { type: 'bar', source: { path: 'mixed.csv', labels: '구분', sort: { column: '금액', order: 'asc' } }, series: [{ column: '개수' }] });
    // Values that can be amounts or months, told to an agent and to a person.
    files['either.csv'] = '지역,금액\n서울,2007.3\n부산,1985.2\n대구,2011.7\n대전,2003.9';
    files['quarters.csv'] = '구분,금액\n2007.3,120\n2007.6,131\n2007.9,128\n2007.12,140';
    files['once.csv'] = '구분,금액\n2007.3,120';
    files['sites.csv'] = '시설,착공,용량\n가,2007.3,10\n나,1985.2,20\n다,2011.7,30\n라,1998.11,40';
    for (const [path, args] of [['either.csv', { goal: 'trend' }], ['quarters.csv', { goal: 'trend' }], ['once.csv', { goal: 'trend' }], ['sites.csv', { goal: 'change', label: '시설', values: ['용량'] }]]) {
        await call('eda_profile', { path });
        await call('suggest_chart', { path, ...args });
        const [headers, ...rows] = files[path].split('\n').map(line => line.split(','));
        collect((await import('../src/suggest.js')).suggestChart({ headers, rows }, { path, ...args }, 'ko', { byShape: true }));
    }
    // What is wrong in a call beside its shape, and the only category column when none is named.
    await call('build_chart', { type: 'bar', labels: ['월'], source: { path: 'long.csv', labels: '달' }, series: [{ column: '금액' }, { column: '품목' }] });
    await call('build_chart', { type: 'bar', source: { path: 'months.csv' }, series: [{ column: '값' }] });
    await call('suggest_chart', { path: 'long.csv', request: '품목별 값 추이' });
    await call('suggest_chart', { path: 'many.csv', request: '지역별 금액 추이' });
    const nine = Array.from({ length: 9 }, (_, i) => ({ column: '값', op: 'ne', value: String(50 + i) }));
    await call('build_chart', { type: 'bar', source: { path: 'long.csv', filter: nine.slice(6), analysis: { type: 'aggregate', columns: ['품목', '값'], filter: nine.slice(0, 6) } }, series: [{ column: 'value' }] });
    collect(await call('suggest_chart', { path: 'inferred.csv', request: '2026-01~2026-01', filter: Array(8).fill({ column: 'value', op: 'gte', value: '20' }) }));
    try { (await import('../src/eda.js')).selectRows({ headers: ['값'], rows: [] }, nine.map(condition => ({ ...condition })), 'ko', 'join.filter'); } catch (error) { collect(error.message); }
    files['kinds.csv'] = ['period,value,group', '2025,1,A', '2026-10,2,A', '2026-W05,1,A', '2026-03-02,1,A', ...['2024-01', '2024-02', '2023-01'].map(month => `${month},1,A`)].join('\n');
    for (const [base, target] of [['2025', '2026-10'], ['2026-W05', '2026-03-02'], ['2024-01~2024-02', '2023-01']]) {
        await call('eda_analyze', { path: 'kinds.csv', analysis: { type: 'compare', columns: ['value'], period: { column: 'period', base, target } } });
    }
    for (const type of ['bar', 'chart-hands-static']) {
        const block = { type: 'bar', source: { path: 'plan.csv' }, series: [{ column: 'value' }] };
        files['arguments.md'] = type === 'bar' ? `\`\`\`plotly\n${JSON.stringify({ data: [block] })}\n\`\`\`` : `\`\`\`${type}\n${JSON.stringify(block)}\n\`\`\``;
        await call('read_charts', { path: 'arguments.md' });
    }
    // Arguments with one sensible reading, and the refusals that say how points are given.
    files['stack.csv'] = '집단,답\nA,가\nA,나\nB,가';
    await call('build_chart', { type: 'bar', stacked: true, source: { path: 'stack.csv', analysis: { type: 'pivot', columns: ['집단', '답'], function: 'count' } }, series: [{ column: 'share' }] });
    const [firstArea, secondArea] = ['가', '나'].map(column => ({ column }));
    await call('build_chart', { type: 'bar', source: { path: 'areas.csv', labels: '월', filter: [{ column: '월', op: 'eq', value: '2026-01' }] }, series: [firstArea, secondArea] });
    const twoMonths = { type: 'compare', columns: ['가', '나'], period: { column: '월', base: '2026-01', target: '2026-02' } };
    for (const series of [[firstArea, secondArea], [{ ...firstArea, name: 'A' }, secondArea], [{ column: '다' }]]) await call('build_chart', { type: 'bar', source: { path: 'areas.csv', analysis: twoMonths }, series });
    await call('build_chart', { type: 'line', source: { path: 'areas.csv', analysis: twoMonths }, series: [firstArea, secondArea] });
    await call('build_chart', { type: 'bar', source: { path: 'areas.csv', sort: { column: 'rate' }, analysis: twoMonths }, series: [{ column: 'rate' }] });
    await call('build_chart', { type: 'waterfall', labels: ['처음', '입고', '끝'], measure: ['total', 'relative', 'total'], series: [{ values: [10, 5, 14] }] });
    for (const series of [[{ x: [1, 2], values: [3], size: [1, 2] }], [{ x: [1], values: [3], size: [1, 2] }], [{ x: [1], values: [3], size: [1], text: ['가', '나'] }], [{ column: '가' }], [{ column: '가', values: [1] }]]) await call('build_chart', { type: 'bubble', series });
    await call('build_chart', { type: 'bar', labels: Array.from({ length: 201 }, (_, i) => String(i)), series: [{ values: [1] }] });
    await call('build_chart', { type: 'histogram', series: [{ values: Array.from({ length: 2001 }, (_, i) => i) }] });
    await call('build_chart', { type: 'scatter', series: [{ x: [1], values: [2], text: ['가'.repeat(101)] }] });
    await call('build_chart', { type: 'histogram', bins: 0, series: [{ values: [1, 2] }] });
    files['years.csv'] = '월,값\n2025-11,1\n2025-12,2\n2026-01,3';
    await call('build_chart', { type: 'line', source: { path: 'years.csv', labels: '월', filter: [{ column: '월', op: 'prefix', value: '2025' }] }, series: [{ column: '값' }] });
    const longPeriod = 'x'.repeat(1000);
    files['long.csv'] = `group,value,year\nA,1,${longPeriod}a\nA,2,${longPeriod}b`;
    await call('build_chart', { type: 'bar', source: { path: 'long.csv', analysis: { type: 'compare', columns: ['group', 'value'], period: { column: 'year', base: `${longPeriod}a`, target: `${longPeriod}b` } } }, series: [{ column: 'difference' }] });
    await call('build_chart', { type: 'bar', labels: ['A'], series: Array.from({ length: 12 }, () => ({ values: [1], size: [1] })) });
    for (let count = 30; count <= 100; count += 2) {
        const columns = Array.from({ length: 8 }, (_, i) => `v${i}_${'a'.repeat(97)}`);
        const extra = Array.from({ length: count }, (_, i) => `u${i}_${'b'.repeat(96)}`);
        const label = 'L'.repeat(95);
        files['summary-label.csv'] = [[label, ...columns, ...extra].join(','), ['X'.repeat(95), ...columns.map(() => '1'), ...extra.map(() => '1')].join(','), ['Y'.repeat(95), ...columns.map(() => '2'), ...extra.map(() => '2')].join(',')].join('\n');
        await call('eda_analyze', { path: 'summary-label.csv', analysis: { type: 'summary', columns, filter: [{ column: label, op: 'ne', value: 'Z'.repeat(300) }] } });
    }
    // summary with by: fact lines (same top, different tops, one group, no values, more than six groups, blank groups) and its errors.
    files['grouped.csv'] = '구분,A,B,C\n가,5,1,\n가,4,2,\n나,5,2,\n다,1,5,\n라,,,\n,3,3,3';
    files['grouped-many.csv'] = 'g,A,B\n' + Array.from({ length: 13 }, (_, i) => `그룹${i + 1},${i % 3},${(i + 1) % 3}`).join('\n');
    const grouped = { type: 'summary', columns: ['A', 'B', 'C'], by: '구분', function: 'mean' };
    for (const analysis of [
        grouped,
        { ...grouped, filter: [{ column: '구분', op: 'ne', value: '다' }, { column: '구분', op: 'ne', value: '라' }] },
        { ...grouped, filter: [{ column: '구분', op: 'eq', value: '가' }] },
        { ...grouped, filter: [{ column: '구분', op: 'eq', value: '없음' }] },
        { ...grouped, by: 1 },
        { ...grouped, columns: ['A', 'A'] },
        { ...grouped, columns: ['A', '구분'] }
    ]) await call('eda_analyze', { path: 'grouped.csv', analysis });
    await call('eda_analyze', { path: 'grouped.csv', analysis: { type: 'aggregate', columns: ['구분', 'A', 'B'], function: 'mean' } });
    await call('eda_analyze', { path: 'grouped-many.csv', analysis: { type: 'summary', columns: ['A', 'B'], by: 'g' } });
    await call('eda_analyze', { path: 'grouped-many.csv', analysis: { type: 'summary', columns: ['A', 'B'], by: 'g', filter: [{ column: 'g', op: 'ne', value: '그룹13' }] } });
    files['pivot-count.csv'] = ['answer,group', ...Array.from({ length: 8 }, (_, i) => `a${i},A`),
        ...Array.from({ length: 8 }, (_, i) => `a0,g${i}`), 'a1,', ',g0', ','].join('\n');
    const countPivot = { type: 'pivot', columns: ['answer', 'group'], function: 'count' };
    const counted = await call('eda_analyze', { path: 'pivot-count.csv', analysis: countPivot });
    await call('build_chart', counted.structuredContent.chartArgs);
    await call('build_chart', { ...counted.structuredContent.chartArgs, labels: ['A'] });
    // Arguments read by their meaning, the refusals that stay, and the titles about a decline and a cut-off chart.
    files['readings.csv'] = 'item,month,value,other\nB,2026-01,3,1\nA,2026-02,1,2\nC,2026-02,,3';
    const readings = { path: 'readings.csv' };
    const pivoted = { type: 'pivot', columns: ['item', 'month', 'value'], function: 'sum' };
    const summed = { type: 'aggregate', columns: ['item', 'value'] };
    const conditions = Array.from({ length: 5 }, (_, i) => ({ column: 'item', op: 'ne', value: `none${i}` }));
    for (const args of [
        { type: 'heatmap', source: { ...readings, analysis: { ...pivoted, sort: 'original' } }, series: [{ column: 'value' }] },
        { type: 'heatmap', source: { ...readings, sort: { column: 'item' }, analysis: pivoted }, series: [{ column: 'value' }] },
        { type: 'bar', source: { ...readings, sort: { column: 'value' }, analysis: summed }, series: [{ column: 'value' }] },
        { type: 'bar', source: { ...readings, filter: conditions.slice(0, 2), analysis: { ...summed, filter: conditions.slice(2) } }, series: [{ column: 'value' }] },
        { type: 'scatter', source: { ...readings, labels: 'item', x: 'other', sort: { column: 'item' } }, series: [{ column: 'value', text: ['A', 'B', 'C'] }] },
        { type: 'bar', source: { ...readings, labels: 'item', sort: { column: 'other', order: 'desc' }, limit: 2 }, series: [{ column: 'value' }] },
        { type: 'bar', source: { ...readings, labels: 'item', sort: { column: 'value', order: 'asc' }, limit: 2 }, series: [{ column: 'value' }] },
        { type: 'bar', labels: ['item'], source: readings, series: [{ column: 'value' }] },
        { type: 'bar', labels: ['A', 'B', 'C'], source: { ...readings, labels: 'item' }, series: [{ column: 'value' }] }
    ]) await call('build_chart', args);
    files['decline.csv'] = 'group,year,value\nA,2025,10\nA,2026,4\nB,2025,10\nB,2026,9';
    await call('build_chart', { type: 'bar', source: { path: 'decline.csv', analysis: { type: 'compare', columns: ['group', 'value'], period: { column: 'year', base: '2025', target: '2026' } } }, series: [{ column: 'rate' }] });
    await call('eda_analyze', { path: 'pivot-count.csv', analysis: { type: 'summary', columns: ['answer'], by: 'group' } });
    await call('build_chart', { type: 'bar', source: { path: 'grouped-many.csv', analysis: {
        type: 'summary', columns: ['A'], by: 'g', filter: [{ column: 'g', op: 'ne', value: '그룹13' }]
    } } });
    files['grouped-one.csv'] = ['g,A', ...Array.from({ length: 10 }, (_, i) => `그룹${i + 1},${i % 4}`), '빈그룹,'].join('\n');
    await call('eda_analyze', { path: 'grouped-one.csv', analysis: { type: 'summary', columns: ['A'], by: 'g' } });
    // Force the defensive profile limit with a synthetic vault path that exceeds any ordinary note path.
    const oversizedPath = `${'x'.repeat(9000)}.csv`;
    files[oversizedPath] = 'name\nexample';
    await call('eda_profile', { path: oversizedPath });
    const wideNames = Array.from({ length: 20 }, (_, i) => `c${String(i).padStart(2, '0')}_${'x'.repeat(22)}`);
    files['grouped-wide.csv'] = [['grp', ...wideNames].join(','), ...Array.from({ length: 36 }, (_, r) => [`g${Math.floor(r / 3)}`, ...wideNames.map((_, i) => String(1 + ((Math.floor(r / 3) * 7 + i * 3 + r % 3) % 5)))].join(','))].join('\n');
    await call('eda_analyze', { path: 'grouped-wide.csv', analysis: { type: 'summary', columns: wideNames, by: 'grp', function: 'mean' } });
    const filter = { column: 'value', op: 'gte', value: '20' };
    for (const conditions of [[filter], Array(4).fill(filter)]) {
        const result = await call('suggest_chart', { path: 'inferred.csv', request: '2026-01~2026-01', filter: conditions });
        assert.ok(result.structuredContent.inferredFilter.dropped.length);
    }
    await call('eda_profile', { path: 'ragged.md' });
    await call('eda_analyze', { path: 'ragged.md', analysis: { type: 'aggregate', columns: ['name', 'value'] } });
    await call('eda_analyze', { path: 'percent.csv', analysis: { type: 'aggregate', columns: ['group', 'value'] } });
    for (const path of ['percent.csv', 'rates.csv']) {
        await call('suggest_chart', { path, request: '2025년 대비 2026년 증감률을 보여 줘' });
    }
    for (const path of ['plan.csv', 'plan-duplicate.csv']) {
        await call('suggest_chart', { path, goal: 'target', values: ['value'], reference: 'plan' });
    }
    const original = await call('build_chart', {
        type: 'combo', source: { path: 'plan.csv', labels: 'group' },
        series: [{ column: 'value' }, { column: 'plan', kind: 'line' }], title_from: 'facts', target: { value: 100 }
    });
    const block = require('./helpers/chart-block').chartBlock(original).split('\n').slice(1, -1);
    const chart = JSON.parse(block.filter(line => !line.startsWith('#')).join('\n'));
    chart.data[1].y = [null, null];
    files['edit.md'] = ['```plotly', ...block.filter(line => line.startsWith('#')), JSON.stringify(chart), '```'].join('\n');
    const edited = await call('build_chart', { from_chart: { path: 'edit.md', chart: 1 }, target: { value: 90, series: 1 } });
    assert.match(edited.content[0].text, /새 목표로 제목을 만들 수 없습니다/);
    files['edit.md'] = ['```plotly', JSON.stringify({ data: [{ type: 'bar', x: ['A', 'B'], y: [10, 20], marker: { color: ['#CBD5E1', '#C2410C'] } }] }), '```'].join('\n');
    await call('build_chart', { from_chart: { path: 'edit.md', chart: 1 }, target: { value: 15 } });
    const { parseDataset, resolveChartSource } = await import('../src/eda.js');
    try {
        resolveChartSource(parseDataset('name,x,y\nA,1,2\nB,2,3'), {
            type: 'scatter', source: { path: 'data.csv', x: 'x', labels: 'name' }, series: [{ column: 'y', text: ['name'] }]
        }, 'ko');
        assert.fail('Expected a label count error');
    } catch (error) {
        assert.match(error.message, /source\.labels/);
        strings.push(error.message);
    }
    // Date formats hold a line break, which the text of a chart block escapes.
    const { buildChartDefinition } = await import('../src/chart-builder.js');
    for (const labels of [['2025-01', '2025-02'], ['2024-01', '2025-01'], ['2025-01-06', '2025-01-13']]) {
        collect(buildChartDefinition({ type: 'line', labels, unit: '원', series: [{ name: '매출', values: [1, 2] }] }));
    }
    // Period comparison over a wide table: notes, shares and errors.
    files['wide.csv'] = '월,A,B,합계,비고,비율,감소\n2025-01,1,5,6,x,1%,-1\n2025-02,2,6,8,y,2%,-2\n2025-03,3,7,10,z,3%,-3\n2026-01,4,8,12,x,4%,-4\n2026-02,9,10,19,y,5%,-5';
    files['wide-quarter.csv'] = '월,A,B\n2025Q1,1,5\n2025Q2,2,6\n2026Q1,4,8';
    files['wide-overlap.csv'] = '월,A,B\n2025-01,1,5\n2025Q1,2,6\n2026-01,4,8';
    const wide = (columns, extra = {}, base = '2025', target = '2026') => ({ type: 'compare', columns, period: { column: '월', base, target }, ...extra });
    for (const analysis of [wide(['A', 'B']), wide(['A', '합계', 'B']), wide(['A'], {}, '2025-03~2025-01'), wide(['비고']), wide(['A', '비율', 'B'])]) await call('eda_analyze', { path: 'wide.csv', analysis });
    for (const path of ['wide-quarter.csv', 'wide-overlap.csv']) await call('eda_analyze', { path, analysis: wide(['A', 'B']) });
    for (const analysis of [wide(['A', 'B']), wide(['A', 'B'], { function: 'mean' }), wide(['비율']), wide(['감소', 'A', 'B']), wide(['A'])]) {
        await call('build_chart', { type: 'bar', source: { path: 'wide.csv', analysis }, series: [{ column: 'share_change' }] });
    }
    // Money units of column names against the axis title: every scale word, and a unit taken from another column.
    for (const scale of ['', '천', '만', '십만', '백만', '천만', '억', '십억', '백억', '천억', '조']) {
        files['unit.csv'] = `월,매출_${scale}원,제품\n2026-01,1,2\n2026-02,3,4`;
        const args = { type: 'bar', y_title: 'Revenue (KRW 5)', source: { path: 'unit.csv', labels: '월' }, series: [{ column: `매출_${scale}원` }] };
        for (let i = 0; i < 2; i++) await call('build_chart', args);
    }
    files['unit.csv'] = '월,수출_억달러,제품\n2026-01,1,2\n2026-02,3,4';
    for (const column of ['수출_억달러', '제품']) {
        await call('build_chart', { type: 'bar', source: { path: 'unit.csv', labels: '월' }, series: [{ column, name: 'Exports' }] });
        await call('build_chart', { type: 'bar', unit: 'US$ billion', source: { path: 'unit.csv', labels: '월' }, series: [{ column }] });
    }
    // A title whose period the filter left out, with a corrected filter and without one.
    for (const title of ['수출(2026.1~2026.2)', '수출(2026.2~2026.3)']) {
        files['period.csv'] = '월,수출\n2026-01,1\n2026-02,3\n2026-03,5';
        await call('build_chart', { type: 'bar', title, source: { path: 'period.csv', labels: '월', filter: [{ column: '월', op: 'eq', value: title.includes('2026.1') ? '2026-01' : '2026-03' }] }, series: [{ column: '수출' }] });
    }
    // A chart that begins before its title does.
    await call('build_chart', { type: 'bar', title: '2026년 3월 이후 수출', source: { path: 'period.csv', labels: '월' }, series: [{ column: '수출' }] });
    // The same title beside a condition of the call, an average over several periods, and comparisons with and without a trend.
    files['title-period.csv'] = '월,품목,수출\n' + ['2026-01', '2026-02', '2026-03', '2026-04'].flatMap(month => ['가', '나'].map((item, i) => `${month},${item},${40 + i}`)).join('\n');
    const averaged = { path: 'title-period.csv', analysis: { type: 'aggregate', columns: ['품목', '수출'], function: 'mean' } };
    await call('build_chart', { type: 'bar', title: '2026년 3월 이후 수출', source: { path: 'period.csv', labels: '월', filter: [{ column: '월', op: 'gte', value: '2026-01' }] }, series: [{ column: '수출' }] });
    await call('build_chart', { type: 'bar', source: averaged, series: [{ column: 'value' }], target: { value: 50 } });
    await call('suggest_chart', { path: 'title-period.csv', goal: 'compare', request: '품목별 수출 추이 비교' });
    await call('suggest_chart', { path: 'title-period.csv', goal: 'compare', request: '품목별 수출 비교' });
    // A right-hand axis title without a series on that axis.
    await call('build_chart', { type: 'line', y2_title: 'B', source: { path: 'period.csv', labels: '월' }, series: [{ column: '수출', name: 'A' }, { column: '수출', name: 'B' }] });
    // Months listed in labels that a condition can select.
    await call('build_chart', { type: 'bar', labels: ['2026-02', '2026-03'], source: { path: 'period.csv', labels: '월' }, series: [{ column: '수출' }] });
    // Chart blocks as images: every refusal of the source, and a drawing that fails.
    const { createBlockImageApi } = await import('../src/block-image.js');
    const { parseStaticChart } = await import('../src/static-chart.js');
    const { parse } = require('yaml');
    const imageApi = ({ plotly = {}, timers = { setTimeout, clearTimeout }, parseChartYaml = parse } = {}) => createBlockImageApi({
        parseChartYaml, parseStaticChart, getLocale: () => 'ko',
        document: { body: { appendChild() {} }, createElement: () => ({ style: {}, remove() {} }), defaultView: { ...timers, atob } },
        loadPlotly: () => ({ newPlot() {}, purge() {}, ...plotly })
    });
    const chartJson = (data, extra = {}) => JSON.stringify({ data, ...extra });
    const nested = Array.from({ length: 25 }).reduce(value => [value], 1);
    const aliases = Array.from({ length: 6 }).reduce(value => Array(10).fill(value), 1);
    for (const [language, source] of [
        ['plotly', chartJson([{ y: [1] }], { frames: [] })], ['plotly', 'data: ['], ['plotly', '[]'], ['plotly', chartJson([])], ['plotly', chartJson([1])],
        ['plotly', chartJson([{ type: 'scattergl', y: [1] }])], ['plotly', chartJson([{ y: nested }])],
        ['plotly', chartJson([{ y: [1] }], { layout: { annotations: Array(201).fill({ text: 'a' }) } })],
        ['plotly', chartJson([{ y: Array(10001).fill(1) }])], ['mermaid', ''], ['plotly', 'x'.repeat(200001)], ['chart-hands-static', '{}'],
        ['chart-hands-static', '{"type":"bar" "title":"A"}'], ['chart-hands-static', '{"type":"bar","labels":["A","B"],"series":[{"values":[1]}]}']
    ]) {
        const checked = imageApi().check(language, source);
        assert.equal(checked.ok, false, source.slice(0, 60));
        collect(checked);
    }
    collect(imageApi({ parseChartYaml: () => ({ data: [{ y: [() => 1] }] }) }).check('plotly', ''));
    collect(imageApi({ parseChartYaml: () => ({ data: [{ y: [1] }], config: { aliases } }) }).check('plotly', ''));
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const huge = `data:image/png;base64,${Buffer.concat([signature, Buffer.alloc(8 * 1024 * 1024)]).toString('base64')}`;
    for (const options of [
        { plotly: { toImage: () => 'data:,' } }, { plotly: { toImage: () => huge } },
        { plotly: { newPlot: () => new Promise(() => {}) }, timers: { setTimeout: callback => { setImmediate(callback); return 0; }, clearTimeout() {} } }
    ]) await assert.rejects(imageApi(options).render('plotly', chartJson([{ y: [1] }])), error => { strings.push(error.message); return true; });
    // Columns of a second file: the result line, unmatched keys and every refusal.
    const months = (year, count) => Array.from({ length: count }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
    files['left.csv'] = ['월,값', ...[...months(2025, 9), '2024-12', ''].map((month, i) => `${month},${i}`)].join('\n');
    files['right.csv'] = ['월,가격', ...[...months(2025, 9).slice(8), ...months(2023, 9)].map((month, i) => `${month},${i}`)].join('\n');
    // A line across several series: named items, series left over and series without a name of their own.
    const lots = Array.from({ length: 7 }, (_, i) => ({ name: `품목${i}`, values: [60, 40 + i] }));
    for (const series of [lots, [lots[0], ...lots.slice(1).map(entry => ({ ...entry, values: [60, 61] }))], [{ name: '가', values: [60, 60] }], [{ name: '가', values: [40, 41] }]])
        await call('build_chart', { type: 'line', labels: ['2026-01', '2026-02'], series, target: { value: 50 } });
    const twelve = values => call('build_chart', { type: 'bar', labels: values.map((_, i) => `지점${i}`), series: [{ values }], target: { value: 50 } });
    await twelve([60, 61, 62, 63, 64, 65, 41, 42, 43, 44, 45, 46]);
    await twelve([60, 41, 42, 43, 44, 45, 46]);
    // Requests read from the data, and conditions that match nothing.
    files['read.csv'] = `월,품목,값\n${['2026-01', '2026-02', '2026-03'].flatMap(month => ['가', '나', '다'].map((item, i) => `${month},${item}품,${i + 1}`)).join('\n')}`;
    files['read-two.csv'] = `월,품목,값,단가\n${['2026-01', '2026-02'].flatMap(month => ['가', '나'].map((item, i) => `${month},${item}품,${i + 1},7`)).join('\n')}`;
    files['read-long.csv'] = `월,값\n${Array.from({ length: 201 }, (_, i) => `항목${i},${i}`).join('\n')}`;
    const listed = value => [{ column: '품목', op: 'contains', value }], byMonth = { path: 'read.csv', labels: '월' };
    await call('build_chart', { type: 'line', source: { ...byMonth, filter: listed('가품|나품') } });
    await call('build_chart', { type: 'line', title: '가품의 단가', source: { path: 'read-two.csv', labels: '월', filter: listed('가품') } });
    await call('build_chart', { type: 'line', source: { path: 'read-long.csv', labels: '월' }, series: [{ column: '값' }] });
    await call('build_chart', { type: 'line', source: { path: 'read.csv', sort: { column: '월' }, analysis: { type: 'pivot', columns: ['월', '품목', '값'] } }, series: [{ column: 'value' }] });
    await call('build_chart', { type: 'line', source: { path: 'read.csv', limit: 2, analysis: { type: 'pivot', columns: ['월', '품목', '값'] } }, series: [{ column: 'value' }] });
    await call('build_chart', { type: 'line', source: { path: 'read.csv', analysis: { type: 'pivot', columns: ['월', '품목', '값'] } }, series: ['가품', '나품'].map(name => ({ column: 'value', name })) });
    for (const filter of [listed('가품|없음'), [...listed('가품'), { column: '값', op: 'gt', value: '2' }]]) await call('build_chart', { type: 'line', source: { ...byMonth, filter }, series: [{ column: '값' }] });
    for (const source of [byMonth, { path: 'read.csv' }]) await call('build_chart', { type: 'line', source: { ...source, filter: [{ column: '품목', op: 'eq', value: '가품' }] }, series: [{ column: '값', name: '처음' }, { column: '값', name: '다음' }] });
    files['branches.csv'] = `지점,값\n${Array.from({ length: 12 }, (_, i) => `지점${i},${i}`).join('\n')}`;
    await call('build_chart', { type: 'bar', source: { path: 'branches.csv', labels: '지점', filter: [{ column: '지점', op: 'eq', value: '없음' }] }, series: [{ column: '값' }] });
    files['repeated.csv'] = ['월,품목,가격', ...months(2025, 9).flatMap(month => [`${month},가,1`, `${month},나,2`])].join('\n');
    files['names.csv'] = '이름,가격\n가,1\n나,2';
    files['blank.csv'] = '월,값\n2025-01,1\n2025-09,2\n,3';
    const joined = (join, path = 'left.csv') => call('eda_analyze', { path, join, analysis: { type: 'summary', columns: ['값'] } });
    await joined({ path: 'right.csv', on: '월' }, 'blank.csv');
    const condition = { column: '가격', op: 'gte', value: '0' };
    for (const join of [
        { path: 'right.csv', on: '월' }, { path: 'repeated.csv', on: '월' }, { path: 'names.csv', on: '월', right_on: '이름' },
        { path: 'right.csv', on: '월', columns: ['월'] }, { path: 'right.csv', on: '월', columns: [] }, { path: 'right.csv' },
        { path: ' ', on: '월' }, { path: 'right.csv', on: '월', table: 0 }, 'right.csv',
        ...[Array(5).fill(condition), ['가격'], [{ ...condition, extra: 1 }], [{ ...condition, column: 1 }], [{ ...condition, op: 'like' }], [{ ...condition, value: 1 }]]
            .map(filter => ({ path: 'right.csv', on: '월', filter }))
    ]) await joined(join);
    await call('build_chart', { type: 'line', style: 'report', source: { path: 'left.csv', labels: '월', join: { path: 'right.csv', on: '월' } }, series: [{ column: '가격' }] });
    await call('build_chart', { type: 'line', join: { path: 'right.csv', on: '월' }, source: { path: 'left.csv', labels: '월' }, series: [{ column: '값' }] });
    const { joinDatasets } = await import('../src/join.js');
    try {
        joinDatasets({ headers: ['월'], rows: [['1']] }, { headers: ['월', '값', '값'], rows: [['1', '2', '3']] }, { path: 'b.csv', on: '월' }, 'ko', { leftPath: 'a.csv', rightPath: 'b.csv' });
        assert.fail('Expected an ambiguous column error');
    }
    catch (error) { strings.push(error.message); }
    files['axis-matrix.csv'] = 'date,item,value\n2026-01-05,A,1\n2026-01-05,B,2\n2026-01-12,A,3\n2026-01-12,B,4';
    files['axis-wide.csv'] = 'name,a,b,c\nA,1,2,3\nB,4,5,6';
    files['axis-scatter.csv'] = 'name,x,y,size\nA,1,2,-1\nB,2,3,2\nC,3,4,3';
    files['axis-leading.csv'] = 'name,value\n001,1\n002,\n003,3';
    for (const args of [
        { path: 'axis-matrix.csv', goal: 'matrix', values: ['value'] },
        { path: 'axis-wide.csv', goal: 'matrix' },
        { path: 'axis-scatter.csv', goal: 'relationship', values: ['x', 'y', 'size'] },
        { path: 'axis-leading.csv', goal: 'comparison' },
        { path: 'percent.csv', goal: 'comparison', values: ['value'] },
        { path: 'axis-wide.csv', goal: 'summary', values: ['a'] }
    ]) await call('suggest_chart', args);
    files['static.md'] = [
        '```chart-hands-static',
        JSON.stringify({ type: 'bar', title: '매출', labels: ['A'], series: [{ values: [1] }], caption: '통계청' }),
        '```',
        '```chart-hands-static',
        '{}',
        '```'
    ].join('\n');
    await call('read_charts', { path: 'static.md' });
    await call('build_chart', { from_chart: { path: 'static.md', chart: 1 }, title: '수정' });
    files['source-line.csv'] = '국가,품목,품목코드,의존도\n중국,메모리,8542,80\n미국,장비,8486,60\n일본,소재,8501,70';
    for (const filter of [
        [{ column: '국가', op: 'ne', value: '기타' }, { column: '의존도', op: 'gt', value: '50' }, { column: '의존도', op: 'gte', value: '60' }],
        [{ column: '의존도', op: 'lt', value: '90' }, { column: '의존도', op: 'lte', value: '80' }],
        [{ column: '품목코드', op: 'prefix', value: '85' }, { column: '품목', op: 'contains', value: '메모리' }]
    ]) {
        await call('build_chart', { type: 'bar', style: 'report', source: { path: 'source-line.csv', labels: '국가', filter }, series: [{ column: '의존도' }] });
    }
    for (const fn of ['min', 'max', 'median']) {
        await call('build_chart', { type: 'bar', style: 'report', source: { path: 'source-line.csv', analysis: { type: 'aggregate', columns: ['국가', '의존도'], function: fn } }, series: [{ column: 'value' }] });
    }
    await call('build_chart', { type: 'bar', style: 'report', source: { path: 'grouped-wide.csv', analysis: { type: 'summary', columns: wideNames.slice(0, 4), function: 'mean' } }, series: [{ column: 'value' }] });
    const dir = path.join(__dirname, '..', 'src');
    const missing = [];
    for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.js'))) {
        // The data panel has its own bilingual golden.
        if (file === 'data-panel-model.js' || file === 'data-view.js') continue;
        const source = ts.createSourceFile(file, fs.readFileSync(path.join(dir, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
        function visit(node) {
            if ((ts.isStringLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isNoSubstitutionTemplateLiteral(node)) && hangul.test(node.text)) {
                if (!strings.some(value => value.includes(node.text))) {
                    missing.push(`${file}:${source.getLineAndCharacterOfPosition(node.pos).line + 1}: ${node.text}`);
                }
            }
            ts.forEachChild(node, visit);
        }
        visit(source);
    }
    assert.deepEqual(missing, [], 'unexercised Korean literals');
});

test('locale remains pinned across language changes and providers keep independent languages', async () => {
    const h = loadHarness(buildPlugin(), 'en');
    assert.equal(h.exports.getLocale(), 'en');
    h.setLanguage('ko');
    assert.equal(h.exports.getLocale(), 'en');
    const plugin = { manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: {} };
    const ko = h.exports.createAgentProvider(plugin, 'ko');
    const en = h.exports.createAgentProvider(plugin, 'en');
    const before = bytes(await ko.describe());
    await en.describe();
    assert.deepEqual(bytes(await ko.describe()), before);
    const same = await h.exports.createAgentProvider(plugin).describe();
    assert.equal(same.tools[1].description, (await en.describe()).tools[1].description);
});

test('language resolution handles unavailable APIs and valid regional language tags', () => {
    const h = loadHarness(buildPlugin(), 'en');
    h.setNavigator({ language: 'ko-KR' });
    for (const app of ['en', 'en-US', 'fr', 'ja', 'zh-TW']) {
        h.setLanguage(app); assert.equal(h.exports.resolveLocale(), 'en', app);
    }
    for (const app of ['ko', 'KO-kr', ' ko-KR ']) {
        h.setLanguage(app); assert.equal(h.exports.resolveLocale(), 'ko', app);
    }
    for (const app of ['', null, 42, 'invalid!', new Error('API unavailable')]) {
        h.setLanguage(app); assert.equal(h.exports.resolveLocale(), 'ko');
    }
    h.setNavigator({ language: 'de-DE' }); assert.equal(h.exports.resolveLocale(), 'en');
    h.setNavigator({ language: 'invalid!' }); assert.equal(h.exports.resolveLocale(), 'en');
    h.setNavigator(undefined); assert.equal(h.exports.resolveLocale(), 'en');
});

test('English output preserves Korean user file names, column names and document text', async () => {
    const h = loadHarness(buildPlugin(), 'en');
    const p = h.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault: {
        getAbstractFileByPath: name => ({ path: name, extension: name.endsWith('.csv') ? 'csv' : 'md' }),
        cachedRead: async file => file.path.endsWith('.csv') ? '사용자 열\n1\n2' : '```plotly\n{"data":[{"y":[1]}],"layout":{"title":{"text":"사용자 제목"}}}\n```'
    } } }, 'en');
    const note = await p.callTool('read_charts', { path: '자료.md' });
    assert.ok(!note.isError);
    assert.match(note.content[0].text, /자료.md/);
    assert.match(note.content[0].text, /사용자 제목/);
    const csv = await p.callTool('eda_profile', { path: '자료.csv' });
    assert.ok(!csv.isError);
    assert.match(csv.structuredContent.columns[0].name, /사용자 열/);
});
