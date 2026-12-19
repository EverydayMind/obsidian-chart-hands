'use strict';
const assert = require('node:assert/strict');
const { setImmediate: nextTurn } = require('node:timers/promises');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const viewType = 'chart-hands-data-view';
const first = '| Name | Sales | Cost | Year |\n|---|---|---|---|\n| A | 3 | 2 | 2026 |';
const second = '| Region | Count |\n|---|---|\n| East | 7 |';
const both = `${first}\n\n${second}`;

function element(tag, options) {
    return {
        tag, text: options?.text, attrs: options?.attr ?? {}, children: [],
        empty() { this.children.length = 0; },
        addClass() {},
        setAttribute() {},
        createEl(tag, options) {
            const child = element(tag, options);
            this.children.push(child);
            return child;
        },
        createDiv(options) { return this.createEl('div', options); },
        createSpan(options) { return this.createEl('span', options); }
    };
}

async function setup(locale, noteText = both) {
    const h = loadHarness(code, locale);
    const { TFile, MarkdownView } = h.obsidian;
    const note = new TFile('folder/note.md');
    const plainNote = new TFile('plain.md');
    const uncached = new TFile('uncached.md');
    const csv = new TFile('data.csv');
    const pdf = new TFile('data.pdf');
    const reads = [], metadataReads = [];
    const events = {};
    const leaves = [];
    let active, recentCalls = 0;
    const workspace = {
        onLayoutReady(fn) { fn(); },
        on(name, fn) { events[name] = fn; },
        trigger() {},
        getLeavesOfType(type) { return type === viewType && panelLeaf.view ? [panelLeaf] : []; },
        getActiveViewOfType(type) { return active?.view instanceof type ? active.view : null; },
        setActiveLeaf(leaf) { active = leaf; },
        async revealLeaf(leaf) { this.setActiveLeaf(leaf); },
        requestSaveLayout() {},
        iterateAllLeaves(fn) { leaves.forEach(fn); },
        getMostRecentLeaf() { recentCalls++; },
        getLeaf() { assert.fail('Unexpected new tab'); }
    };
    const app = { workspace, metadataCache: {
        getFileCache(file) {
            metadataReads.push(file);
            if (file === uncached) return null;
            return { sections: [{ type: 'paragraph' }, ...(file === note ? [{ type: 'table' }] : [])] };
        }
    }, vault: {
        getAbstractFileByPath: path => [note, csv].find(file => file.path === path),
        async cachedRead(file) { reads.push(file); return file === note ? noteText : 'label,value\nA,1'; }
    } };
    const panelLeaf = { app, contentEl: element('root'), getViewState: () => ({ type: viewType }), async loadIfDeferred() {} };
    const plugin = new h.exports.default();
    plugin.app = app;
    plugin.manifest = { id: 'chart-hands', name: 'Chart Hands', version: 'test' };
    await plugin.onload();
    const panel = panelLeaf.view = h.views[viewType](panelLeaf);
    function menu(file) {
        const items = [];
        events['file-menu']({ addItem(fn) {
            const item = {
                setTitle(title) { this.title = title; return this; },
                setIcon(icon) { this.icon = icon; return this; },
                onClick(click) { this.click = click; return this; }
            };
            items.push(item);
            fn(item);
        } }, file);
        return items;
    }
    function noteLeaf(file, text, { line = 0, mode = 'source' } = {}) {
        const replacements = [];
        const editor = {
            getValue: () => text,
            getCursor: () => ({ line, ch: 0 }),
            getLine: line => text.split('\n')[line],
            replaceRange: (...args) => replacements.push(args),
            setCursor() {}, scrollIntoView() {}, focus() {}
        };
        const leaf = { replacements };
        leaf.view = Object.assign(new MarkdownView(), { file, editor, leaf, getMode: () => mode });
        leaves.push(leaf);
        return leaf;
    }
    return { note, plainNote, uncached, csv, pdf, panel, menu, reads, metadataReads, workspace, leaves, noteLeaf,
        active: () => active, recentCalls: () => recentCalls };
}

function picker(panel) {
    return panel.contentEl.children.find(child => child.tag === 'label')?.children.find(child => child.tag === 'select');
}

const locales = {
    ko: { note: ['노트의 표 살펴보기', '노트의 표로 차트 만들기'], csv: ['표 살펴보기', '이 표로 차트 만들기'], label: '표',
        options: ['표 1 · 1줄 · 머리글 Name, Sales, Cost…', '표 2 · 5줄 · 머리글 Region, Count'] },
    en: { note: ['Profile a table in this note', 'Chart a table in this note'], csv: ['Profile table', 'Chart this table'], label: 'Table',
        options: ['Table 1 · Line 1 · Headers Name, Sales, Cost…', 'Table 2 · Line 5 · Headers Region, Count'] }
};

for (const [locale, strings] of Object.entries(locales)) {
    test(`${locale} file menu adds two items only for CSV and notes with cached tables`, async () => {
        const h = await setup(locale);
        const items = h.menu(h.note);
        assert.deepEqual(items.map(item => item.title), strings.note);
        assert.deepEqual(items.map(item => item.icon), ['bar-chart-3', 'bar-chart-3']);
        assert.deepEqual(h.menu(h.csv).map(item => item.title), strings.csv);
        for (const file of [h.plainNote, h.uncached, h.pdf, { extension: 'md' }]) assert.deepEqual(h.menu(file), []);
        assert.deepEqual(h.metadataReads, [h.note, h.plainNote, h.uncached]);
        assert.deepEqual(h.reads, []);
    });

    test(`${locale} the Data view lists tables in note order and reruns the selected table`, async () => {
        const h = await setup(locale);
        h.menu(h.note)[0].click();
        await nextTurn();
        const input = picker(h.panel);
        assert.equal(h.panel.contentEl.children[1].children[0].text, strings.label);
        assert.deepEqual(input.children.map(option => [option.attrs.value, option.text]),
            [['1', strings.options[0]], ['2', strings.options[1]]]);
        assert.equal(input.value, '1');
        assert.equal(h.panel.result.columns[0].name, 'Name');
        assert.deepEqual(h.reads, [h.note]);
        const opened = h.noteLeaf(h.note, both.replace('Region', 'Zone'));
        input.value = '2';
        const running = input.onchange();
        assert.deepEqual(Object.keys(h.panel.target).sort(), ['file', 'table']);
        await running;
        assert.equal(h.panel.getState().table, 2);
        assert.equal(h.panel.result.columns[0].name, 'Zone');
        assert.equal(h.panel.origin.editor, opened.view.editor);
        assert.equal(picker(h.panel).value, '2');
        assert.deepEqual(h.reads, [h.note]);
    });
}

test('the note menu captures a table from the active editor when clicked', async () => {
    const h = await setup('en');
    const items = h.menu(h.note);
    const leaf = h.noteLeaf(h.note, both.replace('Region', 'Zone'), { line: 5 });
    h.workspace.setActiveLeaf(leaf);
    items[0].click();
    await nextTurn();
    assert.equal(h.panel.getState().table, 2);
    assert.equal(h.panel.result.columns[0].name, 'Zone');
    assert.equal(h.panel.origin.editor, leaf.view.editor);
    assert.equal(picker(h.panel).value, '2');
    assert.deepEqual(h.reads, []);
});

test('an inactive note uses its first table even when its editor cursor is in the second', async () => {
    const h = await setup('en');
    h.noteLeaf(h.note, both, { line: 5 });
    h.workspace.setActiveLeaf(h.noteLeaf(h.plainNote, both, { line: 5 }));
    h.menu(h.note)[0].click();
    await nextTurn();
    assert.equal(h.panel.getState().table, 1);
    assert.deepEqual(h.reads, []);
});

test('the note chart item opens chart mode with the first table when the cursor is outside a table', async () => {
    const h = await setup('en');
    h.workspace.setActiveLeaf(h.noteLeaf(h.note, both, { line: 3 }));
    const opens = [];
    h.panel.show = (section, target) => opens.push([section, { ...target }]);
    h.menu(h.note)[1].click();
    await nextTurn();
    assert.deepEqual(opens, [['chart', { file: h.note, table: 1 }]]);
});

test('the table picker stays hidden for one table', async () => {
    const h = await setup('en', first);
    await h.panel.show('profile', { file: h.note, table: 1 });
    assert.equal(picker(h.panel), undefined);
    assert.equal(h.panel.result.columns[0].name, 'Name');
});

test('a restored view shows its table picker only after running again', async () => {
    const h = await setup('en');
    await h.panel.show('profile', { file: h.note, table: 1 });
    await h.panel.setState({ section: 'profile', path: h.note.path, table: 2 });
    assert.equal(picker(h.panel), undefined);
    assert.deepEqual(h.reads, [h.note]);
    await h.panel.run();
    assert.equal(picker(h.panel).value, '2');
    assert.equal(h.panel.result.columns[0].name, 'Region');
});

test('another table can be selected when the first table has duplicate headers', async () => {
    const h = await setup('en', both.replace('Sales', 'Name'));
    await h.panel.show('profile', { file: h.note, table: 1 });
    assert.equal(h.panel.result, undefined);
    const input = picker(h.panel);
    input.value = '2';
    await input.onchange();
    assert.equal(h.panel.result.columns[0].name, 'Region');
});

test('insertion reuses a different open editing tab and checks the current table position', async () => {
    const h = await setup('en');
    const original = h.noteLeaf(h.note, both);
    await h.panel.show('profile', { file: h.note, table: 2 });
    assert.equal(h.panel.origin.leaf, original);
    h.leaves.pop();
    const reader = h.noteLeaf(h.note, both, { mode: 'preview' });
    const editor = h.noteLeaf(h.note, `Intro\n\n${both}`, { line: 0 });
    const chart = '```plotly\n{}\n```';
    await h.panel.insert(chart, h.note);
    assert.deepEqual(structuredClone(editor.replacements), [[`\n\n${chart}\n`, { line: 8, ch: 12 }]]);
    assert.deepEqual(original.replacements, []);
    assert.deepEqual(reader.replacements, []);
    assert.equal(h.active(), editor);
    assert.equal(h.recentCalls(), 0);
});
