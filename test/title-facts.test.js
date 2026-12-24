import test from 'node:test';
import assert from 'node:assert/strict';
import buildPlugin from './helpers/build-plugin.js';
import { chartBlock } from './helpers/chart-block.js';
import { loadHarness } from './helpers/locale-harness.js';
import { assertPlain } from './helpers/plain-result.js';
import unitMeant from './helpers/unit-meant.js';

const code = buildPlugin();
const provider = (files, locale = 'ko') => unitMeant(loadHarness(code, locale).exports.createAgentProvider({
    manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: {
        getAbstractFileByPath: path => Object.hasOwn(files, path) ? { path, extension: path.split('.').at(-1) } : null,
        cachedRead: async file => files[file.path]
    } }
}, locale, { now: () => new Date(2026, 11, 23) }));
const build = async (files, args, locale) => {
    const result = await provider(files, locale).callTool('build_chart', args);
    assert.equal(result.isError, undefined, result.content[0].text);
    assertPlain(result.structuredContent);
    return result;
};
const definition = result => JSON.parse(chartBlock(result).split('\n').slice(1, -1).filter(line => !line.startsWith('#')).join('\n'));
const path = 'data.csv';

test('a title from a cut comparison does not call a shown item the extreme of the whole set', async () => {
    const rates = [-1, -2, -3, -4, -5, -10, -20, -30, -40, -50];
    const table = values => ['연도,지역,매출', ...values.flatMap((rate, i) => [`2025,${'ABCDEFGHIJ'[i]},1000`, `2026,${'ABCDEFGHIJ'[i]},${1000 + rate * 10}`])].join('\n');
    const title = async (values, analysis, field = 'rate', locale = 'ko') => (await build({ [path]: table(values) }, {
        type: 'bar', source: { path, analysis: { type: 'compare', columns: ['지역', '매출'], period: { column: '연도', base: '2025', target: '2026' }, ...analysis } }, series: [{ column: field }]
    }, locale)).structuredContent.titleDraft;
    // The five smallest declines: the largest one (J, −50%) is not among them.
    assert.equal(await title(rates, { limit: 5, rank_by: 'rate' }), '2026년 증감률(2025년 대비): 표시한 곳 중 E −5%로 가장 크게 줄어듦, 전체 −16.5% · 전체 10곳 중 5곳 표시');
    assert.equal(await title(rates, { limit: 5, rank_by: 'rate', sort: 'asc' }), '2026년 증감률(2025년 대비): J −50%로 가장 크게 줄어듦, 전체 −16.5% · 전체 10곳 중 5곳 표시');
    const mixed = [50, 40, 30, 20, 10, 1, -20, -30, -40, -50];
    assert.match(await title(mixed, { limit: 5, rank_by: 'rate', sort: 'asc' }), /^2026년 증감률\(2025년 대비\): J −50%로 가장 크게 줄어듦/);
    assert.match(await title(mixed, { limit: 5, rank_by: 'rate' }), /: A \+50%로 가장 큼/);
    // Ranked by the difference, a rate that is drawn has no known extreme.
    assert.match(await title(mixed, { limit: 5 }), /: 표시한 곳 중 A \+50%로 가장 큼/);
    assert.match(await title(mixed, { limit: 5 }, 'rate', 'en'), /: of those shown, A highest at/);
    assert.match(await title(mixed, {}), /: A \+50%로 가장 큼/);
});

test('a title from a cut list names the end it was sorted by', async () => {
    const files = { [path]: '품목,수량\nA,10\nB,40\nC,20\nD,30' };
    const title = async (source, locale) => (await build(files, { type: 'bar', source: { path, labels: '품목', ...source }, series: [{ column: '수량' }] }, locale)).structuredContent.titleDraft;
    assert.match(await title({ sort: { column: '수량', order: 'desc' }, limit: 2 }), /^B 40으로 가장 큼/);
    assert.match(await title({ sort: { column: '수량', order: 'asc' }, limit: 2 }), /^A 10으로 가장 작음/);
    assert.match(await title({ sort: { column: '수량', order: 'asc' }, limit: 2 }, 'en'), /^A lowest at 10/);
    assert.match(await title({ limit: 3 }), /^표시한 항목 중 B 40으로 가장 큼/);
    assert.match(await title({}), /^B 40으로 가장 큼/);
});

test('names given for sorted points are refused unless they can be matched to the rows', async () => {
    const files = { [path]: '지역,인구,매출\n서울,950,500\n경기,1350,600\n강원,150,80' };
    const scatter = (source, text) => provider(files).callTool('build_chart', { type: 'scatter', source: { path, x: '인구', sort: { column: '지역', order: 'asc' }, ...source }, series: [{ column: '매출', text }] });
    for (const [source, text] of [[{}, ['강원', '경기', '서울']], [{ labels: '지역' }, ['강원(하위)', '경기(상위)', '서울(상위)']]]) {
        const refused = await scatter(source, text);
        assert.equal(refused.isError, true);
        assert.match(refused.content[0].text, /source\.sort\.column/);
    }
    const matched = await scatter({ labels: '지역' }, ['강원', '경기', '서울']);
    assert.equal(matched.isError, undefined, matched.content[0].text);
    assert.deepEqual(definition(matched).data[0].text, ['서울', '경기', '강원']);
});

test('changing the target renews a generated title for calculated, averaged and sorted charts', async () => {
    const note = 'note.md';
    const retitle = async (csv, args, value) => {
        const files = { [path]: csv, [note]: '' };
        const built = await build(files, { type: 'bar', title_from: 'facts', ...args });
        files[note] = chartBlock(built);
        const edited = await build(files, { from_chart: { path: note, chart: 1 }, target: { value, series: 0 } });
        return [built.structuredContent.titleDraft, definition(edited).layout.title.text];
    };
    const [sum, sumAfter] = await retitle('연도,매출\n2025,100.25\n2026,115.75', { source: { path, analysis: { type: 'aggregate', columns: ['연도', '매출'], function: 'sum', sort: 'label' } }, series: [{ column: 'value' }], target: { value: 120 } }, 130);
    assert.match(sum, /목표 120 대비 −4$/);
    assert.match(sumAfter, /목표 130 대비 −14$/);
    const rates = { type: 'aggregate', columns: ['연도', '비율'], sort: 'label' };
    for (const [csv, analysis, before, after] of [
        ['연도,비율\n2024,5.2%\n2025,6.8%\n2026,7.4%', rates, /7\.4%, 목표 8\.0% 대비/, /7\.4%, 목표 9\.0% 대비/],
        ['연도,비율\n2024,5.2%\n2025,6.8%\n2026,7.4%', { ...rates, function: 'mean' }, /7\.40%, 목표 8\.00% 대비/, /7\.40%, 목표 9\.00% 대비/],
        ['연도,비율\n2025,6.8%\n2025,6.9%\n2026,7.4%\n2026,7.5%', { type: 'summary', columns: ['비율'], by: '연도' }, /목표 8/, /목표 9/]
    ]) {
        const [draft, renewed] = await retitle(csv, { source: { path, analysis }, series: [{ column: 'value' }], target: { value: 8 } }, 9);
        assert.match(draft, before);
        assert.match(renewed, after);
    }
    const [sorted, sortedAfter] = await retitle('연도,매출,이익\n2024,80,1\n2025,90,2\n2026,110,3', { source: { path, labels: '연도', sort: { column: '이익', order: 'asc' } }, series: [{ column: '매출' }, { column: '이익' }], target: { value: 100, series: 0 } }, 95);
    assert.match(sorted, /목표 100 미달 2\/3/);
    assert.match(sortedAfter, /목표 95 미달 2\/3/);
});

test('comparison lines keep the unit of the values, and points stay with the difference', async () => {
    const reference = await build({ [path]: '부서,실적,목표\n가,120,100\n나,100,100' }, {
        type: 'bar', unit: '억원', source: { path, analysis: { type: 'compare', columns: ['부서', '실적', '목표'] } }, series: [{ column: 'value' }, { column: 'reference' }]
    });
    assert.match(reference.structuredContent.titleDraft, /기준 대비 110\.0%, 차이 \+20억원/);
    const points = await build({ [path]: '연도,부서,비율\n2025,가,80\n2026,가,85' }, {
        type: 'bar', unit: '%p', source: { path, analysis: { type: 'compare', columns: ['부서', '비율'], period: { column: '연도', base: '2025', target: '2026' } } }, series: [{ column: 'difference' }]
    });
    const lines = points.structuredContent.factLines.join('\n');
    assert.match(lines, /85%, 2025년? 대비 \+5%p/);
    assert.doesNotMatch(lines, /85%p/);
});

test('the unit written in one of two joined comparison columns is checked against the axis', async () => {
    const files = { 'actuals.csv': '부서,실적\n가,120\n나,90', 'plans.csv': '부서,목표(억원)\n가,100\n나,100' };
    for (const column of ['difference', 'value', 'reference']) {
        const result = await build(files, {
            type: 'bar', y_title: '차이 (만원)', series: [{ column }],
            source: { path: 'actuals.csv', join: { path: 'plans.csv', on: '부서' }, analysis: { type: 'compare', columns: ['부서', '실적', '목표(억원)'] } }
        });
        assert.match(result.content[0].text, /단위 확인 필요: .*만원.*억원/, column);
    }
});
