import { execFile } from 'node:child_process'
import { opendir, realpath, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { UserFacingError } from '../errors.js'
import { readLocalCodeDocument } from './code-document.js'

type Match = { path: string; line: number; snippet: string }
const ignored = new Set(['node_modules', 'dist', 'build', 'venv', '__pycache__', 'renv', 'vendor', 'target'])

export async function searchScripts(workspace: string, query: string, content: boolean) {
  const root = await realpath(workspace)
  const stack = [root],
    matches: Match[] = []
  const needle = query.toLowerCase()
  const deadline = Date.now() + 2500
  let visited = 0,
    bytes = 0,
    truncated = false
  scan: while (stack.length) {
    const dir = stack.pop()!
    try {
      if ((await realpath(dir)) !== dir) {
        truncated = true
        continue
      }
      for await (const entry of await opendir(dir)) {
        if (++visited > 5000 || Date.now() > deadline) {
          truncated = true
          break scan
        }
        if (entry.name.startsWith('.')) continue
        const file = join(dir, entry.name)
        if (entry.isDirectory() && !ignored.has(entry.name)) stack.push(file)
        if (!entry.isFile() || !/\.(py|r|rmd|qmd|js|ts|jl|sql|sh)$/i.test(entry.name)) continue
        const path = file.split(sep).join('/')
        if (!content) {
          if (
            file
              .slice(root.length + 1)
              .toLowerCase()
              .includes(needle)
          )
            matches.push({ path, line: 1, snippet: '' })
        } else {
          try {
            if ((await realpath(file)) !== file) {
              truncated = true
              continue
            }
            const size = (await stat(file)).size
            if (size > 1048576) {
              truncated = true
              continue
            }
            if ((bytes += size) > 16777216) {
              truncated = true
              break scan
            }
            const { text } = await readLocalCodeDocument(root, file)
            let line = 0
            for (const row of text.split(/\r?\n/)) {
              line++
              const offset = row.toLowerCase().indexOf(needle)
              if (offset < 0) continue
              matches.push({ path, line, snippet: row.slice(Math.max(0, offset - 30), offset + 110) })
              if (matches.length === 100) break
            }
          } catch {
            truncated = true
          }
        }
        if (matches.length >= 100) {
          truncated = true
          break scan
        }
      }
    } catch {
      truncated = true
    }
  }
  return { matches, truncated }
}

// Never interpolate script text into arguments, run project hooks or use the project as cwd.
export function formatScript(language: 'python' | 'R', text: string, exe?: string): Promise<string> {
  const r = language === 'R'
  const ruff = exe && join(dirname(exe), process.platform === 'win32' ? 'Scripts/ruff.exe' : 'ruff')
  const bin = r ? exe || (process.platform === 'darwin' ? '/usr/local/bin/Rscript' : 'Rscript') : ruff && existsSync(ruff) ? ruff : 'ruff'
  const args = r
    ? ['--vanilla', ...(exe ? ['--slave'] : []), '-e', 'cat(styler::style_text(readLines(file("stdin"),warn=FALSE)),sep="\\n")']
    : ['format', '--isolated', '--no-cache', '-']
  return new Promise((resolve, reject) => {
    const child = execFile(
      bin,
      args,
      { cwd: tmpdir(), timeout: 12000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
      (error, out, err) => {
        if (error || (!out.trim() && text.trim())) {
          reject(
            new UserFacingError(
              (r ? 'Rscript / styler' : 'Ruff') + ' · ' + (err || error?.message || 'Empty result').slice(0, 500),
            ),
          )
        } else resolve(out.replace(/\r?\n/g, text.includes('\r\n') ? '\r\n' : '\n'))
      },
    )
    child.stdin?.on('error', () => {}).end(text)
  })
}
