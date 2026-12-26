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
    'alike.csv': '품목,금액 ,금_액\n가,1,2\n나,3,4\n다,5,6',
    'latin.csv': 'Month,Group,Value\nJan,A,10\nJan,A,30\nFeb,B,5',
    'people.csv': '이름,나이,점수\n갑,31,70\n을,42,80\n병,55,90',
    'loads.csv': '순번,하중,변위\n1,10,0.1\n2,20,0.3\n3,30,0.7',
    'projects.csv': '과제,담당,예산\n가,갑,10\n나,을,20\n다,병,30\n라,갑,40',
    'exports.csv': `연월,수출_억달러,수입_억달러,비고\n${['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'].map((month, i) => [month, [120.5, 118.2, 120.5, 131.4, 139][i], [80, 78.5, 81.2, 81.2, 90.1][i], ''].join()).join('\n')}`,
    'late.csv': '연도,A,B\n2025,20,미정\n2026,10,8\n2027,20,4\n2028,30,2',
    'holes.csv': '연도,A,B\n2026,10,8\n2027,,4\n2028,30,2\n2029,40,3\n2030,50,5',
    'shared.csv': '연도,A,B\n2024,10,2\n2025,10,7\n2026,30,4\n2027,40,3',
    'unpaired.csv': '연도,A,B\n2024,10,2\n2025,10,\n2026,30,4\n2027,40,3',
    'days.csv': `날짜,A,B\n${Array.from({ length: 201 }, (_, i) => `${new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)},${i + 10},${i % 15 + 1}`).join('\n')}`,
    'gap.csv': '연도,A,B\n2026,10,8\n2027,20,\n2028,30,2',
    'value.csv': '연도,value,B\n2026,10,8\n2027,20,4\n2028,30,2',
    'units.csv': '연도,비율,금액\n2026,10%,8\n2027,20%,4\n2028,30%,2',
    'fiscal.csv': '이름,FY,B\n갑,2028,2\n을,2026,8\n병,2027,4',
    'plants.csv': '공장,연도,계획_톤,실적_톤\n동,2026,10,9\n동,2027,12,13\n서,2026,20,18\n서,2027,24,25'
};
const provider = (locale = 'ko') => {
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale);
    return async (args, name = 'build_chart', turnId = 'first') => {
        const result = JSON.parse(JSON.stringify(await tools.callTool(name, args, { caller: { conversationId: 'one', turnId } })));
        return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent };
    };
};
const amounts = (more = {}, source = {}) => ({ type: 'line', source: { path: 'power.csv', ...source, analysis: { type: 'aggregate', columns: ['필요전력_GW', '확보전력_GW'], function: 'sum', ...more } } });
const drawn = result => { assert.equal(result.error, false, result.text); const block = JSON.parse(result.data.staticBlock.split('\n')[1]); return { labels: block.labels, series: block.series.map(({ name, values }) => [name, values]) }; };
// The calls that a text offers, ready to be sent.
const offered = text => text.match(/(?:type:"scatter",)?source:\{.*\},series:\[.*\]$/gm).map(call => JSON.parse(`{${call.replace(/^type:/, '"type":').replace('source:{', '"source":{').replace(',series:[', ',"series":[')}}`));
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

test('names that differ from the header in marks only are read as the header', async () => {
    const columns = ['필요전력(GW)', '확보전력(GW)'], named = columns.map(name => ({ column: 'value', name })), call = provider();
    for (const series of [undefined, named]) {
        const read = await call({ ...amounts({ columns }, { labels: '연도' }), ...(series ? { series } : {}) });
        assert.deepEqual(drawn(read), { labels: years, series: [['필요전력_GW', needed], ['확보전력_GW', secured]] });
        assert.match(read.text, /열 이름을 표에 적힌 대로 읽었습니다: 필요전력\(GW\) → 필요전력_GW, 확보전력\(GW\) → 확보전력_GW/);
    }
    // The result given twice wants two series: it is asked back, also the second time, and never drawn as one line twice.
    for (const _ of [1, 2]) {
        const asked = await call({ ...amounts({ columns }), series: named });
        assert.equal(asked.error, true);
        const [both] = offered(asked.text);
        assert.deepEqual(both.source.labels, '연도');
        assert.deepEqual(both.series, [{ column: '필요전력_GW' }, { column: '확보전력_GW' }]);
    }
    const summary = await call({ path: 'stock.csv', analysis: { type: 'aggregate', columns: ['품목', '재고 일수'], function: 'max', filter: [{ column: ' 주 차', op: 'eq', value: '2026-W45' }] } }, 'eda_analyze');
    assert.match(summary.text, /열 이름을 표에 적힌 대로 읽었습니다: 재고 일수 → 재고일수, 주 차 → 주차\./);
    assert.equal(summary.data.groups?.length ?? summary.data.rows?.length, 3);
    const grouped = await call({ path: 'stock.csv', analysis: { type: 'summary', columns: ['재고일수'], by: '품 목' } }, 'eda_analyze');
    assert.match(grouped.text, /열 이름을 표에 적힌 대로 읽었습니다: 품 목 → 품목/);
    // In series, value is the result of the analysis also where a header is called Value.
    const result = await call({ type: 'bar', source: { path: 'latin.csv', analysis: { type: 'aggregate', columns: ['Group', 'value'], function: 'sum' } }, series: [{ column: 'value' }] });
    assert.deepEqual(drawn(result), { labels: ['A', 'B'], series: [['Value', [40, 5]]] });
    // Two headers with the same letters, or none: refused as before.
    for (const name of ['금 액', '수량']) assert.match((await call({ path: 'alike.csv', analysis: { type: 'summary', columns: [name] } }, 'eda_analyze')).text, /모르는 열/);
});

test('one result column in two series of an aggregate is refused with the call that splits by item', async () => {
    const twice = await provider()({ type: 'bar', source: { path: 'stock.csv', analysis: { type: 'aggregate', columns: ['품목', '재고일수'], function: 'mean' } }, series: [{ column: 'value', name: '앞' }, { column: 'value', name: '뒤' }] });
    assert.equal(twice.error, true);
    assert.match(twice.text, /series\[0\]과 series\[1\]의 열이 같아\(value\) 같은 값이 두 번 그려집니다.*"type":"pivot","columns":\["<가로축 열>","품목","재고일수"\],"function":"mean"/);
    // Neither another axis nor another mark makes it something else. A pivot does not add up by itself, so the call says how.
    const build = (type, series, analysis = {}) => provider()({ type, source: { path: 'latin.csv', analysis: { type: 'aggregate', columns: ['Group', 'Value'], ...analysis } }, series });
    for (const [type, more] of [['bar', { secondary: true }], ['combo', { kind: 'line' }]]) {
        const again = await build(type, [{ column: 'value', name: '앞' }, { column: 'value', name: '뒤', ...more }]);
        assert.match(again.text, /같은 값이 두 번 그려집니다.*"columns":\["<가로축 열>","Group","Value"\],"function":"sum"/);
    }
    const count = await build('bar', [{ column: 'value', name: '앞' }, { column: 'value', name: '뒤' }], { columns: ['Group'], function: 'count' });
    assert.match(count.text, /"columns":\["<가로축 열>","Group"\],"function":"count"/);
    // Bars with a line over the same values, under one name or none, may be meant.
    assert.deepEqual(drawn(await build('combo', [{ column: 'value' }, { column: 'value', kind: 'line' }])).series.map(([, values]) => values), [[40, 5], [40, 5]]);
});

test('where no column names the rows alone, the correction groups by one that several rows share', async () => {
    const filter = [{ column: '연도', op: 'lte', value: '2027' }], args = { type: 'bar', source: { path: 'plants.csv', analysis: { type: 'aggregate', columns: ['계획_톤', '실적_톤'], function: 'sum', filter } } };
    const call = provider(), asked = await call(args);
    assert.match(asked.text, /- 연도별로 묶은 차트\(값 열은 하나만\): source:\{"path":"plants\.csv","analysis":\{"type":"aggregate","columns":\["연도","실적_톤"\],"function":"sum","filter":\[/);
    assert.deepEqual(drawn(await provider()({ type: 'bar', ...offered(asked.text)[0] })).series, [['실적_톤', [38, 27]]]);
    assert.equal((await call(args)).error, false);
    // The axis that the call names is kept; as it stands the call cannot be drawn. What an aggregate does not take is left out.
    const named = { ...args, source: { ...args.source, labels: '공장', sort: { column: '실적_톤', order: 'desc' } } };
    for (let i = 0; i < 2; i++) {
        const refused = await call(named);
        assert.match(refused.text, /- 공장별로 묶은 차트\(값 열은 하나만\)/);
        assert.deepEqual(drawn(await provider()({ type: 'bar', ...offered(refused.text)[0] })), { labels: ['서', '동'], series: [['실적_톤', [43, 22]]] });
    }
    assert.match((await provider('en')(args)).text, /- grouped by 연도, with one value column: source:/);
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
    const [together, across] = offered(asked.text);
    assert.match(asked.text, /- 연도별로 필요전력_GW 열과 확보전력_GW 열을 함께 보는 차트: source:/);
    assert.deepEqual(drawn(await provider()({ type: 'line', ...together })), { labels: years, series: [['필요전력_GW', needed], ['확보전력_GW', secured]] });
    assert.match(asked.text, /- 필요전력_GW 열의 숫자\(1\.9, 2\.8, 3\.9 …\)를 범주 자리에 놓고 확보전력_GW 열 하나를 보는 차트: source:/);
    const against = drawn(await provider()({ type: 'line', ...across }));
    assert.deepEqual([against.labels, against.series[0][1]], [['1.9', '2.8', '3.9', '5'], secured]);
    // The same call again means it, for the turn of the user in which it was asked.
    assert.deepEqual(drawn(await call(amounts())).series, [['확보전력_GW', [3.6, 3, 2.4, 1.8]]]);
    assert.equal((await call(amounts(), 'build_chart', 'second')).error, true);
    assert.match((await provider('en')(amounts())).text, /- 필요전력_GW and 확보전력_GW together, by 연도: source:.*\n- 확보전력_GW alone, with the numbers of 필요전력_GW \(1\.9, 2\.8, 3\.9 …\) as the categories: source:/);
    // Two series cannot come out of one aggregate, so the call stays refused, and their names stay in the correction.
    const both = { ...amounts(), series: [{ column: '필요전력_GW', name: '필요 전력' }, { column: '확보전력_GW', name: '확보 전력' }] };
    for (let i = 0; i < 2; i++) {
        const refused = await call(both);
        assert.match(refused.text, /series:\[\{"column":"필요전력_GW","name":"필요 전력"\},\{"column":"확보전력_GW","name":"확보 전력"\}\]/);
    }
});

test('amounts that repeat now and then are still amounts', async () => {
    const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'], out = [120.5, 118.2, 120.5, 131.4, 139], into = [80, 78.5, 81.2, 81.2, 90.1];
    const args = { type: 'line', source: { path: 'exports.csv', analysis: { type: 'aggregate', columns: ['수출_억달러', '수입_억달러'], function: 'sum' } } };
    const asked = await provider()(args), [together, across] = offered(asked.text);
    assert.match(asked.text, /수출_억달러 열은 5행에 값이 4가지인 숫자라 묶이는 행이 거의 없습니다\. 사용자가/);
    assert.deepEqual(drawn(await provider()({ type: 'line', ...together })), { labels: months, series: [['수출_억달러', out], ['수입_억달러', into]] });
    assert.match(asked.text, /- 가로축에 수출_억달러 열, 세로축에 수입_억달러 열을 놓은 점 차트: type:"scatter",source:/);
    const points = await provider()({ ...args, ...across });
    assert.equal(points.error, false, points.text);
    assert.deepEqual(JSON.parse(points.data.staticBlock.split('\n')[1]).series.map(({ x, values }) => [x, values]), [[out, into]]);
    assert.deepEqual(drawn(await provider()({ ...args, source: { ...args.source, labels: '연월' } })), { labels: months, series: [['수출_억달러', out], ['수입_억달러', into]] });
    assert.match((await provider('en')(args)).text, /수출_억달러 is a number column with 4 values in 5 rows, so hardly any rows are put together\. Choose[^]*\n- a scatter chart with 수출_억달러 on the horizontal and 수입_억달러 on the vertical axis: type:"scatter",source:/);
    // Only the rows that are drawn count: the note in the year before is not a number.
    const late = { type: 'bar', source: { path: 'late.csv', labels: '연도', filter: [{ column: '연도', op: 'gte', value: '2026' }], analysis: { type: 'aggregate', columns: ['A', 'B'], function: 'sum' } } };
    assert.deepEqual(drawn(await provider()(late)), { labels: ['2026', '2027', '2028'], series: [['A', [10, 20, 30]], ['B', [8, 4, 2]]] });
});

test('a call that knows its categories is drawn without a question', async () => {
    const plain = (path, columns, more = {}) => ({ type: 'bar', source: { path, analysis: { type: 'aggregate', columns, function: 'sum', ...more } } });
    // The result of the aggregate is named: so do the arguments that come with a chart of a note.
    const saved = await provider()({ ...amounts(), series: [{ column: 'value' }] });
    assert.deepEqual(drawn(saved).labels, ['5', '3.9', '2.8', '1.9']);
    assert.equal((await provider()({ ...plain('value.csv', ['value', 'B']), series: [{ column: 'value' }] })).error, false);
    assert.equal((await provider()({ ...plain('power.csv', ['필요전력_GW', '확보전력_GW']), type: 'line', series: [{ column: 'value' }, { column: 'share', secondary: true }] })).error, false);
    // A ranking, years under another name, and units that share no axis.
    assert.deepEqual(drawn(await provider()(plain('power.csv', ['필요전력_GW', '확보전력_GW'], { sort: 'asc', limit: 1 }))).labels, ['1.9']);
    assert.match((await provider()(amounts({ limit: 2 }, { labels: '연도' }))).text, /source\.analysis와 함께 쓸 수 없는 source 키: labels/);
    assert.equal((await provider()(plain('fiscal.csv', ['FY', 'B']))).error, false);
    assert.equal((await provider()(plain('units.csv', ['비율', '금액']))).error, false);
    // A name for the one column that is drawn stays with it.
    const [, across] = offered((await provider()({ ...amounts(), series: [{ column: '확보전력_GW', name: '확보 전력' }] })).text);
    assert.deepEqual(across.series, [{ column: '확보전력_GW', name: '확보 전력' }]);
    const [, falling] = offered((await provider()(amounts({ sort: 'desc' }))).text);
    assert.deepEqual(drawn(await provider()({ type: 'bar', ...falling })).series[0][1], [3.6, 3, 2.4, 1.8]);
    // A row without one of the two is in no group, and stays out of the scatter chart.
    const holes = await provider()({ type: 'line', source: { path: 'holes.csv', analysis: { type: 'aggregate', columns: ['A', 'B'], function: 'sum' } } });
    assert.match(holes.text, /A 열은 행마다 값이 다른 숫자라 묶이는 행이 없습니다\./);
    for (const [i, call] of offered(holes.text).entries()) assert.equal((await provider()({ type: 'line', ...call })).error, false, `the offered call ${i + 1}`);
});

test('the offered calls keep what they can and can be sent as they are', async () => {
    const aggregate = (path, more = {}) => ({ type: 'bar', source: { path, analysis: { type: 'aggregate', columns: ['A', 'B'], function: 'sum', ...more } } });
    // Two rows share an amount.
    const args = { ...aggregate('shared.csv'), series: [{ column: 'B', name: '실제', color: '#c00000', secondary: true }] }, asked = await provider()(args);
    assert.match(asked.text, /A 열은 4행에 값이 3가지인 숫자라 묶이는 행이 거의 없습니다\./);
    assert.equal(asked.text.split('\n- ').length, 3);
    const [, across] = offered(asked.text);
    assert.deepEqual(across.series, [{ column: 'B', name: '실제', color: '#c00000' }]);
    assert.equal((await provider()({ ...args, ...across })).error, false);
    assert.match((await provider('en')(args)).text, /with 3 values in 4 rows, so hardly any rows are put together/);
    // A row without B is in none of the groups, while its A still stands twice in the column.
    const gap = await provider()(aggregate('unpaired.csv'));
    assert.match(gap.text, /A 열은 행마다 값이 다른 숫자라[^]*점 차트: type:"scatter"/);
    // The name goes along to the chart that groups by a label.
    const [grouped] = offered((await provider()({ type: 'bar', source: { path: 'plants.csv', analysis: { type: 'aggregate', columns: ['계획_톤', '실적_톤'], function: 'max' } }, series: [{ column: '실적_톤', name: '실적' }] })).text);
    assert.deepEqual(grouped.series, [{ column: 'value', name: '실적' }]);
    // More rows than the offered charts take.
    assert.match((await provider()(aggregate('days.csv'))).text, /고른 행이 201개인데 아래 차트는 200행까지 그리므로 source\.filter로 행을 줄이세요\./);
    assert.match((await provider('en')(aggregate('days.csv'))).text, /201 rows are selected and the charts below take up to 200, so narrow the rows with source\.filter\./);
    // A call that names its axis says what it draws: unlike units are its own choice.
    const units = await provider()({ type: 'line', source: { path: 'units.csv', labels: '연도', analysis: { type: 'aggregate', columns: ['비율', '금액'], function: 'sum' } }, series: [{ column: '비율' }, { column: '금액', secondary: true }] });
    assert.equal(units.error, false, units.text);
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
    const gap = await provider()({ path: 'gap.csv', analysis: { type: 'aggregate', columns: ['A', 'B'], function: 'sum' } }, 'eda_analyze');
    assert.match(gap.text, /묶인 행이 없습니다\(2행이 2그룹\)/);
    const often = locale => provider(locale)({ path: 'exports.csv', analysis: { type: 'aggregate', columns: ['수출_억달러', '수입_억달러'], function: 'sum' } }, 'eda_analyze');
    assert.match((await often()).text, /수출_억달러 열은 값이 거의 겹치지 않는 숫자라 묶인 행이 거의 없습니다\(5행이 4그룹\)/);
    assert.match((await often('en')).text, /whose values hardly repeat, so hardly any rows were put together \(5 rows, 4 groups\)/);
    const plants = await provider()({ path: 'plants.csv', analysis: { type: 'aggregate', columns: ['계획_톤', '실적_톤'] } }, 'eda_analyze');
    assert.match(plants.text, /연도별로 묶으려면 columns \["연도","실적_톤"\]로, 열마다의 합계·평균은 type summary에/);
    assert.match((await provider('en')({ path: 'plants.csv', analysis: { type: 'aggregate', columns: ['계획_톤', '실적_톤'] } }, 'eda_analyze')).text, /To group by 연도 use columns/);
    const years = await ask(['연도', '확보전력_GW']);
    assert.ok(years.data.chartArgs);
    assert.doesNotMatch(years.text, /묶인 행이 없습니다/);
});
