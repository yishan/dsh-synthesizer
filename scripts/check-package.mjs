// Test the packed consumer entry, outside this repository and its devDependencies.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'synth-package-'))
const env = { ...process.env }
delete env.NODE_OPTIONS
delete env.NODE_PATH
const options = { cwd: dir, env, stdio: 'inherit' }
try {
  const packed = execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', dir])
  const [{ filename, name, version }] = JSON.parse(packed)
  writeFileSync(join(dir, 'package.json'), '{"private":true}')
  execFileSync('npm', [
    'install', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund', join(dir, filename),
  ], options)
  const pkg = JSON.parse(readFileSync(join(dir, 'node_modules', name, 'package.json'), 'utf8'))
  for (const dep of ['react', 'react-dom']) {
    if (pkg.dependencies?.[dep] || pkg.peerDependencies?.[dep] || pkg.optionalDependencies?.[dep]) {
      throw new Error('Unexpected runtime dependency: ' + dep)
    }
  }
  execFileSync(process.execPath, ['--no-global-search-paths', '--input-type=module', '--eval', `
    import assert from 'node:assert/strict'
    import { registerHooks } from 'node:module'
    const [, name, version] = process.argv
    const uiImports = new Set()
    registerHooks({
      resolve(id, context, next) {
        if (['react', 'react-dom'].includes(id.split('/')[0])) {
          uiImports.add(id)
          throw new Error('Host attempted to load ' + id + ' from ' + context.parentURL)
        }
        return next(id, context)
      }
    })
    const host = await import(name)
    assert.equal(host.name, name)
    assert.equal(host.VERSION, version)
    assert.equal(typeof host.apply, 'function')
    assert.deepEqual([...uiImports], [])
    console.log(name + '@' + version + ' Host loaded without React')
  `, name, version], options)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
