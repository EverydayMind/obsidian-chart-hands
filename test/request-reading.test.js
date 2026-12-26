'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const weeks = ['2026-W43', '2026-W44', '2026-W45'], items = { 구리: [41, 39, 38], 니켈: [50, 49, 48], 리튬: [60, 61, 62] };
const files = {
    'stock.csv': `주차,품목,단가,재고일수\n${weeks.flatMap((week, i) => Object.entries(items).map(([name, days]) => `${week},${name},${i + 1},${days[i]}`)).join('\n')}`,
    'one.csv': '월,수출\n2026-01,5\n2026-02,7',
    'region.csv': '월,종류,지역,값\n2026-01,북,서,1\n2026-01,남,서,2\n2026-02,북,서,3\n2026-02,남,서,4\n2026-02,남,북,9',
    'twins.csv': '주차,코드,값\nJan,1,10\nJan,01,20\nJan,2,30',
    'codes.csv': '코드,값\n1000,5\n1,6\n000,7',
    'latin.csv': '지점,rate,Revenue\n갑,1,10\n을,2,20',
    'share.csv': '월,품목\n1월,구리\n1월,니켈\n2월,구리\n2월,니켈',
    'names.csv': '지점,메모,매출\n갑,"가, 나",1\n을,가,2\n병,나,3',
    'twice.csv': '월,수출\n2026-01,5\n2026-01,7',
    'units.csv': '월,구분,재고일수(일),단가\n2026-01,가,41,1\n2026-02,가,39,2\n2026-01,나,50,3\n2026-02,나,49,4'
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
const contains = value => [{ column: '품목', op: 'contains', value }];
const drawn = result => { assert.equal(result.error, false, result.text); return result.data.staticBlock && JSON.parse(result.data.staticBlock.split('\n')[1]).series.map(({ name, values }) => [name, values]); };

test('items run together in one condition, a missing series and repeated labels are read when the data allows one reading', async () => {
    const args = { type: 'line', title: '구리·니켈 재고일수 추이', target: { value: 40, label: '기준', series: 0 }, source: { path: 'stock.csv', labels: '주차', sort: { column: '주차', order: 'asc' }, filter: contains('구리|니켈') } };
    const read = await provider()(args);
    assert.deepEqual(drawn(read), [['구리', [41, 39, 38]], ['니켈', [50, 49, 48]]]);
    for (const text of [/항목마다 eq 조건 하나로 나누었습니다: 품목 "구리\|니켈"/, /제목에 나온 숫자 열을 그렸습니다: 재고일수/, /주차 하나에 품목 항목마다 행이 따로 있어 항목마다 계열 하나로 나누었습니다\(구리, 니켈\)/]) assert.match(read.text, text);
    assert.match(read.text, /기준\(40\)보다 낮은 항목: 구리 2개\(2026-W44 39, 2026-W45 38\); 니켈 없음/);
    const english = await provider('en')(args);
    for (const text of [/split a filter value that names several items/, /number column named in the title is drawn: 재고일수/, /each 주차 has a row for every 품목/]) assert.match(english.text, text);
    // A pivot runs in time order by itself, so a sort along its axis says nothing new.
    const sorted = await provider()({ type: 'line', source: { path: 'stock.csv', sort: { column: '주차' }, labels: '주차', analysis: { type: 'pivot', columns: ['주차', '품목', '재고일수'], function: 'mean' } }, series: [{ column: 'value' }] });
    assert.equal(drawn(sorted).length, 3);
    assert.match(sorted.text, /pivot의 source\.sort "주차"은 뺐습니다/);
    const only = await provider()({ type: 'bar', title: '월별', source: { path: 'one.csv', labels: '월' } });
    assert.deepEqual(drawn(only).map(([, values]) => values), [[5, 7]]);
    assert.match(only.text, /하나뿐인 숫자 열을 그렸습니다: 수출/);
    // The analysis reads the same condition the same way.
    const analysis = await provider()({ path: 'stock.csv', analysis: { type: 'aggregate', columns: ['품목', '재고일수'], function: 'mean', filter: contains('구리, 니켈') } }, 'eda_analyze');
    assert.equal(analysis.data.groups.length, 2);
    assert.equal(analysis.data.filteredRows, 6);
    assert.match(analysis.text, /항목마다 eq 조건 하나로 나누었습니다: 품목 "구리, 니켈"/);
});

test('a request that could mean two things is refused with what is wrong with it', async () => {
    const build = args => provider()({ type: 'line', source: { path: 'stock.csv', labels: '주차', filter: contains('구리') }, ...args });
    // The missing series is named, not the target beside it.
    const unnamed = await build({ title: '추이', target: { value: 40, series: 0 } });
    assert.match(unnamed.text, /series가 없습니다/);
    assert.doesNotMatch(unnamed.text, /target의 값/);
    assert.equal((await build({ title: '단가와 재고일수' })).error, true);
    const none = await build({ source: { path: 'stock.csv', labels: '주차', filter: contains('구리|아연') }, series: [{ column: '재고일수' }] });
    assert.match(none.text, /^source\.filter에 맞는 행이 없습니다\. 품목 contains "구리\|아연"에 맞는 행이 0개입니다\. 품목의 값: 구리, 니켈, 리튬\. 값 하나에 항목 하나만/);
    const both = await build({ source: { path: 'stock.csv', labels: '주차', filter: [...contains('구리'), { column: '재고일수', op: 'gt', value: '45' }] }, series: [{ column: '재고일수' }] });
    assert.match(both.text, /조건을 모두 함께 만족하는 행이 0개입니다/);
    // A cell that holds the text as written is what the condition asks for.
    const literal = await provider()({ type: 'bar', source: { path: 'names.csv', labels: '지점', filter: [{ column: '메모', op: 'eq', value: '가, 나' }] }, series: [{ column: '매출' }] });
    assert.deepEqual(drawn(literal).map(([, values]) => values), [[1]]);
    // One column has no groups: the corrected call names both columns.
    const single = await build({ source: { path: 'stock.csv', analysis: { type: 'aggregate', columns: ['재고일수'], function: 'mean' } } });
    assert.match(single.text, /"columns":\["<범주 열>","재고일수"\]/);
    // A name selects no rows: two series of one column would be the same line twice.
    const eq = value => ({ column: '품목', op: 'eq', value }), days = (...names) => names.map(name => ({ column: '재고일수', name }));
    const twice = await build({ source: { path: 'stock.csv', labels: '주차', filter: [eq('구리')] }, series: days('재고', '비축') });
    assert.match(twice.text, /^series\[0\]과 series\[1\]의 열이 같아\(재고일수\) 같은 값이 두 번 그려집니다\. .*"columns":\["주차","<계열로 나눌 열>","재고일수"\]/);
    // Items of the column that the filter narrows to one of them are what the names ask for.
    const named = await build({ source: { path: 'stock.csv', labels: '주차', filter: [eq('구리')] }, series: days('구리', '니켈') });
    assert.deepEqual(drawn(named), [['구리', [41, 39, 38]], ['니켈', [50, 49, 48]]]);
    const short = await build({ source: { path: 'stock.csv', analysis: { type: 'pivot', columns: ['주차', '재고일수'], function: 'sum' } }, series: days('구리', '니켈') });
    assert.match(short.text, /"columns":\["주차","<계열로 나눌 열>","재고일수"\]/);
    // An item that the filter picks and no series names leaves the question open.
    const other = await build({ source: { path: 'stock.csv', labels: '주차', filter: [eq('구리'), eq('리튬')] }, series: days('구리', '니켈') });
    assert.equal(other.error, true);
    // A condition on another column that happens to hold one of the names is no such item.
    const west = await provider()({ type: 'line', source: { path: 'region.csv', labels: '월', filter: [{ column: '종류', op: 'eq', value: '북' }, { column: '지역', op: 'eq', value: '서' }] }, series: ['북', '남'].map(name => ({ column: '값', name })) });
    assert.deepEqual(drawn(west), [['남', [2, 4]], ['북', [1, 3]]]);
    // Two copies on the second axis are two copies as well.
    const second = await build({ source: { path: 'stock.csv', labels: '주차', filter: [eq('구리')] }, series: [{ column: '단가' }, ...days('재고', '비축').map(entry => ({ ...entry, secondary: true }))] });
    assert.match(second.text, /^series\[1\]과 series\[2\]의 열이 같아/);
    // A name in the title counts when it stands as a word, and 1,000 is a number before it is a list.
    const inside = await provider()({ type: 'bar', title: 'Corporate performance', source: { path: 'latin.csv', labels: '지점' } });
    assert.equal(inside.error, true);
    const word = await provider()({ type: 'bar', title: 'Growth rate by office', source: { path: 'latin.csv', labels: '지점' } });
    assert.deepEqual(drawn(word).map(([, values]) => values), [[1, 2]]);
    const number = await provider()({ type: 'bar', source: { path: 'codes.csv', labels: '코드', filter: [{ column: '코드', op: 'eq', value: '1,000' }] }, series: [{ column: '값' }] });
    assert.deepEqual(drawn(number).map(([, values]) => values), [[5]]);
    // Items of one column are alternatives: the one without rows is not what emptied the selection.
    const blame = await build({ source: { path: 'stock.csv', labels: '주차', filter: [eq('구리'), eq('아연'), { column: '재고일수', op: 'gt', value: '45' }] }, series: [{ column: '재고일수' }] });
    assert.match(blame.text, /조건을 모두 함께 만족하는 행이 0개입니다/);
    // The type is chosen from the rows that the split condition picks.
    const typed = await provider()({ title: '재고일수', source: { path: 'stock.csv', analysis: { type: 'pivot', columns: ['주차', '품목', '재고일수'], function: 'mean', filter: [{ column: '품목', op: 'eq', value: '구리|니켈' }] } } });
    assert.equal(drawn(typed).length, 2);
    // An order that a pivot does not keep is not dropped unseen.
    const latest = await build({ source: { path: 'stock.csv', labels: '주차', sort: { column: '주차', order: 'desc' }, filter: ['구리', '니켈'].map(value => ({ column: '품목', op: 'eq', value })) }, series: [{ column: '재고일수' }] });
    assert.match(latest.text, /범주 이름이 겹칩니다/);
});

test('the items named in series are picked from a pivot and from a condition that holds only one of them', async () => {
    const analysis = { type: 'pivot', columns: ['주차', '품목', '재고일수'], function: 'mean' }, series = column => ['구리', '니켈'].map(name => ({ column, name }));
    const want = [['구리', [41, 39, 38]], ['니켈', [50, 49, 48]]];
    const read = await provider()({ type: 'line', target: { value: 40, series: 0 }, source: { path: 'stock.csv', labels: '주차', analysis }, series: series('value') });
    assert.deepEqual(drawn(read), want);
    assert.match(read.text, /계열 이름\(구리, 니켈\)이 품목 열의 항목이라 그 항목만 골랐습니다/);
    const english = await provider('en')({ type: 'line', source: { path: 'stock.csv', analysis: { ...analysis, filter: contains('구리') } }, series: series('value') });
    assert.deepEqual(drawn(english), want);
    assert.match(english.text, /the series names 구리, 니켈 are items of 품목, so only those items are drawn/);
    assert.deepEqual(drawn(await provider()({ type: 'line', source: { path: 'stock.csv', labels: '주차', filter: contains('구리') }, series: series('재고일수') })), want);
    // A name that is no item, and another item picked by the filter, leave the question open.
    for (const args of [{ source: { path: 'stock.csv', analysis }, series: [{ column: 'value', name: '구리' }, { column: 'value', name: '아연' }] },
        { source: { path: 'stock.csv', analysis: { ...analysis, filter: [{ column: '품목', op: 'eq', value: '리튬' }] } }, series: series('value') }])
        assert.equal((await provider()({ type: 'line', ...args })).error, true);
    // Beside eq conditions on the same column, contains narrows them as it always did.
    const narrowed = await provider()({ type: 'line', source: { path: 'stock.csv', labels: '주차', filter: [...['구리', '니켈'].map(value => ({ column: '품목', op: 'eq', value })), ...contains('구리')] }, series: [{ column: '재고일수' }] });
    assert.deepEqual(drawn(narrowed).map(([, values]) => values), [[41, 39, 38]]);
    // 01 equals 1 as a number: a chart that would show an item nobody named is not read that way.
    const twins = await provider()({ type: 'line', source: { path: 'twins.csv', analysis: { type: 'pivot', columns: ['주차', '코드', '값'] } }, series: ['1', '2'].map(name => ({ column: 'value', name })) });
    assert.equal(twins.error, true);
    // A filter of the wrong shape is named as such.
    const shape = await provider()({ type: 'line', source: { path: 'stock.csv', analysis: { ...analysis, filter: {} } }, series: series('value') });
    assert.equal(shape.error, true);
    assert.doesNotMatch(shape.text, /not a function/);
});

test('a missing source.labels is the only category column, when it names each drawn row once', async () => {
    const read = await provider()({ type: 'line', source: { path: 'one.csv' }, series: [{ column: '수출', name: '수출액' }] });
    assert.deepEqual(drawn(read), [['수출액', [5, 7]]]);
    assert.match(read.text, /source\.labels가 없어 하나뿐인 범주 열을 썼습니다: 월/);
    // The rebuild line holds the column, so the chart is drawn again without reading it from the file once more.
    assert.match(read.data.reportSnippet, /"source":\{"path":"one\.csv","labels":"월"\}/);
    // Nothing but a file with two columns: both are read.
    assert.deepEqual(drawn(await provider()({ type: 'bar', source: { path: 'one.csv' } })), [[undefined, [5, 7]]]);
    assert.match((await provider('en')({ type: 'bar', source: { path: 'one.csv' } })).text, /source\.labels was missing, so the only category column is used: 월/);
    // Two columns could name the bars; a name that comes twice names no bar.
    for (const [path, series] of [['stock.csv', '단가'], ['twice.csv', '수출']]) assert.match((await provider()({ type: 'bar', source: { path }, series: [{ column: series }] })).text, /source\.labels에 CSV 열 이름을 주세요/);
});

test('one value per item is drawn when series is missing and the function is named', async () => {
    const analysis = { type: 'aggregate', columns: ['주차', '재고일수'], function: 'mean', sort: 'label' };
    const read = await provider()({ type: 'line', source: { path: 'stock.csv', analysis } });
    assert.deepEqual(drawn(read)[0][1].map(value => value.toFixed(2)), ['50.33', '49.67', '49.33']);
    assert.match(read.text, /series를 \[\{column:"value"\}\]로 채웠습니다/);
    // Without a function the amounts would be added up, which nobody asked for.
    const { function: _, ...open } = analysis;
    assert.equal((await provider()({ type: 'line', source: { path: 'stock.csv', analysis: open } })).error, true);
});

test('a corrected example names columns that the file has and keeps what was right in the call', async () => {
    const example = async args => { const result = await provider()(args); assert.equal(result.error, true, result.text); return JSON.parse(`{"source":${/source:(\{.*\}),series:/.exec(result.text)[1]},"series":${/,series:(\[.*?\])(?:$|\.)/.exec(result.text)[1]}}`); };
    const filter = [{ column: '구분', op: 'eq', value: '가' }];
    // The unit was left out of the column name.
    assert.deepEqual(await example({ type: 'line', source: { path: 'units.csv', labels: '월', filter, sort: { column: '월' }, limit: 2 }, series: [{ column: '재고일수', name: '재고' }] }),
        { source: { path: 'units.csv', labels: '월', filter, sort: { column: '월' }, limit: 2 }, series: [{ column: '재고일수(일)', name: '재고' }] });
    assert.deepEqual((await example({ type: 'line', labels: ['월'], source: { path: 'units.csv', labels: '달', filter }, series: [{ column: '재고일수' }, { column: '구분' }, { column: '매출' }] })).series, [{ column: '재고일수(일)' }]);
    // A column that the call names twice, once without its unit, is given once: two series of one column are refused.
    assert.deepEqual((await example({ type: 'bar', source: { path: 'units.csv', labels: '월' }, series: [{ column: '재고일수' }, { column: '재고일수(일)' }] })).series, [{ column: '재고일수(일)' }]);
    // What is added stands last: a model that copies the example keeps the filter then.
    for (const args of [{ type: 'line', source: { path: 'units.csv', filter }, series: [{ column: '단가' }] }, { type: 'line', source: { path: 'units.csv', filter } }]) assert.deepEqual(Object.keys((await example(args)).source), ['path', 'filter', 'labels']);
    const text = (await provider()({ type: 'line', labels: ['월'], source: { path: 'units.csv', labels: '달', filter }, series: [{ column: '재고일수' }, { column: '구분' }, { column: '매출' }] })).text;
    for (const problem of ['source.labels의 열 "달"이(가) 없습니다', 'series[0]의 열 "재고일수"이(가) 없습니다', 'series[1]의 "구분"은(는) 숫자 열이 아닙니다', 'series[2]의 열 "매출"이(가) 없습니다']) assert.ok(text.includes(problem), text);
    const english = (await provider('en')({ type: 'line', labels: ['월'], source: { path: 'units.csv', labels: '달', filter }, series: [{ column: '재고일수' }, { column: '구분' }] })).text;
    for (const problem of ['source.labels names "달", which is no column', 'series[0] names "재고일수", which is no column', 'series[1] names "구분", which is no numeric column']) assert.ok(english.includes(problem), english);
    // A sort that cannot be used is replaced, and the rest stays.
    assert.deepEqual((await example({ type: 'bar', source: { path: 'units.csv', labels: '월', filter, sort: { column: '없음', order: 'asc' } }, series: [{ column: '단가' }] })).source, { path: 'units.csv', labels: '월', filter, sort: { order: 'asc', column: '월' } });
});
