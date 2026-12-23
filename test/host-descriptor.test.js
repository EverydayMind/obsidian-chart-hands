'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

// The host refuses the whole tool list for one schema keyword, length or depth outside this subset.
const KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
    'minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'description']);
const TYPES = ['object', 'array', 'string', 'integer', 'number', 'boolean', 'null'];

function checkSchema(schema, path, depth = 0) {
    assert.ok(depth <= 8, `${path}: too deep`);
    for (const key of Object.keys(schema)) assert.ok(KEYWORDS.has(key), `${path}: unsupported keyword ${key}`);
    assert.ok(TYPES.includes(schema.type), `${path}: one supported type`);
    if (schema.description !== undefined) assert.equal(typeof schema.description, 'string', path);
    if (schema.type === 'object') {
        assert.equal(schema.additionalProperties, false, `${path}: closed object`);
        for (const name of schema.required ?? []) assert.ok(Object.hasOwn(schema.properties ?? {}, name), `${path}: required ${name}`);
        for (const [name, child] of Object.entries(schema.properties ?? {})) checkSchema(child, `${path}.${name}`, depth + 1);
    }
    else assert.ok(!('properties' in schema || 'required' in schema || 'additionalProperties' in schema), `${path}: object keywords`);
    if (schema.type === 'array') checkSchema(schema.items, `${path}[]`, depth + 1);
    else assert.ok(!('items' in schema), `${path}: items`);
}

test('every tool stays inside the schema subset and the limits of the host, in both languages', async () => {
    for (const locale of ['ko', 'en']) {
        const h = loadHarness(buildPlugin(), locale);
        const descriptor = await h.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: {} }, locale).describe();
        assert.ok(descriptor.instructions.length <= 2000, `${locale} instructions`);
        assert.ok(JSON.stringify(descriptor).length <= 200 * 1024, `${locale} size`);
        for (const tool of descriptor.tools) {
            assert.match(tool.name, /^[a-z][a-z0-9_]{1,40}$/);
            assert.ok(tool.description.length <= 1024, `${locale} ${tool.name} description`);
            assert.ok((tool._meta['dev.agentinterop/keywords'] ?? []).length <= 32, `${locale} ${tool.name} keywords`);
            checkSchema(tool.inputSchema, `${locale} ${tool.name}`);
        }
    }
});
