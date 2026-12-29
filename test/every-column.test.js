import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { analyze, parseDataset } from '../src/eda.js';
import { codesLeftLines, codesLeftRefusal, strayCodeLines } from '../src/every-column.js';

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

test('a number apart from the scale is named when nothing leaves it out', () => {
    const data = parseDataset(['규모,Q1,Q2,Q3,건수', '대,1,1,1,1', '대,2,2,2,2', '소,3,3,3,3', '소,5,4,9,7', '소,4,9,,9', '소,9,-9,5,4', '소,99,2,4,12'].join('\n'));
    const line = (spec, table = data) => strayCodeLines(table, { type: 'summary', ...spec }, 'ko');
    assert.deepEqual(line({ columns: ['Q1', 'Q2'] }), ['이어지는 점수와 떨어진 값이 함께 든 열이 있고, 아래 계산에는 그 값도 들어 있습니다: Q1 (1~5, 9 × 1, 99 × 1, 9·99를 뺀 평균 3.00·5개); Q2 (1~4, -9 × 1, 9 × 1, -9·9를 뺀 평균 2.40·5개). 무응답 같은 코드라면 filter에 {"column":"*","op":"ne","value":"9"}, {"column":"*","op":"ne","value":"99"}, {"column":"*","op":"ne","value":"-9"}을 더해 빼세요.']);
    assert.match(line({ type: 'aggregate', columns: ['규모', 'Q1'], function: 'mean' })[0], /\{"column":"Q1","op":"ne","value":"9"\}/);
    // Counts that go on past a gap, counts of answers, a code that a condition took out, and a table without one.
    assert.deepEqual(line({ columns: ['건수'] }), []);
    assert.deepEqual(line({ type: 'aggregate', columns: ['Q1'], function: 'count' }), []);
    assert.deepEqual(line({ columns: ['Q1'], filter: [{ column: 'Q1', op: 'lte', value: '5' }] }), []);
    // A condition on every column took one code out; the others stay, and a sum of small numbers is not an average of answers.
    assert.match(line({ columns: ['Q1', 'Q2'], filter: [none] })[0], /Q1 \(1~5, 99 × 1, 99를 뺀 평균 3\.00·5개\); Q2 \(1~4, -9 × 1, -9를 뺀 평균 2\.40·5개\)/);
    assert.deepEqual(line({ type: 'aggregate', columns: ['규모', 'Q1'], function: 'sum' }), []);
    assert.deepEqual(line({ type: 'aggregate', columns: ['규모', 'Q'], function: 'mean' }, parseDataset('규모,Q\nA,1\nA,2\nA,3\n,9')), []);
    assert.deepEqual(line({ columns: ['a'] }, parseDataset('a\n1\n2\n3\n4\n5\n6\n7\n8\n9')), []);
    assert.deepEqual(line({ columns: ['a'] }, parseDataset('a\n1.5\n2\n3\n9')), []);
});

for (const locale of ['ko', 'en']) test(`averages by group say that a code is in them (${locale})`, async () => {
    const table = ['규모,Q1,Q2', '대,1,2', '대,2,3', '소,3,1', '소,9,4', '소,4,9'].join('\n');
    const call = filter => provider(table, locale).callTool('eda_analyze', { path: 'survey.csv', analysis: { type: 'summary', columns: ['Q1', 'Q2'], by: '규모', function: 'mean', ...(filter ? { filter } : {}) } });
    const { text } = (await call()).content[0];
    assert.match(text, /Q1 \(1~4, 9 × 1\); Q2 \(1~4, 9 × 1\)/);
    assert.ok(text.includes('{"column":"*","op":"ne","value":"9"}'));
    assert.ok(!(await call([none])).content[0].text.includes('9 × 1'));
});

test('rows that do not show the whole scale take it from the column', () => {
    // No large company answered 1, and only 2 and 3 are left of the scale of Q2.
    const data = parseDataset(['규모,Q1,Q2', '대,2,2', '대,3,3', '대,5,9', '대,9,3', '소,1,1', '소,4,4'].join('\n'));
    const large = [{ column: '규모', op: 'eq', value: '대' }], line = (more = {}) => strayCodeLines(data, { type: 'summary', columns: ['Q1', 'Q2'], function: 'mean', filter: large, ...more }, 'ko');
    assert.match(line()[0], /Q1 \(1~5, 9 × 1, 9를 뺀 평균 3\.33·3개\); Q2 \(1~4, 9 × 1, 9를 뺀 평균 2\.67·3개\)/);
    // The code is not in the rows in use, or it is left out already.
    assert.deepEqual(line({ filter: [{ column: '규모', op: 'eq', value: '소' }] }), []);
    assert.deepEqual(line({ filter: [...large, none] }), []);
    // A condition on one question is held back for the code that stays in the other.
    assert.match(codesLeftRefusal(data, { type: 'summary', columns: ['Q1', 'Q2'], filter: [...large, { column: 'Q1', op: 'ne', value: '9' }] }, 'ko'), /다른 열에 남아 평균에 들어갑니다: Q2 1개/);
    // Rows that show a scale of their own keep it: the column holds the answers to several questions.
    const long = parseDataset(['문항,점수', ...[1, 2, 3, 9].map(value => `가,${value}`), ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(value => `나,${value}`)].join('\n'));
    const asked = question => strayCodeLines(long, { type: 'summary', columns: ['점수'], filter: [{ column: '문항', op: 'eq', value: question }] }, 'ko');
    assert.match(asked('가')[0], /점수 \(1~3, 9 × 1/);
    assert.deepEqual(asked('나'), []);
    // Rows with nothing on the scale of the column show nothing of it: these are answers from 0 to 10.
    const high = parseDataset(['문항,점수', ...[1, 2, 3, 4, 5, 9].map(value => `가,${value}`), '나,8', '나,9', '나,9'].join('\n'));
    assert.deepEqual(strayCodeLines(high, { type: 'summary', columns: ['점수'], filter: [{ column: '문항', op: 'eq', value: '나' }] }, 'ko'), []);
});

test('the average told without the code is the one that the condition gives', () => {
    const data = parseDataset(['Q1,Q2', '1,1', '2,8', '3,2', '4,3', '9,9', '4,'].join('\n')), spec = { type: 'summary', columns: ['Q1'] };
    assert.match(strayCodeLines(data, spec, 'ko')[0], /Q1 \(1~4, 9 × 1, 9를 뺀 평균 2\.80·5개\)/);
    assert.equal(means(analyze(data, { ...spec, columns: ['Q1', 'Q2'], function: 'mean', filter: [none] }, 'ko')).Q1.join(), '5,2.8');
    assert.match(strayCodeLines(data, { ...spec, function: 'median' }, 'ko')[0], /9를 뺀 중앙값 3\.00·5개/);
    assert.match(strayCodeLines(data, { ...spec, function: 'median' }, 'en')[0], /median of the other 5: 3\.00/);
    assert.match(strayCodeLines(data, { ...spec, columns: ['Q2'] }, 'ko')[0], /8·9를 뺀 평균 2\.00·3개/);
    // The same rounding and the same reading of a cell as the condition: 2.675, and 09 is a 9.
    const halfway = parseDataset(['Q1', '1', ...Array(11).fill('2'), ...Array(28).fill('3'), '9'].join('\n')), written = parseDataset(['Q1', 1, 2, 3, 4, 5, 6, 7, 8, '09', 9].join('\n'));
    assert.match(strayCodeLines(halfway, spec, 'ko')[0], /9를 뺀 평균 2\.68·40개/);
    assert.match(strayCodeLines(written, spec, 'ko')[0], /9를 뺀 평균 4\.50·8개/);
    // One number for all would not be the average of a group.
    assert.doesNotMatch(strayCodeLines(data, { ...spec, by: 'Q2' }, 'ko')[0] ?? '', /뺀 평균/);
});

test('a column where the code is an answer stays out of the advice', () => {
    const rows = Array.from({ length: 11 }, (_, i) => `${i < 5 ? i + 1 : i === 5 ? 9 : ''},${i === 4 ? 9 : i % 5 + 1},${i}`), data = parseDataset(['Q1,Q2,NPS', ...rows].join('\n'));
    const spec = { type: 'summary', columns: ['Q1', 'Q2', 'NPS'], function: 'mean' };
    assert.match(strayCodeLines(data, spec, 'ko')[0], /: Q1 \(1~5, 9 × 1, 9를 뺀 평균 3\.00·5개\); Q2 \(1~5, 9 × 1, 9를 뺀 평균 2\.60·10개\)\. .* NPS에서는 그 값이 점수일 수 있으니 그 열은 columns에서 빼고 따로 부르세요\.$/);
    assert.match(codesLeftLines(data, { ...spec, filter: [{ column: 'Q1', op: 'ne', value: '9' }] }, 'en')[0], /below: Q2 1\. .* In NPS that value can be an answer/);
    assert.deepEqual(codesLeftLines(data, { ...spec, columns: ['Q1', 'NPS'], filter: [{ column: 'Q1', op: 'ne', value: '9' }] }, 'en'), []);
});

test('cells left out are counted in the selected rows', () => {
    const data = parseDataset(survey), summary = more => analyze(data, { type: 'summary', columns, ...more }, 'ko');
    assert.deepEqual(summary({ filter: [none, { column: '규모', op: 'eq', value: '대' }] }).leftOutCells, { Q1: 0, Q2: 1, Q3: 0 });
});

test('the same condition on several questions tells how many answered rows went with it', () => {
    const data = parseDataset(survey), line = (filter, locale = 'ko') => codesLeftLines(data, { type: 'summary', columns, filter }, locale), on = names => names.map(column => ({ column, op: 'ne', value: '9' }));
    assert.deepEqual(line(on(columns)), ['ne 9 조건을 3개 열에 함께 걸어, 다른 열에는 답이 있는 행 2개가 통째로 빠졌습니다. 열마다 따로 빼려면 그 조건들 대신 {"column":"*","op":"ne","value":"9"}을 주세요.']);
    assert.match(line(on(['Q1', 'Q2']), 'en')[0], /on 2 columns together dropped 2 whole rows/);
    assert.deepEqual(line([{ column: 'Q1', op: 'ne', value: '7' }, { column: 'Q2', op: 'ne', value: '7' }]), []);
    assert.deepEqual(line([{ column: 'Q1', op: 'gte', value: '2' }, { column: 'Q1', op: 'lte', value: '9' }]), []);
    const amounts = parseDataset('월,수출,수입\n1,10,40\n2,20,30\n3,30,20\n4,40,10');
    assert.deepEqual(codesLeftLines(amounts, { type: 'summary', columns: ['수출', '수입'], filter: ['수출', '수입'].map(column => ({ column, op: 'gt', value: '30' })) }, 'ko'), []);
});

for (const locale of ['ko', 'en']) test(`averages that count in the code just left out of one question are held back (${locale})`, async () => {
    const table = ['규모,Q1,Q2,Q3,Q4', '대,1,2,1,1', '대,2,3,2,2', '소,3,1,3,3', '소,9,4,4,4', '소,4,9,5,5'].join('\n'), first = [{ column: 'Q1', op: 'ne', value: '9' }];
    const analysis = { type: 'summary', columns: ['Q1', 'Q2'], by: '규모', function: 'mean' }, p = provider(table, locale), ctx = { runId: 'r', turnId: 't' };
    const asked = [
        await p.callTool('eda_analyze', { path: 'survey.csv', analysis: { ...analysis, filter: first } }, ctx),
        await p.callTool('eda_analyze', { path: 'survey.csv', analysis: { columns: ['Q1', 'Q2', 'Q3', 'Q4'], function: 'mean', filter: first } }, ctx),
        await p.callTool('build_chart', { type: 'bar', source: { path: 'survey.csv', analysis: { ...analysis, filter: first } }, series: [{ column: 'value' }] }, ctx),
        await p.callTool('build_chart', { type: 'bar', source: { path: 'survey.csv', filter: first, analysis }, series: [{ column: 'value' }] }, ctx),
    ];
    for (const { isError, content: [{ text }] } of asked) {
        assert.equal(isError, true, text);
        assert.match(text, locale === 'ko' ? /^계산하지 않았습니다\. 조건 Q1 ne 9는 .* 떨어진 값 9가 .*: Q2 1개\./ : /^Not calculated\. The condition Q1 ne 9 .*: Q2 1\./);
        assert.ok(text.includes('{"column":"*","op":"ne","value":"9"}'));
    }
    assert.notEqual((await p.callTool('build_chart', { type: 'bar', source: { path: 'survey.csv', analysis: { ...analysis, filter: [none] } }, series: [{ column: 'value' }] }, ctx)).isError, true);
    // One question at a time, both questions, counts, and a second question whose scale holds the value are computed.
    const data = parseDataset(table), refused = more => codesLeftRefusal(data, { ...analysis, filter: first, ...more }, locale);
    assert.equal(refused({ columns: ['Q1'] }), undefined);
    assert.equal(refused({ filter: [...first, { column: 'Q2', op: 'ne', value: '9' }] }), undefined);
    assert.equal(refused({ function: 'count' }), undefined);
    // The code stands in a row without a group only, which is in no average.
    assert.equal(codesLeftRefusal(parseDataset(['규모,Q1,Q2', '대,1,1', '대,2,2', '소,3,3', ',4,9', '소,9,4'].join('\n')), { ...analysis, filter: first }, locale), undefined);
    // The condition for every column leaves out what the given one left out.
    assert.match(codesLeftRefusal(parseDataset(['Q1,Q2', '1,1', '2,2', '3,3', '4,9', '8,2', '9,3'].join('\n')), { ...analysis, by: undefined, filter: [{ column: 'Q1', op: 'lt', value: '8' }] }, locale), /\{"column":"\*","op":"lt","value":"8"\}/);
    // A condition that picks a range is not one that leaves out a code.
    const both = codesLeftRefusal(parseDataset(['Q1,Q2,Q3', '1,1,1', '2,2,2', '3,3,3', '4,4,4', '1,1,5', '2,2,9', '9,5,1', '9,6,2', '9,9,3'].join('\n')), { ...analysis, by: undefined, columns: ['Q1', 'Q2', 'Q3'], filter: [{ column: 'Q1', op: 'lt', value: '9' }, { column: 'Q2', op: 'lt', value: '5' }] }, locale);
    assert.ok(both.includes('{"column":"*","op":"lt","value":"9"}') && !both.includes('"value":"5"'), both);
    assert.equal(codesLeftRefusal(parseDataset(['Q1,Q2', '1,6', '2,7', '3,8', '9,5', '4,9'].join('\n')), { ...analysis, by: undefined, filter: first }, locale), undefined);
});

for (const locale of ['ko', 'en']) test(`a chart of averages that a code went into is asked about once (${locale})`, async () => {
    const table = ['규모,Q1,Q2', '대,1,2', '대,2,3', '소,3,1', '소,9,4', '소,4,9'].join('\n'), analysis = { type: 'summary', columns: ['Q1', 'Q2'], function: 'mean' };
    const build = (more, conversationId = 'c', p = provider(table, locale)) => p.callTool('build_chart', { type: 'bar', source: { path: 'survey.csv', analysis: { ...analysis, ...more } }, series: [{ column: 'value' }] }, { runId: 'r', turnId: 't', conversationId });
    const p = provider(table, locale), none = { column: '*', op: 'ne', value: '9' };
    for (const more of [{}, { by: '규모' }]) {
        const first = await build(more, 'c', p);
        assert.equal(first.isError, true);
        assert.match(first.content[0].text, locale === 'ko' ? /^아직 차트를 만들지 않았습니다\. .*그릴 평균에는 .*Q1 \(1~4, 9 × 1[,)].*source\.analysis\.filter에 \{"column":"\*","op":"ne","value":"9"\}/ : /^The chart is not built yet\. .*averages to be drawn .*Q1 \(1~4, 9 × 1[,)].*to source\.analysis\.filter/);
        // One average for all the rows says nothing of a group.
        assert.equal(/9를 뺀 평균 2\.50·4개|mean of the other 4: 2\.50/.test(first.content[0].text), !more.by);
        // The same call again means that the value is an answer.
        assert.notEqual((await build(more, 'c', p)).isError, true);
    }
    // Conditions on each question drop whole rows with their valid answers.
    const each = await build({ filter: ['Q1', 'Q2'].map(column => ({ column, op: 'ne', value: '9' })) });
    assert.equal(each.isError, true);
    assert.match(each.content[0].text, locale === 'ko' ? /행 2개가 통째로 빠졌습니다/ : /dropped 2 whole rows/);
    assert.notEqual((await build({ filter: [none] })).isError, true);
    assert.notEqual((await build({ function: 'count' })).isError, true);
});

test('suggest_chart tells where a condition on "*" goes', async () => {
    const asked = await provider(survey).callTool('suggest_chart', { path: 'survey.csv', goal: 'compare', label: '규모', values: ['Q1', 'Q2'], filter: [none] }, { runId: 'r', turnId: 't' });
    assert.equal(asked.isError, true);
    assert.match(asked.content[0].text, /"\*" 조건은 summary 분석.*source\.analysis\.filter에 넣으세요/);
});
