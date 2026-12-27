import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { analyze, parseDataset } from '../src/eda.js';
import { codesLeftLines } from '../src/every-column.js';

const require = createRequire(import.meta.url);
const { chartBlock } = require('./helpers/chart-block');
const { loadHarness } = require('./helpers/locale-harness');
const code = require('./helpers/build-plugin')();
const plain = value => JSON.parse(JSON.stringify(value));
const provider = (csv, locale = 'ko') => loadHarness(code, locale).exports.createAgentProvider({
    manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: { getAbstractFileByPath: path => ({ path, extension: 'csv' }), cachedRead: async () => csv } }
}, locale, { now: () => new Date(2026, 11, 27) });

// 9 means "no answer". Means without it: Q1 3 (2, 4), Q2 4 (5, 3), Q3 2 (1, 2, 3).
const survey = ['번호,규모,Q1,Q2,Q3', 'a,대,2,5,1', 'b,대,4,9,2', 'c,소,9,3,3', 'd,소,,,'].join('\n');
const columns = ['Q1', 'Q2', 'Q3'], none = { column: '*', op: 'ne', value: '9' };
const means = result => Object.fromEntries(result.perColumn.map(({ column, statistics }) => [column, [statistics.count, statistics.mean]]));

test('a condition on "*" leaves a code out of each listed column on its own', () => {
    const data = parseDataset(survey);
    const result = analyze(data, { type: 'summary', columns, function: 'mean', filter: [none] }, 'ko');
    assert.deepEqual(means(result), { Q1: [2, 3], Q2: [2, 4], Q3: [3, 2] });
    assert.deepEqual(result.leftOutCells, { Q1: 1, Q2: 1, Q3: 0 });
    assert.deepEqual(result.filter, [none]);
    assert.equal(data.rows[1][3], '9');
    // The type is known from the condition, a range works the same way, and conditions that pick rows still do.
    assert.deepEqual(means(analyze(data, { columns, filter: [{ column: '*', op: 'lte', value: '5' }] }, 'ko')), means(result));
    assert.deepEqual(means(analyze(data, { type: 'summary', columns, filter: [none, { column: '규모', op: 'eq', value: '대' }] }, 'ko')), { Q1: [2, 3], Q2: [1, 5], Q3: [2, 1.5] });
    const by = analyze(data, { type: 'summary', columns, by: '규모', function: 'mean', filter: [none] }, 'ko');
    assert.deepEqual(by.groups.map(({ group, values }) => [group, values]), [['대', [3, 5, 1.5]], ['소', [null, 3, 3]]]);
    assert.throws(() => analyze(data, { type: 'aggregate', columns: ['규모', 'Q1'], function: 'mean', filter: [none] }, 'en'), /summary only/);
});

test('a condition on one question names the code that stays in the others', () => {
    const data = parseDataset(survey), line = (filter, more = {}) => codesLeftLines(data, { type: 'summary', columns, filter, ...more }, 'ko');
    for (const filter of [[{ column: 'Q1', op: 'ne', value: '9' }], [{ column: 'Q1', op: 'lte', value: '5' }]]) {
        const [text, ...rest] = line(filter);
        assert.match(text, /뺀 값\(9\)이 다른 열에는 남아 .*: Q2 1개\. .*\{"column":"\*","op":"ne","value":"9"\}/);
        assert.equal(rest.length, 0);
    }
    // Nothing is left in the others, the condition is about another column, or it cuts a range of amounts.
    assert.deepEqual(line([{ column: 'Q2', op: 'ne', value: '9' }], { columns: ['Q2', 'Q3'] }), []);
    assert.deepEqual(line([{ column: '규모', op: 'ne', value: '대' }]), []);
    assert.deepEqual(line([none]), []);
    const amounts = parseDataset('월,수출,수입\n1,10,40\n2,20,30\n3,30,20\n4,40,10');
    assert.deepEqual(codesLeftLines(amounts, { type: 'summary', columns: ['수출', '수입'], filter: [{ column: '수출', op: 'gt', value: '30' }] }, 'en'), []);
});

for (const locale of ['ko', 'en']) test(`the call that the line gives is analyzed and drawn (${locale})`, async () => {
    const p = provider(survey, locale), call = filter => p.callTool('eda_analyze', { path: 'survey.csv', analysis: { type: 'summary', columns, function: 'mean', filter } });
    const first = await call([{ column: 'Q1', op: 'ne', value: '9' }]);
    assert.ok(first.content[0].text.includes('{"column":"*","op":"ne","value":"9"}'), first.content[0].text);
    const second = await call([none]);
    assert.notEqual(second.isError, true, second.content[0].text);
    assert.ok(!second.content[0].text.includes('"column":"*","op":"ne","value":"9"}을'));
    const { chartArgs } = second.structuredContent;
    assert.deepEqual(plain(chartArgs.source.analysis.filter), [none]);
    const drawn = await p.callTool('build_chart', { ...plain(chartArgs), style: 'report', title: 'Q' });
    assert.notEqual(drawn.isError, true, drawn.content[0].text);
    assert.deepEqual(JSON.parse(chartBlock(plain(drawn)).split('\n').slice(1, -1).filter(text => !text.startsWith('#')).join('\n')).data[0].y, [3, 4, 2]);
    assert.match(drawn.structuredContent.staticBlock, locale === 'ko' ? /열마다 9 제외/ : /in each column not 9/);
    // Rows are not cells: a chart straight from the rows cannot take the condition.
    assert.equal((await p.callTool('build_chart', { type: 'bar', source: { path: 'survey.csv', labels: '번호', filter: [none] }, series: [{ column: 'Q1' }] })).isError, true);
});
