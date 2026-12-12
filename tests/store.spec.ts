import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { MAX_PROJECTS, createDefaultProject } from '../src/schema.ts'
import { artworkSeed } from '../src/artwork.ts'
import { ProjectStore } from '../src/store.ts'

const directories: string[] = []

function profile(): { url: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-synthesizer-'))
  directories.push(dir)
  return { url: pathToFileURL(`${dir}/`).href, dir }
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('project store', () => {
  it('round-trips a project and ignores a corrupt file', () => {
    const { url } = profile()
    const store = new ProjectStore(url)
    const saved = store.save(createDefaultProject('alpha'))
    store.save({ ...createDefaultProject('beta'), name: '第二个' })
    expect(store.read('alpha')).toEqual(saved)
    expect(store.list()[0]).not.toHaveProperty('artworkSeed')
    expect(store.list({ artwork: true }).find(p => p.id === 'alpha')?.artworkSeed).toBe(artworkSeed(saved))
    expect(store.list().map((item) => item.id)).toEqual(['beta', 'alpha'])
    const projects = fileURLToPath(new URL('storages/dsh-synthesizer/projects/', url))
    writeFileSync(join(projects, 'broken.json'), '{')
    expect(store.list().map((item) => item.id)).toEqual(['beta', 'alpha'])
    expect(readdirSync(projects).some((name) => name.includes('.tmp'))).toBe(false)
  })

  it('opens legacy arp tracks without rewriting the file and saves the canonical voice', () => {
    const { url } = profile()
    const store = new ProjectStore(url)
    const old = store.save(createDefaultProject('legacy'))
    const path = fileURLToPath(new URL('storages/dsh-synthesizer/projects/legacy.json', url))
    const track = old.tracks[1]
    track.instrumentId = 'arp'
    track.name = '琶音'
    track.notes = [{ pitch: 60, startBeat: 0.25, durationBeats: 0.5, velocity: 80 }]
    writeFileSync(path, JSON.stringify(old))
    const expected = { ...track, instrumentId: 'pluck' }
    expect(store.read(old.id).tracks[1]).toEqual(expected)
    expect(readFileSync(path, 'utf8')).toBe(JSON.stringify(old))
    expect(store.save(old).tracks[1]).toEqual(expected)
    expect(store.read(old.id).tracks[1]).toEqual(expected)
  })

  it('keeps an unsupported track readable but rejects unknown ids on write', () => {
    const { url } = profile()
    const store = new ProjectStore(url)
    const old = store.save(createDefaultProject('other'))
    const path = fileURLToPath(new URL('storages/dsh-synthesizer/projects/other.json', url))
    old.tracks[1].instrumentId = 'old-voice'
    writeFileSync(path, JSON.stringify(old))
    expect(store.list({ artwork: true })[0]?.id).toBe(old.id)
    expect(store.read(old.id)).toEqual(old)
    expect(() => store.save({ ...old, bpm: 97 })).toThrow('unknown_instrument')
    expect(() => store.save({ ...old, id: 'new' })).toThrow('unknown_instrument')
    expect(store.read(old.id)).toEqual(old)
    expect(store.list()).toHaveLength(1)
  })

  it('rejects path traversal, the project cap, and oversized documents', () => {
    const { url } = profile()
    const store = new ProjectStore(url)
    expect(() => store.read('..')).toThrow(/invalid_id/)
    expect(() => store.read('../secret')).toThrow(/invalid_id/)
    expect(() => store.save({ ...createDefaultProject('ok'), id: '../x' })).toThrow(/invalid_project/)
    for (let index = 0; index < MAX_PROJECTS; index += 1) store.save(createDefaultProject(`p${index}`))
    expect(() => store.save(createDefaultProject('overflow'))).toThrow(/too_many_projects/)
    expect(store.save(createDefaultProject('p0')).id).toBe('p0')
    const tiny = new ProjectStore(url, { maxBytes: 20, maxProjects: MAX_PROJECTS })
    expect(() => tiny.save(createDefaultProject('tiny'))).toThrow(/project_too_large/)
  })

  it('removes a project and reports a missing one', () => {
    const { url } = profile()
    const store = new ProjectStore(url)
    store.save(createDefaultProject('gone'))
    store.remove('gone')
    expect(() => store.read('gone')).toThrow(/not_found/)
    expect(store.list()).toEqual([])
  })
})
