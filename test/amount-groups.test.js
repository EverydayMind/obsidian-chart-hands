'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const years = ['2026', '2027', '2028', '2029'];
const files = {
    'power.csv': `연도,필요전력_GW,확보전력_GW,부족_GW\n${years.map((year, i) => [year, [1.9, 2.8, 3.9, 5][i], [1.8, 2.4, 3, 3.6][i], [0.1, 0.4, 0.9, 1.4][i]].join()).join('\n')}`,
    'stock.csv': `주차,품목,단가,재고일수\n${['2026-W43', '2026-W44', '2026-W45'].flatMap((week, i) => [['구리', 41 - i, 5], ['니켈', 50 - i, 9], ['리튬', 60 + i, 13]].map(([name, days, price]) => [week, name, price, days].join())).join('\n')}`,
    'floors.csv': '층,면적\n1,120\n2,110\n3,90',
    'people.csv': '이름,나이,점수\n갑,31,70\n을,42,80\n병,55,90',
    'loads.csv': '순번,하중,변위\n1,10,0.1\n2,20,0.3\n3,30,0.7',
    'projects.csv': '과제,담당,예산\n가,갑,10\n나,을,20\n다,병,30\n라,갑,40',
    'plants.csv': '공장,연도,계획_톤,실적_톤\n동,2026,10,9\n동,2027,12,13\n서,2026,20,18\n서,2027,24,25'
};
const provider = (locale = 'ko') => {
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale);
    return async (args, name = 'build_chart') => {
        const result = JSON.parse(JSON.stringify(await tools.callTool(name, args, { caller: { conversationId: 'one' } })));
        return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent };
    };
};
const amounts = (more = {}, source = {}) => ({ type: 'line', source: { path: 'power.csv', ...source, analysis: { type: 'aggregate', columns: ['필요전력_GW', '확보전력_GW'], function: 'sum', ...more } } });
const drawn = result => { assert.equal(result.error, false, result.text); const block = JSON.parse(result.data.staticBlock.split('\n')[1]); return { labels: block.labels, series: block.series.map(({ name, values }) => [name, values]) }; };
const needed = [1.9, 2.8, 3.9, 5], secured = [1.8, 2.4, 3, 3.6];

test('two columns of amounts beside a label column are drawn along it, one series each', async () => {
    for (const args of [amounts({}, { labels: '연도' }), { ...amounts({}, { x: '연도' }), series: [{ column: 'value' }] }]) {
        const read = await provider()(args);
        assert.deepEqual(drawn(read), { labels: years, series: [['필요전력_GW', needed], ['확보전력_GW', secured]] });
        assert.match(read.text, /필요전력_GW 열과 확보전력_GW 열은 둘 다 숫자라 연도별로 계열 하나씩 그렸습니다\(source\.analysis \{.*\}는 뺐습니다\)/);
    }
    const own = await provider()({ ...amounts({ filter: [{ column: '연도', op: 'gte', value: '2027' }] }, { labels: '연도' }), series: [{ column: '확보전력_GW', name: '확보' }, { column: '필요전력_GW', name: '필요' }] });
    assert.deepEqual(drawn(own), { labels: years.slice(1), series: [['확보', secured.slice(1)], ['필요', needed.slice(1)]] });
    assert.match((await provider('en')(amounts({}, { labels: '연도' }))).text, /are both number columns, so each is drawn as a series by 연도 \(dropped source\.analysis/);
    // Only one of the two is named: whether the other is wanted is not said, and the correction shows both.
    const one = await provider()({ ...amounts({}, { labels: '연도' }), series: [{ column: '확보전력_GW' }] });
    assert.match(one.text, /"labels":"연도"\},series:\[\{"column":"필요전력_GW"\},\{"column":"확보전력_GW"\}\]$/m);
});

test('where no column names the rows alone, the correction groups by one that several rows share', async () => {
    const filter = [{ column: '연도', op: 'lte', value: '2027' }], args = { type: 'bar', source: { path: 'plants.csv', analysis: { type: 'aggregate', columns: ['계획_톤', '실적_톤'], function: 'sum', filter } } };
    const call = provider(), asked = await call(args);
    assert.match(asked.text, /- 연도별로 묶은 차트\(값 열은 하나만\): source\.analysis:\{"type":"aggregate","columns":\["연도","실적_톤"\],"function":"sum","filter":\[/);
    const analysis = JSON.parse(asked.text.match(/source\.analysis:(\{.*?\]\})/)[1]);
    assert.deepEqual(drawn(await call({ type: 'bar', source: { path: 'plants.csv', analysis } })).series, [['실적_톤', [38, 27]]]);
    assert.equal((await call(args)).error, false);
    // The axis that the call names is kept; as it stands the call cannot be drawn.
    const named = { ...args, source: { ...args.source, labels: '공장' } };
    for (let i = 0; i < 2; i++) assert.match((await call(named)).text, /- 공장별로 묶은 차트\(값 열은 하나만\): source\.analysis:\{"type":"aggregate","columns":\["공장","실적_톤"\].*\. source의 labels와 x는 뺍니다$/m);
    assert.match((await provider('en')(args)).text, /- grouped by 연도, with one value column: source\.analysis/);
    assert.match((await provider('en')(named)).text, /Leave out labels and x of source$/m);
});

test('the items of a category column beside a label column become a series each', async () => {
    const args = { type: 'line', source: { path: 'stock.csv', labels: '주차', analysis: { type: 'aggregate', columns: ['품목', '재고일수'], function: 'mean', filter: ['구리', '니켈'].map(value => ({ column: '품목', op: 'eq', value })) } } };
    const read = await provider()(args);
    assert.deepEqual(drawn(read), { labels: ['2026-W43', '2026-W44', '2026-W45'], series: [['구리', [41, 40, 39]], ['니켈', [50, 49, 48]]] });
    assert.match(read.text, /source\.labels의 주차 열을 가로축으로, 품목 열의 항목마다 계열 하나로 읽었습니다: source\.analysis \{"type":"pivot","columns":\["주차","품목","재고일수"\]/);
    assert.match((await provider('en')(args)).text, /as the axis and each item of 품목 as a series/);
    // Time belongs on the axis, and people do not cross with the projects of one person each.
    const swapped = { type: 'line', source: { path: 'stock.csv', labels: '품목', analysis: { type: 'aggregate', columns: ['주차', '재고일수'], function: 'mean' } } };
    const single = { type: 'bar', source: { path: 'projects.csv', labels: '과제', analysis: { type: 'aggregate', columns: ['담당', '예산'], function: 'sum' } } };
    for (const args of [swapped, single]) assert.match((await provider()(args)).text, /source\.analysis와 함께 쓸 수 없는 source 키: labels/);
});

test('amounts as the categories are questioned once, with a call for each of the two charts', async () => {
    const call = provider(), asked = await call(amounts());
    assert.equal(asked.error, true);
    assert.match(asked.text, /필요전력_GW 열은 행마다 값이 다른 숫자라 묶이는 행이 없습니다\. 사용자가 바란 차트를 골라/);
    const [together, across] = asked.text.match(/source:\{.*?\},series:\[.*?\]/g).map(text => JSON.parse(`{${text.replace('source:', '"source":').replace(',series:', ',"series":')}}`));
    assert.match(asked.text, /- 연도별로 필요전력_GW 열과 확보전력_GW 열을 함께 보는 차트: source:/);
    assert.deepEqual(drawn(await provider()({ type: 'line', ...together })), { labels: years, series: [['필요전력_GW', needed], ['확보전력_GW', secured]] });
    assert.match(asked.text, /- 필요전력_GW 열의 숫자\(1\.9, 2\.8, 3\.9 …\)를 범주 자리에 놓고 확보전력_GW 열 하나를 보는 차트: source:/);
    const against = drawn(await provider()({ type: 'line', ...across }));
    assert.deepEqual([against.labels, against.series[0][1]], [['1.9', '2.8', '3.9', '5'], secured]);
    // The same call again means it.
    assert.deepEqual(drawn(await call(amounts())).series, [['확보전력_GW', [3.6, 3, 2.4, 1.8]]]);
    assert.match((await provider('en')(amounts())).text, /- 필요전력_GW and 확보전력_GW together, by 연도: source:.*\n- 확보전력_GW alone, with the numbers of 필요전력_GW \(1\.9, 2\.8, 3\.9 …\) as the categories: source:/);
    // Two series cannot come out of one aggregate, so the call stays refused, and their names stay in the correction.
    const both = { ...amounts(), series: [{ column: '필요전력_GW', name: '필요 전력' }, { column: '확보전력_GW', name: '확보 전력' }] };
    for (let i = 0; i < 2; i++) {
        const refused = await call(both);
        assert.match(refused.text, /series:\[\{"column":"필요전력_GW","name":"필요 전력"\},\{"column":"확보전력_GW","name":"확보 전력"\}\]/);
    }
});

test('numbers that are the categories are drawn as they were', async () => {
    const grouped = (path, columns, more = {}) => ({ type: 'bar', source: { path, analysis: { type: 'aggregate', columns, function: 'sum', sort: 'original', ...more } } });
    // No other column names the rows; a running number does not; a repeated number groups; a number in the labels is meant.
    assert.deepEqual(drawn(await provider()(grouped('floors.csv', ['층', '면적']))).labels, ['1', '2', '3']);
    assert.deepEqual(drawn(await provider()(grouped('loads.csv', ['하중', '변위']))).labels, ['10', '20', '30']);
    assert.deepEqual(drawn(await provider()(grouped('stock.csv', ['단가', '재고일수']))).labels, ['5', '9', '13']);
    assert.deepEqual(drawn(await provider()({ ...grouped('people.csv', ['나이', '점수']), source: { ...grouped('people.csv', ['나이', '점수']).source, labels: '나이' } })).labels, ['31', '42', '55']);
    assert.equal((await provider()(grouped('people.csv', ['나이', '점수']))).error, true);
    assert.equal((await provider()(grouped('people.csv', ['이름', '점수']))).error, false);
});

test('eda_analyze says that nothing was grouped and offers no chart of it', async () => {
    const ask = (columns, locale) => provider(locale)({ path: 'power.csv', analysis: { type: 'aggregate', columns, function: 'sum' } }, 'eda_analyze');
    const result = await ask(['필요전력_GW', '확보전력_GW']);
    assert.equal(result.error, false);
    assert.match(result.text, /필요전력_GW 열은 행마다 값이 다른 숫자라 묶인 행이 없습니다\(4행이 4그룹\)\. 연도별 값은 type rows에 columns \["연도","필요전력_GW","확보전력_GW"\]로/);
    assert.equal(result.data.chartArgs, undefined);
    assert.match((await ask(['필요전력_GW', '확보전력_GW'], 'en')).text, /no rows were put together \(4 rows, 4 groups\)/);
    const plants = await provider()({ path: 'plants.csv', analysis: { type: 'aggregate', columns: ['계획_톤', '실적_톤'] } }, 'eda_analyze');
    assert.match(plants.text, /연도별로 묶으려면 columns \["연도","실적_톤"\]로, 열마다의 합계·평균은 type summary에/);
    assert.match((await provider('en')({ path: 'plants.csv', analysis: { type: 'aggregate', columns: ['계획_톤', '실적_톤'] } }, 'eda_analyze')).text, /To group by 연도 use columns/);
    const years = await ask(['연도', '확보전력_GW']);
    assert.ok(years.data.chartArgs);
    assert.doesNotMatch(years.text, /묶인 행이 없습니다/);
});
