import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { open, lstat } from 'node:fs/promises'
import { z } from 'zod'
import { zoteroDOI, type ZoteroPreview, type ZoteroResult, type ZoteroRow } from '../protocol/study-zotero.js'

const text = (size: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(size)
    .refine((s) => !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s))
const fields = z
  .object({
    title: text(4096),
    authors: text(8192),
    journal: text(1024),
    year: z.string().regex(/^\d{4}$/),
    abstract: text(32000),
  })
  .partial()
  .strict()
const key = z.string().regex(/^[A-Z0-9]{8}$/)
const request = z.discriminatedUnion('op', [
  z.object({ op: z.literal('read'), user: z.string().regex(/^[1-9]\d{0,14}$/) }).strict(),
  z
    .object({
      op: z.literal('write'),
      id: z.uuid(),
      key: z.union([key, z.literal('')]),
      doi: text(420),
      changes: fields,
    })
    .strict(),
  z.object({ op: z.literal('desktop') }).strict(),
  z.object({ op: z.literal('disconnect') }).strict(),
])
const responseItem = z.object({
  key,
  version: z.number().int().nonnegative(),
  data: z.object({
    itemType: z.literal('journalArticle'),
    title: z.string().max(4096).default(''),
    DOI: z.string().max(420).default(''),
    publicationTitle: z.string().max(1024).default(''),
    abstractNote: z.string().max(64000).default(''),
    date: z.string().max(255).default(''),
    creators: z
      .array(
        z.object({
          creatorType: z.string(),
          name: z.string().optional(),
          firstName: z.string().optional(),
          lastName: z.string().optional(),
        }),
      )
      .max(4096)
      .default([]),
  }),
})
const invalid = 'Zotero 返回的题录超限或格式异常，已停止'
const outdated = '题录已变化或已断开，请重新读取并核对'
const noCredential = '请选择仅含一行 Zotero API 密钥的普通 .txt 文件'
const normalizedTitle = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\p{P}\s]/gu, '')
export async function readZoteroCredential(file: string) {
  if (!file.toLowerCase().endsWith('.txt') || !(await lstat(file)).isFile()) throw Error(noCredential)
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > 256) throw Error(noCredential)
    const bytes = Buffer.alloc(257)
    const { bytesRead } = await handle.read(bytes)
    const value = bytes.toString('utf8', 0, bytesRead).trim()
    if (bytesRead !== info.size || !/^[a-zA-Z0-9]{20,96}$/.test(value)) throw Error(noCredential)
    return value
  } finally {
    await handle.close()
  }
}
function numberHeader(r: Response, name: string) {
  const raw = r.headers.get(name)
  if (raw === null || !/^\d{1,13}$/.test(raw)) throw Error(invalid)
  return Number(raw)
}
async function boundedJSON(r: Response, maxBytes: number) {
  if (!r.body || Number(r.headers.get('content-length')) > maxBytes) throw Error(invalid)
  const reader = r.body.getReader()
  const data: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > maxBytes) {
        await reader.cancel()
        throw Error(invalid)
      }
      data.push(value)
    }
    return { result: JSON.parse(Buffer.concat(data).toString('utf8')) as unknown, size }
  } catch {
    throw Error(invalid)
  }
}
type Options = {
  access: (write: boolean) => boolean
  pick: () => Promise<string | undefined>
  confirmDesktop?: () => Promise<boolean>
  confirm: (detail: { message: string; detail: string }) => Promise<boolean>
  send?: typeof fetch
}
type Session = {
  preview: ZoteroPreview
  version: number
  secret: string
  keepCreators: Set<string>
  keepDate: Set<string>
}
const ttl = 10 * 60_000
/** No general HTTP channel, environment variables, Zotero SQLite writes,
 * credential persistence, renderer access to the secret or background sync. */
export class ZoteroSession {
  private active: Session | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private pending: AbortController | undefined
  private resumeAt = 0
  constructor(private options: Options) {}
  disconnect() {
    clearTimeout(this.timer)
    this.active = undefined
    this.pending?.abort()
  }
  private verify(write: boolean, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!this.options.access(write)) throw Error('请在插件设置中开启文献读取权限，写入还需保存权限')
    if (Date.now() < this.resumeAt) throw Error('Zotero 请求过于频繁，请稍后重试')
  }
  private async api(
    user: string,
    secret: string,
    signal: AbortSignal,
    route: string,
    write?: { data: unknown; method: 'POST' | 'PATCH'; version: number },
  ) {
    this.verify(!!write, signal)
    const init: RequestInit = {
      method: write?.method ?? 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      headers: {
        'Zotero-API-Key': secret,
        'Zotero-API-Version': '3',
        Accept: 'application/json',
        ...(write ? { 'If-Unmodified-Since-Version': String(write.version), 'Content-Type': 'application/json' } : {}),
      },
      ...(write ? { body: JSON.stringify(write.data) } : {}),
    }
    const response = await (this.options.send ?? fetch)(
      'https://api.zotero.org/users/' + user + '/items' + route,
      init,
    ).catch(() => {
      throw Error('Zotero 请求中止或超时。若已确认写入，请先重新读取以核实结果。')
    })
    const pause = Number(response.headers.get('Backoff') || response.headers.get('Retry-After'))
    if (pause > 0) this.resumeAt = Date.now() + Math.min(pause, 3600) * 1000
    if (response.status === 412 || response.status === 409) throw Error(outdated)
    if (response.status === 429) throw Error('Zotero 暂时限流，请稍后再试')
    if (!response.ok) throw Error('Zotero HTTP ' + response.status + '，请检查个人用户编号、密钥权限和请求内容')
    return response
  }
  // Only read from the fixed loopback API. Cloud and local item keys and
  // versions must never share write capabilities.
  private async desktop(route: string, signal: AbortSignal, serverID: string) {
    this.verify(false, signal)
    const result = await (this.options.send ?? fetch)('http://127.0.0.1:23119/api/users/0/items' + route, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      headers: {
        'Zotero-API-Version': '3',
        Accept: 'application/json',
        ...(serverID ? { 'Zotero-Server-ID': serverID } : {}),
      },
    }).catch(() => {
      throw Error('请启动 Zotero，并在高级设置中允许本机应用通信')
    })
    if (result.status === 412) throw Error(outdated)
    if (!result.ok || result.headers.get('Zotero-API-Version') !== '3')
      throw Error('无法使用本机 Zotero API，请检查高级设置中的通信权限')
    return result
  }
  private async read(user: string, signal: AbortSignal, desktop = false): Promise<ZoteroResult> {
    clearTimeout(this.timer)
    this.active = undefined
    this.verify(false, signal)
    let secret = ''
    if (desktop) {
      if (!(await this.options.confirmDesktop?.())) return { ok: false }
    } else {
      secret =
        (await this.options.pick().catch(() => {
          throw Error(noCredential)
        })) ?? ''
      if (!secret) return { ok: false }
    }
    let serverID = ''
    let bytes = 0,
      version = -1,
      total = -1
    const rows: ZoteroRow[] = []
    const keepCreators = new Set<string>(),
      keepDate = new Set<string>(),
      seen = new Set<string>()
    while (rows.length < 5000) {
      const route = '/top?itemType=journalArticle&limit=100&format=json&start=' + rows.length
      const response = desktop
        ? await this.desktop(route, signal, serverID)
        : await this.api(user, secret, signal, route)
      if (desktop) {
        const id = response.headers.get('Zotero-Server-ID') ?? ''
        if (rows.length && serverID !== id) throw Error(outdated)
        serverID = id
      }
      const v = numberHeader(response, 'Last-Modified-Version')
      const n = numberHeader(response, 'Total-Results')
      if (version !== -1 && (version !== v || total !== n)) throw Error(outdated)
      version = v
      total = n
      const page = await boundedJSON(response, Math.min(8 * 1024 ** 2, 32 * 1024 ** 2 - bytes))
      bytes += page.size
      const parsed = z.array(responseItem).max(100).safeParse(page.result)
      if (!parsed.success || (!parsed.data.length && rows.length < total)) throw Error(invalid)
      for (const { data, key, version } of parsed.data) {
        if (seen.has(key)) throw Error(outdated)
        seen.add(key)
        if (data.creators.length) keepCreators.add(key)
        if (data.date) keepDate.add(key)
        const names = data.creators
          .filter((c) => c.creatorType === 'author')
          .map((c) => c.name || [c.lastName, c.firstName].filter(Boolean).join(', '))
          .filter(Boolean)
        rows.push({
          key,
          version,
          doi: zoteroDOI(data.DOI),
          title: data.title.trim(),
          authors: names.join('; '),
          year: data.date.match(/\b\d{4}\b/)?.[0] ?? '',
          journal: data.publicationTitle.trim(),
          abstract: data.abstractNote.trim(),
        })
      }
      if (rows.length > total) throw Error(invalid)
      if (rows.length === total || bytes > 24 * 1024 ** 2) break
    }
    signal.throwIfAborted()
    const preview = { id: randomUUID(), user, rows, total, partial: rows.length < total }
    if (desktop) return { ok: true, preview: { ...preview, desktop: true } }
    this.active = { preview, secret, version, keepCreators, keepDate }
    this.timer = setTimeout(() => this.disconnect(), ttl)
    this.timer.unref()
    return { ok: true, preview }
  }
  async run(input: unknown): Promise<ZoteroResult> {
    const parsed = request.safeParse(input)
    if (!parsed.success) throw Error('请检查 Zotero 用户编号、题录和同步字段')
    const job = parsed.data
    if (job.op === 'disconnect') {
      this.disconnect()
      return { ok: true }
    }
    if (this.pending) throw Error('请先完成本次同步')
    this.pending = new AbortController()
    const signal = this.pending.signal
    try {
      if (job.op === 'desktop') return await this.read('0', signal, true)
      if (job.op === 'read') return await this.read(job.user, signal)
      this.verify(true, signal)
      const state = this.active
      if (!state || state.preview.id !== job.id) throw Error(outdated)
      const { user, rows, partial } = state.preview,
        doi = zoteroDOI(job.doi)
      const matches = rows.filter((row) => row.doi === doi)
      const old = matches[0]
      const changes = job.changes
      if (!doi || matches.length > 1 || (old?.key ?? '') !== job.key || !Object.keys(changes).length)
        throw Error('需要唯一 DOI 并选择要同步的字段')
      if (
        !old &&
        (!changes.title || partial || rows.some((r) => normalizedTitle(r.title) === normalizedTitle(changes.title!)))
      )
        throw Error('库未完整读取或存在同名题录，请先核对')
      if (
        old &&
        ((changes.authors && state.keepCreators.has(old.key)) || (changes.year && state.keepDate.has(old.key)))
      )
        throw Error('请在 Zotero 中维护已有的结构化作者和日期')
      const data = {
        ...(old ? {} : { itemType: 'journalArticle', DOI: doi }),
        ...(changes.title ? { title: changes.title } : {}),
        ...(changes.journal ? { publicationTitle: changes.journal } : {}),
        ...(changes.abstract ? { abstractNote: changes.abstract } : {}),
        ...(changes.year ? { date: changes.year } : {}),
        ...(changes.authors
          ? {
              creators: changes.authors
                .split(/\s*[;；]\s*/)
                .filter(Boolean)
                .map((name) => ({ creatorType: 'author', name })),
            }
          : {}),
      }
      const ok = await this.options.confirm({
        message: old ? '更新 Zotero 中这篇期刊论文的所选字段？' : '在 Zotero 中新增这篇期刊论文？',
        detail: [
          'api.zotero.org · 用户 ' + user,
          'DOI ' + doi,
          old?.title || changes.title,
          '',
          JSON.stringify(data, null, 2),
        ].join('\n'),
      })
      if (!ok) return { ok: false }
      signal.throwIfAborted()
      if (state !== this.active) throw Error(outdated)
      // A write consumes its capability even if the response is lost.
      this.active = undefined
      clearTimeout(this.timer)
      const response = await this.api(user, state.secret, signal, old ? '/' + old.key : '', {
        method: old ? 'PATCH' : 'POST',
        version: old?.version ?? state.version,
        data: old ? data : [data],
      })
      if (old) {
        if (response.status !== 204) throw Error('请重新读取 Zotero 确认写入结果')
      } else {
        const { result } = await boundedJSON(response, 1024 ** 2)
        const out = z.object({ successful: z.object({ '0': z.object({ key }) }) }).safeParse(result)
        if (!out.success) throw Error('未确认 Zotero 新增成功，请先重新读取')
      }
      return { ok: true }
    } finally {
      this.pending = undefined
    }
  }
}
