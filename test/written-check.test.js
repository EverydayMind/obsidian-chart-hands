'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const load = Module._load;
Module._load = function (name, ...args) {
    if (name === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' }, parseYaml: text => JSON.parse(text), stringifyYaml: value => JSON.stringify(value, null, 2) + '\n' };
    return load.call(this, name, ...args);
};
const bundle = new Module(path.join(__dirname, 'written-check-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const { createAgentProvider } = bundle.exports;
const run = (csv, locale = 'ko') => {
    const p = createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: { getAbstractFileByPath: file => file === 'data.csv' ? { path: file, extension: 'csv' } : null, cachedRead: async () => csv } } }, locale);
    return async analysis => {
        const result = await p.callTool('eda_analyze', { path: 'data.csv', analysis });
        return { text: result.content[0].text, data: result.structuredContent, isError: Boolean(result.isError) };
    };
};
const EXPORTS = '연월,수출액_억달러,증감률_퍼센트,비고\n2026-06,150.2,-1.5,가\n2026-07,156.0,12.34,나\n2026-08,160.1,24.1,다\n2026-09,1486.0,31.5,\n';

test('values written elsewhere are compared by key and only the differing ones are listed', async () => {
    const call = run(EXPORTS);
    const { text, data } = await call({ type: 'check', columns: ['연월', '수출액_억달러', '증감률_퍼센트'], written: [
        ['2026년 6월', '150.2억 달러', '1.5%'], ['2026-07', '156', '+12.3%'], ['2026-08', '161.0', '24.1'], ['2026-09', '1,486.0', '…']
    ] });
    assert.equal(data.compared, 7); assert.equal(data.same, 5); assert.equal(data.rounded, 1); assert.equal(data.differences, 2);
    assert.deepEqual(data.different, [
        { key: '2026년 6월', column: '증감률_퍼센트', written: '1.5%', data: '-1.5', signOnly: true },
        { key: '2026-08', column: '수출액_억달러', written: '161.0', data: '160.1' }
    ]);
    assert.match(text, /적힌 값 7개를 대조했습니다: 같음 5개\(그중 반올림하면 같음 1개\), 다름 2개\./);
    assert.match(text, /- 2026년 6월 · 증감률_퍼센트: 적힌 값 1\.5%, 자료 -1\.5 \(부호만 다름\)/);
    assert.match(text, /- 2026-08 · 수출액_억달러: 적힌 값 161\.0, 자료 160\.1/);
    assert.equal(data.notWritten, undefined);
});

test('keys on one side only and values that are not one number are named', async () => {
    const call = run(EXPORTS);
    const { text, data } = await call({ columns: ['연월', '수출액_억달러', '비고'], written: [['2026-08', '160.1~161.0', '라'], ['2026-12', '170', '']] });
    assert.equal(data.type, 'check');
    assert.deepEqual(data.notInData, { count: 1, first: ['2026-12'], dataHas: ['2026-06', '2026-07', '2026-08'] });
    assert.equal(data.notWritten, undefined); assert.equal(data.moreInData, 3);
    assert.deepEqual(data.different, [{ key: '2026-08', column: '비고', written: '라', data: '다' }]);
    assert.match(text, /숫자로 읽지 못해 대조하지 않은 값 1개:\n- 2026-08 · 수출액_억달러: 적힌 값 160\.1~161\.0, 자료 160\.1/);
    assert.match(text, /자료에 없는 연월 1개: 2026-12\. 자료에는 2026-06, 2026-07, 2026-08처럼 적혀 있습니다\./);
    assert.match(text, /적히지 않은 연월 3개가 자료에 더 있습니다\./);
});

test('what the document leaves out is named only where the document should hold it', async () => {
    const months = run(EXPORTS), columns = ['연월', '수출액_억달러'];
    // A month between the written ones is a gap; the months before and after them are not.
    const gap = (await months({ type: 'check', columns, written: [['2026-07', '156.0'], ['2026-09', '1486.0']] }));
    assert.deepEqual(gap.data.notWritten, { count: 1, first: ['2026-08'] }); assert.equal(gap.data.moreInData, 1);
    assert.match(gap.text, /자료에만 있는 연월 1개: 2026-08\n적히지 않은 연월 1개가 자료에 더 있습니다\./);
    const items = run('품목,값\n갈륨,1\n네온,2\n텅스텐,3\n크립톤,4\n');
    assert.deepEqual((await items({ type: 'check', columns: ['품목', '값'], written: [['갈륨', '1'], ['네온', '2'], ['텅스텐', '3']] })).data.notWritten, { count: 1, first: ['크립톤'] });
    const one = (await items({ type: 'check', columns: ['품목', '값'], written: [['갈륨', '1']] })).data;
    assert.equal(one.notWritten, undefined); assert.equal(one.moreInData, 3);
});

test('units, rounding and signs are read as a person reads them', async () => {
    const call = run('주,금액,증감,감소율\n2026-W44,"1,500 USD",1.005,1.5\n2026-W45,"2,000 USD",-12.1,2.5\n');
    const check = async (columns, written) => (await call({ type: 'check', columns: ['주', ...columns], written: [['2026-W44', ...written[0]], ['2026-W45', ...written[1]]] }));
    const units = await check(['금액'], [['1,500 EUR'], ['2,000']]);
    assert.equal(units.data.same, 1); assert.equal(units.data.differences, 0);
    assert.deepEqual(units.data.units, [{ key: '2026-W44', column: '금액', written: '1,500 EUR', data: '1,500 USD' }]);
    assert.match(units.text, /숫자는 같지만 단위가 다르게 적힌 값 1개:\n- 2026-W44 · 금액: 적힌 값 1,500 EUR, 자료 1,500 USD/);
    const rounded = await check(['증감'], [['1.01'], ['▽12.1%']]);
    assert.equal(rounded.data.same, 2); assert.equal(rounded.data.rounded, 1);
    assert.deepEqual((await check(['증감'], [['+1.0% 증가'], ['+12.1% 증가']])).data.different.map(({ written, signOnly }) => [written, signOnly]), [['+12.1% 증가', true]]);
});

test('a direction written in words is shown beside the data, not judged', async () => {
    const call = run('주,증감,감소율\n2026-W44,1.005,1.5\n2026-W45,-12.1,2.5\n');
    const check = async (column, first, second) => call({ type: 'check', columns: ['주', column], written: [['2026-W44', first], ['2026-W45', second]] });
    const { data, text } = await check('증감', '1.0% 감소', '12.1% 빠짐');
    assert.equal(data.same, 0); assert.equal(data.differences, 0);
    assert.deepEqual(data.worded.map(({ written, data: value }) => [written, value]), [['1.0% 감소', '1.005'], ['12.1% 빠짐', '-12.1']]);
    assert.match(text, /크기는 같고 부호 없이 글자를 붙여 적은 값 2개입니다\. [^\n]*:\n- 2026-W44 · 증감: 적힌 값 1\.0% 감소, 자료 1\.005\n- 2026-W45 · 증감: 적힌 값 12\.1% 빠짐, 자료 -12\.1/);
    // Another size is a difference whatever the words say.
    assert.deepEqual((await check('증감', '1.2% 감소', '-12.1')).data.different.map(({ written }) => written), ['1.2% 감소']);
    // A column without negative values has no direction to check.
    assert.equal((await check('감소율', '1.5% 감소', '2.5%')).data.same, 2);
});

test('a name written with other spaces or capitals is the same row', async () => {
    const call = run('품목,값,단계\nEUV 포토레지스트,1,주의\n고순도 불화수소,2,주의\n갈륨,3,경계\n네온,4,주의\n');
    const { data } = await call({ type: 'check', columns: ['품목', '값', '단계'], written: [['euv포토레지스트', '1', '주 의'], ['고순도불화수소', '2', '경계']] });
    assert.equal(data.notInData, undefined);
    assert.deepEqual(data.different, [{ key: '고순도불화수소', column: '단계', written: '경계', data: '주의' }]);
});

test('the check call takes the column that names each row, and the stage beside the numbers', async () => {
    const call = run(`주차,품목,번호,재고일수,단계,비고\n${['W44', 'W45'].flatMap(week => ['갈륨', '네온', '텅스텐', '크립톤'].map((item, i) => `2026-${week},${item},${i + 1},${40 + i},${i % 2 ? '주의' : '경계'},메모 ${week}${i}`)).join('\n')}\n`);
    const week = { column: '주차', op: 'eq', value: '2026-W45' };
    const { text } = await call({ type: 'rows', columns: ['주차', '번호', '품목', '재고일수', '단계', '비고'], filter: [week] });
    const offered = JSON.parse(/analysis: (\{.*\})$/.exec(text)[1]);
    assert.deepEqual(offered.columns, ['품목', '재고일수', '단계']); assert.deepEqual(offered.filter, [week]);
    assert.deepEqual(offered.written[0], ['갈륨', '…', '…']);
    offered.written[0] = ['갈륨', '40', '주의'];
    assert.deepEqual((await call(offered)).data.different, [{ key: '갈륨', column: '단계', written: '주의', data: '경계' }]);
});

test('a dash is no value, and the page and order of the rows call before it do not matter', async () => {
    const call = run(EXPORTS);
    const { text, data, isError } = await call({ type: 'check', columns: ['연월', '수출액_억달러', '증감률_퍼센트', '비고'], written: [['2026-08', '161.0', '—', '-'], ['2026-09', '1486.0', '–', '—']], limit: 20, offset: 0, sort_by: '연월', sort: 'desc' });
    assert.equal(isError, false); assert.equal(data.compared, 2); assert.equal(data.differences, 1);
    // The remark of September is blank in the data as well.
    assert.equal(data.dashCells, 3); assert.equal(data.unreadable, undefined);
    assert.match(text, /줄표로 적힌 칸 3개는 대조하지 않았습니다\./);
    assert.ok((await call({ type: 'check', columns: ['연월', '수출액_억달러'], written: [['2026-08', '—']] })).isError);
});

test('a key with several rows is refused with the condition that leaves one', async () => {
    const call = run('품목,연월,수출액\nHBM,2026-08,32.0\nHBM,2026-09,33.2\nDRAM,2026-09,64.2\n');
    const refused = await call({ type: 'check', columns: ['품목', '수출액'], written: [['HBM', '32.3']] });
    assert.ok(refused.isError);
    assert.match(refused.text, /품목 HBM의 행이 자료에 2개 있어[\s\S]*연월 열이 서로 다릅니다\(2026-08~2026-09\)[\s\S]*\{"column":"연월","op":"eq","value":"2026-09"\}/);
    const one = await call({ type: 'check', columns: ['품목', '수출액'], written: [['HBM', '32.3']], filter: [{ column: '연월', op: 'eq', value: '2026-09' }] });
    assert.deepEqual(one.data.different, [{ key: 'HBM', column: '수출액', written: '32.3', data: '33.2' }]);
});

test('a call without written values is refused without showing the values of the data', async () => {
    const call = run(EXPORTS), columns = ['연월', '수출액_억달러'];
    for (const written of [undefined, [], [['2026-08']], [['2026-08', 161]], [['2026-08', '…']], [['2026-08', '']]]) {
        const { text, isError } = await call({ type: 'check', columns, written });
        assert.ok(isError, JSON.stringify(written)); assert.match(text, /written/); assert.doesNotMatch(text, /150\.2|160\.1/);
    }
});

test('a short rows result ends with the check call for the same rows, and that call runs', async () => {
    const call = run(EXPORTS);
    const rows = await call({ type: 'rows', columns: ['수출액_억달러', '비고'], filter: [{ column: '연월', op: 'gte', value: '2026-08' }] });
    const offered = JSON.parse(/analysis: (\{.*\})$/.exec(rows.text)[1]);
    assert.deepEqual(offered, { type: 'check', columns: ['연월', '수출액_억달러'], written: [['2026-08', '…'], ['2026-09', '…']] });
    offered.written[0][1] = '161.0';
    const checked = await call(offered);
    assert.equal(checked.data.compared, 1); assert.equal(checked.data.differences, 1);
});

test('the check call keeps the conditions its key needs and stays away where rows have no name', async () => {
    const call = run('품목,연월,수출액\nHBM,2026-08,32.0\nHBM,2026-09,33.2\nDRAM,2026-08,60.1\nDRAM,2026-09,64.2\n');
    const september = { column: '연월', op: 'eq', value: '2026-09' }, hbm = { column: '품목', op: 'eq', value: 'HBM' };
    const offered = async analysis => { const m = /analysis: (\{.*\})$/.exec((await call({ type: 'rows', ...analysis })).text); return m && JSON.parse(m[1]); };
    assert.deepEqual(await offered({ columns: ['품목', '수출액'], filter: [september] }), { type: 'check', columns: ['품목', '수출액'], written: [['HBM', '…'], ['DRAM', '…']], filter: [september] });
    assert.deepEqual(await offered({ columns: ['연월', '수출액'], filter: [hbm] }), { type: 'check', columns: ['연월', '수출액'], written: [['2026-08', '…'], ['2026-09', '…']], filter: [hbm] });
    assert.equal(await offered({ columns: ['품목', '수출액'] }), null);
    assert.equal(await offered({ columns: ['품목', '연월'], filter: [september] }), null);
    // One row picked by its key: the key is taken from the condition.
    assert.deepEqual(await offered({ columns: ['수출액'], filter: [hbm, september] }), { type: 'check', columns: ['품목', '수출액'], written: [['HBM', '…']], filter: [september] });
    assert.equal(await offered({ columns: ['수출액'] }), null);
});

test('the check call of a long or paged result shows its last row', async () => {
    const call = run(`연월,수출액\n${Array.from({ length: 16 }, (_, i) => `${2010 + i}-01,${i}`).join('\n')}\n`);
    const written = async analysis => JSON.parse(/analysis: (\{.*\})$/.exec((await call({ type: 'rows', columns: ['연월', '수출액'], ...analysis })).text)[1]).written;
    assert.deepEqual(await written({}), [['2025-01', '…']]);
    assert.deepEqual(await written({ limit: 3 }), [['2010-01', '…'], ['2011-01', '…'], ['2012-01', '…']]);
    assert.equal((await written({ limit: 15, offset: 1 })).length, 15);
});

test('long lists are cut with their number, and English results hold no Korean of their own', async () => {
    const rows = Array.from({ length: 60 }, (_, i) => [`K${i}`, String(i)]);
    const call = run(`item,value\n${rows.map(row => row.join(',')).join('\n')}\n`, 'en');
    const { text, data } = await call({ type: 'check', columns: ['item', 'value'], written: rows.map(([key, value]) => [key, String(Number(value) + 1)]) });
    assert.equal(data.differences, 60); assert.equal(data.different.length, 40);
    assert.match(text, /Compared 60 written values: 0 the same, 60 different\./); assert.match(text, /- and 20 more/);
    const sample = await call({ type: 'rows', columns: ['item', 'value'], limit: 3, offset: 57 });
    assert.match(sample.text, /comparing by eye misses values/);
    for (const value of [text, sample.text]) assert.doesNotMatch(value, /\p{Script=Hangul}/u);
});

test('a call without a type and without written values is read as before', async () => {
    const names = Array.from({ length: 9 }, (_, i) => `v${i}`);
    const call = run(`name,${names.join(',')}\nA,${names.map((_, i) => i).join(',')}\nB,${names.map((_, i) => i + 1).join(',')}\n`);
    assert.equal((await call({ columns: names })).data.type, 'summary');
    const unclear = await call({ columns: ['v0', 'v1'] });
    assert.ok(unclear.isError); assert.doesNotMatch(unclear.text, /check/);
});
