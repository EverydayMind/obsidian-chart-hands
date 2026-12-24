import { test } from 'node:test';
import assert from 'node:assert/strict';
import buildPlugin from './helpers/build-plugin.js';
import { loadHarness } from './helpers/locale-harness.js';
import { placeSecondAxis, secondAxisSeries } from '../src/second-axis.js';

const price = { column: 'DRAM_DDR5_달러', name: 'DDR5 고정거래가(달러)' }, exports_ = { column: '메모리', name: '메모리 수출(억 달러)' };
const chart = (type, series, y_title, y2_title) => ({ type, series, y_title, y2_title });

test('a right-hand axis title names the series that belongs there', () => {
    assert.equal(secondAxisSeries(chart('combo', [{ ...exports_, kind: 'bar' }, { ...price, kind: 'line' }], '억 달러', '달러')), 1);
    // The bar, when the title speaks of the bar.
    assert.equal(secondAxisSeries(chart('combo', [{ ...price, kind: 'line' }, { ...exports_, kind: 'bar' }], 'DDR5 고정거래가(달러)', '메모리 수출(억 달러)')), 1);
    assert.equal(secondAxisSeries(chart('line', [price, exports_], '메모리 수출', 'DDR5 가격')), 0);
    assert.equal(secondAxisSeries(chart('line', [{ column: '메모리' }, { column: 'DRAM_DDR5_달러' }], undefined, '가격(달러)')), 1);
    assert.equal(secondAxisSeries(chart('line', [{ name: '가', values: [1] }, { name: '나', values: [2] }, { name: '증가율(%)', values: [3] }], '억 달러', '%')), 2);
});

test('without a name to go by, only the single line of a combo goes there', () => {
    const bar = { name: 'A', kind: 'bar', values: [1] }, line = { name: 'B', kind: 'line', values: [2] };
    assert.equal(secondAxisSeries(chart('combo', [line, bar], undefined, 'Rate')), 0);
    assert.equal(secondAxisSeries(chart('combo', [bar, bar, line], undefined, 'Rate')), 2);
    assert.equal(secondAxisSeries(chart('combo', [bar, line, line], undefined, 'Rate')), -1);
    // The left-hand title already speaks of the line.
    assert.equal(secondAxisSeries(chart('combo', [bar, { ...line, name: 'Price' }], 'Price', 'Rate')), -1);
});

test('nothing is placed when the choice is open or the caller made it', () => {
    const three = [{ name: 'A' }, { name: 'B' }, { name: 'C' }];
    for (const args of [
        chart('line', [{ name: 'A' }, { name: 'B' }], undefined, 'Rate'), chart('line', three, undefined, 'Rate'), chart('line', [{ name: 'Rate a' }, { name: 'Rate b' }], undefined, 'Rate'),
        chart('line', [{ name: 'A' }, { name: 'B', secondary: false }], undefined, 'Rate'), chart('line', [{ name: 'A' }, { name: 'B', secondary: true }], undefined, 'Rate'),
        chart('line', [{ name: 'A' }], undefined, 'Rate'), chart('line', [{ name: 'A' }, { name: 'B' }], 'Rate', undefined), chart('line', [{ name: 'A' }, { name: 'B' }], 'Rate', '  '),
        chart('pie', [{ name: 'A' }, { name: 'B' }], undefined, 'Rate'), chart('line', undefined, undefined, 'Rate'), chart('line', [null, { name: 'B' }], undefined, 'Rate'), undefined
    ]) assert.equal(secondAxisSeries(args), -1, JSON.stringify(args));
    const args = chart('line', three, undefined, 'Rate');
    assert.deepEqual(placeSecondAxis(args), { args, changes: [] });
});

test('the reading is reported and the call itself is left as it was', () => {
    const args = chart('combo', [{ ...exports_, kind: 'bar' }, { ...price, kind: 'line' }], '억 달러', '달러'), before = JSON.stringify(args);
    const placed = placeSecondAxis(args);
    assert.equal(JSON.stringify(args), before);
    assert.deepEqual(placed.args.series.map(entry => entry.secondary), [undefined, true]);
    assert.equal(placed.changes[0].ko, 'y2_title이 있어 series[1] "DDR5 고정거래가(달러)"에 secondary:true를 넣었습니다');
    assert.equal(placed.changes[0].en, 'put series[1] "DDR5 고정거래가(달러)" on the right-hand axis (secondary:true), because y2_title was given');
    assert.match(placeSecondAxis(chart('combo', [{ kind: 'bar' }, { kind: 'line' }], undefined, 'Rate')).changes[0].en, /series\[1\] "series\[1\]"/);
});

test('build_chart draws it on the right-hand axis and says so', async () => {
    const csv = '연월,가격_달러,메모리_억달러\n2026-01,5.2,76.2\n2026-02,5.45,73.2\n2026-03,5.69,85.8', file = { path: 'price.csv', extension: 'csv' };
    const vault = { getFiles: () => [file], getAbstractFileByPath: path => path === file.path ? file : null, cachedRead: async () => csv };
    const tools = loadHarness(buildPlugin(), 'ko').exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, 'ko');
    const call = async extra => {
        const result = await tools.callTool('build_chart', { type: 'combo', title: '가격과 수출', y_title: '억 달러', ...extra, source: { path: file.path, labels: '연월' },
            series: [{ column: '메모리_억달러', kind: 'bar', name: '메모리 수출(억 달러)' }, { column: '가격_달러', kind: 'line', name: '가격(달러)' }] }, { caller: { conversationId: 'one' } });
        assert.equal(result.isError, undefined, result.content[0].text);
        return { text: result.content[0].text, chart: JSON.parse(result.structuredContent.staticBlock.split('\n')[1]) };
    };
    const placed = await call({ y2_title: '달러' });
    assert.match(placed.text, /인자를 이렇게 읽었습니다: y2_title이 있어 series\[1\] "가격\(달러\)"에 secondary:true를 넣었습니다\./);
    assert.doesNotMatch(placed.text, /무시한 인자/);
    assert.deepEqual(placed.chart.series.map(entry => entry.secondary), [undefined, true]);
    assert.equal(placed.chart.y2_title, '달러');
    const plain = await call({});
    assert.doesNotMatch(plain.text, /secondary/);
    assert.deepEqual(plain.chart.series.map(entry => entry.secondary), [undefined, undefined]);
});
