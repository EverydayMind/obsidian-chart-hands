'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const wide = ['갑', '을', '병', '정', '무', '기', '경', '신', '임', '계열'];
const months = ['2026-08', '2026-09', '2026-10', '2026-11'];
const files = {
    'area.csv': '월,북부,남부,동부\n2026-01,53.3,15.3,25.4\n2026-02,41.2,10.1,20.6',
    // All chips = memory + logic + other in every row, one last digit off in March; the stacked part lies inside memory.
    'kinds.csv': '월,수출_억달러,메모리,적층(메모리 중),로직,기타,증감_%\n2026-01,160.1,101.5,30.1,46.4,12.2,1.5\n2026-02,172.4,108.8,33.2,50.6,13.0,7.7\n2026-03,168.3,105.2,31.9,50.1,13.1,-2.4\n2026-04,171.0,107.9,32.5,50.2,12.9,1.6',
    'wide.csv': `월,${wide.join(',')}\n${months.map((month, i) => [month, ...wide.map((_, j) => 7 * i + 13 * j + 11)].join(',')).join('\n')}`,
    'project.csv': '사업,구분,집행\n가,진행,5\n나,진행,7',
    'item.csv': '품목,무게(kg),거리(km)\n가,10,30\n나,12,41',
    'change.csv': '품목,매출,비용,손익\n가,10,4,-2\n나,7,5,2',
    // One amount is missing in April.
    'gap.csv': '월,북부,남부,전체,기타\n2026-01,10001,20005,30006,7000\n2026-02,13002,21008,34010,8000\n2026-03,19004,22010,41014,9000\n2026-04,,26026,50000,6200',
    'huge.csv': `월,${Array.from({ length: 22 }, (_, i) => `항목${i + 1}`).join(',')}\n2026-01,${Array.from({ length: 22 }, (_, i) => i + 3).join(',')}\n2026-02,${Array.from({ length: 22 }, (_, i) => 2 * i + 5).join(',')}`
};
const harness = (locale = 'ko') => {
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const { exports } = loadHarness(code, locale);
    const tools = exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale);
    return { call: async (args, name = 'build_chart') => {
        const result = JSON.parse(JSON.stringify(await tools.callTool(name, args, { caller: { conversationId: 'one' } })));
        return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent };
    } };
};
const of = (...columns) => columns.map(column => ({ column }));
const at = value => [{ column: '월', op: 'eq', value }];
const drawn = result => { assert.equal(result.error, false, result.text); const { labels, series } = JSON.parse(result.data.staticBlock.split('\n')[1]); return [labels, ...series.map(entry => entry.values)]; };

test('a pie over several columns of one row has a slice for each column', async () => {
    const { call } = harness();
    const args = { type: 'pie', title: '1월 지역별 비중', source: { path: 'area.csv', labels: '월', filter: at('2026-01') }, series: of('북부', '남부', '동부') };
    const read = await call(args);
    assert.deepEqual(drawn(read), [['북부', '남부', '동부'], [53.3, 15.3, 25.4]]);
    assert.match(read.text, /범주가 하나\(2026-01\)뿐이라 계열을 조각으로 그렸습니다: 북부, 남부, 동부/);
    assert.match(read.text, /최댓값: 북부 53\.3 · 표시 3항목 중 유효 3항목/);
    // One row of the file was used, whatever the number of slices, and the rebuild line keeps the call as it was given.
    assert.match(read.data.reportSnippet, /rows 1 of 2 · filter 월 eq 2026-01/);
    assert.match(read.data.reportSnippet, /"labels":"월","filter":\[[^\]]*\]\},"series":\[\{"column":"북부"\},\{"column":"남부"\},\{"column":"동부"\}\]/);
    assert.match((await harness('en').call(args)).text, /there is one category \(2026-01\), so the series are drawn as the slices: 북부, 남부, 동부/);
    assert.deepEqual(drawn(await call({ type: 'donut', labels: ['2026-01'], series: [{ name: '북부', values: [5] }, { name: '남부', values: [7] }] })), [['북부', '남부'], [5, 7]]);
    // A block that was stored with a series for each column draws its slices as well.
    const { buildChartDefinition } = await import('../src/chart-builder.js');
    const { data } = buildChartDefinition({ type: 'pie', labels: ['2026-01'], series: [{ name: '북부', values: [5] }, { name: '남부', values: [7] }] }, { mode: 'legacy', locale: 'ko' });
    assert.deepEqual([data[0].labels, data[0].values], [['북부', '남부'], [5, 7]]);
    // Several rows and several series are no such pie: the first series is drawn and the others are named.
    const several = { type: 'pie', source: { path: 'area.csv', labels: '월' }, series: of('북부', '남부') };
    assert.match((await call(several)).text, /pie에는 계열 하나만 들어갑니다\. 첫 계열\(북부\)만 그렸고 남부은\(는\) 그리지 않았습니다/);
    assert.match((await harness('en').call(several)).text, /A pie chart shows one series: only the first \(북부\) is drawn, not 남부\./);
});

test('a call without series is shown the columns that are slices, not the first one alone', async () => {
    const { call } = harness();
    const area = await call({ type: 'pie', source: { path: 'area.csv', filter: at('2026-01') } });
    assert.match(area.text, /series:\[\{"column":"북부"\},\{"column":"남부"\},\{"column":"동부"\}\]\. 남은 행이 하나라 열을 조각으로 넣었습니다\. 합계 열이 섞여 있으면 빼세요\./);
    const kinds = { type: 'pie', source: { path: 'kinds.csv', filter: at('2026-02') } };
    assert.match((await call(kinds)).text, /series:\[\{"column":"메모리"\},\{"column":"로직"\},\{"column":"기타"\}\]\. 남은 행이 하나라 열을 조각으로 넣었습니다\. 모든 행에서 수출_억달러 = 메모리 \+ 로직 \+ 기타라서 조각이 될 열만 넣었습니다\./);
    assert.match((await harness('en').call(kinds)).text, /One row is left, so its columns are the slices\. Only the columns that are slices are listed: 수출_억달러 = 메모리 \+ 로직 \+ 기타 in every row\./);
    assert.match((await harness('en').call({ type: 'pie', source: { path: 'area.csv', filter: at('2026-01') } })).text, /Leave a total out if one is among them\./);
    // More columns than a chart takes as series: an example with some of them would be a pie of a part.
    assert.match((await call({ type: 'pie', source: { path: 'huge.csv', filter: at('2026-01') } })).text, /series:\[\{"column":"항목1"\}\]$/);
    // With several rows left the slices are rows, and one column is drawn.
    assert.match((await call({ type: 'pie', source: { path: 'area.csv' } })).text, /series:\[\{"column":"북부"\}\]$/);
});

test('a pie with one slice is not made, and the caller is told how to divide it', async () => {
    const { call } = harness();
    const one = { type: 'donut', source: { path: 'area.csv', labels: '월', filter: at('2026-01') }, series: of('북부') };
    const read = await call(one);
    assert.equal(read.error, true);
    assert.match(read.text, /조각이 하나\(2026-01\)뿐이라 donut에 100%만 보이게 되어 차트를 만들지 않았습니다\. 열을 조각으로 그리려면 나머지 인자는 그대로 두고 이렇게 바꿔 다시 부르세요: series:\[\{"column":"북부"\},\{"column":"남부"\},\{"column":"동부"\}\]/);
    assert.match(read.text, /행을 조각으로 그리려면 filter나 limit을 풀어 여러 행을 남기세요\. 나눌 것이 없으면 차트 대신 값을 문장으로 적으세요\./);
    const english = await harness('en').call(one);
    assert.match(english.text, /the donut would have one slice \(2026-01\) and show nothing but 100%\. To draw columns as the slices, keep the other arguments and call again with series:\[/);
    assert.match(english.text, /widen the filter or the limit so that several rows are left\. If there is nothing to divide, write the value in a sentence instead\./);
    const typed = { type: 'pie', labels: ['진행'], series: [{ values: [5] }] };
    assert.match((await call(typed)).text, /labels와 values를 조각마다 하나씩, 둘 이상 주세요/);
    assert.match((await harness('en').call(typed)).text, /Give two or more labels and values, one of each per slice/);
    // A table with one number column has no columns to divide.
    const lone = await call({ type: 'pie', source: { path: 'project.csv', labels: '사업', filter: [{ column: '사업', op: 'eq', value: '가' }] }, series: of('집행') });
    assert.equal(lone.error, true);
    assert.doesNotMatch(lone.text, /열을 조각으로/);
    // Every project has the same state: one group is what there is.
    assert.equal((await call({ type: 'pie', source: { path: 'project.csv', analysis: { type: 'aggregate', columns: ['구분', '집행'], function: 'sum' } }, series: of('value') })).error, false);
});

test('columns with different units or a negative amount are not offered or drawn as slices', async () => {
    const { call } = harness();
    const row = value => [{ column: '품목', op: 'eq', value }];
    const mixed = { type: 'pie', source: { path: 'item.csv', labels: '품목', filter: row('가') }, series: of('무게(kg)', '거리(km)') };
    const read = await call(mixed);
    assert.equal(read.error, true);
    assert.match(read.text, /숫자 열은 단위가 서로 달라 한 원의 조각이 될 수 없습니다: 무게\(kg\), 거리\(km\)\. 행을 조각으로 그리려면/);
    assert.match((await harness('en').call(mixed)).text, /The numeric columns have different units and cannot be the slices of one pie: 무게\(kg\), 거리\(km\)\. To draw rows/);
    // The loss would be a slice below zero.
    const change = await call({ type: 'donut', source: { path: 'change.csv', labels: '품목', limit: 1 }, series: of('매출') });
    assert.match(change.text, /다시 부르세요: series:\[\{"column":"매출"\},\{"column":"비용"\}\]\./);
});

test('slices that hold a whole and its parts are asked about once', async () => {
    const { call } = harness();
    const args = { type: 'pie', source: { path: 'kinds.csv', labels: '월', filter: at('2026-02') }, series: of('수출_억달러', '메모리', '로직', '기타') };
    const asked = await call(args);
    assert.equal(asked.error, true);
    assert.match(asked.text, /같은 값이 조각에 두 번 들어가게 되어 아직 차트를 만들지 않았습니다\. 모든 행에서 수출_억달러 = 메모리 \+ 로직 \+ 기타입니다\..*series:\[\{"column":"메모리"\},\{"column":"로직"\},\{"column":"기타"\}\]/);
    assert.equal(drawn(await call(args))[0].length, 4);
    // All the parts and one more: it may lie inside a part or stand on its own, which only the caller can tell. A summary that names the columns is asked the same.
    const inside = { type: 'donut', source: { path: 'kinds.csv', analysis: { type: 'summary', columns: ['메모리', '적층(메모리 중)', '로직', '기타'], function: 'sum' } }, series: of('value') };
    assert.match((await harness('en').call(inside)).text, /^The chart is not built yet\. 수출_억달러 = 메모리 \+ 로직 \+ 기타 in every row, and 적층\(메모리 중\) is not in that sum\. If it is contained in one of those columns, the slices count it twice: keep the other arguments and call again with source\.analysis\.columns:\["메모리","로직","기타"\]\. If it is an amount of its own, send the same call again/);
    assert.match((await harness().call(inside)).text, /^아직 차트를 만들지 않았습니다\. 모든 행에서 수출_억달러 = 메모리 \+ 로직 \+ 기타이고, 적층\(메모리 중\)은\(는\) 그 합에 들지 않습니다\. 그 열들 가운데 하나에 포함된 값이면 조각에 두 번 들어가니, .*다시 부르세요: source\.analysis\.columns:\["메모리","로직","기타"\]\. 따로 있는 값이면 같은 호출을 그대로 다시 보내세요\. 그러면 차트를 만듭니다\.$/);
    // Rows without all of the amounts say nothing about the sum.
    const gap = { type: 'pie', source: { path: 'gap.csv', labels: '월', filter: at('2026-01') }, series: of('북부', '남부', '기타') };
    assert.match((await call(gap)).text, /값이 모두 있는 행에서 전체 = 북부 \+ 남부이고, 기타은\(는\) 그 합에 들지 않습니다/);
    assert.match((await harness('en').call(gap)).text, /전체 = 북부 \+ 남부 in every row that has them all, and 기타 is not in that sum/);
    assert.deepEqual(drawn(await call(gap)), [['북부', '남부', '기타'], [10001, 20005, 7000]]);
    // Some of the parts, or all of them, are what a caller may want.
    for (const columns of [['메모리', '로직'], ['메모리', '로직', '기타']]) assert.equal((await call({ ...args, series: of(...columns) })).error, false);
    // Bars set a whole beside its parts.
    assert.equal((await call({ ...args, type: 'bar' })).error, false);
});

test('a suggested share leaves out the whole, what lies inside a part and percentages, and takes every column of a wide table', async () => {
    const { call } = harness(), english = harness('en');
    const columns = result => { assert.equal(result.error, false, result.text); return result.data.candidates[0].build.source.analysis.columns; };
    const kinds = await call({ path: 'kinds.csv', goal: 'share' }, 'suggest_chart');
    assert.deepEqual(columns(kinds), ['메모리', '로직', '기타']);
    assert.match(kinds.data.candidates[0].cautions.join(' '), /모든 행에서 수출_억달러 = 메모리 \+ 로직 \+ 기타라서 같은 값을 두 번 세지 않도록 수출_억달러, 적층\(메모리 중\) 열은 뺐습니다/);
    assert.match((await english.call({ path: 'kinds.csv', goal: 'share' }, 'suggest_chart')).data.candidates[0].cautions.join(' '), /수출_억달러 = 메모리 \+ 로직 \+ 기타 in every row, so 수출_억달러, 적층\(메모리 중\) is left out and nothing is counted twice/);
    assert.deepEqual(columns(await call({ path: 'wide.csv', goal: 'share' }, 'suggest_chart')), wide);
    const huge = await call({ path: 'huge.csv', goal: 'share' }, 'suggest_chart');
    assert.equal(columns(huge).length, 20);
    assert.match(huge.data.candidates[0].cautions.join(' '), /숫자 열 22개 가운데 앞의 20개만 넣었습니다/);
    assert.match((await english.call({ path: 'huge.csv', goal: 'share' }, 'suggest_chart')).data.candidates[0].cautions.join(' '), /Only the first 20 of 22 numeric columns are included/);
});

test('the numbers tell a whole from its parts, and a few small numbers do not', async () => {
    const { partsOfWhole } = await import('../src/parts-of-whole.js');
    const table = (headers, rows) => ({ headers, rows: rows.map(row => row.map(String)) });
    const found = (headers, rows) => { const whole = partsOfWhole(table(headers, rows), headers); return whole && [whole.whole, ...whole.parts]; };
    // The largest whole and its fewest parts: a share of the regional money is itself two amounts.
    assert.deepEqual(found(['총액', '국비', '지방비', '시도비', '시군비', '민간'], [[29355, 12000, 10355, 8000, 2355, 7000], [18370, 9000, 5370, 3000, 2370, 4000], [6907, 3000, 2907, 1500, 1407, 1000]]), ['총액', '국비', '지방비', '민간']);
    assert.deepEqual(found(['전체', '가', '나'], [['1,000.5', '400.2', '600.3'], ['2,000.1', '', '1,500.0'], ['3,000.7', '1,000.4', '2,000.3'], ['4,000.9', '1,500.5', '2,500.4']]), ['전체', '가', '나']);
    assert.equal(found(['전체', '가', '나'], [[5, 2, 3], [6, 1, 5], [4, 2, 2]]), null);
    assert.equal(found(['전체', '가', '나'], [[1000, 400, 600], [2000, 500, 1500], [3000, 1000, 1990]]), null);
    assert.equal(found(['전체', '가', '나'], [[0, 0, 0], [0, 0, 0], [0, 0, 0]]), null);
    assert.equal(found(['전체', '가', '나'], [[1000, 400, 600], [2000, 500, 1500]]), null);
    assert.equal(found(['가', '나'], [[1000, 1000], [2000, 2000], [3000, 3000]]), null);
});
