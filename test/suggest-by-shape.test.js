'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const esbuild = require('esbuild');

const output = esbuild.buildSync({
    entryPoints: [path.join(__dirname, '..', 'src', 'suggest.js')],
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent'
});
const loaded = new Module(path.join(__dirname, 'suggest-by-shape-bundle.js'), module);
loaded.filename = loaded.id;
loaded._compile(output.outputFiles[0].text, loaded.filename);
const { suggestChart } = loaded.exports;

test('byShape selects the same candidates as an unrecognized request', () => {
    const dataset = { headers: ['month', 'value'], rows: [['2026-01', '10'], ['2026-02', '20']] };
    for (const locale of ['ko', 'en']) {
        const automatic = suggestChart(dataset, { path: 'sample.csv' }, locale, { byShape: true });
        const requested = suggestChart(dataset, { path: 'sample.csv', request: 'recommend charts' }, locale);
        assert.deepEqual(automatic.candidates, requested.candidates);
        assert.throws(() => suggestChart(dataset, { path: 'sample.csv' }, locale));
        assert.throws(() => suggestChart(dataset, { path: 'sample.csv', goal: 'invalid' }, locale, { byShape: true }));
    }
});
