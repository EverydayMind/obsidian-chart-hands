import test from 'node:test';
import assert from 'node:assert/strict';
import { splitTitle, titlePlacer } from '../src/title-placement.js';
import { renderStaticChart } from '../src/static-chart.js';

function fixture(layout, width, glyphWidth = 1) {
    const gd = {
        layout: structuredClone(layout),
        _fullLayout: { width, title: { xanchor: 'left', font: { size: 18 } }, margin: { t: 70 } }
    };
    const calls = [];
    const lines = () => gd.layout.title.text.split('<br>');
    const measure = line => [...line].length * gd._fullLayout.title.font.size * glyphWidth;
    const figure = { getBoundingClientRect: () => ({ left: 0, width: gd._fullLayout.width }) };
    const title = {
        getBoundingClientRect: () => ({ left: gd.layout.title.pad?.l ?? 0, width: Math.max(...lines().map(measure)), height: gd._fullLayout.title.font.size * lines().length }),
        querySelectorAll: () => lines().length === 1 ? [] : lines().map(line => ({ getBoundingClientRect: () => ({ width: measure(line) }) }))
    };
    gd.querySelector = selector => selector === '.svg-container > .main-svg' ? figure : selector === '.g-gtitle .gtitle' ? title : null;
    const plotly = { relayout: async (_, changes) => {
        calls.push(changes);
        if (changes['title.pad.l']) gd.layout.title.pad = { l: changes['title.pad.l'] };
        if (changes['title.text']) gd.layout.title.text = changes['title.text'];
        if (changes['title.font.size']) gd._fullLayout.title.font.size = changes['title.font.size'];
        if (changes['margin.t']) gd.layout.margin.t = changes['margin.t'];
    } };
    return { gd, plotly, calls };
}

test('W7 splits at the nearest space or character boundary and keeps entities intact', () => {
    assert.equal(splitTitle('abcd ef ghijk'), 'abcd ef<br>ghijk');
    assert.equal(splitTitle('가나다라마바'), '가나다<br>라마바');
    assert.equal(splitTitle('abc&lt;def'), 'abc<br>&lt;def');
    assert.equal(splitTitle('한'), null);
});

test('W7 handles a detached title, then wraps, measures both lines, shrinks once and restores on resize', async () => {
    const layout = { title: { text: 'ABC DEF GHIJKL', xanchor: 'left', pad: { l: 8 } }, margin: { t: 70 } };
    const { plotly, gd, calls } = fixture(layout, 0);
    const place = titlePlacer(layout);
    assert.equal(await place(plotly, gd), false);
    gd._fullLayout.width = 115;
    assert.equal(await place(plotly, gd), true);
    assert.deepEqual(calls, [{ 'title.text': 'ABC DEF<br>GHIJKL', 'margin.t': 104 }, { 'title.font.size': 16 }]);
    await place(plotly, gd);
    assert.equal(calls.length, 2);
    gd._fullLayout.width = 200;
    await place(plotly, gd);
    assert.equal(gd.layout.title.text, 'ABC DEF<br>GHIJKL');
    assert.equal(gd._fullLayout.title.font.size, 18);
    gd._fullLayout.width = 320;
    await place(plotly, gd);
    assert.equal(gd.layout.title.text, layout.title.text);
    assert.equal(gd.layout.margin.t, 70);
    assert.deepEqual(layout, { title: { text: 'ABC DEF GHIJKL', xanchor: 'left', pad: { l: 8 } }, margin: { t: 70 } });
});

test('W7 static PNG fits the title before export, including a chart without a caption', async () => {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    let chart;
    const text = '가'.repeat(60) + '<br>' + '나'.repeat(60);
    const source = JSON.stringify({ type: 'bar', title: text, labels: ['A'], series: [{ values: [1] }] });
    const document = { body: { appendChild() {} }, defaultView: { setTimeout, clearTimeout, atob: value => Buffer.from(value, 'base64').toString('binary') },
        createElement: () => ({ style: {}, remove() {} }) };
    const plotly = {
        async newPlot(container, _data, layout) {
            assert.equal(layout.width, 700);
            assert.equal(layout.height, 420);
            chart = fixture(layout, layout.width, 1);
            Object.assign(container, chart.gd);
        },
        relayout: (...args) => chart.plotly.relayout(...args),
        async toImage(gd) {
            assert.equal(gd.layout.title.text.split('<br>').length, 2);
            assert.match(gd.layout.title.text.replace('<br>', ''), /&lt;br&gt;/);
            assert.equal(gd.layout.title.pad.l, 8);
            assert.ok(chart.calls.length >= 1);
            return `data:image/png;base64,${png.toString('base64')}`;
        },
        purge() {}
    };
    const image = await renderStaticChart(source, { document, loadPlotly: async () => plotly });
    assert.equal(image.width, 1000);
    assert.equal(image.height, 600);
    assert.deepEqual(Buffer.from(image.bytes), png);
    assert.equal(JSON.parse(source).title, text);
});
