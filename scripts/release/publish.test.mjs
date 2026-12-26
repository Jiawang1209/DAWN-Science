import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { expectedAssets } from './inventory.mjs'
import { publish } from './publish.mjs'

const version = '1.1.20'
const tag = 'v' + version
const sha = 'a'.repeat(40)
const bot = { login: 'github-actions[bot]' }
const expected = expectedAssets(version)
const all = [...new Set(expected.map((x) => x.platform))]
const mac = expected.find((x) => x.platform === 'mac').name
const http = (status) => Object.assign(Error('HTTP ' + status), { status })

// Model published releases, interrupted drafts and independent remote asset state.
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dawn-publish-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const state = {
    dir, release: null, assets: [], writes: [], delays: [],
    stage(...platforms) {
      for (const item of expected) {
        if (platforms.includes(item.platform)) writeFileSync(join(dir, item.name), 'NEW')
      }
    },
    run: (extra = {}) => publish({ tag, sha, version, dir, api, wait: async (n) => state.delays.push(n), ...extra }),
  }

  async function api(method, path, data) {
    const route = method + ' ' + path
    if (method !== 'GET') state.writes.push(route)
    await state.intercept?.(route, data)
    if (route === 'GET /git/ref/tags/' + tag) return { object: { type: 'tag', sha: 'annotated' } }
    if (route === 'GET /git/tags/annotated') return { object: { type: 'commit', sha } }
    if (route === 'GET /releases/tags/' + tag) {
      if (!state.release || state.release.draft) throw http(404)
      return structuredClone(state.release)
    }
    if (route === 'GET /releases?per_page=100&page=1') return state.release ? [structuredClone(state.release)] : []
    if (route === 'POST /releases') {
      assert.equal(state.release, null)
      assert.equal(data.draft, true)
      assert.equal(data.generate_release_notes, true)
      state.release = { ...data, id: 1, author: bot, body: data.body + '\n\nGenerated notes' }
      return structuredClone(state.release)
    }
    if (route === 'GET /releases/1') return structuredClone(state.release)
    if (route === 'GET /releases/1/assets?per_page=100&page=1') return structuredClone(state.assets)
    if (route === 'GET /releases/assets/42') return structuredClone(state.assets.find((x) => x.id === 42))
    if (route === 'PATCH /releases/1') {
      assert.notEqual(data.make_latest, 'true')
      Object.assign(state.release, data)
      return structuredClone(state.release)
    }
    if (route === 'DELETE /releases/assets/42') {
      state.assets = state.assets.filter((x) => x.id !== 42)
      return
    }
    if (route.startsWith('POST /releases/1/assets?name=')) {
      const name = path.split('=')[1]
      assert.equal((await data.text()), 'NEW')
      assert.ok(!state.assets.some((x) => x.name === name), name)
      state.assets.push({ name, size: data.size, state: 'uploaded' })
      await state.afterUpload?.(name)
      return state.assets.at(-1)
    }
    throw Error('Unexpected route ' + route)
  }
  return state
}

test('six initial files + four Mac files repair the original release without clobbering notes or assets', async (t) => {
  const f = fixture(t)
  f.stage('win', 'linux-x64', 'linux-arm64')
  assert.deepEqual(await f.run(), { missing: ['mac'], complete: false, retry_upload: false })
  assert.equal(f.assets.length, 6)
  assert.equal(f.release.draft, false)
  assert.match(f.release.body, /macOS/)
  f.release.body = 'Owner edits\n' + f.release.body
  const originals = structuredClone(f.assets)
  for (const item of originals) rmSync(join(f.dir, item.name))
  f.stage('mac')
  assert.deepEqual(await f.run(), { missing: [], complete: true, retry_upload: false })
  assert.ok(f.release.body.startsWith('Owner edits\n'))
  assert.ok(f.release.body.endsWith('\n\nGenerated notes'))
  assert.doesNotMatch(f.release.body, /macOS/)
  assert.match(f.release.body, /10/)
  assert.equal(f.assets.length, 10)
  assert.deepEqual(f.assets.slice(0, 6), originals)
  const writes = [...f.writes]
  assert.equal((await f.run()).complete, true)
  assert.deepEqual(f.writes, writes)
})

test('no empty public release for missing, zero-byte, unrecognized or symlinked local artifacts', async (t) => {
  const f = fixture(t)
  const other = join(f.dir, 'DAWN-Science-1.1.19-mac-arm64.dmg')
  writeFileSync(other, 'NEW')
  writeFileSync(join(f.dir, expected[0].name), '')
  symlinkSync(other, join(f.dir, expected[1].name))
  assert.deepEqual(await f.run(), { missing: all, complete: false, retry_upload: false })
  assert.deepEqual(f.writes, [])
})

test('the workflow CLI emits structured outputs and posts a binary file only to the upload host', (t) => {
  const { dir } = fixture(t)
  mkdirSync(join(dir, 'artifacts'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version }))
  writeFileSync(join(dir, 'artifacts', mac), 'package')
  const mock = `
    import { pathToFileURL } from 'node:url'
    import assert from 'node:assert/strict'
    const assets = []
    const release = { id: 1, tag_name: '${tag}', body: 'Owner notes' }
    globalThis.fetch = async (url, opts) => {
      assert.equal(opts.headers.Authorization, 'Bearer fake')
      const { origin, pathname } = new URL(url)
      if (opts.method === 'POST') {
        assert.equal(origin, 'https://uploads.github.com')
        assert.equal(pathname, '/repos/test/repo/releases/1/assets')
        assert.equal(await opts.body.text(), 'package')
        assets.push({ name: '${mac}', size: 7, state: 'uploaded' })
        return Response.json(assets[0], { status: 201 })
      }
      assert.equal(origin, 'https://api.github.com')
      if (pathname.endsWith('/git/ref/tags/${tag}')) return Response.json({ object: { type: 'commit', sha: '${sha}' } })
      if (pathname.endsWith('/assets')) return Response.json(assets)
      if (opts.method === 'PATCH') assert.ok(JSON.parse(opts.body).body.endsWith('Owner notes'))
      return Response.json(release)
    }
    await import(pathToFileURL(process.argv[1]))
  `
  const output = join(dir, 'output')
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', mock, fileURLToPath(new URL('publish.mjs', import.meta.url))], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      GITHUB_REPOSITORY: 'test/repo', GH_TOKEN: 'fake', GITHUB_SHA: sha,
      GITHUB_REF: 'refs/tags/' + tag, GITHUB_REF_NAME: tag, GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    },
  })
  assert.equal(child.status, 0, child.stderr)
  assert.match(readFileSync(join(dir, 'summary'), 'utf8'), /mac/)
  assert.equal(readFileSync(output, 'utf8'), 'missing=' + JSON.stringify(all) + '\ncomplete=false\nretry_upload=false\n')
})

test('a lost upload response and a 502 starter reconcile without replacing a valid asset', async (t) => {
  const f = fixture(t)
  f.stage('mac')
  const broken = expected.filter((x) => x.platform === 'mac')[1].name
  let interrupted = false
  f.afterUpload = (name) => { if (name === mac) throw http(502) }
  f.intercept = (route) => {
    if (!interrupted && route.endsWith('name=' + broken)) {
      interrupted = true
      f.assets.push({ id: 42, name: broken, size: 0, state: 'starter', uploader: bot })
      throw http(502)
    }
  }
  assert.equal((await f.run()).retry_upload, false)
  assert.equal(f.assets.length, 4)
  assert.equal(f.writes.filter((route) => route.endsWith('name=' + mac)).length, 1)
  assert.equal(f.writes.filter((rule) => rule.startsWith('DELETE')).length, 1)
  assert.deepEqual(f.delays, [1000])
})

test('an interrupted bot draft stays private until the same commit successfully supplies files', async (t) => {
  const f = fixture(t)
  f.stage('mac')
  f.intercept = (route) => { if (route.startsWith('POST /releases/1/assets')) throw http(503) }
  assert.deepEqual(await f.run(), { missing: all, complete: false, retry_upload: true })
  assert.deepEqual(f.delays, [1000, 3000])
  assert.equal(f.release.draft, true)
  f.intercept = null
  assert.equal((await f.run()).retry_upload, false)
  assert.equal(f.release.draft, false)
  assert.equal(f.writes.filter((route) => route === 'POST /releases').length, 1)
})

test('persistent temporary errors preserve partial inventory and distinguish deterministic failures', async (t) => {
  const f = fixture(t)
  f.stage(...all)
  f.intercept = (route) => { if (route.endsWith('name=' + mac)) throw http(503) }
  assert.deepEqual(await f.run(), { missing: ['mac'], complete: false, retry_upload: true })
  assert.equal(f.release.draft, false)
  assert.equal(f.assets.length, 9)
  f.intercept = () => { throw http(503) }
  assert.deepEqual(await f.run(), { missing: all, complete: false, retry_upload: true })
  f.intercept = (route) => { if (route.endsWith('name=' + mac)) throw http(403) }
  await assert.rejects(f.run(), /403/)
})

test('moved tags, unrelated releases, user drafts and immutable files are protected', async (t) => {
  const f = fixture(t)
  f.stage('mac')
  await assert.rejects(f.run({ sha: 'f'.repeat(40) }), /commit/)
  await assert.rejects(f.run({ version: '1.1.18' }), /version/)
  f.release = { id: 1, tag_name: tag, draft: true, body: 'Owner notes' }
  await assert.rejects(f.run(), /user draft/)
  f.release = { id: 1, tag_name: 'v1.1.18' }
  await assert.rejects(f.run(), /tag/)
  f.release = { id: 1, tag_name: tag, immutable: true }
  await assert.rejects(f.run(), /immutable/)
  assert.deepEqual(f.writes, [])
})
