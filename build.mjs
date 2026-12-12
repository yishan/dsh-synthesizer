/**
 * Host half: ESM bundle, runtime dependencies resolved from the profile.
 * Client half: classic script registered on window.__ModuleLoader__.
 */
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'

mkdirSync('lib', { recursive: true })

/** Frozen browser module table. Keep in sync with the shell. */
const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

const host = await build({
  metafile: true,
  write: false,
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
})

// Check the entire input graph, including dependencies removed by tree shaking.
for (const [file, input] of Object.entries(host.metafile.inputs)) {
  if (file.startsWith('src/client/') || /(^|\/)node_modules\/(react|react-dom)\//.test(file)) {
    throw new Error(`Host must not bundle UI code: ${file}`)
  }
  for (const { path } of input.imports) {
    if (/^(react|react-dom)(\/|$)/.test(path)) {
      throw new Error(`Host must not import ${path} from ${file}`)
    }
  }
}
for (const file of host.outputFiles) writeFileSync(file.path, file.contents)

await build({
  entryPoints: ['src/client/index.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  minify: true,
  legalComments: 'linked',
  target: 'es2020',
  jsx: 'automatic',
  external: PLATFORM_MODULES,
  banner: {
    js: "window.__ModuleLoader__.load({ id: 'dsh-synthesizer', factory: (require) => {var module = { exports: {} }; var exports = module.exports;",
  },
  footer: { js: 'return module.exports; } });' },
  sourcemap: true,
  logLevel: 'info',
})

console.log('dsh-synthesizer: built host (lib/index.js) + client (lib/client.js)')
