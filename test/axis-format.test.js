import assert from 'node:assert/strict';
import test from 'node:test';
import { labelAxis, looksNumeric } from '../src/axis-format.js';
import { buildChartDefinition } from '../src/chart-builder.js';

const category = { type: 'category' };
const months = Array.from({ length: 34 }, (_, i) => `${2023 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
const years = (...values) => values.map(String);

for (const korean of [false, true]) {
    const language = korean ? 'Korean' : 'English';
    const options = { korean };
    const monthFormat = korean ? '%-m월\n%Y년' : '%b\n%Y';
    const dayFormat = korean ? '%-m월 %-d일\n%Y년' : '%b %-d\n%Y';
    const monthHover = { hoverformat: korean ? '%Y년 %-m월' : '%b %Y' };
    const dayHover = { hoverformat: korean ? '%Y년 %-m월 %-d일' : '%b %-d, %Y' };
    test(`month axes use aligned ticks and half-gap padding in ${language}`, () => {
        const long = { type: 'date', range: ['2022-12-16', '2025-10-16'], tick0: '2023-01-01', dtick: 'M3', tickformat: monthFormat, ...monthHover };
        assert.deepEqual(labelAxis(months, options), long);
        assert.deepEqual(labelAxis([...months].reverse(), options), long);
        assert.deepEqual(labelAxis([months[0], months[2], months[1]], options), category);
        assert.deepEqual(labelAxis(months.slice(0, 10), { ...options, bars: true }), {
            type: 'date', range: ['2022-12-16', '2023-10-16'], tick0: '2023-01-01', dtick: 'M1', tickformat: monthFormat, ...monthHover
        });
        assert.deepEqual(labelAxis(['2025-03', '2025-06', '2025-09', '2025-12'], options), {
            type: 'date', range: ['2025-01-16', '2026-01-16'], tick0: '2025-03-01', dtick: 'M3', tickformat: monthFormat, ...monthHover
        });
        assert.deepEqual(labelAxis(['2023-01', '2024-01', '2025-01'], options), {
            type: 'date', range: ['2022-07-01', '2025-07-01'], tick0: '2023-01-01', dtick: 'M12', tickformat: korean ? '%Y년' : '%Y', ...monthHover
        });
        assert.equal(labelAxis(['2025-01', '2025-05', '2025-09'], options).dtick, 'M4');
        assert.equal(labelAxis(['2025-01', '2025-06', '2025-11'], options).dtick, 'M5');
        assert.equal(labelAxis(['2025-01', '2025-08', '2026-03'], options).dtick, 'M7');
        assert.deepEqual(labelAxis(months.slice(0, 1), options), category);
        assert.deepEqual(labelAxis(months, { ...options, ordered: true }), category);
    });

    test(`daily axes adjust their tick spacing in ${language}`, () => {
        const weekly = Array.from({ length: 10 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i * 7)).toISOString().slice(0, 10));
        assert.deepEqual(labelAxis(weekly, options), { type: 'date', tick0: '2025-01-01', dtick: 14 * 86400000, tickformat: dayFormat, ...dayHover });
        assert.deepEqual(labelAxis(['2025-01-01', '2025-01-03', '2025-01-06'], options), { type: 'date', tickformat: dayFormat, ...dayHover });
        assert.deepEqual(labelAxis(['2025-01-01', '2025-08-01'], options), { type: 'date', tick0: '2025-01-01', dtick: 'M1', tickformat: monthFormat, ...dayHover });
        assert.deepEqual(labelAxis(['2025-01-01', '2025-01-06', '2025-01-03'], options), category);
    });
}

test('years use categories when regularly spaced or bars, and whole-number ticks otherwise', () => {
    assert.deepEqual(labelAxis(years(1900, 2000, 2100)), category);
    assert.deepEqual(labelAxis(years(2020, 2021, 2024), { bars: true }), category);
    assert.deepEqual(labelAxis(years(2020, 2021, 2024)), { type: 'linear', tick0: 2020, dtick: 1, tickformat: 'd' });
    for (const bars of [false, true]) {
        assert.deepEqual(labelAxis(years(2025, 2024, 2023), { bars }), { type: 'linear', tick0: 2023, dtick: 1, tickformat: 'd' });
    }
    assert.deepEqual(labelAxis(years(2024, 2020, 2021)), category);
});

test('string labels that Plotly may coerce keep their categories when needed', () => {
    for (const labels of [
        ['2020', '2021', '2022', '2023', '2024', '2025', '2026(전망)'], ['2025.09', '2025.10'], ['24.1', '24.10'],
        ['24-01', '24-02'], ['1', '1'], ['1', '01'], ['10', '2', '30'], ['5'], ['2025-02-01'],
        ['2025-01-01T10:00', '2025-01-01T12:00', '2025-01-01T11:00']
    ]) assert.deepEqual(labelAxis(labels), category, JSON.stringify(labels));
    for (const labels of [[], ['Apples', 'Pears'], ['A', 'A'], ['2025-01-01T10:00', '2025-01-01T11:00'], ['2025-01-01 11:00', '2025-01-01 10:00'], ['1.5', '2.5']]) {
        assert.equal(labelAxis(labels), null, JSON.stringify(labels));
    }
    assert.deepEqual(labelAxis(['10%', '15%', '25%']), { type: 'linear', tick0: 10, dtick: 5 });
    assert.deepEqual(labelAxis([' $1,000 ', ' #2,000 ', '+3e3']), { type: 'linear', tick0: 1000, dtick: 1000 });
    assert.deepEqual(labelAxis(Array.from({ length: 15 }, (_, i) => String(i))), { type: 'linear', tick0: 0, dtick: 2 });
    assert.deepEqual(labelAxis(['10%', '20%'], { bars: true }), category);
    assert.deepEqual(labelAxis(['1.5', '2.5'], { bars: true }), category);
    assert.equal(looksNumeric('24-01'), true);
    assert.equal(looksNumeric('2026(전망)'), false);
});

test('builder assigns axes without rewriting trace coordinates and uses the chart language', () => {
    const labels = ['2020', '2021', '2022', '2023', '2024', '2025', '2026(전망)'];
    const series = [{ values: labels.map((_, i) => i) }];
    for (const type of ['line', 'area', 'bar', 'combo', 'waterfall']) {
        const { data, layout } = buildChartDefinition({ type, labels, series });
        assert.deepEqual(data[0].x, labels);
        assert.equal(layout.xaxis.type, 'category');
    }
    assert.deepEqual(buildChartDefinition({ type: 'bar', labels, series, style: 'plain' }).layout.xaxis, category);
    const dated = { type: 'bar', labels: months.slice(0, 7), series };
    assert.deepEqual(buildChartDefinition({ ...dated, style: 'plain' }).layout.xaxis, {});
    assert.equal(buildChartDefinition({ ...dated, title: 'Sales' }, { locale: 'ko' }).layout.xaxis.tickformat, '%b\n%Y');
    assert.equal(buildChartDefinition(dated, { locale: 'ko' }).layout.xaxis.tickformat, '%-m월\n%Y년');
    assert.equal(buildChartDefinition(dated, { locale: 'en' }).layout.xaxis.tickformat, '%b\n%Y');
    assert.equal(buildChartDefinition({ ...dated, title: '판매량' }, { locale: 'en' }).layout.xaxis.tickformat, '%-m월\n%Y년');
    assert.equal(buildChartDefinition({ ...dated, type: 'waterfall' }).layout.xaxis.type, 'category');
});

test('other categorical chart types protect numeric categories in all styles', () => {
    const labels = ['2025-01', '2025-02', '2025-03'];
    const series = [{ name: '2025', values: [1, 2, 3] }, { name: '2026(전망)', values: [4, 5, 6] }];
    for (const style of ['report', 'plain']) {
        const build = type => buildChartDefinition({ type, style, labels, series });
        for (const type of ['barh', 'funnel', 'heatmap']) assert.equal(build(type).layout.yaxis.type, 'category');
        for (const type of ['heatmap', 'box', 'violin']) assert.equal(build(type).layout.xaxis.type, 'category');
        assert.deepEqual(build('heatmap').data[0].x, labels);
        assert.deepEqual(build('heatmap').data[0].y, series.map(entry => entry.name));
        assert.equal(build('radar').layout.polar.angularaxis.type, 'category');
        assert.equal(build('histogram').layout.xaxis.type, undefined);
        const points = buildChartDefinition({ type: 'scatter', style, series: [{ values: [1, 2], x: [2025, 2026] }] });
        assert.equal(points.layout.xaxis.type, undefined);
        assert.deepEqual(points.data[0].x, [2025, 2026]);
    }
});
