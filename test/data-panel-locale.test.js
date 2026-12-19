'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const hangul = /[가-힣ᄀ-ᇿ㄰-㆏ꥠ-꥿ힰ-퟿]/u;
const sources = ['data-panel-model.js', 'data-view.js'];
const golden = path.join(__dirname, 'data-panel-locale.json');

function catalog() {
    return Object.fromEntries(sources.map(file => {
        const code = fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');
        const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
        const messages = new Map();
        const literal = node => node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
            ? node.text : ts.isTemplateExpression(node)
                ? node.head.text + node.templateSpans.map(span => '…' + span.literal.text).join('') : undefined);
        const add = (ko, en) => {
            if (ko && en && ts.isArrayLiteralExpression(ko) && ts.isArrayLiteralExpression(en)) {
                ko.elements.forEach((value, index) => add(value, en.elements[index]));
                return;
            }
            const korean = literal(ko), english = literal(en);
            if (korean === undefined || english === undefined) return;
            assert.doesNotMatch(english, hangul, file);
            messages.set(JSON.stringify([korean, english]), { ko: korean, en: english });
        };
        function visit(node) {
            if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
                if (node.expression.text === 't') add(...node.arguments);
                if (node.expression.text === 'tr') add(...node.arguments.slice(1));
            }
            if (ts.isArrayLiteralExpression(node) && node.elements.length === 2 && hangul.test(literal(node.elements[0]) ?? '')) {
                add(...node.elements);
            }
            ts.forEachChild(node, visit);
        }
        visit(source);
        const rows = [...messages.values()];
        function checkKorean(node) {
            const value = literal(node);
            if (value && hangul.test(value)) assert.ok(rows.some(row => row.ko === value), `${file}: ${value}`);
            ts.forEachChild(node, checkKorean);
        }
        checkKorean(source);
        return [file, rows];
    }));
}

test('data-panel Korean and English UI match the bilingual golden and English contains no Hangul', () => {
    assert.deepEqual(catalog(), JSON.parse(fs.readFileSync(golden, 'utf8')));
});

module.exports = { catalog };
