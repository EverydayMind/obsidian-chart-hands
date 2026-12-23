import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDataset } from '../src/eda.js';
import { suggestChart } from '../src/suggest.js';

const rows = ['주시작일,주차,품목,수입단가_전주비_%,수입량_전주비_%,재고일수,경보단계'];
for (let week = 0; week < 19; week++) {
    const date = new Date(Date.UTC(2026, 0, 5 + week * 7)).toISOString().slice(0, 10);
    for (let item = 0; item < 8; item++) rows.push(`${date},2026-W${String(week + 2).padStart(2, '0')},품목${item},${item}%,${week}%,${week + item + 1},단계${(week + item) % 3}`);
}
const data = parseDataset(rows.join('\n'));
const columns = (dataset, args, locale = 'ko') => suggestChart(dataset, args, locale).candidates.find(c => c.type === 'heatmap')?.build.source.analysis.columns;

test('heatmap selects independent mentioned and fallback axes', () => {
    for (const request of ['품목별 주간 재고일수를 히트맵으로 그려줘', '재고일수 히트맵']) assert.deepEqual(columns(data, { request }), ['주시작일', '품목', '재고일수']);
    assert.deepEqual(columns(data, { request: '주차별 품목별 재고일수 히트맵' }), ['주차', '품목', '재고일수']);
    assert.deepEqual(columns(data, { request: '품목과 경보단계별 재고일수 히트맵' }), ['경보단계', '품목', '재고일수']);
    const years = parseDataset('연도,월,값\n2025,1월,1\n2025,2월,2\n2026,1월,3\n2026,2월,4');
    assert.deepEqual(columns(years, { goal: 'matrix', values: ['값'] }), ['연도', '월', '값']);
    const english = parseDataset('date,week,item,value\n2026-01-05,W1,A,1\n2026-01-05,W1,B,2\n2026-01-12,W2,A,3\n2026-01-12,W2,B,4');
    const result = suggestChart(english, { goal: 'matrix', values: ['value'] }, 'en');
    assert.deepEqual(result.candidates[0].build.source.analysis.columns, ['date', 'item', 'value']);
    assert.doesNotMatch(JSON.stringify(result), /[가-힣]/u);
});

test('inferred filters are deduplicated before the limit', () => {
    const monthly = parseDataset('연월,값\n' + Array.from({ length: 34 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')},${i + 1}`).join('\n'));
    const range = [{ column: '연월', op: 'gte', value: '2026-01' }, { column: '연월', op: 'lte', value: '2026-10' }];
    for (const filter of [range, [...range, { column: '값', op: 'gte', value: '1' }]]) {
        const result = suggestChart(monthly, { request: '2026년 1월~10월 추이', filter });
        assert.equal(result.inferredFilter, undefined);
        assert.deepEqual(result.candidates[0].build.source.filter, filter);
    }
});
