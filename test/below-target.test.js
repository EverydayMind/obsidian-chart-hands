import test from 'node:test';
import assert from 'node:assert/strict';
import { chartFacts, factLines, publicFacts } from '../src/chart-facts.js';

const weeks = n => Array.from({ length: n }, (_, i) => `2026-W${String(i + 27).padStart(2, '0')}`);
const line = (args, locale = 'ko', meta) => factLines(chartFacts({ type: 'line', unit: '일', labels: weeks(args.series[0].values.length), ...args }, meta), locale).find(text => /낮은 항목|^Below /.test(text));
const stock = { target: { value: 40, label: '40일 기준' }, series: [{ name: '갈륨', values: [41.9, 41.1, 39.8, 39.3] }, { name: '게르마늄', values: [47.2, 46.6, 45.1, 43.9] }, { name: '텅스텐', values: [45.8, 46.3, 46.8, 46.5] }] };

test('the fact lines name every item under the reference line, in every series on its axis', () => {
    assert.equal(line(stock), '40일 기준보다 낮은 항목: 갈륨 2개(2026-W29 39.8일, 2026-W30 39.3일); 게르마늄, 텅스텐 없음');
    assert.equal(line({ ...stock, unit: '' }, 'en'), 'Below 40일 기준(40.0): 갈륨 2 (2026-W29 39.8, 2026-W30 39.3); none in 게르마늄, 텅스텐');
    assert.equal(line({ ...stock, series: stock.series.slice(1) }), '40일 기준보다 낮은 항목: 없음');
    assert.equal(line({ ...stock, series: stock.series.slice(1) }, 'en'), 'Below 40일 기준: none');
    // One series needs no name, and a value on the line is not under it.
    assert.equal(line({ target: { value: 40 }, series: [{ name: '갈륨', values: [40, 39, 41] }] }), '목표 40일보다 낮은 항목: 1개(2026-W28 39일)');
});

test('many items are given as periods, as exceptions or as a count', () => {
    const target = { value: 50 };
    assert.equal(line({ target, series: [{ values: [60, 41, 42, 43, 44, 45, 46, 60] }] }), '목표 50일보다 낮은 항목: 6개(2026-W28~2026-W33)');
    // A period without a value ends the run.
    assert.equal(line({ target, series: [{ values: [60, 41, 42, null, 43, 44, 45, 46, 60] }] }), '목표 50일보다 낮은 항목: 6개(2026-W28~2026-W29, 2026-W31~2026-W34)');
    assert.equal(line({ target, series: [{ values: [41, 42, 43] }] }), '목표 50일보다 낮은 항목: 전체 3개');
    const bars = (values, extra) => line({ type: 'bar', target, labels: values.map((_, i) => `지점${i}`), series: [{ values }], ...extra });
    assert.equal(bars([60, 41, 42, 43, 44, 45, 46]), '목표 50일보다 낮은 항목: 6개(지점0 제외)');
    assert.equal(bars([60, 61, 62, 63, 64, 65, 41, 42, 43, 44, 45, 46]), '목표 50일보다 낮은 항목: 12개 중 6개');
    const many = Array.from({ length: 7 }, (_, i) => ({ name: `품목${i}`, values: [60, 40 + i] }));
    assert.match(line({ target, series: many }), /품목4 1개\(2026-W28 44일\), 그 밖의 계열 2개에도 있음$/);
    assert.match(line({ target, series: [many[0], ...many.slice(1).map(entry => ({ ...entry, values: [60, 61] }))] }), /; 나머지 계열 6개 없음$/);
});

test('a target set for one series is read against that series only', () => {
    assert.equal(line({ ...stock, target: { ...stock.target, series: 1 } }), '40일 기준보다 낮은 항목: 없음');
    assert.equal(line({ ...stock, target: { ...stock.target, series: 0 } }), '40일 기준보다 낮은 항목: 2개(2026-W29 39.8일, 2026-W30 39.3일)');
});

test('empty values, a second axis, a stack and a cut list are respected', () => {
    assert.equal(line({ target: { value: 40 }, series: [{ values: [39, null, 41] }] }), '목표 40일보다 낮은 항목: 1개(2026-W27 39일)');
    const combo = { type: 'combo', target: { value: 40 }, series: [{ name: '재고', values: [39, 41] }, { name: '비중', values: [10, 20], secondary: true }] };
    assert.equal(line(combo), '목표 40일보다 낮은 항목: 1개(2026-W27 39일)');
    assert.equal(line({ ...stock, type: 'bar', stacked: true }), undefined);
    assert.equal(line({ ...stock, type: 'bar', stacked: true, series: stock.series.slice(0, 1) }, 'ko', { shared: true }), undefined);
    // What a division leaves of 50 is 50, and lines without a name are called what the legend calls them.
    assert.equal(line({ target: { value: 50 }, series: [{ values: [49.99999999999999, 51] }] }), '목표 50일보다 낮은 항목: 없음');
    assert.equal(chartFacts({ type: 'bar', labels: ['가', '나'], target: { value: 1e12 }, series: [{ values: [999999999999.9, 1e12 + 1] }] }).series[0].target.below, 1);
    assert.equal(chartFacts({ type: 'bar', labels: ['가', '나'], target: { value: 1e14 }, series: [{ values: [1e14 - 1, 1e14] }] }).series[0].target.below, 1);
    assert.match(line({ target: { value: 5 }, series: [{ values: [4, 8] }, { values: [3, 9] }] }), /Series 1 1개\(2026-W27 4일\), Series 2 1개\(2026-W27 3일\)/);
    assert.match(line({ target: { value: 40 }, series: [{ values: [39, 41] }] }, 'ko', { beforeLimit: 9 }), / · 전체 9항목 중 2항목 표시$/);
    assert.equal(line({ series: stock.series }), undefined);
});

test('the list is wording only: the facts for the caller keep their shape', () => {
    const facts = chartFacts({ type: 'line', unit: '일', labels: weeks(4), ...stock });
    assert.ok(facts.below);
    assert.equal(publicFacts(facts).below, undefined);
    assert.deepEqual(Object.keys(publicFacts(facts).series[0].target).sort(), ['atOrAbove', 'atOrAboveDisplay', 'below', 'belowDisplay', 'display', 'label', 'lastGap', 'value']);
});
