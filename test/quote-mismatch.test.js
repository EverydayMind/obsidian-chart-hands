import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import buildPlugin from './helpers/build-plugin.js';
import { loadHarness } from './helpers/locale-harness.js';

const code = buildPlugin();
const provider = locale => loadHarness(code, locale, { parse: source => parse(source.replace(/\r\n|\r/g, '\n')), stringify }).exports.createAgentProvider({
    manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: {}
}, locale);
const broken = `# chart-hands source: report\ndata:\n  - type: bar\n    y: [1]\nlayout:\n  font:\n    family: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif"\nconfig:\n  displaylogo: false`;
test('report font line round trips through the report snippet', async () => {
    const result = await provider('en').callTool('build_chart', { type: 'bar', labels: ['A'], series: [{ values: [1] }], style: 'report' });
    const yaml = result.structuredContent.reportSnippet.split('```plotly\n')[1].split('\n```')[0];
    assert.equal(parse(yaml).layout.font.family, '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif');
});
test('quote mismatch hints require a successful whole-block repair', async () => {
    const p = provider('en');
    for (const ending of ['\n', '\r', '\r\n']) {
        const r = await p.callTool('check_chart', { source: broken.replace(/\n/g, ending) });
        const hints = (r.structuredContent.hints ?? []).filter(h => h.code === 'QUOTE_MISMATCH');
        assert.equal(hints.length, 1, JSON.stringify({ ending, result: r }));
        assert.equal(hints[0].line, 7);
        assert.ok(hints[0].message.includes(`family: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif'`));
        assert.ok(r.content[0].text.includes(hints[0].message));
    }
    for (const value of [`family: '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif'`, `text: "it's"`, `text: 'It''s'`, String.raw`text: "say \"hi\""`, String.raw`text: "a\\"`, `labels: ["a", 'b']`, `text: 'first"\n  second'`, `items:\n- |-\n  text: 'abc"`]) {
        const r = await p.callTool('check_chart', { source: `data: []\nlayout:\n  ${value.replace(/\n/g, '\n  ')}\ninvalid: [` });
        assert.ok(!r.structuredContent.hints?.some(h => h.code === 'QUOTE_MISMATCH'), value);
    }
    const r = await p.callTool('check_chart', { source: broken + '\ninvalid: [' });
    assert.ok(!r.structuredContent.hints?.some(h => h.code === 'QUOTE_MISMATCH'));
});
test('note rendering shows the corrected line with its block line number', async () => {
    const h = loadHarness(code, 'ko', { parse, stringify });
    const plugin = new h.exports.default();
    plugin.manifest = { id: 'chart-hands', name: 'Chart Hands', version: 'test' };
    plugin.app = { workspace: { onLayoutReady() {}, on() {} } };
    await plugin.onload();
    plugin.ensureLibraries = async () => ({});
    const children = [];
    const doc = { createElement: () => ({ children: [], appendChild(child) { this.children.push(child); } }) };
    await h.processors.plotly(broken, { ownerDocument: doc, appendChild: child => children.push(child) }, { addChild() {} });
    assert.match(children[0].children[0].textContent, /7행: 작은따옴표/);
    assert.ok(children[0].children[0].textContent.includes(`family: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif'`));
});
