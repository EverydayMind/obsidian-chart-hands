import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findTables, tableDataset } from '../src/markdown-table.js';
import { profile } from '../src/eda.js';
import {
    candidateModel, captureTable, chartMarkdown, columnSummary, cursorTableFinder,
    locateTable, needsModel, noteInsertion, profileMarkdown, readCsv
} from '../src/data-panel-model.js';

const empty = '| label | value |\n|---|---|';
const body = empty + '\n| A | 3 |';
const capture = text => captureTable(text, findTables(text)[0]);
const editorAt = (text, line) => ({
    getCursor: () => ({ line, ch: 0 }),
    getLine: index => text.split('\n')[index],
    getValue: () => text
});

test('cursor lookup skips non-pipe lines, caches the last parse, and follows tableDataset numbering', () => {
    const text = ['---', body, '---', '', '~~~', body, '~~~', '', empty, '', body].join('\n');
    let calls = 0;
    const find = cursorTableFinder((...args) => { calls++; return findTables(...args); });
    assert.equal(find({ ...editorAt(text, 0), getValue: () => assert.fail('no editor read') }), undefined);
    assert.equal(find(editorAt(text, 1)), undefined);
    assert.equal(find(editorAt(text, 7)), undefined);
    const first = find(editorAt(text, 13)).table;
    assert.equal(first.startLine, 13);
    assert.equal(first.endLine, 14);
    assert.deepEqual(first.lines, empty.split('\n'));
    const second = find(editorAt(text, 17)).table;
    assert.equal(second.index, 2);
    assert.equal(second.startLine, tableDataset(text, 2).table.startLine);
    assert.equal(calls, 1);
    const many = Array(1001).fill(empty + '\n').join('\n');
    assert.equal(find(editorAt(many, 0)), undefined);
    assert.equal(find(editorAt(many, 1)), undefined);
    assert.equal(calls, 2);
});

test('locates complete raw tables and refuses ambiguous, edited, appended or newly fenced tables', () => {
    const original = capture(body);
    assert.equal(locateTable(body + '\n\n' + body, original).status, 'same');
    assert.equal(locateTable('Intro\n\n' + body, original).table.startLine, 3);
    assert.equal(locateTable('Intro\n\n' + body, original).status, 'moved');
    assert.equal(locateTable('Intro\n\n' + body + '\n\n' + body, original).status, 'ambiguous');
    assert.equal(locateTable(body.replace(' 3 ', ' 4 '), original).status, 'changed');
    assert.equal(locateTable(body + '\n| B | 4 |', original).status, 'changed');
    assert.equal(locateTable('~~~\n' + body + '\n~~~', original).status, 'changed');
    assert.equal(locateTable(body.replaceAll('\n', '\r\n'), original).status, 'same');
});

test('summarizes missing, distinct, numeric, text, mixed-unit and leading-zero data', () => {
    const result = profile(readCsv('name,code,weight,mixed,empty\na,01,1kg,$1,\na,02,3kg,€1,\nb,,,,', 'en'), 0, 5);
    const [name, code, money, mixed, emptyColumn] = result.columns.map(column => columnSummary(column, 'en'));
    assert.deepEqual(name.details, ['a · 2', 'b · 1']);
    assert.match(code.details.join(' '), /leading zeros/);
    assert.equal(money.text, 'weight · Number (kg) · 1 blank (33.3%) · 2 distinct');
    assert.deepEqual(money.details, ['Minimum 1', 'Median 2', 'Mean 2', 'Maximum 3', 'Count 2']);
    assert.equal(mixed.details.at(-1), 'Mixed units. $, €');
    assert.equal(emptyColumn.text, 'empty · Empty · 3 blank (100%) · 0 distinct');
    assert.match(profileMarkdown([{ ...result.columns[0], name: 'A | B' }], 'en'), /A \\\| B/);
    assert.throws(() => readCsv('a,b\n1', 'ko'), /칸 수가 머리글과 다른 줄/);
});

test('converts the result and candidate needs to controls and row-limit guidance', () => {
    const model = needsModel({
        needs: ['goal', 'label', 'function', 'filter', 'period.column'],
        candidates: [{ needs: ['values', 'period.base', 'period.target', 'target.value'] }]
    }, 204, 'en');
    assert.deepEqual(model, {
        messages: [
            'No candidate fits the data shape. Choose a purpose.',
            'Choose a label column.', 'Choose value columns.',
            'This purpose can plot up to 200 rows. The data has 204 rows. Choose another purpose or shorten the table.'
        ],
        openColumns: true, aggregate: true, periodColumn: true, periods: true, target: true
    });
    assert.equal(needsModel({ candidates: [{ needs: ['period.base'] }] }, 2, 'en').periodColumn, false);
});

test('labels candidate fields and presents validation codes without tool error wording', () => {
    const source = { rows: 20, analysis: { by: 'group', columns: ['value'], function: 'mean' } };
    assert.deepEqual(candidateModel({ type: 'barh', built: { source } }, 'en'), {
        name: 'Bar', details: ['group → value', 'Mean', '20 rows used'], reason: undefined
    });
    const reason = (code, fields) => candidateModel({ type: 'line', failure: { code, ...fields } }, 'en').reason;
    assert.equal(reason('NO_VALID_DATA'), 'There are no valid values to plot.');
    assert.equal(reason('INVALID_CHART', { problems: 2 }), 'Chart validation reported 2 findings.');
    assert.equal(reason('INVALID_ARGUMENT', { message: 'Dates use different formats.' }), 'Dates use different formats.');
});

test('uses the same selected Markdown for copying, rendering and insertion', () => {
    const block = '```plotly\n{}\n```';
    const staticBlock = '```chart-hands-static\n{}\n```';
    const reportSnippet = block + '\n\n- One fact\n\nSource: sample';
    assert.equal(chartMarkdown({ reportSnippet }, 'interactive', 'en').text, reportSnippet);
    assert.equal(chartMarkdown({ block, factLines: ['One fact'] }, 'interactive', 'en').text, block + '\n\n- One fact');
    assert.equal(chartMarkdown({ staticBlock, reportSnippet }, 'static', 'en').text, staticBlock + '\n\n- One fact\n\nSource: sample');
    assert.equal(chartMarkdown({ staticBlock, factLines: ['One fact'] }, 'static', 'en').text, staticBlock + '\n\n- One fact');
    assert.match(chartMarkdown({ staticBlockMissing: 'too_long' }, 'static', 'en').reason, /too large/);
    assert.match(chartMarkdown({}, 'static', 'en').reason, /unavailable/);
});

test('safely places insertion after properties, a fence, or a table using one replacement', () => {
    const insert = (text, line, ch = 0, table) => noteInsertion(text, { line, ch }, 'BLOCK', 'en', table);
    for (const text of ['---\nkey: value\n---\nTail', '~~~md\ncode\n~~~\nTail', body + '\nTail']) {
        const result = insert(text, 1);
        assert.equal(result.position.line, 2);
        assert.equal(result.position.ch, text.split('\n')[2].length);
        assert.equal(result.firstLine, 4);
        assert.equal(result.text, '\n\nBLOCK\n\n');
    }
    assert.deepEqual(insert('abcd', 0, 2), { position: { line: 0, ch: 2 }, text: '\n\nBLOCK\n\n', firstLine: 2 });
    assert.equal(insert('    ', 0, 4).position.ch, 0);
    assert.equal(insert(body, 0, 0, capture(body)).position.line, 2);
    assert.equal(insert('~~~md\ncode', 1), undefined);
    assert.equal(insert('---\nkey: value', 0), undefined);
});
