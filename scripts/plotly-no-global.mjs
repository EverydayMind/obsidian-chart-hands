import fs from 'node:fs/promises'

// plotly.min.js ends with `window.Plotly = Plotly; return Plotly;`, so it publishes itself on
// the window as soon as it is evaluated. A reload that finishes evaluating the old bundle's
// Plotly after unload would leave the old generation on the window. Chart Hands publishes
// window.Plotly from its own loader instead (src/main.js loadPlotly), which skips it once the
// plugin is unloaded, so this build-time patch removes Plotly's own write.

const before = '\nwindow.Plotly = Plotly;\nreturn Plotly;\n}));'
const after = '\nreturn Plotly;\n}));'

export function patchPlotlyGlobal(source) {
  if (source.split(before).length !== 2) {
    throw new Error('plotly global patch target changed')
  }
  return source.replace(before, () => after)
}

function normalizePath(p) {
  return p.replace(/\\/g, '/')
}

export function plotlyNoGlobalPlugin() {
  const patchedFiles = new Set()
  const plugin = {
    name: 'plotly-no-global-plugin',
    setup(build) {
      build.onStart(() => {
        patchedFiles.clear()
      })
      build.onLoad(
        { filter: /node_modules[/\\]plotly\.js-dist-min[/\\]plotly\.min\.js$/ },
        async (args) => {
          const source = await fs.readFile(args.path, 'utf8')
          const contents = patchPlotlyGlobal(source)
          patchedFiles.add(normalizePath(args.path))
          return { contents, loader: 'js' }
        },
      )
    },
  }
  // esbuild rejects unknown enumerable plugin fields, so this one is hidden.
  Object.defineProperty(plugin, 'patchedFiles', { value: patchedFiles })
  return plugin
}

// Any Plotly distribution file, wherever it comes from (a vendored copy would also write
// window.Plotly), so a second copy or a renamed entry fails the check instead of slipping past.
const plotlyInput = /(^|\/)plotly[^/]*\.js$/

export function checkPlotlyNoGlobalPatch({ metafile, patchedFiles }) {
  const problems = []
  const inputs = Object.keys(metafile?.inputs ?? {}).map(normalizePath)
  const plotly = inputs.filter((p) => plotlyInput.test(p))
  if (plotly.length !== 1) {
    problems.push(
      `exactly one Plotly file must be bundled (found ${plotly.length}: ${plotly.join(', ')})`,
    )
  }
  const patched = [...(patchedFiles ?? [])].map(normalizePath)
  if (patched.length !== 1) {
    problems.push(
      `plotly.min.js must be patched exactly once (patched ${patched.length})`,
    )
  } else if (plotly.length === 1 && !`/${patched[0]}`.endsWith(`/${plotly[0]}`)) {
    problems.push(`the patched file ${patched[0]} is not the bundled Plotly input ${plotly[0]}`)
  }
  return problems
}
