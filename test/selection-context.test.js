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
const bundle = new Module(path.join(__dirname, 'selection-context-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const { createAgentProvider } = bundle.exports;
const run = (csv, locale = 'ko') => {
    const p = createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: { getAbstractFileByPath: file => file === 'data.csv' ? { path: file, extension: 'csv' } : null, cachedRead: async () => csv } } }, locale);
    return async analysis => {
        const result = await p.callTool('eda_analyze', { path: 'data.csv', analysis });
        return { text: result.content[0].text, lines: result.content[0].text.split('\n'), data: result.structuredContent, isError: Boolean(result.isError) };
    };
};
const is = (column, value, op = 'eq') => ({ column, op, value });
const COUNTS = '주차,정상,주의,비고\n2026-W50,12,3,\n2026-W51,11,4,설비 점검\n2027-W01,9,6,\n';
const STOCK = `주차,품목,재고일수\n${['2026-W09', '2026-W10', '2026-W11'].flatMap((week, i) => ['가', '나'].map((item, k) => `${week},${item},${40 - i + k * 10}`)).join('\n')}`;
const before = /바로 앞 기간|period before/;

test('one row picked by its period comes with the row of the period before', async () => {
    const ko = run(COUNTS), columns = ['정상', '주의', '비고'];
    const { lines, data } = await ko({ type: 'rows', columns, filter: [is('주차', '2027-W01')] });
    assert.equal(lines[1], '바로 앞 기간(주차 2026-W51)의 행: 정상 11, 주의 4, 비고 설비 점검');
    assert.equal(data.rows.length, 1);
    // A blank cell of that row is left out, and the period itself is not repeated.
    assert.equal((await ko({ type: 'rows', columns: ['주차', ...columns], filter: [is('주차', '2026-W51')] })).lines[1], '바로 앞 기간(주차 2026-W50)의 행: 정상 12, 주의 3');
    assert.equal((await run(COUNTS, 'en')({ type: 'rows', columns: ['정상'], filter: [is('주차', '2026-W51')] })).lines[1], 'The row of the period before (주차 2026-W50): 정상 12');
});

test('the row before keeps the other conditions of the filter', async () => {
    const stock = run(STOCK);
    assert.equal((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '나'), is('주차', '2026-W10')] })).lines[1], '바로 앞 기간(주차 2026-W09)의 행: 재고일수 50');
    // Written in another way in the filter, the period is the same one.
    assert.equal((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '가'), is('주차', 'W11', 'contains')] })).lines[1], '바로 앞 기간(주차 2026-W10)의 행: 재고일수 39');
});

test('no row before is given without one period, one row or one row before', async () => {
    const counts = run(COUNTS), stock = run(STOCK);
    for (const [call, analysis] of [
        [counts, { type: 'rows', columns: ['정상'], filter: [is('주차', '2026-W50')] }],
        [counts, { type: 'rows', columns: ['주차'], filter: [is('주차', '2026-W51')] }],
        [counts, { type: 'rows', columns: ['주차', '정상'], filter: [is('비고', '설비 점검')] }],
        [counts, { type: 'rows', columns: ['정상'], filter: [is('주차', '2026-W51', 'gte')] }],
        [counts, { type: 'summary', columns: ['정상'], filter: [is('주차', '2026-W51')] }],
        [counts, { type: 'rows', columns: ['정상'] }],
        [stock, { type: 'rows', columns: ['품목', '재고일수'], filter: [is('주차', '2026-W10')] }],
        [run('주차,품목,값\n2026-W09,가,1\n2026-W09,나,2\n2026-W10,가,3'), { type: 'rows', columns: ['값'], filter: [is('주차', '2026-W10')] }],
        [run('번호,값\n1,5\n2,6'), { type: 'rows', columns: ['값'], filter: [is('번호', '2')] }]
    ]) {
        const { text, isError } = await call(analysis);
        assert.equal(isError, false, text);
        assert.doesNotMatch(text, before, JSON.stringify(analysis));
    }
});

test('a filter value that no row has is answered with the similar values', async () => {
    const week = await run(COUNTS)({ type: 'rows', columns: ['정상'], filter: [is('주차', 'W51')] });
    assert.equal(week.data.filteredRows, 0);
    assert.deepEqual(week.lines.slice(1), ["주차 열에 'W51' 값이 없습니다. 비슷한 값: 2026-W51(1행)."]);
    assert.deepEqual((await run(COUNTS, 'en')({ type: 'summary', columns: ['정상'], filter: [is('주차', 'w51')] })).lines.slice(1), ["Column 주차 has no 'w51'. Similar values: 2026-W51 (1 row)."]);
});

test('without a similar value the column shows what it holds', async () => {
    const stock = run(STOCK);
    const item = await stock({ type: 'rows', columns: ['재고일수'], filter: [is('주차', '2026-W10'), is('품목', '다')] });
    assert.deepEqual(item.lines.slice(1), ['조건마다 따로 맞는 행 수: 주차 2026-W10 → 2, 품목 다 → 0.', "품목 열에 '다' 값이 없습니다. 있는 값: 가, 나."]);
    const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
    const long = `연월,값,메모\n${[...months].reverse().map((month, i) => `${month},${i * 5},`).join('\n')}`;
    const many = run(long), english = run(long, 'en');
    assert.equal((await many({ type: 'rows', columns: ['값'], filter: [is('연월', '2027-01')] })).lines[1], "연월 열에 '2027-01' 값이 없습니다. 있는 값: 2026-01~2026-12(12가지).");
    assert.equal((await many({ type: 'rows', columns: ['연월'], filter: [is('값', '7')] })).lines[1], "값 열에 '7' 값이 없습니다. 있는 값: 0~55(12가지).");
    assert.equal((await many({ type: 'rows', columns: ['연월'], filter: [is('메모', '확인')] })).lines[1], "메모 열에 '확인' 값이 없습니다. 이 열은 모두 비어 있습니다.");
    assert.equal((await english({ type: 'rows', columns: ['값'], filter: [is('연월', '2027-01')] })).lines[1], "Column 연월 has no '2027-01'. It holds 12 values from 2026-01 to 2026-12.");
    const names = `이름,값\n${Array.from({ length: 10 }, (_, i) => `부서${'가나다라마바사아자차'[i]},${i}`).join('\n')}`;
    assert.equal((await run(names)({ type: 'rows', columns: ['값'], filter: [is('이름', '총무')] })).lines[1], "이름 열에 '총무' 값이 없습니다. 있는 값: 부서가, 부서나, 부서다, 부서라, 부서마, 부서바, 부서사, 부서아 외 2가지.");
});

test('conditions that match only apart are counted, and a check names nothing the data does not hold', async () => {
    const stock = run(STOCK);
    assert.deepEqual((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '가'), is('재고일수', '45', 'gt')] })).lines.slice(1), ['조건마다 따로 맞는 행 수: 품목 가 → 3, 재고일수 45 초과 → 3.']);
    const check = await stock({ type: 'check', columns: ['품목', '재고일수'], written: [['가', '40']], filter: [is('주차', 'W09')] });
    assert.match(check.text, /비슷한 값: 2026-W09\(2행\)\./);
    assert.match(check.text, /자료에 없는 품목 1개: 가\.$/m);
    assert.doesNotMatch((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '가')] })).text, /값이 없습니다|따로 맞는/);
});

test('two columns of periods give the row before only when they name the same one', async () => {
    const entered = rows => run(`주차,입력일,값\n${rows.join('\n')}`), ask = (call, ...filter) => call({ type: 'rows', columns: ['값'], filter });
    const both = [is('주차', '2026-W03'), is('입력일', '2026-04-10')];
    const crossed = entered(['2026-W01,2026-03-10,10', '2026-W02,2026-01-10,20', '2026-W03,2026-04-10,30']);
    for (const filter of [both, [...both].reverse()]) assert.doesNotMatch((await ask(crossed, ...filter)).text, before);
    assert.equal((await ask(entered(['2026-W01,2026-01-10,10', '2026-W02,2026-03-10,20', '2026-W03,2026-04-10,30']), ...both)).lines[1], '바로 앞 기간(주차 2026-W02)의 행: 값 20');
    // March of the year before is not the month before.
    const split = run('연도,월,값\n2025,3월,1\n2026,2월,2\n2026,3월,3');
    assert.doesNotMatch((await split({ type: 'rows', columns: ['값'], filter: [is('연도', '2026'), is('월', '3월')] })).text, before);
});

test('a numbered month next to a year gives no row before', async () => {
    const monthly = run('year,month,item,value\n2025,2,가,5\n2025,3,가,1\n2026,2,가,2\n2026,3,가,3\n');
    const both = await monthly({ type: 'rows', columns: ['value'], filter: [is('year', '2026'), is('month', '3')] });
    assert.equal(both.data.rows.length, 1);
    assert.doesNotMatch(both.text, before);
    // A name next to the year is no part of it.
    const yearly = run('연도,품목,값\n2025,가,1\n2025,나,7\n2026,가,3\n2026,나,9\n');
    assert.equal((await yearly({ type: 'rows', columns: ['값'], filter: [is('연도', '2026'), is('품목', '나')] })).lines[1], '바로 앞 기간(연도 2025)의 행: 값 7');
});

test('a row before without a value says so', async () => {
    const gap = '주차,값,메모\n2026-W01,,\n2026-W02,2,\n';
    assert.equal((await run(gap)({ type: 'rows', columns: ['값'], filter: [is('주차', '2026-W02')] })).lines[1], '바로 앞 기간(주차 2026-W01)의 행: 요청한 열이 모두 빈 칸');
    assert.equal((await run(gap, 'en')({ type: 'rows', columns: ['값'], filter: [is('주차', '2026-W02')] })).lines[1], 'The row of the period before (주차 2026-W01): the requested columns are blank');
});

test('a similar value is not a piece of a longer number', async () => {
    const weeks = run(`주차,값\n${Array.from({ length: 12 }, (_, i) => `2026-W${String(i + 1).padStart(2, '0')},${i}`).join('\n')}`);
    const line = async value => (await weeks({ type: 'rows', columns: ['값'], filter: [is('주차', value)] })).lines[1];
    assert.equal(await line('W1'), "주차 열에 'W1' 값이 없습니다. 비슷한 값: 2026-W01(1행).");
    assert.equal(await line('W10'), "주차 열에 'W10' 값이 없습니다. 비슷한 값: 2026-W10(1행).");
    assert.equal(await line('W4 (1월)'), "주차 열에 'W4 (1월)' 값이 없습니다. 있는 값: 2026-W01~2026-W12(12가지).");
    assert.equal((await run('값,메모\n100,a\n99100,b\n101,c')({ type: 'rows', columns: ['메모'], filter: [is('값', '99')] })).lines[1], "값 열에 '99' 값이 없습니다. 있는 값: 100, 99100, 101.");
});

test('a long text is no similar value, and the condition is shown with its blanks', async () => {
    const long = await run(`비고,값\nx${'1'.repeat(300000)}x,1\n설비 점검,2\n`)({ type: 'rows', columns: ['값'], filter: [is('비고', '1'.repeat(150))] });
    assert.doesNotMatch(long.text, /비슷한 값/);
    const codes = await run('코드,값\nW10,1\nW20,2\n')({ type: 'rows', columns: ['값'], filter: [is('코드', ' W', 'prefix')] });
    assert.match(codes.text, /코드 열에는 앞부분이 ' W'인 값이 없습니다\. 비슷한 값: W10\(1행\), W20\(1행\)\./);
});

test('text that no value holds or begins with is answered in the same way', async () => {
    const names = '이름,날짜,값\n총무과,2026-10-05,1\n인사과,2026-10-12,2', ko = run(names), en = run(names, 'en');
    const ask = (call, ...filter) => call({ type: 'rows', columns: ['값'], filter });
    assert.equal((await ask(ko, is('이름', '팀', 'contains'))).lines[1], "이름 열에는 '팀' 글자가 든 값이 없습니다. 있는 값: 총무과, 인사과.");
    assert.equal((await ask(en, is('이름', '팀', 'contains'))).lines[1], "Column 이름 has no value containing '팀'. It holds: 총무과, 인사과.");
    assert.equal((await ask(ko, is('이름', '무과', 'prefix'))).lines[1], "이름 열에는 앞부분이 '무과'인 값이 없습니다. 비슷한 값: 총무과(1행).");
    assert.equal((await ask(en, is('날짜', '2025', 'prefix'))).lines[1], "Column 날짜 has no value starting with '2025'. It holds: 2026-10-05, 2026-10-12.");
    // The same words with two meanings, and an operand of any length.
    assert.equal((await ask(ko, is('날짜', '2026-10', 'prefix'), is('날짜', '2026-10'))).lines[1], '조건마다 따로 맞는 행 수: 날짜 앞부분 2026-10 → 2, 날짜 2026-10 → 0.');
    assert.equal((await ask(en, is('날짜', '2026-10', 'prefix'), is('날짜', '2026-10'))).lines[1], 'Rows that match each condition by itself: 날짜 starting with 2026-10 → 2, 날짜 2026-10 → 0.');
    const long = await ask(ko, is('이름', '가'.repeat(6000), 'contains'), is('값', '1'));
    assert.ok(long.text.split('\n').slice(1).join('\n').length < 400, long.text.slice(0, 200));
    assert.deepEqual((await ask(ko, is('이름', ' '))).lines.slice(1), []);
});
