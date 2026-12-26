/**
 * For a private, per-attempt copy only. The parent chooses and publishes the
 * outputs. A shell command, including every child it spawns, is untrusted.
 */
import { execFile, spawn } from 'node:child_process'
import { constants, existsSync, lstatSync, readdirSync, readlinkSync, realpathSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { killOwnedProcessTree } from '../runtime/process-tree.js'

const sandboxExec = '/usr/bin/sandbox-exec'
const runFile = promisify(execFile)
const developer = '/Library/Developer/CommandLineTools'
// Darwin <sys/fcntl.h>. Node exposes O_NOFOLLOW for only the last component.
const O_NOFOLLOW_ANY = 0x20000000

// macOS ships these under /sbin on some versions. Never resolve them via a
// user-controlled PATH. The prompt and sandbox must agree on availability.
export function isolatedChecksumTools(): string[] {
  if (process.platform !== 'darwin') return []
  return ['md5sum', 'sha256sum'].filter(tool => {
    try {
      const stat = lstatSync('/sbin/' + tool)
      return stat.isFile() && stat.uid === 0 && (stat.mode & 0o022) === 0 && (stat.mode & 0o001) !== 0
    } catch {
      return false
    }
  })
}

// No default allow, mach service access, process inspection, or inherited
// descriptors besides standard streams. Do not interpolate paths into SBPL.
const profile = `(version 1)
(deny default)
(deny network*)
(allow process-fork)
(allow process-exec file-read* file-map-executable
  (subpath "/bin") (subpath "/usr/bin") (subpath "/usr/lib")
  (subpath "/System/Library") (subpath "/Library/Frameworks/R.framework")
  (literal "/usr/local/bin/Rscript")
  (subpath "/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework")
  (literal "/Library/Developer/CommandLineTools/usr/bin/python3"))
(allow file-read* file-map-executable (subpath "/Library/Developer/CommandLineTools/usr/lib"))
(allow file-read*
  (literal "/") (subpath "/usr/share") (literal "/dev/random") (literal "/dev/urandom")
  (literal "/private/etc/localtime") (subpath "/private/var/db/timezone")
  (literal "/private/var/select/sh") (literal "/private/var/select/developer_dir")
  (literal "/Library/Developer/CommandLineTools") (literal "/Library/Developer/CommandLineTools/usr")
  (literal "/Library/Developer/CommandLineTools/usr/bin")
  (subpath "/Library/Developer/CommandLineTools/usr/share")
  (subpath "/Library/Developer/CommandLineTools/SDKs"))
(allow file-read-metadata
  (path-ancestors (param "ROOT")) (path-ancestors "/private/var/select/developer_dir")
  (path-ancestors "/usr/local/bin/Rscript") (path-ancestors "/Library/Frameworks/R.framework")
  (path-ancestors "/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework"))
; R's stack bounds and NumPy's uname(). Do not grant kern.procargs or process lists.
(allow sysctl-read (sysctl-name-prefix "hw.") (sysctl-name-prefix "kern.usrstack")
  (sysctl-name "kern.ostype") (sysctl-name "kern.osrelease") (sysctl-name "kern.version")
  (sysctl-name "kern.hostname") (sysctl-name "kern.osversion") (sysctl-name "kern.osproductversion"))
(allow file-read* file-write* (literal "/dev/null") (subpath (param "ROOT")))
(deny file-write-unlink (literal (param "ROOT")))
(deny file-write* (subpath (string-append (param "ROOT") "/data/raw")))
(deny file-link)
(deny file-write-create (require-not (require-any (vnode-type REGULAR-FILE) (vnode-type DIRECTORY))))
`

function checkEntry(path: string, dev: number) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && (stat.dev !== dev || !(stat.isDirectory() || (stat.isFile() && stat.nlink === 1)))) {
    throw Error('隔离目录不允许符号链接、硬链接、挂载点或特殊文件')
  }
  return stat
}

export class IsolatedExecution {
  readonly root: string
  private readonly device: number
  private readonly parameters: string[] = []
  private readonly env: NodeJS.ProcessEnv

  constructor(cwd: string, inputs: readonly string[]) {
    if (process.platform !== 'darwin' || !existsSync(sandboxExec)) {
      throw Error('此系统没有可用的 macOS 进程沙箱，拒绝降级为普通执行')
    }
    this.root = realpathSync(cwd)
    if (this.root === '/' || !lstatSync(cwd).isDirectory()) throw Error('隔离工作目录无效')
    this.device = lstatSync(this.root).dev
    const queue = [this.root]
    for (const dir of queue) for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (checkEntry(path, this.device)?.isDirectory()) queue.push(path)
    }
    const bind = (key: string, value: string) => this.parameters.push('-D', key + '=' + value)
    bind('ROOT', this.root)
    let policy = profile
    // PATH allows lookup by name, while SBPL permits only these exact files,
    // including on systems where other /sbin tools share the same inode.
    const sums = isolatedChecksumTools()
    for (const [i, tool] of sums.entries()) {
      bind('SUM' + i, '/sbin/' + tool)
      policy += `(allow process-exec file-read* file-map-executable (literal (param "SUM${i}")))\n`
    }
    for (const [i, input] of inputs.entries()) {
      const path = this.checkPath(input)
      bind('INPUT' + i, path)
      policy += `(deny file-write* (subpath (param "INPUT${i}")))\n`
    }

    // Support the development kernel without granting access to the checkout,
    // the user's package cache, or arbitrary paths from the inherited PATH.
    const venv = fileURLToPath(new URL('../../.venv-kernel', import.meta.url))
    const python = join(venv, 'bin/python')
    if (existsSync(python) && lstatSync(venv).isDirectory()) {
      const binary = realpathSync(python)
      if (!/^python3(?:\.\d+)?$/.test(basename(binary)) || basename(dirname(binary)) !== 'bin') {
        throw Error('隔离 Python 解释器位置无法核验')
      }
      bind('VENV', realpathSync(venv))
      bind('BINARY', binary)
      bind('PYLIB', resolve(dirname(binary), '../lib'))
      policy += `(allow file-read-metadata (path-ancestors (param "VENV")) (path-ancestors (param "BINARY")))
(allow process-exec file-read* file-map-executable (literal (param "BINARY")))
(allow file-read* file-map-executable (subpath (param "PYLIB"))
  (subpath (string-append (param "VENV") "/lib")) (subpath (string-append (param "VENV") "/bin"))
  (literal (param "VENV")) (literal (string-append (param "VENV") "/pyvenv.cfg")))\n`
      if (lstatSync(python).isSymbolicLink()) {
        // uv uses a second link for the unversioned CPython installation.
        bind('PYALIAS', resolve(dirname(python), readlinkSync(python), '../..'))
        policy += '(allow file-read* (literal (param "PYALIAS")))\n'
      }
    }
    this.parameters.push('-p', policy)
    this.env = {
      PATH: developer + '/usr/bin:/usr/bin:/bin:/usr/local/bin' + (sums.length ? ':/sbin' : ''),
      DEVELOPER_DIR: developer, LANG: 'en_US.UTF-8', HOME: this.root,
      // R rejects temporary paths containing spaces, even a valid private cwd.
      TMPDIR: this.root.includes(' ') ? '.' : this.root,
      PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1',
      R_PROFILE_USER: '/dev/null', R_ENVIRON_USER: '/dev/null', R_LIBS_USER: '/dev/null',
    }
  }

  command(program: string, args: string[]) {
    return { file: sandboxExec, args: [...this.parameters, program, ...args], env: this.env }
  }

  /** Validate before Pi expands @, file://, or a home-directory alias. */
  checkPath(path: string) {
    if (/^(?:@|~|file:)/i.test(path) || /[\u00a0\u2000-\u200a\u202f\u205f\u3000]/.test(path)) {
      throw Error('隔离任务仅允许明确的工作目录路径')
    }
    const target = resolve(this.root, path)
    const rel = relative(this.root, target)
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('隔离任务路径超出工作目录')
    let current = this.root
    for (const component of rel.split(sep)) {
      current = join(current, component)
      if (!checkEntry(current, this.device)) break
    }
    return target
  }

  // Pi's write/edit operations run in the trusted child. Pin the inode before
  // truncation and use O_NOFOLLOW_ANY to reject substitutions in every component.
  private async file(path: string, write: boolean) {
    const flags = write ? constants.O_WRONLY | constants.O_CREAT : constants.O_RDONLY
    const file = await open(this.checkPath(path), flags | O_NOFOLLOW_ANY | constants.O_NONBLOCK, 0o600)
    try {
      const stat = await file.stat()
      if (stat.dev !== this.device || !stat.isFile() || stat.nlink !== 1) throw Error('隔离文件类型无效')
      return file
    } catch (error) {
      await file.close()
      throw error
    }
  }

  readonly files = {
    access: async (path: string) => { this.checkPath(path) },
    readFile: async (path: string) => {
      const file = await this.file(path, false)
      try { return await file.readFile() } finally { await file.close() }
    },
    writeFile: async (path: string, value: string) => {
      const file = await this.file(path, true)
      try { await file.truncate(0); await file.writeFile(value) } finally { await file.close() }
    },
    mkdir: async (path: string) => {
      const { file, args, env } = this.command('/bin/mkdir', ['-p', this.checkPath(path)])
      await runFile(file, args, { cwd: this.root, env, timeout: 5000 })
    },
  }

  // Keep output in memory: Pi's default shell spills large logs into the host's
  // temp directory. Launch with no login files, no inherited keys, no stdin.
  async bash(params: Record<string, unknown>, signal?: AbortSignal) {
    if (typeof params.command !== 'string' || signal?.aborted) throw Error('隔离命令无效或已取消')
    const { file, args, env } = this.command('/bin/bash', ['--noprofile', '--norc', '-c', params.command])
    const seconds = typeof params.timeout === 'number' && Number.isFinite(params.timeout)
      ? Math.max(1, Math.min(params.timeout, 600)) : 120
    return new Promise<{ content: { type: 'text'; text: string }[]; isError: boolean }>((resolve, reject) => {
      const child = spawn(file, args, { cwd: this.root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
      const chunks: Buffer[] = []
      let bytes = 0, failure: string | undefined
      const stop = (reason: string) => {
        if (failure) return
        failure = reason
        killOwnedProcessTree(child)
      }
      const abort = () => stop('隔离执行已取消')
      const timer = setTimeout(() => stop('隔离执行超时'), seconds * 1000)
      const data = (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > 2 * 1024 * 1024) stop('隔离执行输出超过 2 MiB 上限')
        else chunks.push(chunk)
      }
      child.stdout.on('data', data)
      child.stderr.on('data', data)
      child.once('error', reject)
      child.once('exit', () => killOwnedProcessTree(child))
      child.once('close', code => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        const error = failure || (code !== 0 ? '隔离命令退出 ' + code : '')
        const text = [Buffer.concat(chunks).toString('utf8'), error].filter(Boolean).join('\n')
        resolve({ content: [{ type: 'text', text: text || '(no output)' }], isError: !!error })
      })
      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) abort()
    })
  }
}
