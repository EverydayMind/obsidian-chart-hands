import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import {
  checkPlotlyNoGlobalPatch,
  patchPlotlyGlobal,
} from './plotly-no-global.mjs'

const require = createRequire(import.meta.url)
const plotlyPath = require.resolve('plotly.js-dist-min')
const tail = '\nwindow.Plotly = Plotly;\nreturn Plotly;\n}));'

test('real plotly.min.js loses its own window.Plotly write', () => {
  const source = fs.readFileSync(plotlyPath, 'utf8')
  assert.ok(source.endsWith(tail))
  const patched = patchPlotlyGlobal(source)
  assert.ok(patched.endsWith('\nreturn Plotly;\n}));'))
  assert.equal(patched.includes('window.Plotly = Plotly;'), false)
  assert.equal(patched.length, source.length - 'window.Plotly = Plotly;\n'.length)
})

test('patch fails when the target text is missing', () => {
  assert.throws(
    () => patchPlotlyGlobal('x\nreturn Plotly;\n}));'),
    /plotly global patch target changed/,
  )
})

test('patch fails when the target text appears twice', () => {
  assert.throws(
    () => patchPlotlyGlobal(`${tail}${tail}`),
    /plotly global patch target changed/,
  )
})

test('bundle check needs exactly one plotly input patched exactly once', () => {
  const file = 'node_modules/plotly.js-dist-min/plotly.min.js'
  const metafile = { inputs: { [file]: {} } }
  assert.deepEqual(
    checkPlotlyNoGlobalPatch({ metafile, patchedFiles: new Set([`C:\\x\\${file.replace(/\//g, '\\')}`]) }),
    [],
  )
  assert.equal(checkPlotlyNoGlobalPatch({ metafile, patchedFiles: new Set() }).length, 1)
  assert.equal(
    checkPlotlyNoGlobalPatch({ metafile: { inputs: {} }, patchedFiles: new Set(['a', 'b']) }).length,
    2,
  )
})

test('bundle check catches a second Plotly copy and a patch of some other file', () => {
  const file = 'node_modules/plotly.js-dist-min/plotly.min.js'
  const patchedFiles = new Set([`C:/x/${file}`])
  const vendored = { inputs: { [file]: {}, 'vendor/plotly-2.35.2.min.js': {} } }
  assert.equal(checkPlotlyNoGlobalPatch({ metafile: vendored, patchedFiles }).length, 1)
  const other = { inputs: { 'vendor/plotly.min.js': {} } }
  assert.match(
    checkPlotlyNoGlobalPatch({ metafile: other, patchedFiles }).join('\n'),
    /is not the bundled Plotly input/,
  )
})
