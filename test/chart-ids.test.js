import assert from 'node:assert/strict';
import test from 'node:test';
import { createChartIds } from '../src/chart-ids.js';

test('a chart gets the same id each time and the id gives back the chart', () => {
    const ids = createChartIds();
    const id = ids.add('{"type":"bar"}');
    assert.match(id, /^chart-[0-9a-f]{8}$/);
    assert.equal(ids.add('{"type":"bar"}'), id);
    assert.notEqual(ids.add('{"type":"line"}'), id);
    assert.equal(ids.resolve(`  ${id}\n`), '{"type":"bar"}');
});

test('text that is not an id is returned unchanged, and an unknown id says how to get a new one', () => {
    const ids = createChartIds();
    for (const text of ['{"type":"bar"}', 'chart-1', '```chart-hands-static', '']) assert.equal(ids.resolve(text), text);
    assert.throws(() => ids.resolve('chart-0a1b2c3d'), /No chart has the id chart-0a1b2c3d\..*build_chart again/);
    assert.throws(() => ids.resolve('chart-0a1b2c3d', 'ko'), /차트 번호 chart-0a1b2c3d를 찾지 못했습니다\..*build_chart를 다시/);
});

test('only the latest charts are kept, counting a chart built again as new', () => {
    const ids = createChartIds();
    const first = ids.add('first'), second = ids.add('second');
    for (let i = 0; i < 98; i++) ids.add(`chart ${i}`);
    ids.add('first');
    ids.add('one more');
    assert.equal(ids.resolve(first), 'first');
    assert.throws(() => ids.resolve(second), /No chart has the id/);
});
