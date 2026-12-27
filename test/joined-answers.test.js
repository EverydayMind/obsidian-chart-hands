import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { analyze, parseDataset } from '../src/eda.js';
import { joinedCountLines, joinedItems } from '../src/joined-answers.js';

const require = createRequire(import.meta.url);
const { loadHarness } = require('./helpers/locale-harness');
const code = require('./helpers/build-plugin')();
const provider = (csv, locale = 'ko') => loadHarness(code, locale).exports.createAgentProvider({
    manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: { getAbstractFileByPath: path => ({ path, extension: 'csv' }), cachedRead: async () => csv } }
}, locale, { now: () => new Date(2026, 11, 27) });

// Mail is chosen by 4 rows, alone by 1. Web by 3, phone by 3.
const survey = ['번호,규모,경로,점수', 'a,대,메일,3', 'b,대,메일;웹,4', 'c,소,웹; 전화,5', 'd,소,메일;전화,2', 'e,소,,1', 'f,소,메일;웹;전화,3'].join('\n');
const line = '경로 열에는 한 칸에 여러 항목이 ";"로 이어져 있습니다. 항목마다 센 수: 메일 4, 웹 3, 전화 3(값이 있는 5행, 한 행이 여러 항목에 들어감). 칸 전체로 센 수는 그 항목만 든 행의 수입니다.';

test('the profile counts the items of a column with several choices, not its whole cells', async () => {
    const result = await provider(survey).callTool('eda_profile', { path: 'a.csv' });
    const column = result.structuredContent.columns.find(({ name }) => name === '경로');
    assert.deepEqual(JSON.parse(JSON.stringify(column.itemCounts)), [{ value: '메일', count: 4 }, { value: '웹', count: 3 }, { value: '전화', count: 3 }]);
    assert.equal(column.top, undefined);
    assert.equal(column.distinct, 5);
    assert.ok(result.content[0].text.endsWith(`\n${line}`), result.content[0].text);
    assert.ok(result.structuredContent.columns.find(({ name }) => name === '규모').top);
});

test('counts by such a column tell the counts of the items among the rows that were selected', async () => {
    const data = parseDataset(survey), spec = { type: 'aggregate', columns: ['경로'], function: 'count' };
    assert.deepEqual(joinedCountLines(data, spec, 'ko'), [line]);
    assert.deepEqual(joinedCountLines(data, { ...spec, function: 'mean', columns: ['경로', '점수'] }, 'ko'), []);
    const all = (await provider(survey).callTool('eda_analyze', { path: 'a.csv', analysis: spec })).content[0].text;
    assert.ok(all.includes(line), all);
    const filter = [{ column: '번호', op: 'ne', value: 'a' }];
    const some = (await provider(survey).callTool('eda_analyze', { path: 'a.csv', analysis: { ...spec, filter } })).content[0].text;
    assert.match(some, /메일 3, 웹 3, 전화 3\(값이 있는 4행/);
    const chart = (filters) => provider(survey).callTool('build_chart', { type: 'bar', title: '받는 경로', series: [{ column: 'value' }], source: { path: 'a.csv', ...filters } }, { caller: { turnId: 't' } });
    assert.ok((await chart({ analysis: spec })).content[0].text.includes(line));
    assert.match((await chart({ filter, analysis: spec })).content[0].text, /메일 3, 웹 3, 전화 3\(값이 있는 4행/);
});

test('the line counts the rows that the analysis counted', () => {
    const count = (csv, spec) => joinedCountLines(parseDataset(csv), { type: 'aggregate', function: 'count', ...spec }, 'ko').map(text => text.match(/센 수: (.*)\(값이 있는 (\d+)행/).slice(1).join(' / '));
    const month = value => ['mail', 'web', 'mail;web', 'mail;web'].map(route => `${route},${value}`);
    // "2026.10" is October in a pivot by month and the number 2026.1 in the place of an amount.
    const months = ['route,month', ...month('2026.1'), ...month('2026.2'), ...month('2026.10'), 'mail,2026.10'].join('\n'), filter = [{ column: 'month', op: 'lt', value: '2026.2' }];
    const rows = ['pivot', 'aggregate'].map(type => {
        const spec = { type, columns: ['route', 'month'], function: 'count', filter }, result = analyze(parseDataset(months), spec, 'ko');
        assert.equal(count(months, spec)[0].split(' / ')[1], String(result.filteredRows));
        return result.filteredRows;
    });
    assert.deepEqual(rows, [4, 9]);
    // A pivot leaves out a row without a value in the other column, an aggregate groups by its first column only.
    const blank = ['route,group', 'mail,A', 'web,A', 'mail;web,A', 'mail;web,A', 'mail;web,', 'mail,'].join('\n');
    assert.deepEqual(count(blank, { type: 'pivot', columns: ['route', 'group'] }), ['mail 3, web 3 / 4']);
    assert.deepEqual(count(blank, { columns: ['group', 'route'] }), []);
    // The whole column tells that the cells are lists, also when few of them were selected.
    const few = ['route', 'mail', 'mail', 'web', ...Array(4).fill('mail;web')].join('\n');
    assert.deepEqual(count(few, { columns: ['route'], filter: [{ column: 'route', op: 'ne', value: 'web' }] }), ['mail 6, web 4 / 6']);
});

test('cells are lists only when the same items come back in different combinations', () => {
    const none = cells => assert.equal(joinedItems(cells), undefined, cells.join(' / '));
    none(['메일', '웹', '메일']);
    none(['메일;웹', '웹', '메일 ']); // One joined cell can be a text with a semicolon.
    none(['예, 그렇다', '아니오, 아니다', '예, 그렇다', '아니오, 아니다']); // A comma inside the choice itself.
    none(['서울; 첫 의견', '부산; 둘째 의견', '서울; 셋째 의견']); // Free text: most parts occur once.
    none(['1,234', '2,345', '1,345']);
    none([]);
    none(['Kim, Alex', 'Kim, Sam', 'Lee, Alex', 'Lee, Sam', 'Park, Alex', 'Park, Sam']);
    none(['mail', 'web', 'mail;web', 'mail;web', 'phone|web', 'phone|web']);
    none(['x;y', 'x', 'y', `${';'.repeat(600)}x`]);
    assert.deepEqual(joinedItems(['A, B', 'B, A', 'A', 'B', 'A,A']).items, [{ value: 'A', count: 4 }, { value: 'B', count: 3 }]);
    assert.equal(joinedItems(['A|B', 'B|C', 'A|C', 'A', 'B', 'C']).separator, '|');
    // Codes of the choices are lists as well.
    assert.deepEqual(joinedItems(['1,2', '1,3', '2,3', '1']).items.map(({ value }) => value), ['1', '2', '3']);
});
