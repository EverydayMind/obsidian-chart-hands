'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const load = Module._load;
Module._load = function (name, ...args) {
    if (name === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' }, parseYaml: text => JSON.parse(text.replace(/^\s*#.*$/gm, '')), stringifyYaml: value => JSON.stringify(value, null, 2) + '\n' };
    return load.call(this, name, ...args);
};
const bundle = new Module(path.join(__dirname, 'eda-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const { createAgentProvider } = bundle.exports;
function provider(csv, locale) {
    return createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        ensureLibraries() { throw new Error('EDA must not load Plotly'); },
        app: { vault: { getAbstractFileByPath: p => p === 'data.csv' ? { path: p, extension: 'csv' } : null, cachedRead: async () => csv } } }, locale);
}
test('summarizes multiple columns independently and preserves the single-column shape', async () => {
    const columns = ['중국', '홍콩', '대만', '베트남', '미국', '일본', '기타'];
    const p = provider(`${columns.join(',')},기간\n1,2,3,4,5,6,7,2025\n3,bad,,4,5,6,7,2025\n9,9,9,9,9,9,9,2024`);
    const call = async analysis => (await p.callTool('eda_analyze', { path: 'data.csv', analysis })).structuredContent;
    const filter = [{ column: '기간', op: 'eq', value: '2025' }];
    const result = await call({ type: 'summary', columns, filter });
    assert.equal(result.totalRows, 3); assert.equal(result.filteredRows, 2); assert.deepEqual(result.filter, filter);
    assert.equal(result.sumTotal, 53);
    assert.equal(result.shareOf, 'sum of the listed columns');
    assert.deepEqual(result.shares[0], { column: '중국', sum: 4, share: Number((4 / 53).toPrecision(15)) });
    assert.equal(result.perColumn[1].excludedRows, 1); assert.equal(result.perColumn[2].excludedRows, 1);
    assert.equal(result.perColumn[1].statistics.sum, 2);
    const single = await call({ type: 'summary', columns: ['중국'], filter });
    const chartArgsFor = (type, columns, extra = {}) => ({ type, style: 'report',
        source: { path: 'data.csv', analysis: { type: 'summary', columns, filter, function: 'mean', ...extra } }, series: [{ column: 'value' }] });
    assert.deepEqual(result.chartArgs, chartArgsFor('bar', columns));
    assert.deepEqual(single, { type: 'summary', columns: ['중국'], totalRows: 3, excludedRows: 0,
        matched: { 기간: { first: '2025', last: '2025', rows: 2 } }, shareOf: 'sum of the listed columns', unlistedNumericColumns: ['대만', '베트남', '미국', '일본', '기타', '기간'],
        statistics: { count: 2, min: 1, q1: 1.5, median: 2, q3: 2.5, max: 3, mean: 2, stddevSample: Number(Math.SQRT2.toPrecision(15)), sum: 4,
            minAt: { rowNumber: 1, label: { column: '기간', value: '2025' } }, maxAt: { rowNumber: 2, label: { column: '기간', value: '2025' } } },
        filter, filteredRows: 2, chartArgs: chartArgsFor('indicator', ['중국']) });
    const note = 'summary는 개수, 합계, 평균, 최솟값, 최댓값, 사분위수를 함께 반환하므로 function을 생략할 수 있습니다.';
    for (const fn of ['count', 'sum', 'mean', 'min', 'max', 'median']) {
        assert.deepEqual(await call({ type: 'summary', columns: ['중국'], filter, function: fn }), { ...single, note, chartArgs: chartArgsFor('indicator', ['중국'], { function: fn }) });
        const { ranking, ranks, top, rankedBy, ...rest } = await call({ type: 'summary', columns, filter, function: fn });
        const { ranking: originalRanking, ranks: originalRanks, top: originalTop, rankedBy: originalRankedBy, ...original } = result;
        assert.equal(rankedBy, fn); assert.equal(ranking.length, columns.length); assert.equal(ranks.length, columns.length); assert.ok(top.length);
        assert.deepEqual(rest, { ...original, note, chartArgs: chartArgsFor('bar', columns, { function: fn }) });
    }
    const zero = await call({ type: 'summary', columns: ['중국', '홍콩'], filter: [{ column: '기간', op: 'eq', value: 'none' }] });
    assert.equal(zero.sumTotal, 0); assert.deepEqual(zero.shares.map(item => item.share), [null, null]);
});
test('sorts rows before pagination with stable ties and blanks last', async () => {
    const p = provider('연월,네온_달러kg,문자\na,10,banana\nb,2,apple\nc,10,apple\nd,,\ne,3,cherry');
    const call = async analysis => p.callTool('eda_analyze', { path: 'data.csv', analysis });
    const top = (await call({ type: 'rows', columns: ['연월', '네온_달러kg'], sort_by: '네온_달러kg', sort: 'desc', limit: 1 })).structuredContent;
    assert.deepEqual(top.rows[0].values, ['a', '10']); assert.equal(top.sortedBy, '네온_달러kg'); assert.equal(top.sort, 'desc');
    assert.equal(top.order, 'descending (largest first)');
    const numeric = (await call({ type: 'rows', columns: ['연월'], sort_by: '네온_달러kg' })).structuredContent;
    assert.deepEqual(numeric.rows.map(row => row.rowNumber), [2, 5, 1, 3, 4]);
    assert.equal(numeric.order, 'ascending (smallest first)');
    const text = (await call({ type: 'rows', columns: ['연월'], sort_by: '문자', sort: 'desc' })).structuredContent;
    assert.deepEqual(text.rows.map(row => row.rowNumber), [5, 1, 2, 3, 4]);
    for (const sort of ['desc', 'asc']) {
        const error = await call({ type: 'rows', columns: ['연월', '네온_달러kg'], sort, limit: 1 });
        assert.ok(error.content[0].text.includes(`rows에서 sort를 쓰려면 sort_by에 열 이름을 함께 줄 것. 예: "sort_by":"네온_달러kg","sort":"${sort}" (sort는 그대로 두고 sort_by를 더한다)`));
    }
    assert.match((await call({ type: 'rows', columns: ['연월'], sort_by: '없음' })).content[0].text, /모르는 열/);
    for (const sort of ['label', 'original']) assert.match((await call({ type: 'rows', columns: ['연월'], sort_by: '문자', sort })).content[0].text, /asc 또는 desc/);
    assert.match((await call({ type: 'rows', columns: ['연월'], sort: 'invalid' })).content[0].text, /rows sort는 asc 또는 desc/);
});
test('profiles quoted CSV, missing values, numeric summaries and categories', async () => {
    const p = provider('age,score,name\r\n20,5,"a,b"\r\n30,,"a,b"\r\n40,15,"line\nbreak"\r\n');
    const result = await p.callTool('eda_profile', { path: 'data.csv' });
    assert.equal(result.isError, undefined);
    const d = result.structuredContent;
    assert.equal(d.rowCount, 3); assert.equal(d.columns[1].missingRate, 1 / 3);
    assert.equal(d.columns[0].statistics.median, 30);
    assert.deepEqual(d.columns[2].top[0], { value: 'a,b', count: 2 });
    assert.deepEqual(result._meta['dev.agentinterop/resource'], { path: 'data.csv' });
});
test('correlation uses complete numeric pairs and reports exclusions and undefined values', async () => {
    const p = provider('x,y\n1,2\n2,4\n3,missing\n,8\n');
    const result = await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'correlation', columns: ['x', 'y'], method: 'pearson' } });
    assert.deepEqual(result.structuredContent, { type: 'correlation', columns: ['x', 'y'], method: 'pearson', totalRows: 4, validPairs: 2, excludedRows: 2, correlation: 1 });
    const constant = await provider('x,y\n1,2\n1,3').callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'correlation', columns: ['x', 'y'] } });
    assert.equal(constant.structuredContent.correlation, null);
});
test('rejects malformed CSV, invalid paths and unknown columns and pages profiles', async () => {
    for (const csv of ['a,b\n1', 'a,a\n1,2', 'a\n"oops']) {
        const res = await provider(csv).callTool('eda_profile', { path: 'data.csv' });
        assert.equal(res.structuredContent.code, 'INVALID_ARGUMENT');
    }
    const p = provider('a,b,c,d,e,f,g,h,i,j,k\n1,2,3,4,5,6,7,8,9,10,11');
    const first = await p.callTool('eda_profile', { path: 'data.csv' });
    assert.equal(first.structuredContent.to, 11);
    assert.equal(first.structuredContent.complete, true);
    assert.equal(first.structuredContent.nextFrom, undefined);
    const last = await p.callTool('eda_profile', { path: 'data.csv', from: 11 });
    assert.equal(last.structuredContent.columns[0].name, 'k'); assert.equal(last.structuredContent.complete, true);
    assert.equal((await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['z'] } })).structuredContent.code, 'INVALID_ARGUMENT');
    assert.equal((await p.callTool('eda_profile', { path: '../data.csv' })).structuredContent.code, 'INVALID_ARGUMENT');
});

test('histogram includes endpoints and excludes invalid values', async () => {
    const p = provider('x\n0\n1\n2\n3\n4\nNA');
    const d = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'histogram', columns: ['x'], bins: 2 } })).structuredContent;
    assert.deepEqual(d.bins, [{ lower: 0, upper: 2, count: 2 }, { lower: 2, upper: 4, count: 3 }]);
    assert.equal(d.excludedRows, 1);
});
test('a profile states the first and last period of a period column', async () => {
    const periods = async csv => (await provider(csv).callTool('eda_profile', { path: 'data.csv' })).structuredContent.columns.map(column => column.period);
    assert.deepEqual(await periods('연월,값,구분\n2025-02,1,가\n2024-01,2,나\n2026-10,3,가'), [{ first: '2024-01', last: '2026-10' }, undefined, undefined]);
    assert.deepEqual(await periods('연도,값\n2035,1\n2026,2'), [{ first: '2026', last: '2035' }, undefined]);
    // Months without a year have no span, and one period needs none.
    assert.deepEqual(await periods('월,값\n1월,1\n12월,2'), [undefined, undefined]);
    assert.deepEqual(await periods('연월,값\n2026-01,1\n2026-01,2'), [undefined, undefined]);
});
test('an analysis with an unknown key is refused with the same analysis without that key', async () => {
    const analysis = { type: 'compare', columns: ['A', 'B'], sort_by: 'difference', period: { column: 'y', base: '2025', target: '2026' }, top: 1 };
    const res = await provider('y,A,B\n2025,100,10\n2026,110,40').callTool('eda_analyze', { path: 'data.csv', analysis });
    assert.equal(res.isError, true);
    const { sort_by, top, ...rest } = analysis;
    assert.match(res.content[0].text, /compare에 쓸 수 없는 분석 키: sort_by, top\. 쓸 수 있는 키: .*rank_by.*limit/);
    assert.ok(res.content[0].text.includes(`analysis: ${JSON.stringify(rest)}`), res.content[0].text);
});
test('a comparison of two periods says what each largest value is the largest of', async () => {
    const lines = async (csv, columns = ['A', 'B']) => (await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'compare', columns, period: { column: 'y', base: '2025', target: '2026' } } })).structuredContent.factLines;
    // A has the largest total and B the largest change.
    const both = await lines('y,A,B\n2025,100,10\n2026,110,40');
    assert.ok(both.some(line => line.startsWith('2026 최댓값: A 110')), both.join(' / '));
    assert.ok(both.some(line => line.startsWith('2026 최솟값: B 40')), both.join(' / '));
    assert.equal(both.at(-1), '가장 크게 늘어난 항목: 증감 B +30, 증감률 B +300%');
    const down = await lines('y,A,B\n2025,100,10\n2026,90,5');
    assert.ok(!down.some(line => line.includes('늘어난')), down.join(' / '));
});
test('aggregate groups rows, reports shares, exclusions and changes, and reads grouped thousands', async () => {
    const csv = 'region,quarter,amount\n서울,Q1,"1,200"\n부산,Q1,300\n서울,Q2,"1,500"\n부산,Q2,n/a\n,Q2,10\n대구,Q3,"12,34"\n';
    const total = await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['region', 'amount'] } });
    assert.equal(total.isError, undefined);
    assert.deepEqual(total.structuredContent, { type: 'aggregate', columns: ['region', 'amount'], function: 'sum', sort: 'desc', totalRows: 6, validRows: 3,
        excludedRows: 2, missingGroupRows: 1, groupCount: 2, truncated: false, total: 3000,
        groups: [{ group: '서울', rows: 2, value: 2700, share: 0.9 }, { group: '부산', rows: 1, value: 300, share: 0.1 }],
        chart: { labels: ['서울', '부산'], values: [2700, 300] }, display: { value: ['2,700', '300'], share: ['90%', '10%'] },
        factLines: ['유효한 값이 없어 제외한 행: 2행 · 표시 2항목 중 유효 2항목', '최댓값: 서울 2,700 · 표시 2항목 중 유효 2항목', '최솟값: 부산 300 · 표시 2항목 중 유효 2항목'],
        chartArgs: { type: 'bar', style: 'report', source: { path: 'data.csv', analysis: { type: 'aggregate', columns: ['region', 'amount'], function: 'sum' } }, series: [{ column: 'value' }] } });
    const trend = await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['quarter', 'amount'], function: 'sum', sort: 'label', limit: 1 } });
    assert.deepEqual(trend.structuredContent.groups, [{ group: 'Q1', rows: 2, value: 1500, share: Number((1500 / 3010).toPrecision(15)), change: null, changeRate: null }]);
    assert.equal(trend.structuredContent.truncated, true);
    assert.equal(trend.structuredContent.returnedGroups, 1);
    assert.equal(trend.structuredContent.limit, 1);
    assert.equal(trend.structuredContent.maxLimit, 100);
    assert.match(trend.structuredContent.note, /analysis\.limit to 2/);
    const changes = await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['quarter', 'amount'], function: 'mean', sort: 'original' } });
    assert.deepEqual(changes.structuredContent.groups.map(g => [g.group, g.value, g.change, g.changeRate]), [['Q1', 750, null, null], ['Q2', 755, 5, Number((5 / 750).toPrecision(15))]]);
    assert.equal(changes.structuredContent.total, undefined);
    const count = await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['quarter'] } });
    assert.deepEqual(count.structuredContent.chart, { labels: ['Q2', 'Q1', 'Q3'], values: [3, 2, 1] });
    for (const analysis of [{ type: 'aggregate', columns: ['region'], function: 'sum' }, { type: 'aggregate', columns: ['region', 'amount'], sort: 'random' },
        { type: 'aggregate', columns: ['region', 'amount'], limit: 0 }]) {
        const res = await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis });
        assert.equal(res.isError, true, JSON.stringify(analysis));
    }
});

test('aggregate overall uses all valid matching rows before limiting groups', async () => {
    const p = provider('group,value,year\na,1,2025\na,2,2025\na,3,2025\nb,10,2025\nc,100,2024\n,50,2025\nb,invalid,2025');
    const filter = [{ column: 'year', op: 'eq', value: '2025' }];
    for (const [fn, expected] of Object.entries({ mean: 4, min: 1, max: 10, median: 2.5 })) {
        const result = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['group', 'value'], function: fn, sort: 'original', limit: 1, filter } })).structuredContent;
        assert.equal(result.overall, expected, fn);
        assert.equal(result.truncated, true);
        assert.equal(result.groups.length, 1);
        assert.equal('total' in result, false);
    }
    for (const fn of ['sum', 'count']) {
        const result = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['group', 'value'], function: fn, filter } })).structuredContent;
        assert.equal('overall' in result, false);
        assert.ok('total' in result);
    }
    const empty = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['group', 'value'], function: 'median', filter: [{ column: 'year', op: 'eq', value: 'none' }] } })).structuredContent;
    assert.equal(empty.overall, null);
});

test('aggregate defaults to 60 groups and explains truncation at and above the maximum', async () => {
    const csv = 'period,value\n' + Array.from({ length: 101 }, (_, i) => `month${i + 1},${i + 1}`).join('\n');
    const p = provider(csv);
    for (const sort of ['original', 'label']) {
        const analysis = { type: 'aggregate', columns: ['period', 'value'], function: 'mean', sort };
        const result = (await p.callTool('eda_analyze', { path: 'data.csv', analysis })).structuredContent;
        assert.equal(result.groupCount, 101);
        assert.equal(result.returnedGroups, 60);
        assert.equal(result.limit, 60);
        assert.equal(result.maxLimit, 100);
        assert.match(result.note, /smaller CSV/);
        assert.equal(result.chart.labels.length, 60);
        const max = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { ...analysis, limit: 100 } })).structuredContent;
        assert.equal(max.returnedGroups, 100);
        assert.equal(max.truncated, true);
    }
    for (const count of [57, 60, 100]) {
        const subset = provider('period,value\n' + Array.from({ length: count }, (_, i) => `month${i + 1},${i}`).join('\n'));
        const analysis = { type: 'aggregate', columns: ['period', 'value'], sort: 'original', ...(count === 100 ? { limit: 100 } : {}) };
        const complete = (await subset.callTool('eda_analyze', { path: 'data.csv', analysis })).structuredContent;
        assert.equal(complete.truncated, false);
        assert.equal(complete.groups.length, count);
        assert.equal(complete.note, undefined);
    }
    const invalid = await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['period'], limit: 101 } });
    assert.equal(invalid.isError, true);
});

test('filters dates for summary and returns paginated original rows with bounded cells', async () => {
    const long = '가'.repeat(201);
    const csv = `연월,주차,경보단계,값,설명\n2025-01,2026-W45,경계,100,첫째\n2025-12,2026-W45,경계,200,${long}\n2026-01,2026-W45,주의,900,셋째\n`;
    const p = provider(csv);
    const call = async analysis => (await p.callTool('eda_analyze', { path: 'data.csv', analysis })).structuredContent;
    const filter = [{ column: '연월', op: 'gte', value: '2025-01' }, { column: '연월', op: 'lte', value: '2025-12' }];
    const summary = await call({ type: 'summary', columns: ['값'], filter });
    assert.equal(summary.statistics.mean, 150); assert.equal(summary.statistics.sum, 300);
    assert.equal(summary.totalRows, 3); assert.equal(summary.filteredRows, 2); assert.deepEqual(summary.filter, filter);
    const conditions = [{ column: '주차', op: 'eq', value: '2026-W45' }, { column: '경보단계', op: 'eq', value: '경계' }];
    const first = await call({ type: 'rows', columns: ['설명'], filter: conditions, limit: 1 });
    assert.equal(first.totalRows, 3); assert.equal(first.filteredRows, 2); assert.equal(first.matchedRows, 2); assert.equal(first.truncated, true); assert.equal(first.nextOffset, 1);
    assert.deepEqual(first.rows[0], { rowNumber: 1, values: ['첫째'] });
    const second = await call({ type: 'rows', columns: ['설명'], filter: conditions, limit: 1, offset: first.nextOffset });
    assert.deepEqual(second.rows[0], { rowNumber: 2, values: [long.slice(0, 200)], truncatedColumns: ['설명'] });
    assert.equal(second.truncated, false); assert.equal(second.nextOffset, null);
    const empty = await call({ type: 'summary', columns: ['값'], filter: [{ column: '주차', op: 'eq', value: 'none' }] });
    assert.equal(empty.filteredRows, 0); assert.deepEqual(empty.statistics, { count: 0 });
    for (const type of ['histogram', 'correlation', 'aggregate', 'rows']) {
        const result = await call({ type, columns: type === 'correlation' ? ['값', '값'] : ['값'], filter: [{ column: '주차', op: 'eq', value: 'none' }] });
        assert.equal(result.filteredRows, 0); assert.equal(result.totalRows, 3);
        if (type === 'rows') assert.equal(result.matchedRows, 0);
    }
    const all = await call({ type: 'rows', columns: ['값'] });
    assert.equal(all.totalRows, 3); assert.equal(all.matchedRows, 3); assert.equal(all.filteredRows, undefined);
});

test('rows show the filter column that tells them apart', async () => {
    const memo = '메'.repeat(41);
    const p = provider(`연월,품목,메모,수출액\n2026-06,HBM,${memo}1,30.1\n2026-07,HBM,${memo}2,31.5\n2026-08,HBM,${memo}3,32.0\n2026-08,DRAM,${memo}4,64.2\n`);
    const call = async analysis => (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'rows', ...analysis } })).structuredContent;
    const hbm = { column: '품목', op: 'eq', value: 'HBM' }, late = { column: '연월', op: 'gte', value: '2026-07' };
    const months = await call({ columns: ['수출액'], filter: [hbm, late] });
    assert.deepEqual(months.columns, ['연월', '수출액']); assert.deepEqual(months.filterColumns, ['연월']);
    assert.deepEqual(months.rows.map(row => row.values), [['2026-07', '31.5'], ['2026-08', '32.0']]);
    // Several eq on one column select any of the values, so the rows differ in it.
    const items = await call({ columns: ['수출액'], filter: [{ column: '연월', op: 'eq', value: '2026-08' }, hbm, { column: '품목', op: 'eq', value: 'DRAM' }] });
    assert.deepEqual(items.columns, ['품목', '수출액']);
    assert.deepEqual(items.rows.map(row => row.values), [['HBM', '32.0'], ['DRAM', '64.2']]);
    // The first of a page still says which row it is.
    const top = await call({ columns: ['수출액'], filter: [late], sort_by: '수출액', sort: 'desc', limit: 1 });
    assert.deepEqual(top.rows.map(row => row.values), [['2026-08', 'DRAM', '64.2']]);
    assert.deepEqual([top.filterColumns, top.nameColumns], [['연월'], ['품목']]);
    for (const [filter, columns] of [[[hbm], ['수출액']], [[late], ['연월', '수출액']], [[{ column: '메모', op: 'contains', value: '메' }], ['수출액']]]) {
        const same = await call({ columns, filter });
        assert.ok(!same.columns.includes(filter[0].column) || columns.includes(filter[0].column)); assert.equal(same.filterColumns, undefined);
    }
});

test('rows come with the columns that name them when nothing on show does', async () => {
    const weeks = ['2026-W44', '2026-W45'], items = ['갈륨', '네온', '텅스텐'];
    const table = `주차,시작일,품목,재고일수,경보단계\n${weeks.flatMap((week, w) => items.map((item, i) => `${week},2026-${w ? '11-02' : '10-26'},${item},${40 + w + i * 3},${['경계', '주의', w ? '관심' : '주의'][i]}`)).join('\n')}\n`;
    const read = (csv, analysis) => provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'rows', ...analysis } }).then(result => result.structuredContent);
    const week = { column: '주차', op: 'eq', value: '2026-W45' }, item = { column: '품목', op: 'eq', value: '갈륨' };
    // Three states differ by chance, and still do not say which items they belong to.
    const states = await read(table, { columns: ['재고일수', '경보단계'], filter: [week] });
    assert.deepEqual(states.columns, ['품목', '재고일수', '경보단계']); assert.deepEqual(states.nameColumns, ['품목']);
    assert.deepEqual(states.rows.map(row => row.values[0]), items);
    // The one row that comes first is somebody's, and a week alone does not name it.
    const top = await read(table, { columns: ['재고일수'], sort_by: '재고일수', sort: 'desc', limit: 1 });
    assert.deepEqual(top.nameColumns, ['주차', '품목']); assert.deepEqual(top.rows.map(row => row.values), [['2026-W45', '텅스텐', '47']]);
    // The columns stand in the order of the table, whatever they were added for.
    const some = await read(table, { columns: ['경보단계'], filter: [{ column: '재고일수', op: 'gt', value: '44' }] });
    assert.deepEqual([some.columns, some.filterColumns, some.nameColumns], [['주차', '품목', '재고일수', '경보단계'], ['재고일수'], ['주차', '품목']]);
    // Known already: one row that the conditions name, and columns on show that do.
    for (const analysis of [{ columns: ['재고일수'], filter: [week, item] }, { columns: ['시작일', '품목', '재고일수'] }, { columns: ['품목', '재고일수'], filter: [week] }]) {
        const same = await read(table, analysis);
        assert.deepEqual(same.columns, analysis.columns); assert.equal(same.nameColumns, undefined);
    }
    // A name says more than a code, and a code more than nothing.
    const names = async csv => (await read(csv, { columns: ['집행액'] })).nameColumns;
    const projects = '사업코드,사업명,비고,집행액\nA01,비축,,10\nA02,실태조사,늦음,20\nB01,시험대,,30';
    assert.deepEqual(await names(projects), ['사업명']);
    assert.deepEqual(await names(projects.replace('비축', '비'.repeat(41))), ['사업코드', '비고']);
    assert.deepEqual(await names(projects.replace('실태조사', '비축').replace('시험대', '비축')), ['사업코드', '비고']);
    // One blank name is told as a blank, and the others keep theirs.
    assert.deepEqual(await names(projects.replace('시험대', '')), ['사업명']);
    // Payments on one day to one payee: most rows are told apart, and that says more than numbers alone.
    assert.deepEqual(await names(`지급일,거래처,집행액\n${['1,가', '1,나', '2,가', '2,가', '3,나', '3,나', '4,가'].map((row, i) => `2026-11-0${row},${i}`).join('\n')}`), ['지급일', '거래처']);
    // Ten states in front of the name do not hide it.
    const flags = Array.from({ length: 10 }, (_, i) => `상태${i}`);
    assert.deepEqual(await names(`${flags.join(',')},품목,집행액\n${Array.from({ length: 10 }, (_, i) => `${flags.map(() => i % 2 ? '열림' : '닫힘').join(',')},품목${i},${i}`).join('\n')}`), ['품목']);
    // Long texts that a result cuts short look the same in it.
    const long = await read(`설명,품목,값\n${['가', '나', '다'].map((item, i) => `${'글'.repeat(200)}${item},${item},${i}`).join('\n')}`, { columns: ['설명', '값'] });
    assert.deepEqual([long.columns, long.nameColumns], [['품목', '설명', '값'], ['품목']]);
    // Names that nearly every row has for itself still leave two rows on show looking the same.
    const same = `이름,품목,값\n${Array.from({ length: 10 }, (_, i) => `${i < 2 ? '같음' : `이름${i}`},${i % 2 ? '가' : '나'},${i}`).join('\n')}`;
    assert.deepEqual((await read(same, { columns: ['값'], limit: 2 })).nameColumns, ['이름', '품목']);
    assert.deepEqual((await read(same, { columns: ['이름', '값'], limit: 2 })).columns, ['품목', '이름', '값']);
    assert.equal((await read(same, { columns: ['이름', '값'], limit: 1 })).nameColumns, undefined);
    const codes = Array.from({ length: 9 }, (_, i) => `관리${i}번호`);
    assert.deepEqual(await names(`${codes.join(',')},품목,집행액\n${['가', '나', '다'].map((item, i) => `${codes.map((_, k) => `K${k}${i}`).join(',')},${item},${i}`).join('\n')}`), ['품목']);
    // One month written in two ways is one month.
    assert.deepEqual(await names('연월,품목,집행액\n2026-01,가,1\n2026-1,나,2'), ['품목']);
    // A table in which nothing names the rows stays as it was asked for.
    const answers = `지역,만족도,점수\n${Array.from({ length: 40 }, (_, i) => `${i % 2 ? '남' : '북'},${i % 4 < 2 ? '높음' : '낮음'},${i % 5}`).join('\n')}`;
    assert.equal((await read(answers, { columns: ['점수'] })).nameColumns, undefined);
});

test('names added to rows are not taken for values that were asked for', async () => {
    const say = async (csv, analysis) => (await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'rows', ...analysis } })).content[0].text;
    const march = '\n2026-03,가,6\n2026-03,나,7', february = { columns: ['값'], filter: [{ column: '연월', op: 'eq', value: '2026-02' }] };
    assert.match(await say(`연월,품목,값\n2026-01,가,4\n2026-02,나,5${march}`, february), /바로 앞 기간\(연월 2026-01\)의 행: 품목 가, 값 4/);
    assert.match(await say(`연월,품목,값\n2026-01,가,\n2026-02,나,5${march}`, february), /바로 앞 기간\(연월 2026-01\)의 행: 요청한 열이 모두 빈 칸/);
    // The call that compares with a document asks for the values, by the item that names the row, and not for its region.
    const regions = `품목,지역,값\n${['가', '나', '다'].flatMap((item, i) => ['남', '북'].map((region, k) => `${item},${region},${(i + k) % 2 ? i + 1 : 0}`)).join('\n')}`;
    assert.match(await say(regions, { columns: ['값'], filter: [{ column: '값', op: 'gt', value: '0' }] }), /"type":"check","columns":\["품목","값"\]/);
    // Two columns of dates in the conditions: the course follows the first of them, wherever the table has it.
    const months = `입력일,연월,값\n${Array.from({ length: 12 }, (_, i) => `2026-04-0${1 + i % 2},2026-${String(1 + i).padStart(2, '0')},${40 - i}`).join('\n')}`;
    const year = column => ({ column, op: 'prefix', value: '2026' });
    assert.match(await say(months, { columns: ['값'], filter: [year('연월'), year('입력일')] }), /내린 때 11번/);
});

test('a filter column is left out where it would exceed the result size', async () => {
    const name = i => `${String(i).padStart(3, '0')}${'가'.repeat(37)}`, text = '나'.repeat(110);
    const p = provider(`이름,설명\n${Array.from({ length: 100 }, (_, i) => `${name(i)},${text}`).join('\n')}\n`);
    const call = async limit => (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'rows', columns: ['설명'], filter: [{ column: '이름', op: 'ne', value: 'x' }], limit } })).structuredContent;
    const small = await call(10), large = await call(100);
    assert.deepEqual(small.columns, ['이름', '설명']);
    assert.deepEqual(large.columns, ['설명']); assert.equal(large.filterColumns, undefined);
    assert.equal(large.rows.length, 100); assert.ok(large.rows.every(row => row.values.length === 1));
    const unnamed = async limit => (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'rows', columns: ['설명'], limit } })).structuredContent;
    assert.deepEqual((await unnamed(10)).nameColumns, ['이름']);
    const full = await unnamed(100);
    assert.deepEqual([full.columns, full.nameColumns, full.rows[0].values.length], [['설명'], undefined, 1]);
    const q = provider(`묶음,이름,설명\n${Array.from({ length: 100 }, (_, i) => `${i % 2 ? '가' : '나'},${name(i)},${text}`).join('\n')}\n`);
    const both = async limit => (await q.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'rows', columns: ['설명'], filter: [{ column: '묶음', op: 'ne', value: 'x' }], limit } })).structuredContent;
    const few = await both(10), many = await both(100);
    assert.deepEqual([few.columns, few.filterColumns, few.nameColumns], [['묶음', '이름', '설명'], ['묶음'], ['이름']]);
    assert.deepEqual([many.columns, many.filterColumns, many.nameColumns], [['설명'], undefined, undefined]);
    assert.ok(many.rows.every(row => row.values.length === 1 && row.values[0] === text));
});

test('analysis errors identify invalid keys and explain accepted values', async () => {
    const p = provider('x,y\n1,2');
    const error = async analysis => (await p.callTool('eda_analyze', { path: 'data.csv', analysis })).content[0].text;
    for (const fn of [null, 1, {}, 'invalid', undefined]) {
        assert.match(await error({ type: 'summary', columns: ['x'], function: fn }), /summary function은 count, sum, mean, min, max, median 중 하나를 쓰거나 생략하세요/);
    }
    for (const type of ['histogram', 'correlation', 'rows']) {
        assert.match(await error({ type, columns: type === 'correlation' ? ['x', 'y'] : ['x'], function: 'mean' }), /쓸 수 없는 분석 키: function/);
    }
    for (const [analysis, patterns] of [
        [{ type: 'bad', columns: ['x'] }, [/summary/, /rows/]],
        [{ type: 'summary', columns: ['x'], offset: 1 }, [/offset/, /summary/, /type, columns, filter/]],
        [{ type: 'correlation', columns: ['x'] }, [/correlation/, /2/]],
        [{ type: 'rows', columns: ['x'], limit: 0 }, [/limit/, /1~1000/]],
        [{ type: 'rows', columns: ['x'], offset: -1 }, [/offset/, /0~9007199254740991/]],
        [{ type: 'rows', columns: ['x'], filter: [{ column: 'x', op: 'eq', value: '1' }, { column: 'x', op: 'eq', value: '1', typo: 1 }] }, [/condition 2/, /typo/]],
        [{ type: 'rows', columns: ['x'], filter: [{ column: 'x', op: 'bad', value: '1' }] }, [/condition 1/, /bad/, /prefix/, /contains/]],
        [{ type: 'rows', columns: ['x'], filter: [{ column: 'x', op: 'eq', value: 1 }] }, [/condition 1/, /value must be a string/]],
        [{ type: 'rows', columns: ['x'], filter: [{ column: 'absent', op: 'eq', value: '1' }] }, [/condition 1/, /absent/]]
    ]) {
        const result = await error(analysis);
        for (const pattern of patterns) assert.match(JSON.stringify(result), pattern);
    }
});

test('d9bb801 summary, pivot and sort guidance follows the requested locale', async () => {
    for (const [analysis, ko, en] of [
        [{ type: 'summary', columns: ['x'], function: 'invalid' }, /중 하나를 쓰거나 생략하세요/, /or omitted/],
        [{ type: 'pivot', columns: ['x', 'y'] }, /count로 지정하세요/, /function: count/],
        [{ type: 'rows', columns: ['x'], sort: 'invalid' }, /asc 또는 desc/, /asc or desc/]
    ]) {
        for (const [locale, pattern] of [['ko', ko], ['en', en]]) {
            const result = await provider('x,y\n1,2', locale).callTool('eda_analyze', { path: 'data.csv', analysis });
            assert.equal(result.structuredContent.code, 'INVALID_ARGUMENT');
            assert.match(result.content[0].text, pattern);
        }
    }
});

test('filter operators handle numbers, text and blank cells and reject invalid arguments', async () => {
    const p = provider('x,y\n001,alpha\n1,alphabet\n2,beta\n,blank\n');
    const call = async analysis => p.callTool('eda_analyze', { path: 'data.csv', analysis });
    for (const [column, op, value, expected] of [
        ['x', 'eq', '1', [1, 2]], ['x', 'ne', '1', [3, 4]], ['x', 'gt', '1', [3]],
        ['x', 'gte', '1', [1, 2, 3]], ['x', 'lt', '2', [1, 2]], ['x', 'lte', '1', [1, 2]],
        ['y', 'prefix', 'alpha', [1, 2]], ['y', 'contains', 'pha', [1, 2]],
        ['x', 'eq', '', []], ['x', 'ne', '', [1, 2, 3, 4]]
    ]) {
        const result = await call({ type: 'rows', columns: ['x'], filter: [{ column, op, value }] });
        assert.deepEqual(result.structuredContent.rows.map(row => row.rowNumber), expected, op);
    }
    for (const analysis of [
        { type: 'rows', columns: ['x'], filter: [{ column: 'missing', op: 'eq', value: '1' }] },
        { type: 'rows', columns: ['x'], filter: [{ column: 'x', op: 'bad', value: '1' }] },
        { type: 'rows', columns: ['x'], filter: [{ column: 'x', op: 'eq', value: '1', extra: true }] },
        { type: 'rows', columns: ['x'], extra: true }, { type: 'rows', columns: ['x'], offset: -1 },
        { type: 'summary', columns: ['x'], limit: 1 }, { type: 'aggregate', columns: ['x'], offset: 1 },
        { type: 'rows', columns: Array(9).fill('x') }, { type: 'rows', columns: ['x'], filter: Array(9).fill({ column: 'x', op: 'eq', value: '1' }) }
    ]) assert.equal((await call(analysis)).isError, true, JSON.stringify(analysis));
});

test('F4: eda_analyze aggregate and compare return runnable chartArgs for build_chart', async () => {
    const files = {
        'data.csv': [
            'dept,year,actual,plan',
            ...Array.from({ length: 8 }, (_, i) => `D${i + 1},2025,${(i + 1) * 10},100\nD${i + 1},2026,${(i + 1) * 12},100`)
        ].join('\n'),
        'note.md': '| dept | actual | plan |\n|---|---|---|\n| A | 80 | 100 |\n| B | 110 | 100 |'
    };
    const make = (locale) => createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: { getAbstractFileByPath: p => Object.hasOwn(files, p) ? { path: p, extension: p.split('.').pop() } : null, cachedRead: async f => files[f.path] } }
    }, locale);
    const pKo = make('ko'), pEn = make('en');
    const cases = [
        ['aggregate (8 groups -> barh)', 'data.csv', undefined, { type: 'aggregate', columns: ['dept', 'actual'] }, 'barh', 'value', undefined],
        ['compare period (8 groups -> barh)', 'data.csv', undefined, { type: 'compare', columns: ['dept', 'actual'], period: { column: 'year', base: '2025', target: '2026' } }, 'barh', 'difference', undefined],
        ['compare reference (md table -> bar + target 100)', 'note.md', 1, { type: 'compare', columns: ['dept', 'actual', 'plan'] }, 'bar', 'ratio', { value: 100 }]
    ];
    for (const [label, file, table, analysis, expectedType, expectedCol, expectedTarget] of cases) {
        const res = await pKo.callTool('eda_analyze', { path: file, ...(table ? { table } : {}), analysis });
        assert.notEqual(res.isError, true, label);
        assert.match(res.content[0].text, /이 결과를 차트로 그리려면 chartArgs를 그대로 build_chart에 주세요\./, label);
        const chartArgs = res.structuredContent.chartArgs;
        assert.equal(chartArgs.type, expectedType, label);
        assert.equal(chartArgs.style, 'report', label);
        assert.deepEqual(chartArgs.series, [{ column: expectedCol }], label);
        assert.deepEqual(chartArgs.source.analysis, { ...analysis, function: 'sum' }, label);
        if (table) assert.equal(chartArgs.source.table, table, label);
        if (expectedTarget) assert.deepEqual(chartArgs.target, expectedTarget, label);
        const built = await pKo.callTool('build_chart', chartArgs);
        assert.notEqual(built.isError, true, `${label}: ${built.content[0].text}`);
        assert.equal(built.structuredContent.valid, true, label);
    }
    const enRes = await pEn.callTool('eda_analyze', { path: 'note.md', analysis: { type: 'aggregate', columns: ['dept', 'actual'] } });
    assert.match(enRes.content[0].text, /To chart this result, pass chartArgs to build_chart as it is\./);
    assert.equal(enRes.structuredContent.chartArgs.type, 'bar');
});

test('WP-2: eda_analyze rejections follow locale and single-column aggregate provides runnable summary example', async () => {
    const csv = '연월,중국,미국\n2025-12,10,5\n2026-01,20,7\n2026-02,35,9';
    for (const locale of ['ko', 'en']) {
        const p = provider(csv, locale);
        const check = async (analysis, koRe, enRe) => {
            const res = await p.callTool('eda_analyze', { path: 'data.csv', analysis });
            assert.equal(res.isError, true, `${locale} ${JSON.stringify(analysis)}`);
            assert.equal(res.structuredContent.code, 'INVALID_ARGUMENT');
            assert.equal(res.structuredContent.retryable, true);
            assert.match(res.content[0].text, locale === 'ko' ? koRe : enRe);
            return res;
        };
        await check(null, /analysis는 객체여야 합니다\./, /analysis must be an object\./);
        await check({ type: 'aggregate', columns: ['연월', '중국'], function: 'avg' }, /analysis\.function은 sum, mean, count, min, max, median 중 하나여야 합니다\./, /analysis\.function must be one of sum, mean, count, min, max, median\./);
        await check({ type: 'aggregate', columns: ['연월', '중국'], sort: 'random' }, /analysis\.sort는 desc, asc, label, original 중 하나여야 합니다\./, /analysis\.sort must be one of desc, asc, label, original\./);
        await check({ type: 'aggregate', columns: ['연월', '중국'], limit: 0 }, /analysis\.limit은 1~100의 정수여야 합니다\./, /analysis\.limit must be an integer from 1 to 100\./);
        await check({ type: 'rows', columns: ['중국'], limit: 0 }, /rows limit은 1~1000의 정수여야 합니다\./, /rows limit must be an integer from 1 to 1000\./);
        await check({ type: 'rows', columns: ['중국'], offset: -1 }, /rows offset은 0~9007199254740991의 정수여야 합니다\./, /rows offset must be an integer from 0 to 9007199254740991\./);
        await check({ type: 'correlation', columns: ['중국', '미국'], method: 'spearman' }, /correlation method는 pearson만 지원합니다\./, /Only Pearson correlation is supported\./);
        await check({ type: 'histogram', columns: ['중국'], bins: 0 }, /histogram bins는 1~50의 정수여야 합니다\./, /Histogram bins must be an integer from 1 to 50\./);

        // Single-column aggregate with a non-count reducer is computed as summary: there is nothing to group by.
        for (const fn of ['sum', 'mean', 'min', 'max', 'median']) {
            const filter = [{ column: '연월', op: 'prefix', value: '2026' }];
            const read = await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'aggregate', columns: ['중국'], filter, function: fn, sort: 'desc', limit: 5 } });
            const asked = await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['중국'], filter, function: fn } });
            assert.equal(read.isError, undefined, read.content[0].text);
            assert.match(read.content[0].text, locale === 'ko' ? /^열 하나뿐이라 그룹별 aggregate 대신 summary로 계산했습니다/ : /^Computed as summary instead of aggregate/);
            const { filled, ...result } = read.structuredContent;
            assert.deepEqual([filled, result], [{ 'analysis.type': 'summary' }, asked.structuredContent]);
        }

        // Without matching rows it has a count and no sum
        const emptyRun = await p.callTool('eda_analyze', {
            path: 'data.csv',
            analysis: { type: 'aggregate', columns: ['중국'], filter: [{ column: '연월', op: 'prefix', value: '2030' }], function: 'sum' }
        });
        assert.equal(emptyRun.isError, undefined);
        assert.deepEqual(emptyRun.structuredContent.statistics, { count: 0 });

        // Single-column aggregate with omitted function or count still succeeds
        for (const spec of [{ type: 'aggregate', columns: ['연월'] }, { type: 'aggregate', columns: ['연월'], function: 'count' }]) {
            const ok = await p.callTool('eda_analyze', { path: 'data.csv', analysis: spec });
            assert.equal(ok.isError, undefined);
            assert.equal(ok.structuredContent.function, 'count');
        }

        // build_chart path does not offer single-column summary example
        const chartRej = await p.callTool('build_chart', {
            type: 'bar',
            source: { path: 'data.csv', analysis: { type: 'aggregate', columns: ['중국'], function: 'sum' } },
            series: [{ column: 'value' }]
        });
        assert.equal(chartRej.isError, true);
        assert.equal(chartRej.structuredContent.code, 'INVALID_ARGUMENT');
        assert.equal(chartRej.structuredContent.retryable, true);
        assert.doesNotMatch(chartRej.content[0].text, /\{"type":"summary"/);
        assert.match(chartRej.content[0].text, locale === 'ko'
            ? /차트의 aggregate는 \[그룹 열, 값 열\]이 필요합니다\. 열 하나의 합계 값만 필요하면 eda_analyze의 summary를 쓰세요\./
            : /Chart aggregate needs \[group column, value column\]\. For a single column total, use eda_analyze summary\./);
    }
});

test('WP-3: summary label candidates exclude only the described column, not other summary columns', async () => {
    const csv = '연월,A,B\n2024-01,5,100\n2024-02,90,1\n2024-03,7,50';
    const p = provider(csv, 'ko');
    const one = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['A'] } })).structuredContent;
    assert.deepEqual(one.statistics.maxAt, { rowNumber: 2, label: { column: '연월', value: '2024-02' } });
    assert.deepEqual(one.statistics.minAt, { rowNumber: 1, label: { column: '연월', value: '2024-01' } });
    const two = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['A', 'B'] } })).structuredContent;
    assert.deepEqual(two.perColumn[0].statistics.maxAt, { rowNumber: 2, label: { column: '연월', value: '2024-02' } });
    assert.deepEqual(two.perColumn[1].statistics.maxAt, { rowNumber: 1, label: { column: '연월', value: '2024-01' } });
});

test('WP-3: summary reports minAt and maxAt with rowNumber, line, label priority, ties and size limits', async () => {
    // 1. Period column + ties (including 2kg vs 2.0kg) + filter preserving original rowNumber
    const csv = [
        '연월,품목,무게,가격',
        '2025-01,사과,2kg,100',
        '2025-02,배,5kg,50',
        '2025-03,포도,2.0kg,300',
        '2025-04,귤,5kg,300'
    ].join('\n');
    const p = provider(csv, 'ko');
    const full = (await p.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['무게', '가격'] } })).structuredContent;
    assert.deepEqual(full.perColumn[0].statistics.minAt, { rowNumber: 1, label: { column: '연월', value: '2025-01' }, tiedRows: 2 });
    assert.deepEqual(full.perColumn[0].statistics.maxAt, { rowNumber: 2, label: { column: '연월', value: '2025-02' }, tiedRows: 2 });
    assert.deepEqual(full.perColumn[1].statistics.minAt, { rowNumber: 2, label: { column: '연월', value: '2025-02' } });
    assert.deepEqual(full.perColumn[1].statistics.maxAt, { rowNumber: 3, label: { column: '연월', value: '2025-03' }, tiedRows: 2 });

    const filtered = (await p.callTool('eda_analyze', {
        path: 'data.csv',
        analysis: { type: 'summary', columns: ['가격'], filter: [{ column: '연월', op: 'gte', value: '2025-03' }] }
    })).structuredContent;
    assert.deepEqual(filtered.statistics.minAt, { rowNumber: 3, label: { column: '연월', value: '2025-03' }, tiedRows: 2 });
    assert.deepEqual(filtered.statistics.maxAt, { rowNumber: 3, label: { column: '연월', value: '2025-03' }, tiedRows: 2 });

    // 2. Second Markdown table preserves rowNumber and file line number
    const md = [
        '# 노트',
        '',
        '| a | b |',
        '|---|---|',
        '| 1 | 2 |',
        '',
        '| 연월 | 값 |',
        '|---|---|',
        '| 2026-01 | 40 |',
        '| 2026-02 | 10 |',
        '| 2026-03 | 90 |'
    ].join('\n');
    const mdProvider = createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: { getAbstractFileByPath: () => ({ path: 'note.md', extension: 'md' }), cachedRead: async () => md } }
    }, 'ko');
    const mdSummary = (await mdProvider.callTool('eda_analyze', { path: 'note.md', table: 2, analysis: { type: 'summary', columns: ['값'] } })).structuredContent;
    const mdRows = (await mdProvider.callTool('eda_analyze', { path: 'note.md', table: 2, analysis: { type: 'rows', columns: ['연월', '값'] } })).structuredContent;
    assert.deepEqual(mdSummary.statistics.minAt, { rowNumber: mdRows.rows[1].rowNumber, line: mdRows.rows[1].line, label: { column: '연월', value: '2026-02' } });
    assert.deepEqual(mdSummary.statistics.maxAt, { rowNumber: mdRows.rows[2].rowNumber, line: mdRows.rows[2].line, label: { column: '연월', value: '2026-03' } });

    // 3. Blank period cell falls back to category; control-character-only cell is skipped
    const fallbackCsv = `연월,품목,값\n2025-01,A,10\n,B,99\n2025-03,\x01\x02,50`;
    const fb = (await provider(fallbackCsv, 'ko').callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['값'] } })).structuredContent;
    assert.deepEqual(fb.statistics.maxAt, { rowNumber: 2, label: { column: '품목', value: 'B' } });
    const ctrlCsv = `품목,값\n\x01\x02,100\n정상,10`;
    const ctrl = (await provider(ctrlCsv, 'ko').callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['값'] } })).structuredContent;
    assert.deepEqual(ctrl.statistics.maxAt, { rowNumber: 1 });
    assert.deepEqual(ctrl.statistics.minAt, { rowNumber: 2, label: { column: '품목', value: '정상' } });

    // 4. Non-identifier category (품목) beats identifier (순번), and falls back to 순번 when 품목 is blank
    const idCsv = '순번,품목,값\n1,키보드,10\n2,,50\n3,마우스,30';
    const idRes = (await provider(idCsv, 'ko').callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['값'] } })).structuredContent;
    assert.deepEqual(idRes.statistics.minAt, { rowNumber: 1, label: { column: '품목', value: '키보드' } });
    assert.deepEqual(idRes.statistics.maxAt, { rowNumber: 2, label: { column: '순번', value: '2' } });

    // 5. No period or category columns omits label; a blank column has no statistics beyond count.
    const numOnly = (await provider('a,b\n1,10\n2,20', 'ko').callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['a'] } })).structuredContent;
    assert.deepEqual(numOnly.statistics.minAt, { rowNumber: 1 });
    assert.deepEqual(numOnly.statistics.maxAt, { rowNumber: 2 });
    const noNums = (await provider('연월,값\n2025-01,\n2025-02,', 'ko').callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: ['값'] } })).structuredContent;
    assert.deepEqual(noNums.statistics, { count: 0 });

    // 6. Result size shrinkage near 15,000 chars: first drop label, then drop minAt/maxAt with note
    const makeWideCsv = (unlistedCount, labelLen, colLen = 95) => {
        const labelCol = 'L'.repeat(Math.min(labelLen, 95));
        const valCols = Array.from({ length: 8 }, (_, i) => `v${i}_${'a'.repeat(colLen - 3)}`);
        const extraCols = Array.from({ length: unlistedCount }, (_, i) => `u${String(i).padStart(2, '0')}_${'b'.repeat(colLen - 4)}`);
        const headers = [labelCol, ...valCols, ...extraCols];
        const row1 = ['X'.repeat(labelLen), ...valCols.map((_, i) => String(i + 1)), ...extraCols.map(() => '1')];
        const row2 = ['Y'.repeat(labelLen), ...valCols.map((_, i) => String(i + 10)), ...extraCols.map(() => '2')];
        return { csv: [headers.join(','), row1.join(','), row2.join(',')].join('\n'), valCols };
    };
    const sizeOf = res => [...res.content.map(item => item.text), JSON.stringify(res.structuredContent)].join('\n').length;

    // Step 1: over 15,000 with labels (~16,400), under 15,000 once labels are dropped (~13,500)
    const step1 = makeWideCsv(70, 95, 95);
    const step1Res = await provider(step1.csv, 'ko').callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: step1.valCols } });
    assert.equal(step1Res.isError, undefined);
    assert.ok(sizeOf(step1Res) <= 15000, `step1 size ${sizeOf(step1Res)}`);
    assert.equal(step1Res.structuredContent.perColumn[0].statistics.minAt.rowNumber, 1);
    assert.equal(step1Res.structuredContent.perColumn[0].statistics.minAt.label, undefined);
    assert.equal(step1Res.structuredContent.note, undefined);
    assert.match(step1Res.content[0].text, /label/);
    assert.ok(sizeOf(step1Res) - ('\n'+step1Res.content[0].text.split('\n').at(-1)).length > 8000);
    assert.ok(step1Res.content[0].text.split('\n').at(-1).length <= 80);

    // Step 2: still over 15,000 without labels, drops minAt/maxAt and adds note (preserving existing note if function was passed)
    // 70 unlisted columns: the eight-column ranking (about 1,100 characters) still leaves the result within 15,000 after minAt/maxAt go.
    const step2 = makeWideCsv(70, 95, 100);
    const step2Filter = [{ column: 'L'.repeat(95), op: 'ne', value: 'Z'.repeat(300) }];
    for (const locale of ['ko', 'en']) {
        const step2Res = await provider(step2.csv, locale).callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', columns: step2.valCols, filter: step2Filter, function: 'sum' } });
        assert.equal(step2Res.isError, undefined);
        assert.match(step2Res.content[0].text, /minAt/);
        assert.doesNotMatch(step2Res.content[0].text, /labels|label/);
        assert.ok(sizeOf(step2Res) - ('\n'+step2Res.content[0].text.split('\n').at(-1)).length > 8000);
        assert.ok(step2Res.content[0].text.split('\n').at(-1).length <= 80);
        assert.equal(step2Res.structuredContent.perColumn[0].statistics.minAt, undefined);
        assert.equal(step2Res.structuredContent.perColumn[0].statistics.maxAt, undefined);
        assert.match(step2Res.structuredContent.note, locale === 'ko'
            ? /결과 크기 한도로 minAt·maxAt을 생략했습니다\./
            : /Omitted minAt and maxAt to stay within the result size limit\./);
        assert.match(step2Res.structuredContent.note, locale === 'ko'
            ? /function을 생략할 수 있습니다\./
            : /function is not needed\./);
    }
});

test('CHT-08 collects independent source conflicts without changing valid calls', async () => {
    const { validateChartSource } = await import('../src/eda.js');
    for (const locale of ['ko', 'en']) {
        const valid = { type: 'bar', source: { path: 'data.csv', analysis: { type: 'summary', columns: ['x'] } }, series: [{ column: 'value' }] };
        assert.deepEqual(validateChartSource(valid, locale), valid.source);
        assert.throws(() => validateChartSource({ ...valid, source: { ...valid.source, filter: [], limit: 201, sort: {} }, labels: ['x'] }, locale), e => /source\.filter/.test(e.message) && /source\.limit/.test(e.message) && /source\.sort/.test(e.message) && /series\[\]\.column/.test(e.message));
    }
});
