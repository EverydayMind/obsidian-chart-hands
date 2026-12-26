'use strict';
// Calls whose arguments, taken word for word, draw an empty bar or meet a refusal although one reading makes sense.
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');
const { chartBlock } = require('./helpers/chart-block');

const code = buildPlugin();
const files = {
    'countries.csv': '연월,중국,홍콩,대만,미국\n2025-11,10,4,7,6\n2025-12,12,5,8,6\n2026-01,11,3,9,7\n2026-02,13,6,8,9',
    'answers.csv': `집단,답\n${[['기업', '악화', 6], ['기업', '비슷', 3], ['기업', '개선', 1], ['전문가', '악화', 3], ['전문가', '비슷', 2]].flatMap(([group, answer, count]) => Array(count).fill(`${group},${answer}`)).join('\n')}`,
    'items.csv': '품목,비중_%,국산화율_%,재고\n갈륨,91,12,38\n네온,52,40,41\n형석,64,33,58',
    'loads.csv': '화물,거리,운임,무게\n가,1,3,10kg\n나,2,5,20kg',
    'quarters.csv': '분기,값\nQ1 2025,1\nQ2 2025,2\nQ1 2026,3\nQ2 2026,4',
    'spelled.csv': '연월,값\n2025-01,1\n2025-02,2\nFeb 2025,3',
    'regions.csv': `지역,답\n${Array.from({ length: 26 }, (_, i) => `지역${i % 13},${i % 3 ? '가' : '나'}`).join('\n')}`,
    'many.csv': `항목,구분\n${Array.from({ length: 201 }, (_, i) => `항목${i},${i % 2 ? '홀' : '짝'}`).join('\n')}`
};
const provider = (locale = 'ko') => {
    const find = path => Object.hasOwn(files, path) ? { path, extension: path.split('.').pop() } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale);
    return async (args, name = 'build_chart') => {
        const result = JSON.parse(JSON.stringify(await tools.callTool(name, args, { caller: { conversationId: 'one' } })));
        return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent, result };
    };
};
const definition = ({ error, text, result }) => {
    assert.equal(error, false, text);
    const lines = chartBlock(result).split('\n').slice(1, -1);
    return JSON.parse(lines.filter(line => !line.startsWith('#')).join('\n'));
};
const month = value => [{ column: '연월', op: 'eq', value }];
const columns = (...names) => names.map(column => ({ column }));
const oneRow = { type: 'bar', source: { path: 'countries.csv', labels: '연월', filter: month('2026-02') }, series: columns('중국', '홍콩', '대만', '미국') };

test('one row of several columns is drawn with the columns on the axis', async () => {
    const call = provider(), chart = definition(await call(oneRow));
    assert.equal(chart.data.length, 1);
    assert.deepEqual([chart.data[0].x, chart.data[0].y], [['중국', '홍콩', '대만', '미국'], [13, 6, 8, 9]]);
    assert.equal(chart.layout.xaxis.title.text, '2026-02');
    const told = await call(oneRow);
    assert.match(told.text, /범주가 하나\(2026-02\)뿐이라 계열을 축의 항목으로 그렸습니다: 중국, 홍콩, 대만, 미국\. 강조할 항목은 highlight\.labels에 이 이름으로 줍니다/);
    assert.match(told.text, /최댓값: 중국 13/);
    assert.match((await provider('en')(oneRow)).text, /there is one category \(2026-02\), so the series are drawn as the categories: 중국, 홍콩, 대만, 미국\. Bars to highlight are given by these names in highlight\.labels/);
    // The axis title that named the months says nothing about countries; another one is the caller's, and a title may say the month.
    assert.equal(definition(await call({ ...oneRow, x_title: '연월' })).layout.xaxis.title.text, '2026-02');
    assert.equal(definition(await call({ ...oneRow, x_title: '국가' })).layout.xaxis.title.text, '국가');
    assert.equal(definition(await call({ ...oneRow, title: '2026-02 수출' })).layout.xaxis.title?.text, undefined);
    const lying = definition(await call({ ...oneRow, type: 'barh' }));
    assert.deepEqual([lying.data[0].y, lying.data[0].x, lying.layout.yaxis.title.text], [['중국', '홍콩', '대만', '미국'], [13, 6, 8, 9], '2026-02']);
    // Given directly, and with a target, which is one line across all bars.
    const direct = definition(await call({ type: 'bar', labels: ['메모리'], series: [{ name: '2025년', values: [720] }, { name: '2026년', values: [935] }], target: { value: 800 } }));
    assert.deepEqual([direct.data[0].x, direct.data[0].y, direct.layout.shapes.length], [['2025년', '2026년'], [720, 935], 1]);
});

test('a title of the bars of one row counts the bars, not the rows they were picked from', async () => {
    const call = provider(), first = { ...oneRow, type: 'barh', source: { path: 'countries.csv', labels: '연월', sort: { column: '중국' }, limit: 1 }, title_from: 'facts' };
    const read = await call({ ...first, target: { value: 8 } });
    assert.equal(definition(await call(first)).layout.title.text, '중국 13으로 가장 큼');
    assert.equal(definition(read).layout.title.text, '목표 8 미달 1/4항목');
    assert.doesNotMatch(read.text, /전체 4항목 중/);
    assert.match((await call({ ...first, style: 'report' })).text, /자료: countries\.csv · 1행|최댓값: 중국 13 · 표시 4항목/);
});

test('the bars of one row can be highlighted by column, by series name and by rank', async () => {
    const call = provider();
    const colors = async args => { const [trace] = definition(await call({ ...oneRow, ...args })).data; return trace.marker.color.map(color => color === trace.marker.color[2]); };
    assert.deepEqual(await colors({ highlight: { labels: ['중국', '홍콩'] } }), [false, false, true, true]);
    assert.deepEqual(await colors({ highlight: { labels: ['중국', '홍콩'] }, series: [{ column: '중국', name: 'China' }, ...columns('홍콩', '대만', '미국')] }), [false, false, true, true]);
    assert.deepEqual(await colors({ highlight: { top: 1 } }), [false, true, true, true]);
    assert.match((await call({ ...oneRow, highlight: { labels: ['인도'] } })).text, /highlight\.labels는 실제 labels에서 선택하세요: 중국, 홍콩, 대만, 미국/);
    // Two rows leave a series for each country, and a rank among them is still refused.
    const two = { ...oneRow, source: { path: 'countries.csv', labels: '연월', filter: [{ column: '연월', op: 'gte', value: '2026-01' }] } };
    assert.equal(definition(await call(two)).data.length, 4);
    assert.match((await call({ ...two, highlight: { top: 1 } })).text, /단일 계열 막대에만/);
});

test('one category keeps its series in a stack, on a second axis, for a target of one of them, and in a chart that stands in a note', async () => {
    const call = provider();
    assert.equal(definition(await call({ ...oneRow, stacked: true })).data.length, 4);
    assert.equal(definition(await call({ ...oneRow, stacked: false })).data.length, 4);
    // A series that says more than a name and a value is read as it stands.
    const direct = extra => ({ type: 'bar', labels: ['중국'], series: [{ name: '가', values: [1], ...extra }, { name: '나', values: [2] }] });
    assert.equal(definition(await call(direct())).data.length, 1);
    for (const extra of [{ kind: 'line' }, { column: '중국' }]) assert.equal((await call(direct(extra))).error, true);
    const first = await call({ ...oneRow, target: { value: 7, series: 1 } });
    assert.match(first.text, /홍콩 · 2026-02 6, 목표 7 대비 −1/);
    assert.equal(definition(await call({ ...oneRow, target: { value: 7, series: 0 } })).data.length, 4);
    assert.equal(definition(await call({ ...oneRow, series: [...columns('중국', '홍콩', '대만'), { column: '미국', secondary: true }], y2_title: '값' })).data.length, 4);
    assert.equal(definition(await call({ ...oneRow, target: { value: 5, series: 2 } })).data.length, 4);
    assert.equal(definition(await call({ ...oneRow, highlight: { labels: ['2026-02'] } })).data.length, 4);
    const { parseStaticChart } = await import('../src/static-chart.js');
    assert.equal(parseStaticChart(JSON.stringify({ type: 'bar', labels: ['1월'], series: [{ name: 'A', values: [1] }, { name: 'B', values: [2] }] })).data.length, 2);
    assert.deepEqual(parseStaticChart(JSON.stringify({ type: 'waterfall', labels: ['전', '후'], measure: ['total', 'relative'], series: [{ values: [120, -20] }] })).data[0].measure, ['total', 'relative']);
    assert.deepEqual(parseStaticChart(JSON.stringify({ type: 'scatter', labels: ['가'], series: [{ x: [1], values: [2] }] })).data[0].text, undefined);
    assert.deepEqual(parseStaticChart(JSON.stringify({ type: 'scatter', caption: '자료', series: [{ x: [1, 2], values: [3, 4], text: ['가'] }] })).data[0].text, ['가']);
});

test('a chart that was drawn with a series for each column of one row is made again as it was', async () => {
    const call = provider(), rebuilt = async (built, edit) => {
        files['note.md'] = chartBlock(built.result);
        if (edit) files['note.md'] = chartBlock((await call({ from_chart: { path: 'note.md', chart: 1 }, ...edit })).result);
        const { rebuild } = (await call({ path: 'note.md' }, 'read_charts')).data.items[0];
        delete files['note.md'];
        return { rebuild, chart: definition(await call(rebuild)) };
    };
    // The recipe of an older chart does not say that its series stand side by side; the chart does.
    const beside = await call({ ...oneRow, stacked: false });
    beside.result.structuredContent.reportSnippet = beside.result.structuredContent.reportSnippet.replace(',"stacked":false', '');
    assert.doesNotMatch(chartBlock(beside.result), /stacked/);
    for (const edit of [undefined, { title: '새 제목' }]) {
        const { rebuild, chart } = await rebuilt(beside, edit);
        assert.equal(rebuild.stacked, false);
        assert.equal(chart.data.length, 4);
    }
    const across = await rebuilt(await call(oneRow));
    assert.equal(across.rebuild.stacked, undefined);
    assert.equal(across.chart.data.length, 1);
});

test('a waterfall that begins with a total starts at the value given, and a total that is not the sum is told', async () => {
    const call = provider(), steps = (...values) => ({ type: 'waterfall', unit: '개', labels: ['9월 말', '입고', '출고', '10월 말'], measure: ['total', 'relative', 'relative', 'total'], series: [{ values }] });
    const chart = await call(steps(120, 45, -60, 105));
    assert.deepEqual(definition(chart).data[0].measure, ['absolute', 'relative', 'relative', 'total']);
    assert.match(chart.text, /첫 막대 앞에는 더할 것이 없어, 준 값\(120개\)을 시작 수준\(absolute\)으로 그렸습니다/);
    assert.doesNotMatch(chart.text, /합계 막대는/);
    assert.match((await call(steps(120, 45, -60, 100))).text, /10월 말의 합계 막대는 앞 막대를 더한 값\(105개\)에 그려집니다\. 준 값\(100개\)과 다르니/);
    assert.match((await provider('en')(steps(120, 45, -60, 100))).text, /stands at the sum of the bars before it \(105개\), not at the value given for it \(100개\)/);
    // 0 stands for a total that was left out, and a rounded total is the same total.
    assert.doesNotMatch((await call(steps(120, 45, -60, 0))).text, /합계 막대는/);
    assert.doesNotMatch((await call(steps(120.4, 45, -60, 105))).text, /합계 막대는/);
    // The changes are added at once: a level that is rounded on the way ends elsewhere than the bars do.
    const large = await call({ type: 'waterfall', labels: ['가', '나', '다', '계'], measure: ['relative', 'relative', 'relative', 'total'], series: [{ values: [1e18, 128, -1e18, 99] }] });
    assert.deepEqual([definition(large).data[0].y.at(-1), /더한 값\(([^)]*)\)/.exec(large.text)[1]], [128, '128']);
    // A new starting level is where the next total starts.
    assert.equal(definition(await call({ type: 'waterfall', labels: ['가', '나', '다', '계'], measure: ['absolute', 'relative', 'absolute', 'total'], series: [{ values: [100, 20, 70, 0] }] })).data[0].y.at(-1), 70);
    // What is said of the chart, and what is stored, is the total that is drawn.
    for (const given of [1000, 0]) {
        const drawn = await call({ ...steps(120, 45, -60, given), title_from: 'facts' });
        assert.deepEqual(definition(drawn).data[0].y, [120, 45, -60, 105]);
        assert.equal(definition(drawn).layout.title.text, '9월 말 120개로 가장 큼');
        assert.match(drawn.data.staticBlock, /"values":\[120,45,-60,105\]/);
        assert.doesNotMatch(drawn.data.factLines.join(), /1,?000/);
    }
});

test('names in labels are the names of the points of a scatter or bubble chart', async () => {
    const call = provider(), names = ['갈륨', '네온'];
    const single = await call({ type: 'bubble', labels: names, series: [{ x: [91, 52], values: [12, 40], size: [38, 41] }] });
    assert.deepEqual([definition(single).data[0].text, definition(single).data[0].mode], [names, 'markers+text']);
    assert.match(single.text, /labels의 이름을 점 이름\(series\[\]\.text\)으로 붙였습니다: 갈륨, 네온/);
    const each = definition(await call({ type: 'scatter', labels: names, series: [{ x: [91], values: [12] }, { x: [52], values: [40] }] }));
    assert.deepEqual(each.data.map(({ text }) => text), [['갈륨'], ['네온']]);
    // Names that do not match the points one by one, and a series for each quantity.
    const two = text => ({ type: 'scatter', series: [{ x: [1, 2], values: [3, 4], text }] });
    assert.match((await call(two(['갈륨']))).text, /series\[0\]\.text의 이름 1개가 점 2개와 맞지 않습니다\. .*이름을 붙이지 않을 점에는 ""를 주세요/);
    assert.deepEqual(definition(await call(two(['갈륨', '']))).data[0].text, ['갈륨', '']);
    assert.match((await call({ type: 'scatter', source: { path: 'items.csv', x: '비중_%' }, series: [{ column: '재고', text: ['갈륨'] }] })).text, /몇 점에만 이름을 붙이려면 나머지에는 ""를 주세요/);
    for (const args of [{ series: [{ name: '비중', values: [91, 52] }, { name: '국산화율', values: [12, 40] }] }, { series: [{ x: [91], values: [12, 40], size: [1, 2] }] }]) {
        const refused = await call({ type: 'bubble', ...args });
        assert.equal(refused.error, true);
        assert.match(refused.text, /bubble 차트는 재는 양마다 계열을 나누지 않고, 계열 하나에 점마다 x\(가로 값\), values\(세로 값\), size\(원 크기\), text\(이름\)를 같은 순서와 개수로 줍니다/);
    }
});

test('the static form of a chart shows the names of the points that the note form shows', async () => {
    const { parseStaticChart } = await import('../src/static-chart.js');
    const built = await provider()({ type: 'bubble', source: { path: 'items.csv', labels: '품목', x: '비중_%' }, series: [{ column: '국산화율_%', sizeColumn: '재고' }] });
    const [stored] = parseStaticChart(built.data.staticBlock.split('\n')[1]).data, [shown] = definition(built).data;
    assert.deepEqual([stored.mode, stored.text], [shown.mode, shown.text]);
    assert.deepEqual([shown.mode, shown.text], ['markers+text', ['갈륨', '네온', '형석']]);
    // Too many names would cover each other, whether one series has them or two.
    const points = (name, length) => { const many = Array.from({ length }, (_, i) => i); return { name, x: many, values: many, text: many.map(String) }; };
    const modes = async (...lengths) => definition(await provider()({ type: 'scatter', series: lengths.map((length, i) => points(`계열${i}`, length)) })).data.map(({ mode }) => mode);
    assert.deepEqual([await modes(30), await modes(31), await modes(15, 15), await modes(16, 16)], [['markers+text'], ['markers'], ['markers+text', 'markers+text'], ['markers', 'markers']]);
});

test('a bubble chart says which column each axis and the circles show', async () => {
    const args = { type: 'bubble', source: { path: 'items.csv', labels: '품목', x: '비중_%' }, series: [{ column: '국산화율_%', sizeColumn: '재고' }] };
    assert.match((await provider()(args)).text, /좌표 범위: x 비중_% 52~91, y 국산화율_% 12~40, 원 크기 재고 38~58/);
    assert.match((await provider('en')(args)).text, /Coordinate ranges: x 비중_% 52~91, y 국산화율_% 12~40, circle size 재고 38~58/);
    assert.match((await provider()({ type: 'bubble', source: { path: 'loads.csv', labels: '화물', x: '거리' }, series: [{ column: '운임', sizeColumn: '무게' }] })).text, /원 크기 무게 10kg~20kg/);
});

test('shares of a stacked count add up to 100 % in each bar, and are told bar by bar', async () => {
    const call = provider(), stacked = { type: 'bar', stacked: true, source: { path: 'answers.csv', analysis: { type: 'pivot', columns: ['집단', '답'], function: 'count' } }, series: [{ column: 'share' }] };
    const result = await call(stacked), chart = definition(result), total = i => chart.data.reduce((sum, trace) => sum + trace.y[i], 0);
    assert.deepEqual(chart.data[0].x, ['기업', '전문가']);
    for (const i of [0, 1]) assert.ok(Math.abs(total(i) - 100) < 1e-9);
    assert.deepEqual(chart.data.find(({ name }) => name === '악화').y, [60, 60]);
    assert.match(result.text, /누적이라서 비율은 집단마다 합이 100%가 되게 계산했습니다\. 답마다 합이 100%인 그래프로 바꾸려면 source\.analysis\.columns를 \["답","집단"\] 순서로 주세요/);
    assert.match(result.text, /기업\(10행\): 1위 악화 6건\(60\.0%\)/);
    assert.match((await provider('en')(stacked)).text, /the shares add up to 100% for each 집단/);
    // The other way round is offered where a chart has room for it.
    const wide = groups => ({ ...stacked, source: { path: 'regions.csv', analysis: { type: 'pivot', columns: ['지역', '답'], function: 'count', filter: groups } } });
    assert.match((await call(wide([{ column: '지역', op: 'ne', value: '지역0' }]))).text, /순서로 주세요/);
    assert.match((await call(wide())).text, /지역마다 합이 100%가 되게 계산했습니다\.\n/);
    // A target and a highlight are of the bars as they are drawn: the first part, and a bar.
    const target = await call({ ...stacked, target: { value: 70 }, title_from: 'facts' });
    assert.equal(definition(target).layout.title.text, '개선 · 목표 70% 미달 2/2항목');
    assert.match(target.text, /개선 · 목표 70% 미달 2\/2항목.*\n.*기업\(10행\): 1위 악화 6건\(60\.0%\)/);
    const highlighted = await call({ ...stacked, highlight: { labels: ['기업'] } });
    assert.deepEqual(highlighted.data.facts.highlighted, ['기업']);
    assert.match(highlighted.text, /실제 강조 1항목: 기업/);
    // Side by side the parts are of each answer, as before.
    const beside = definition(await call({ ...stacked, stacked: false }));
    assert.deepEqual(beside.data.find(({ name }) => name === '악화').y.map(value => Math.round(value * 10) / 10), [66.7, 33.3]);
});

test('a summary of answers by group is refused with the arguments of the stacked chart, which work as they stand', async () => {
    for (const [locale, words] of [['ko', '순서가 반대입니다: '], ['en', 'the other way round: ']]) {
        const call = provider(locale), path = 'answers.csv';
        const { error, text } = await call({ path, analysis: { type: 'summary', columns: ['답'], by: '집단' } }, 'eda_analyze');
        assert.equal(error, true);
        const given = JSON.parse(`{${text.slice(text.indexOf(words) + words.length).split('\n')[0].replace('}, series:', '}, "series":').replace(', stacked:', ', "stacked":')}}`);
        const drawn = definition(await call({ type: 'bar', source: { path, analysis: given.analysis }, series: given.series, stacked: given.stacked }));
        assert.equal(drawn.layout.barmode, 'stack');
        for (const at of drawn.data[0].x.keys()) assert.ok(Math.abs(drawn.data.reduce((sum, trace) => sum + trace.y[at], 0) - 100) < 1e-9);
    }
});

test('a comparison of two periods draws both when series name what is compared', async () => {
    const analysis = { type: 'compare', columns: ['중국', '홍콩'], period: { column: '연월', base: '2025', target: '2026' } };
    const call = provider(), args = { type: 'bar', source: { path: 'countries.csv', analysis }, series: columns('중국', '홍콩') };
    const read = await call(args);
    assert.deepEqual(definition(read).data.map(({ y }) => y), [[22, 9], [24, 9]]);
    assert.match(read.text, /series에 적은 중국, 홍콩은\(는\) 비교하는 항목이라, 항목마다 두 기간\(2025, 2026\)의 값을 나란히 그렸습니다/);
    assert.match((await provider('en')(args)).text, /the values of both periods \(2025, 2026\) are drawn side by side/);
    // Names of the items are the names in the data, and that is said. Two periods on top of each other compare nothing.
    assert.match((await call({ ...args, series: [{ column: '중국', name: 'China' }, { column: '홍콩' }] })).text, /나란히 그렸습니다\(series\[\]\.name China은\(는\) 쓰지 않았습니다\)/);
    assert.equal((await call({ ...args, stacked: true })).error, true);
    assert.match((await call({ ...args, type: 'line' })).text, /의 값을 계열 둘로 그렸습니다/);
    assert.match((await provider('en')({ ...args, type: 'line' })).text, /are drawn as two series for each/);
    // Another name is no item of the comparison; the refusal explains the fields and its example shows both periods.
    const refused = await call({ ...args, series: columns('중국', '인도') });
    assert.match(refused.text, /base\(앞 기간의 값\), target\(뒤 기간의 값\), difference\(증감\), rate\(증감률\)/);
    assert.match(refused.text, /series:\[\{"column":"base"\},\{"column":"target"\}\]/);
});

test('gauge is a chart type of its own name', async () => {
    const call = provider(), args = { type: 'gauge', unit: '%', target: { value: 90 }, series: [{ values: [82] }] };
    const result = await call(args), [trace] = definition(result).data;
    assert.deepEqual([trace.type, trace.mode, trace.value], ['indicator', 'gauge+number+delta', 82]);
    assert.deepEqual(definition(await call({ ...args, type: 'indicator', gauge: true })).data[0], trace);
    assert.deepEqual(result.data.normalizedArgs, ['type gauge → indicator']);
    // The static form has no dial, and that is said.
    assert.doesNotMatch(result.data.staticBlock, /gauge/);
    assert.match(result.text, /staticBlock에는 계기판이 없고 숫자와 목표 차이만 그려집니다\. 계기판을 남기려면 HWPX로 내보낼 노트에도 staticBlock 대신 reportSnippet을 넣으세요/);
    assert.match((await call({ type: 'gauge', series: [{ values: [82] }] })).text, /계기판이 없고 숫자만 그려집니다/);
    assert.match((await provider('en')(args)).text, /staticBlock has no dial/);
    assert.doesNotMatch((await call({ ...args, type: 'indicator' })).text, /계기판/);
    assert.match((await call({ series: [{ values: [1] }] })).text, /indicator, gauge/);
});

test('periods taken by their text are told to end where the text ends', async () => {
    const call = provider(), prefix = value => [{ column: '연월', op: 'prefix', value }];
    const line = filter => ({ type: 'line', source: { path: 'countries.csv', labels: '연월', filter }, series: columns('중국') });
    const told = (await call(line(prefix('2025')))).text;
    assert.match(told, /연월은\(는\) 2025-12까지만 골랐습니다\. 자료는 2026-02까지 있고, 끝까지 고르는 조건은 \{"column":"연월","op":"gte","value":"2025"\}입니다/);
    assert.match((await provider('en')(line(prefix('2025')))).text, /연월 was selected only up to 2025-12\. The data goes on to 2026-02; the condition \{"column":"연월","op":"gte","value":"2025"\} selects all of it to the end/);
    // The condition that is named does what is said of it.
    assert.deepEqual(definition(await call(line([JSON.parse(/\{.*?\}/.exec(told.slice(told.indexOf('고르는 조건은')))[0])]))).data[0].x, ['2025-11', '2025-12', '2026-01', '2026-02']);
    // Another spelling of a month that was taken is no later month.
    assert.doesNotMatch((await call({ type: 'line', source: { path: 'spelled.csv', labels: '연월', filter: prefix('2025') }, series: columns('값') })).text, /까지만 골랐습니다/);
    // The first quarter of every year is no range that goes on.
    assert.doesNotMatch((await call({ type: 'line', source: { path: 'quarters.csv', labels: '분기', filter: [{ column: '분기', op: 'prefix', value: 'Q1' }] }, series: columns('값') })).text, /까지만 골랐습니다/);
    assert.match((await call({ path: 'countries.csv', analysis: { type: 'summary', columns: ['중국'], filter: prefix('2025') } }, 'eda_analyze')).text, /연월은\(는\) 2025-12까지만 골랐습니다/);
    // The end of the data, one month, and a range that says its end.
    for (const filter of [prefix('2026'), prefix('2025-12'), [{ column: '연월', op: 'lte', value: '2025-12' }], [...prefix('2025'), { column: '연월', op: 'lte', value: '2025-12' }]]) assert.doesNotMatch((await call(line(filter))).text, /까지만 골랐습니다/);
});

test('a list in the call has a limit that the categories made from a file do not have', async () => {
    const call = provider(), numbers = length => Array.from({ length }, (_, i) => i);
    const refused = async args => { const { error, text } = await call(args); assert.equal(error, true); return text; };
    assert.match(await refused({ type: 'scatter', series: [{ x: numbers(150000), values: numbers(150000) }] }), /series\[0\]\.values에는 2,000개까지 줄 수 있습니다\(받은 것: 150,000개\)/);
    assert.match(await refused({ type: 'scatter', labels: numbers(201).map(String), series: [{ x: numbers(201), values: numbers(201) }] }), /labels에는 200개까지 줄 수 있습니다/);
    assert.match(await refused({ type: 'scatter', series: [{ x: [1], values: [1], text: ['가'.repeat(101)] }] }), /이름은 100자까지입니다/);
    assert.equal(definition(await call({ type: 'bar', source: { path: 'many.csv', analysis: { type: 'pivot', columns: ['항목', '구분'], function: 'count' } }, series: columns('value') })).data[0].x.length, 201);
    // A long list of names is not repeated in the result.
    const names = numbers(40).map(i => `점${i}`), named = await call({ type: 'scatter', labels: names, series: [{ x: numbers(40), values: numbers(40) }] });
    assert.match(named.text, /붙였습니다: 점0, .*점11 외 28개\./);
});

test('an order given by a field of the result orders the analysis', async () => {
    const call = provider(), analysis = { type: 'compare', columns: ['중국', '홍콩', '대만', '미국'], period: { column: '연월', base: '2025', target: '2026' } };
    const args = { type: 'bar', source: { path: 'countries.csv', sort: { column: 'rate' }, analysis }, series: columns('rate') };
    const read = await call(args), given = await call({ ...args, source: { path: 'countries.csv', analysis: { ...analysis, sort: 'desc', rank_by: 'rate' } } });
    assert.deepEqual(definition(read).data, definition(given).data);
    assert.match(read.text, /source\.sort는 분석 결과의 순서라 source\.analysis로 옮겼습니다: sort "desc", rank_by "rate"/);
    // An order that contradicts the one of the analysis is not chosen between.
    assert.match((await call({ ...args, source: { ...args.source, analysis: { ...analysis, sort: 'asc' } } })).text, /source 키: sort/);
});
