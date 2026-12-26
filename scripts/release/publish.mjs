// Run from a tagged checkout. A later pass may contain just one platform's files.
import { appendFileSync, lstatSync, openAsBlob, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { expectedAssets, inventoryNote } from './inventory.mjs'

const start = '<!-- dawn-assets:'
const end = '<!-- /dawn-assets -->'
const bot = 'github-actions[bot]'
const transient = (error) =>
  [408, 429, 500, 502, 503, 504].includes(error.status) ||
  error.name === 'TimeoutError' ||
  /^(?:EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|UND_ERR_(?:CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT|SOCKET))$/.test(error.cause?.code)

function github(repo, token) {
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error('Missing GitHub repository or token')
  return async (method, path, body) => {
    const upload = body instanceof Blob
    const host = upload ? 'uploads.github.com' : 'api.github.com'
    const response = await fetch(`https://${host}/repos/${repo}${path}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(upload ? 900_000 : 45_000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': upload ? 'application/octet-stream' : 'application/json',
      },
      body: upload ? body : JSON.stringify(body),
    })
    if (!response.ok) {
      // Never pass arbitrary API error bodies or request headers to Actions logs.
      const error = Error(`GitHub ${method} ${path} HTTP ${response.status}`)
      error.status = response.status
      if (response.status === 422) {
        const result = await response.json().catch(() => ({}))
        error.duplicate = Array.isArray(result.errors) && result.errors.some((e) => e.code === 'already_exists')
      }
      if (response.status === 403 && response.headers.has('retry-after')) error.status = 429
      throw error
    }
    if (response.status !== 204) return response.json()
  }
}

async function checkTag(api, tag, sha) {
  let { object } = await api('GET', '/git/ref/tags/' + tag)
  // release:tag creates annotated tags, whose object SHA is not the commit SHA.
  for (let i = 0; i < 5 && object.type === 'tag'; i++) {
    object = (await api('GET', '/git/tags/' + object.sha)).object
  }
  if (object.type !== 'commit' || object.sha !== sha) throw Error('Release tag no longer points at this commit')
}

async function* list(api, path) {
  for (let page = 1; ; page++) {
    const items = await api('GET', `${path}?per_page=100&page=${page}`)
    yield* items
    if (items.length < 100) break
  }
}

async function findRelease(api, tag) {
  try {
    return await api('GET', '/releases/tags/' + tag)
  } catch (error) {
    if (error.status !== 404) throw error
  }
  // Published releases and still-pending drafts have different visibility by tag.
  for await (const release of list(api, '/releases')) {
    if (release.tag_name === tag) return release
  }
}

function statusBlock(sha, missing) {
  return `${start}${sha} -->\n${inventoryNote(missing)}\n${end}`
}

function validateRelease(release, tag, sha) {
  const text = release.body ?? ''
  const from = text.indexOf(start)
  const to = text.indexOf(end)
  const managed = from >= 0 && to > from && text.startsWith(`${start}${sha} -->`, from)
  const otherCommit = /^[a-f0-9]{40}$/.test(release.target_commitish) && release.target_commitish !== sha
  if (release.tag_name !== tag || otherCommit || ((from >= 0 || to >= 0) && !managed)) {
    throw Error('Unexpected release tag or managed notes from another commit')
  }
  if (release.draft && !(managed && release.author?.login === bot)) {
    throw Error('Refusing to publish an existing user draft')
  }
  return (block) => managed ? text.slice(0, from) + block + text.slice(to + end.length) : block + '\n\n' + text
}

const uploaded = (item) => item?.state === 'uploaded' && item.size > 0
const result = (missing, retry_upload = false) => ({
  missing: [...new Set(missing.map((x) => x.platform))],
  complete: missing.length === 0,
  retry_upload,
})

async function reconcile(api, tag, sha, expected, files) {
  await checkTag(api, tag, sha)
  let release = await findRelease(api, tag)
  if (!release) {
    if (!files.size) return result(expected)
    // A failed first upload must not leave an empty public release.
    release = await api('POST', '/releases', {
      tag_name: tag, target_commitish: sha, draft: true, generate_release_notes: true,
      body: statusBlock(sha, expected),
    })
  }
  validateRelease(release, tag, sha)
  const path = '/releases/' + release.id
  async function inventory() {
    const assets = new Map()
    for await (const item of list(api, path + '/assets')) assets.set(item.name, item)
    return assets
  }
  const before = await inventory()
  const failures = new Map()
  for (const [name, file] of files) {
    const old = before.get(name)
    if (uploaded(old)) continue
    if (release.immutable) throw Error('This release is immutable')
    try {
      if (old) {
        // GitHub can leave an empty starter after a 502. Never clobber actual files.
        const current = await api('GET', '/releases/assets/' + old.id)
        if (current.name === name && uploaded(current)) continue
        if (current.name !== name || current.state !== 'starter' || current.size !== 0 || current.uploader?.login !== bot) {
          throw Error('Existing invalid asset requires manual review: ' + name)
        }
        await api('DELETE', '/releases/assets/' + old.id)
      }
      await api('POST', path + '/assets?name=' + encodeURIComponent(name), await openAsBlob(file))
    } catch (error) {
      // A connection can drop after the server has received the complete file.
      failures.set(name, error)
    }
  }
  const after = await inventory()
  const missing = expected.filter((item) => !uploaded(after.get(item.name)))
  const fresh = await api('GET', path)
  const edit = validateRelease(fresh, tag, sha)
  const body = edit(statusBlock(sha, missing))
  if (missing.length < expected.length && (fresh.draft || body !== fresh.body)) {
    await checkTag(api, tag, sha)
    await api('PATCH', path, fresh.draft ? { body, draft: false, make_latest: 'legacy' } : { body })
  }
  for (const { name } of missing) {
    const error = failures.get(name)
    if (error && !transient(error) && !error.duplicate) throw error
  }
  return result(missing, missing.some(({ name }) => files.has(name)))
}

export async function publish({ tag, sha, version, dir = 'artifacts', api, wait = sleep }) {
  if (!/^v\d+\.\d+\.\d+(-[\w.-]+)?$/.test(tag) || tag !== 'v' + version || !/^[0-9a-f]{40}$/.test(sha)) {
    throw Error('Invalid release tag, package version or commit')
  }
  const expected = expectedAssets(version)
  const files = new Map()
  for (const { name } of expected) {
    const file = join(dir, name)
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (stat?.isFile() && stat.size > 0) files.set(name, file)
  }

  // Reconcile from GitHub again after an uncertain write. Longer delays belong to the workflow.
  let outcome
  for (const delay of [0, 1000, 3000]) {
    if (delay) await wait(delay)
    try {
      outcome = await reconcile(api, tag, sha, expected, files)
      if (!outcome.retry_upload) return outcome
    } catch (error) {
      if (!transient(error) && !error.duplicate) throw error
      outcome = result(expected, true)
    }
  }
  return outcome
}

async function main(env) {
  if (env.GITHUB_REF !== 'refs/tags/' + env.GITHUB_REF_NAME) throw Error('Tag push required')
  const status = await publish({
    tag: env.GITHUB_REF_NAME, sha: env.GITHUB_SHA,
    version: JSON.parse(readFileSync('package.json', 'utf8')).version,
    api: github(env.GITHUB_REPOSITORY, env.GH_TOKEN),
  })
  const message = status.complete ? '已核对全部 10 个发布文件。'
    : (status.retry_upload ? '上传或远端核对尚未完成' : '发布文件仍有缺失') + '，待核对平台 ' + status.missing.join(', ')
  console.log((status.complete ? '' : '::warning::') + message)
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, message + '\n')
  if (env.GITHUB_OUTPUT) {
    for (const [key, value] of Object.entries(status)) {
      appendFileSync(env.GITHUB_OUTPUT, `${key}=${JSON.stringify(value)}\n`)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch((error) => {
    console.error('::error::' + error.message)
    process.exitCode = 1
  })
}
