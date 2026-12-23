'use strict';
const assert = require('node:assert/strict');

// The host refuses a whole result that has a hidden property or a value JSON cannot hold.
const assertPlain = (value, at = '$') => {
    if (!value || typeof value !== 'object') return assert.ok(value === null || ['string', 'number', 'boolean'].includes(typeof value), `${at}: ${typeof value}`);
    for (const [key, { enumerable, get }] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
        if (Array.isArray(value) && key === 'length') continue;
        assert.ok(enumerable && !get, `${at}.${key} is hidden`);
        assertPlain(value[key], `${at}.${key}`);
    }
};

module.exports = { assertPlain };
