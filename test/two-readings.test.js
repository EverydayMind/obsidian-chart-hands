const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

// Values such as 2007.3 are amounts or months. The place of a column in the call decides; without one a result says that both readings are open.
const QUARTERS = ['2007.3', '2007.6', '2007.9', '2007.12'];
const files = {
    'amounts.csv': '지역,매출액(백만원)\n서울,2007.3\n부산,1985.2\n대구,2011.7\n광주,1992.4\n대전,2003.9',
    'years.csv': '연도,금액\n2021,1985.2\n2022,2007.3\n2023,2011.7\n2024,2045.1\n2025,2033.6',
    'quarters.csv': `구분,금액\n${QUARTERS.map((month, i) => `${month},${120 + i}`).join('\n')}`,
    'grid.csv': `지역,구분,금액\n${['서울', '부산', '대구'].flatMap((name, a) => QUARTERS.map((month, b) => `${name},${month},${10 * (a + 1) + b}`)).join('\n')}`,
    'sites.csv': '시설,준공,용량\n가,2007.3,120\n나,1985.2,80\n다,2011.7,200\n라,1998.11,150',
    'swapped.csv': '금액,구분\n1985.2,2007.3\n2007.3,2007.6\n2011.7,2007.9\n1999.1,2007.12',
    'wide.csv': '품목,전월,당월\n반도체,2007.3,1985.2\n자동차,1950.4,2011.7\n선박,2020.8,2033.6',
    'whole.csv': '품목,8월,9월\n반도체,1950,2010\n자동차,1975,2020\n선박,1988,2031',
    'row.csv': '구분,금액\n2007.1,5\n2007.2,6\n2007.3,7',
    'digits.csv': '구분,지역,금액\n2007.03,가,5\n2007.06,나,6\n2007.12,다,7',
    'dates.csv': '시점,지역,금액\n2007.3,가,5\n2008.7,나,6\n2006.12,다,7',
    'deals.csv': '지역,거래액\n서울,2007.3\n서울,1985.2\n부산,2011.7\n부산,1992.4\n대구,2003.9'
};
const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
const provider = (locale = 'ko') => {
    const { exports } = loadHarness(buildPlugin(), locale);
    const tools = exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale);
    return async (name, args) => {
        const { isError, content, structuredContent } = await tools.callTool(name, args, { caller: { conversationId: Math.random().toString() } });
        return { error: Boolean(isError), text: content[0].text, ...JSON.parse(JSON.stringify(structuredContent ?? {})) };
    };
};
const first = ({ candidates: [candidate] }) => candidate?.build;
const roles = async (path, places) => {
    const { inspectColumn, inspectColumns } = await import('../src/column-roles.js');
    const [head, ...rows] = files[path].split('\n').map(line => line.split(',')), dataset = { headers: head, rows };
    const all = inspectColumns(dataset, places);
    head.forEach((_, i) => assert.equal(inspectColumn(dataset, i, places).role, all[i].role));
    return Object.fromEntries(all.map(({ name, role, twoReadings }) => [name, twoReadings ? `${role}?` : role]));
};

test('a column that can be months or amounts begins as the axis only where the other columns leave it open', async () => {
    assert.deepEqual(await roles('amounts.csv'), { 지역: 'category', '매출액(백만원)': 'numeric?' });
    assert.deepEqual(await roles('years.csv'), { 연도: 'period', 금액: 'numeric?' });
    assert.deepEqual(await roles('quarters.csv'), { 구분: 'period?', 금액: 'numeric' });
    assert.deepEqual(await roles('grid.csv'), { 지역: 'category', 구분: 'period?', 금액: 'numeric' });
    assert.deepEqual(await roles('sites.csv'), { 시설: 'category', 준공: 'numeric?', 용량: 'numeric' });
    // Of two such columns the one that runs from the first row to the last is the axis, wherever it stands.
    assert.deepEqual(await roles('swapped.csv'), { 금액: 'numeric?', 구분: 'period?' });
    assert.deepEqual(await roles('deals.csv'), { 지역: 'category', 거래액: 'numeric?' });
    // 전월 and 8월 name one month: its amounts stand below them.
    assert.deepEqual(await roles('wide.csv'), { 품목: 'category', 전월: 'numeric?', 당월: 'numeric?' });
    assert.deepEqual(await roles('whole.csv'), { 품목: 'category', '8월': 'numeric', '9월': 'numeric' });
    // Months in a row, months in two digits and a header that says so leave nothing open.
    assert.deepEqual(await roles('row.csv'), { 구분: 'period', 금액: 'numeric' });
    assert.deepEqual(await roles('digits.csv'), { 구분: 'period', 지역: 'category', 금액: 'numeric' });
    assert.deepEqual(await roles('dates.csv'), { 시점: 'period', 지역: 'category', 금액: 'numeric' });
});

test('the place of the column in the call decides', async () => {
    assert.deepEqual(await roles('sites.csv', { axis: ['준공'] }), { 시설: 'category', 준공: 'period?', 용량: 'numeric' });
    assert.deepEqual(await roles('quarters.csv', { amounts: ['구분'] }), { 구분: 'numeric?', 금액: 'numeric' });
    assert.deepEqual(await roles('swapped.csv', { axis: ['금액'] }), { 금액: 'period?', 구분: 'numeric?' });
    const call = provider();
    const months = await call('suggest_chart', { path: 'sites.csv', goal: 'trend', label: '준공' });
    assert.deepEqual([first(months).source.labels, first(months).series], ['준공', [{ column: '용량' }]]);
    const amounts = await call('suggest_chart', { path: 'amounts.csv', goal: 'compare', values: ['매출액(백만원)'] });
    assert.equal(first(amounts).source.labels, '지역');
    // A row picked by a month places its column as well.
    const picked = await call('suggest_chart', { path: 'grid.csv', goal: 'compare', filter: [{ column: '구분', op: 'eq', value: '2007.12' }] });
    assert.deepEqual([first(picked).source.labels, first(picked).series], ['지역', [{ column: '금액' }]]);
    for (const { text } of [months, amounts, picked]) assert.doesNotMatch(text, /수로도 연월로도/);
    // By month and not by the number, where 2007.12 would stand before 2007.3.
    const { chart } = await call('eda_analyze', { path: 'grid.csv', analysis: { type: 'pivot', columns: ['구분', '지역', '금액'], function: 'sum' } });
    assert.deepEqual(chart.labels, QUARTERS);
    const sorted = source => call('build_chart', { type: 'bar', source, series: [{ column: source.path === 'sites.csv' ? '용량' : '매출액(백만원)' }] });
    const drawn = result => JSON.parse(result.staticBlock.split('\n')[1]).labels;
    assert.deepEqual(drawn(await sorted({ path: 'sites.csv', labels: '준공', sort: { column: '준공' } })), ['1985.2', '1998.11', '2007.3', '2011.7']);
    assert.deepEqual(drawn(await sorted({ path: 'amounts.csv', labels: '지역', sort: { column: '매출액(백만원)' } })), ['대구', '서울', '대전', '광주', '부산']);
    // The only category column stands in for missing labels, although the amounts could be months.
    assert.equal(drawn(await sorted({ path: 'amounts.csv' }))[0], '서울');
});

test('both readings are told with what the months would be and how to give the other one', async () => {
    const call = provider(), english = provider('en');
    const taken = await call('suggest_chart', { path: 'amounts.csv', goal: 'compare' });
    assert.equal(taken.text.split('\n').at(-1), '매출액(백만원) 열의 값(2007.3, 1985.2, 2011.7 …)은 수로도 연월로도 읽힙니다. 연월이면 1985년 2월부터 2011년 7월까지 318개월 가운데 5개 달입니다. 여기서는 수로 읽었습니다. 연월이면 label에 이 열을 주세요.');
    assert.equal(first(taken).source.labels, '지역');
    assert.ok(!('readings' in taken));
    const other = await call('suggest_chart', { path: 'quarters.csv', goal: 'trend' });
    assert.match(other.text, /구분 열의 값\(2007\.3, 2007\.6, 2007\.9 …\)은 수로도 연월로도 읽힙니다\. 연월이면 2007년 3월부터 2007년 12월까지 10개월 가운데 4개 달입니다\. 여기서는 연월로 읽었습니다\. 수이면 values에 이 열을 주세요\.$/);
    assert.equal(first(other).source.labels, '구분');
    assert.match((await english('suggest_chart', { path: 'amounts.csv', goal: 'compare' })).text, /The values of 매출액\(백만원\) \(2007\.3, 1985\.2, 2011\.7 …\) can be numbers or months\. As months they are 5 of the 318 months from February 1985 to July 2011\. They are read as numbers here; if they are months, give it as label\.$/);
    // Without a period column there is no course to draw, and the answer says why the amounts were not taken for one.
    const course = await call('suggest_chart', { path: 'amounts.csv', goal: 'trend' });
    assert.deepEqual([course.candidates, course.needs], [[], ['label']]);
    assert.match(course.text, /여기서는 수로 읽었습니다/);
});

test('the profile of amounts tells no period, and leaves the two readings to the reader', async () => {
    const call = provider(), period = ({ columns }) => columns.filter(column => column.period).map(({ name, period: { first: from, last } }) => [name, from, last]);
    const amounts = await call('eda_profile', { path: 'amounts.csv' });
    assert.deepEqual(period(amounts), []);
    assert.match(amounts.text, /\n매출액\(백만원\) 열의 값\(2007\.3, 1985\.2, 2011\.7 …\)은 수로도 연월로도 읽힙니다\. 연월이면 1985년 2월부터 2011년 7월까지 318개월 가운데 5개 달입니다\.$/);
    assert.deepEqual(period(await call('eda_profile', { path: 'years.csv' })), [['연도', '2021', '2025']]);
    const quarters = await provider('en')('eda_profile', { path: 'quarters.csv' });
    assert.deepEqual(period(quarters), []);
    assert.match(quarters.text, /As months they are 4 of the 10 months from March 2007 to December 2007\.$/);
    for (const path of ['row.csv', 'digits.csv', 'dates.csv', 'whole.csv']) assert.doesNotMatch((await call('eda_profile', { path })).text, /수로도/, path);
    assert.deepEqual(period(await call('eda_profile', { path: 'row.csv' })), [['구분', '2007.1', '2007.3']]);
});

test('a person is told where in the panel the other reading is chosen', async () => {
    const { suggestChart } = await import('../src/suggest.js');
    const readings = (path, locale) => {
        const [headers, ...rows] = files[path].split('\n').map(line => line.split(','));
        return suggestChart({ headers, rows }, { path, goal: 'trend' }, locale, { byShape: true }).readings;
    };
    assert.match(readings('amounts.csv', 'ko')[0], /연월이면 항목 열에서 이 열을 고르세요\.$/);
    assert.match(readings('quarters.csv', 'ko')[0], /수이면 값 열에서 이 열을 고르세요\.$/);
    assert.match(readings('amounts.csv', 'en')[0], /if they are months, choose it as the Label column\.$/);
    assert.match(readings('quarters.csv', 'en')[0], /if they are numbers, tick it under Value columns\.$/);
});
