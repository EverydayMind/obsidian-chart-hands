const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

// Conditions and sorting compare periods, not their text or their number: 2026-10 comes after 2026-9, 10월 after 9월 and 2026.10 after 2026.9.
const MONTHS = {
    '2026-09': ['2026-08', '2026-09', '2026-10', '2026-12', '2027-01'],
    '2026-9': ['2026-8', '2026-9', '2026-10', '2026-12', '2027-1'],
    '2026.9': ['2026.8', '2026.9', '2026.10', '2026.12', '2027.1'],
    '2026년 9월': ['2026년 8월', '2026년 9월', '2026년 10월', '2026년 12월', '2027년 1월'],
    202609: ['202608', '202609', '202610', '202612', '202701'],
    'Sep 2026': ['Aug 2026', 'Sep 2026', 'Oct 2026', 'Dec 2026', 'Jan 2027']
};
const table = (cells, header = '연월') => {
    const lines = cells.map((cell, i) => [cell, String(i + 1)]);
    return { headers: [header, '값'], rows: lines };
};
const picked = async (dataset, op, value) => (await import('../src/eda.js')).selectRows(dataset, [{ column: dataset.headers[0], op, value }], 'ko').map(({ row }) => row[0]);

test('a condition on a month picks the same months in every way of writing them', async () => {
    for (const [september, cells] of Object.entries(MONTHS)) {
        const dataset = table(cells);
        assert.deepEqual(await picked(dataset, 'gte', september), cells.slice(1), `from ${september}`);
        assert.deepEqual(await picked(dataset, 'gt', september), cells.slice(2), `after ${september}`);
        assert.deepEqual(await picked(dataset, 'lte', september), cells.slice(0, 2), `up to ${september}`);
        assert.deepEqual(await picked(dataset, 'lt', september), cells.slice(0, 1), `before ${september}`);
        assert.deepEqual(await picked(dataset, 'eq', september), [cells[1]], `in ${september}`);
        assert.deepEqual(await picked(dataset, 'ne', september), cells.filter((_, i) => i !== 1), `not in ${september}`);
        // The month may be written in another way than in the table, and a year holds all of its months.
        assert.deepEqual(await picked(dataset, 'gte', '2026-09'), cells.slice(1), `${september} from 2026-09`);
        assert.deepEqual(await picked(dataset, 'eq', '2026-10'), [cells[2]], `${september} in 2026-10`);
        assert.deepEqual(await picked(dataset, 'lte', '2026'), cells.slice(0, 4), `${september} up to 2026`);
        assert.deepEqual(await picked(dataset, 'gt', '2026'), cells.slice(4), `${september} after 2026`);
    }
    assert.deepEqual(await picked(table(['8월', '9월', '10월', '12월'], '월'), 'gte', '9월'), ['9월', '10월', '12월']);
    assert.deepEqual(await picked(table(['1분기', '2분기', '3분기'], '분기'), 'lte', '2분기'), ['1분기', '2분기']);
    // January is not October, although both are the number 2026.1.
    assert.deepEqual(await picked(table(['2026.1', '2026.2', '2026.10']), 'eq', '2026.1'), ['2026.1']);
});

test('days and weeks are compared with a month by their dates, and a total row belongs to no range', async () => {
    const days = table(['2026-08-31', '2026-09-01', '2026-09-30', '2026-10-01', '합계'], '일자');
    assert.deepEqual(await picked(days, 'lte', '2026-09'), ['2026-08-31', '2026-09-01', '2026-09-30']);
    assert.deepEqual(await picked(days, 'gte', '2026-09'), ['2026-09-01', '2026-09-30', '2026-10-01']);
    assert.deepEqual(await picked(days, 'ne', '2026-09-01'), ['2026-08-31', '2026-09-30', '2026-10-01', '합계']);
    // 2026-W40 begins on September 28 and ends on October 4.
    const weeks = table(['2026-W39', '2026-W40', '2026-W41'], '주차');
    assert.deepEqual(await picked(weeks, 'lte', '2026-09'), ['2026-W39']);
    assert.deepEqual(await picked(weeks, 'gte', '2026-10'), ['2026-W41']);
    assert.deepEqual(await picked(weeks, 'gte', '2026-W40'), ['2026-W40', '2026-W41']);
    // A month without its year has no place among dates.
    assert.deepEqual(await picked(table(['8월', '9월', '10월'], '월'), 'gte', '2026-09'), []);
});

test('a month may be named by its number alone where the months stand without their year', async () => {
    const months = table(['1월', '8월', '9월', '10월', '12월', '합계'], '월');
    for (const september of ['09', '9', ' 9 ', '9월']) {
        assert.deepEqual(await picked(months, 'gte', september), ['9월', '10월', '12월'], september);
        assert.deepEqual(await picked(months, 'lt', september), ['1월', '8월'], september);
        assert.deepEqual(await picked(months, 'eq', september), ['9월'], september);
    }
    assert.deepEqual(await picked(table(['1분기', '2분기', '3분기'], '분기'), 'gte', '2'), ['2분기', '3분기']);
    assert.deepEqual(await picked(table(['상반기', '하반기'], '반기'), 'eq', '2'), ['하반기']);
    assert.deepEqual(await picked(table(['1', '9', '10'], '월'), 'gte', '09'), ['9', '10']);
    // With their year it names none of them, and no month has the number 13.
    for (const cells of Object.values(MONTHS)) assert.deepEqual(await picked(table(cells), 'gte', '09'), [], cells[0]);
    assert.deepEqual(await picked(months, 'gte', '13'), []);
});

test('a range meets only what has a place in its order', async () => {
    // A day with its time is that day.
    const times = table(['2026-09-30 23:10', '2026-10-01 09:00', '2026-10-31T18:30:00', '2026-11-01 00:00'], '접수');
    assert.deepEqual(await picked(times, 'lte', '2026-10'), ['2026-09-30 23:10', '2026-10-01 09:00', '2026-10-31T18:30:00']);
    assert.deepEqual(await picked(times, 'lte', '2026-10-01'), ['2026-09-30 23:10', '2026-10-01 09:00']);
    assert.deepEqual(await picked(times, 'gte', '2026-10-01 10:00'), ['2026-10-31T18:30:00', '2026-11-01 00:00']);
    assert.deepEqual(await picked(times, 'gte', '2026-10-01T09:00:00'), ['2026-10-01 09:00', '2026-10-31T18:30:00', '2026-11-01 00:00']);
    assert.deepEqual(await picked(times, 'eq', '2026-10-31 18:30'), ['2026-10-31T18:30:00']);
    assert.deepEqual(await picked(table(['2026-09-30', '2026-10-01', '2026-10-02'], '일자'), 'gte', '2026-10-01T00:00:00'), ['2026-10-01', '2026-10-02']);
    // Text beside numbers or periods, and a value that is neither of them.
    assert.deepEqual(await picked(table(['1950', '2100', '별도', '계'], '금액'), 'gte', '2000'), ['2100']);
    assert.deepEqual(await picked(table(['2026-09', '2026-10', '미정'], '연월'), 'gte', '2026-10'), ['2026-10']);
    assert.deepEqual(await picked(table(['120', '95'], '금액'), 'gte', '백'), []);
    assert.deepEqual(await picked(table(['2026-09', '2026-10'], '연월'), 'gte', '2026-13'), []);
    assert.deepEqual(await picked(table(['A01', 'A02', 'B01'], '코드'), 'gte', 'A02'), ['A02', 'B01']);
    assert.deepEqual(await picked(table(['09:00', '14:00', '18:30'], '시각'), 'lt', '15:00'), ['09:00', '14:00']);
});

test('codes are compared as they are written, and one month among other words does not make a column of months', async () => {
    const codes = table(['2026-1', '2026-01', '2026-02'], '코드');
    assert.deepEqual(await picked(codes, 'eq', '2026-1'), ['2026-1']);
    assert.deepEqual(await picked(codes, 'ne', '2026-1'), ['2026-01', '2026-02']);
    assert.deepEqual(await picked(table(['Apr', 'Pending', 'Review'], 'Status'), 'gt', 'Apr'), ['Pending', 'Review']);
    assert.deepEqual(await picked(table(['3', '12', '24'], '기간'), 'gte', '12'), ['12', '24']);
    // One month or number beside other words is enough where the condition gives a month or a number.
    assert.deepEqual(await picked(table(['2026-9', '미정'], '연월'), 'gt', '2026-10'), []);
    assert.deepEqual(await picked(table(['2026-9', '미정'], '비고'), 'lte', '2026-10'), ['2026-9']);
    assert.deepEqual(await picked(table(['100', '별도'], '금액'), 'gte', '50'), ['100']);
});

test('a month with a remark is that month in a range, and a year next to months is compared by its days', async () => {
    const remarks = table(['2026-9', '2026-10(잠정)', '2026-11p', '2026-12*', '2027-1 추정'], '연월');
    assert.deepEqual(await picked(remarks, 'lte', '2026-9'), ['2026-9']);
    assert.deepEqual(await picked(remarks, 'gte', '2026-11'), ['2026-11p', '2026-12*', '2027-1 추정']);
    // Which of two versions of a month is meant is not for the condition to say.
    assert.deepEqual(await picked(remarks, 'eq', '2026-10'), []);
    assert.deepEqual(await picked(remarks, 'eq', '2026-10(잠정)'), ['2026-10(잠정)']);
    const mixed = table(['2026.9', '2026.10', '2026'], '연월');
    assert.deepEqual(await picked(mixed, 'gte', '2026.9'), ['2026.9', '2026.10']);
    assert.deepEqual(await picked(mixed, 'lte', '2026.9'), ['2026.9']);
    // A 0 stands for a missing month.
    assert.deepEqual(await picked(table(['2026.9', '2026.10', '2026.11', '0'], '연월'), 'gte', '2026.9'), ['2026.9', '2026.10', '2026.11']);
});

test('moments with an offset are compared as moments, and a day is not equal to a moment of it', async () => {
    const zoned = table(['2026-09-30T23:00:00-02:00', '2026-10-01T00:30:00Z', '2026-10-01T08:00:00+09:00'], '접수');
    assert.deepEqual(await picked(zoned, 'gte', '2026-10-01T00:00:00Z'), ['2026-09-30T23:00:00-02:00', '2026-10-01T00:30:00Z']);
    const days = table(['2026-10-01', '2026-10-01T09:00:00', '2026-10-02'], '접수');
    assert.deepEqual(await picked(days, 'ne', '2026-10-01T09:00:00'), ['2026-10-01', '2026-10-02']);
    assert.deepEqual(await picked(days, 'eq', '2026-10-01T09:00'), ['2026-10-01T09:00:00']);
});

test('what the call uses as amounts is compared and sorted as amounts', async () => {
    const files = {
        'amounts.csv': '품목,금액\nA,2007.3\nB,2007.12\nC,2007.11', 'snapshots.csv': '품목,갱신,개수\nA,2007.3,1\nB,2007.10,2',
        'left.csv': '연월,값\n2026-9,1\n2026-10,2\n미정,4\n2026년 소계,3\n합계,10',
        'codes.csv': '코드,단가\n2026-1,5\n2026-01,6', 'names.csv': '코드,수량\n2026-1,7\n2026-01,8',
        'sites.csv': '시설,착공,용량\n가,2007.3,10\n나,1985.2,20\n다,2011.7,30\n라,1998.11,40'
    };
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(buildPlugin(), 'ko').exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, 'ko');
    const call = async (name, args) => { const { content, structuredContent } = await tools.callTool(name, args, {}); return { text: content[0].text, ...JSON.parse(JSON.stringify(structuredContent)) }; };
    const bars = async source => JSON.parse((await call('build_chart', { type: 'bar', source: { path: 'amounts.csv', labels: '품목', ...source }, series: [{ column: '금액' }] })).staticBlock.split('\n')[1]).labels;
    assert.deepEqual(await bars({ filter: [{ column: '금액', op: 'lte', value: '2007.3' }] }), ['A', 'B', 'C']);
    assert.deepEqual(await bars({ sort: { column: '금액', order: 'desc' }, limit: 2 }), ['A', 'B']);
    const total = await call('eda_analyze', { path: 'amounts.csv', analysis: { type: 'summary', columns: ['금액'], filter: [{ column: '금액', op: 'gte', value: '2007.2' }] } });
    assert.equal(total.statistics.count, 1);
    // Left open, months and numbers are both said where they pick or order the rows differently.
    const listed = (value, rest) => call('eda_analyze', { path: 'amounts.csv', analysis: { type: 'rows', columns: ['품목', '금액'], filter: [{ column: '금액', op: 'gt', value }], ...rest } });
    const open = await listed('2007.3', { sort_by: '금액' });
    assert.deepEqual(open.rows.map(({ values: [value] }) => value), ['C', 'B']);
    assert.match(open.text, /금액 열의 값은 수로도 연월로도 읽힙니다\. 금액 2007\.3 초과 조건은 연월로 견주어 2행을 골랐습니다\. 수로 견주면 0행입니다\(갈리는 값: 2007\.12, 2007\.11\)\./);
    assert.match((await listed('2007.2', { sort_by: '금액' })).sortNote, /연월 순서로 정렬했습니다\(2007\.3 다음이 2007\.11\)/);
    for (const quiet of [await listed('2006.2'), total]) assert.doesNotMatch(quiet.text, /읽힙니다/);
    const latestOnly = await call('build_chart', { type: 'bar', source: { path: 'snapshots.csv', labels: '품목', sort: { column: '갱신' }, limit: 1 }, series: [{ column: '개수' }] });
    assert.deepEqual(JSON.parse(latestOnly.staticBlock.split('\n')[1]).labels, ['A']);
    const newest = await call('build_chart', { type: 'bar', source: { path: 'snapshots.csv', labels: '품목', sort: { column: '갱신', order: 'asc' } }, series: [{ column: '개수' }] });
    assert.match(newest.text, /갱신 열의 값은 수로도 연월로도 읽히며 연월 순서로 정렬했습니다\(2007\.3 다음이 2007\.10\)/);
    // The lines about an empty selection read the conditions as the analysis did.
    const none = await call('eda_analyze', { path: 'amounts.csv', analysis: { type: 'summary', columns: ['금액'], filter: [{ column: '금액', op: 'gt', value: '2007.3' }, { column: '품목', op: 'eq', value: 'B' }] } });
    assert.match(none.text, /금액 2007\.3 초과 → 0, 품목 B → 1\./);
    // The rows that a range could not place are named, a total row is not.
    const left = await call('eda_analyze', { path: 'left.csv', analysis: { type: 'rows', columns: ['연월'], filter: [{ column: '연월', op: 'gte', value: '2026-9' }] } });
    assert.deepEqual(left.rows.map(({ values: [value] }) => value), ['2026-9', '2026-10']);
    assert.match(left.text, /연월 2026-9 이상 조건은 기간으로 읽을 수 없는 값의 행을 뺐습니다: '미정'\(1행\), '2026년 소계'\(1행\)\./);
    const both = await call('eda_analyze', { path: 'left.csv', analysis: { type: 'rows', columns: ['연월'], filter: [{ column: '연월', op: 'gte', value: '2026-9' }, { column: '연월', op: 'lte', value: '2026-10' }] } });
    assert.match(both.text, /연월 2026-9~2026-10 조건은 기간으로 읽을 수 없는 값의 행을 뺐습니다: '미정'\(1행\)/);
    const chart = await call('build_chart', { type: 'bar', source: { path: 'left.csv', labels: '연월', filter: [{ column: '연월', op: 'gte', value: '2026-9' }] }, series: [{ column: '값' }] });
    assert.match(chart.text, /조건은 기간으로 읽을 수 없는 값의 행을 뺐습니다: '미정'\(1행\)/);
    const latest = await call('eda_analyze', { path: 'left.csv', analysis: { type: 'rows', columns: ['연월'], sort_by: '연월', sort: 'desc', limit: 2 } });
    assert.deepEqual(latest.rows.map(({ values: [value] }) => value), ['2026-10', '2026-9']);
    const joined = await call('eda_analyze', { path: 'codes.csv', join: { path: 'names.csv', on: '코드', columns: ['수량'], filter: [{ column: '코드', op: 'eq', value: '2026-1' }] }, analysis: { type: 'rows', columns: ['코드', '수량'] } });
    assert.deepEqual(joined.rows.map(({ values }) => values), [['2026-1', '7'], ['2026-01', '']]);
    // A comparison of periods lacks its column, not the label.
    const change = await call('suggest_chart', { path: 'sites.csv', goal: 'change', label: '시설', values: ['용량'] });
    assert.deepEqual(change.needs, ['period.column']);
    assert.match(change.text, /여기서는 수로 읽었습니다\. 연월이면 period\.column에 이 열을 주세요\./);
    // A goal without a label, or a call that has named the label and the values, leaves nothing to ask.
    for (const settled of [{ goal: 'distribution', values: ['용량'] }, { goal: 'compare', label: '시설', values: ['용량'] }]) assert.doesNotMatch((await call('suggest_chart', { path: 'sites.csv', ...settled })).text, /읽힙니다/);
});

test('numbers that are no months are compared as numbers', async () => {
    assert.deepEqual(await picked(table(['1999.5', '2000', '2000.5', '4521.7'], '금액'), 'gte', '2000'), ['2000', '2000.5', '4521.7']);
    // All of them could be months. Up to 2000 is still an amount.
    const amounts = table(['1985.2', '2000.5', '2007.3', '2011.7'], '금액');
    assert.deepEqual(await picked(amounts, 'lte', '2000'), ['1985.2']);
    assert.deepEqual(await picked(amounts, 'gte', '2007.3'), ['2007.3', '2011.7']);
    assert.deepEqual(await picked(table(['2024', '2025', '2026'], '연도'), 'gte', '2025'), ['2025', '2026']);
    assert.deepEqual(await picked(table(['가', '나', '다'], '품목'), 'gte', '나'), ['나', '다']);
    // Text beside the numbers of an amount column is compared as before.
    assert.deepEqual(await picked(table(['1950', '2100', '별도'], '금액'), 'lte', '2026'), ['1950']);
});

test('rows and charts are sorted by the period', async () => {
    const files = {
        'months.csv': '기준월,시설,값\n2026.12,다,4\n2026.10,나,3\n2026.9,가,2\n2027.1,라,5',
        'written.csv': '월,값\n10월,3\n9월,2\n12월,4\n8월,1'
    };
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(buildPlugin(), 'ko').exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, 'ko');
    const call = async (name, args) => (await tools.callTool(name, args, {})).structuredContent;
    const rows = async (path, column, sort) => Array.from((await call('eda_analyze', { path, analysis: { type: 'rows', columns: [column], sort_by: column, sort } })).rows, ({ values: [value] }) => value);
    assert.deepEqual(await rows('months.csv', '기준월', 'asc'), ['2026.9', '2026.10', '2026.12', '2027.1']);
    assert.deepEqual(await rows('written.csv', '월', 'desc'), ['12월', '10월', '9월', '8월']);
    const chart = await call('build_chart', { type: 'bar', source: { path: 'months.csv', labels: '시설', sort: { column: '기준월', order: 'asc' } }, series: [{ column: '값' }] });
    assert.deepEqual([...JSON.parse(chart.staticBlock.split('\n')[1]).labels], ['가', '나', '다', '라']);
    const total = await call('eda_analyze', { path: 'months.csv', analysis: { type: 'summary', columns: ['값'], filter: [{ column: '기준월', op: 'gte', value: '2026.10' }] } });
    assert.equal(total.statistics.sum, 12);
    // A range that no value meets says what the column holds.
    const { content: [{ text }] } = await tools.callTool('eda_analyze', { path: 'written.csv', analysis: { type: 'summary', columns: ['값'], filter: [{ column: '월', op: 'gte', value: '2026-09' }] } }, {});
    assert.match(text, /월 2026-09 이상에 맞는 값이 없습니다\. 있는 값: 10월, 9월, 12월, 8월\./);
});
