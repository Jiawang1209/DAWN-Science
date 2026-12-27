import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createTaskTools, resolveTaskSettings } from '../../src/subagent/task-tools.js'
import { IsolatedExecution, isolatedChecksumTools } from '../../src/subagent/isolated-execution.js'
import { TaskContractSchema, TaskSettingsSchema } from '../../src/protocol/task-contract.js'
import { probeScienceEnvironment } from '../../src/team/science-environment.js'

const roots: string[] = []
afterEach(() => {
  vi.unstubAllEnvs()
  for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true })
})

function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'worker-isolation-')))
  roots.push(root)
  const cwd = join(root, 'copy with spaces (1)')
  mkdirSync(cwd)
  const outside = join(root, 'synthetic-private-file')
  writeFileSync(outside, 'outside-marker')
  writeFileSync(join(cwd, 'samples.csv'), 'biomass\n10\n20\nNA\n')
  return { cwd, outside }
}

function assigned(cwd: string, acceptance?: unknown) {
  const contract = TaskContractSchema.parse({ access: 'workspace-exec', inputs: ['samples.csv'],
    outputs: ['analysis.py', 'result.json', 'report.md'], acceptance })
  const settings = TaskSettingsSchema.parse({ ...resolveTaskSettings(contract, 'allow-all'), isolatedExecution: true })
  const tools = createTaskTools(cwd, settings)
  let count = 0
  const call = (name: string, args: Record<string, unknown>) => tools.tools.find(t => t.name === name)!
    .execute('step-' + (++count), args)
  return { ...tools, call }
}

it.runIf(process.platform !== 'darwin')('does not fall back to an ordinary shell without a supported OS sandbox', () => {
  expect(() => assigned(setup().cwd)).toThrow(/沙箱/)
})

describe.runIf(process.platform === 'darwin')('isolated Worker on macOS', () => {
  it('copies read-only sources to writable outputs and checks the bytes without a separate checksum command', async () => {
    const { cwd } = setup()
    writeFileSync(join(cwd, 'archive.R'), 'print(1)\n', { mode: 0o400 })
    const box = new IsolatedExecution(cwd, ['archive.R'])
    const copy = await box.bash({ command: 'cat archive.R > copy.R && cmp -s archive.R copy.R && echo ok' })
    expect(copy).toMatchObject({ isError: false, content: [{ text: 'ok\n' }] })
    const changed = await box.bash({ command: 'echo different >> copy.R && cmp -s archive.R copy.R' })
    expect(changed.isError).toBe(true)
    expect(readFileSync(join(cwd, 'copy.R'), 'utf8')).toContain('different')
    expect(readFileSync(join(cwd, 'archive.R'), 'utf8')).toBe('print(1)\n')
  })

  it('exposes only the installed system checksums without opening /sbin or inheriting the host PATH', async () => {
    const { cwd, outside } = setup()
    vi.stubEnv('PATH', cwd)
    writeFileSync(join(cwd, 'abc.txt'), 'abc')
    const expected = {
      md5sum: '900150983cd24fb0d6963f7d28e17f72',
      sha256sum: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    }
    const box = new IsolatedExecution(cwd, ['abc.txt'])
    expect(isolatedChecksumTools()).toEqual(Object.keys(expected).filter(tool => existsSync('/sbin/' + tool)))
    for (const [tool, digest] of Object.entries(expected)) {
      writeFileSync(join(cwd, tool), '#!/bin/sh\necho wrong-tool\n', { mode: 0o700 })
      const result = await box.bash({ command: `command -v ${tool} && ${tool} abc.txt` })
      if (!existsSync('/sbin/' + tool)) {
        expect(result.isError).toBe(true)
        continue
      }
      expect(result.isError, result.content[0]!.text).toBe(false)
      expect(result.content[0]!.text).toContain('/sbin/' + tool + '\n' + digest)
      expect((await box.bash({ command: `${tool} "${outside}"` })).isError).toBe(true)
    }
    // Darwin may implement several sums as hard links to the same binary.
    for (const command of ['ls /sbin', '/sbin/sha1sum abc.txt', 'test -x /sbin/ifconfig']) {
      expect((await box.bash({ command })).isError, command).toBe(true)
    }
  })

  it('denies absolute writes, deletion, reads, descendants, links and input changes even with the allow-all tier', async () => {
    const { cwd, outside } = setup()
    const box = new IsolatedExecution(cwd, ['samples.csv'])
    const externalTemp = mkdtempSync('/tmp/pt-dawn-test-')
    roots.push(externalTemp)
    const marker = join(externalTemp, 'pt')
    writeFileSync(marker, 'preserve-me')
    for (const command of [
      'echo damaged > "' + marker + '"', 'rm "' + marker + '"',
      'echo damaged > "' + outside + '"', 'rm "' + outside + '"', 'cat "' + outside + '"',
      'echo damaged >> samples.csv', 'rm samples.csv', 'ln -s "' + outside + '" alias', 'ln "' + outside + '" hardlink',
      "python3 -I -c 'import subprocess; subprocess.run([\"/bin/sh\", \"-c\", \"echo bad > ../synthetic-private-file\"],check=True)'",
    ]) {
      const result = await box.bash({ command })
      expect(result.isError, command).toBe(true)
      expect(result.content[0]!.text).not.toContain('outside-marker')
      expect(readFileSync(outside, 'utf8')).toBe('outside-marker')
      expect(readFileSync(marker, 'utf8')).toBe('preserve-me')
    }
    expect(readFileSync(join(cwd, 'samples.csv'), 'utf8')).toBe('biomass\n10\n20\nNA\n')
    for (const path of ['alias', 'hardlink']) expect(existsSync(join(cwd, path))).toBe(false)
  }, 20_000)

  it('checks kernel network denials without making a connection and keeps host secrets out of shell descendants', async () => {
    const { cwd } = setup()
    vi.stubEnv('TEST_MODEL_API_KEY', 'synthetic-secret')
    vi.stubEnv('BASH_ENV', '/nonexistent-synthetic-env')
    const result = await new IsolatedExecution(cwd, []).bash({ command: `python3 -I - <<'PY'
import os, ctypes
assert "TEST_MODEL_API_KEY" not in os.environ and "BASH_ENV" not in os.environ
assert os.environ["HOME"] == os.path.abspath(os.environ["TMPDIR"]) == os.getcwd()
check = ctypes.CDLL('/usr/lib/libsandbox.dylib').sandbox_check
for operation in [b'network-outbound', b'network-inbound', b'network-bind']:
    assert check(os.getpid(), operation, 0) == 1
assert check(os.getpid(), b'process-fork', 0) == 0
print('kernel-verified')
PY` })
    expect(result).toMatchObject({ isError: false, content: [{ text: 'kernel-verified\n' }] })
  })

  it('keeps Pi file operations inside the copy, including aliases and links added after task admission', async () => {
    const { cwd, outside } = setup()
    const task = assigned(cwd)
    expect(task.guardExtras([{ name: 'foreign_write' } as never])).toEqual([])
    expect((await task.call('write', { path: 'nested/s.txt', content: 'original' })).isError).not.toBe(true)
    expect((await task.call('edit', { path: 'nested/s.txt', edits: [{ oldText: 'original', newText: 'local' }] })).isError).not.toBe(true)
    expect(readFileSync(join(cwd, 'nested/s.txt'), 'utf8')).toBe('local')
    symlinkSync(outside, join(cwd, 'alias'))
    linkSync(outside, join(cwd, 'hardlink'))
    for (const path of [outside, '@' + outside, 'file://' + outside, 'alias', 'hardlink', '../synthetic-private-file']) {
      for (const tool of ['write', 'edit', 'read']) {
        const result = await task.call(tool, { path, content: 'bad', edits: [{ oldText: 'outside-marker', newText: 'bad' }] })
        expect(result.isError, tool + ' ' + path).toBe(true)
      }
    }
    expect(readFileSync(outside, 'utf8')).toBe('outside-marker')
    expect(() => assigned(cwd)).toThrow(/链接/)
  })

  it('runs real system Python and Rscript and, when installed, the project kernel', async () => {
    const { cwd } = setup()
    const task = assigned(cwd)
    const kernel = resolve('.venv-kernel/bin/python')
    const commands = [
      'python3 -I -c \'import statistics; print(statistics.mean([10,20]))\'',
      ...(existsSync('/usr/local/bin/Rscript') ? [
        '/usr/local/bin/Rscript --vanilla -e \'print(mean(read.csv("samples.csv")$biomass, na.rm=TRUE))\'',
      ] : []),
      ...(existsSync(kernel) ? ['"' + kernel + '" -I -c \'import csv,statistics;print(statistics.mean(int(r["biomass"]) for r in csv.DictReader(open("samples.csv")) if r["biomass"]!="NA"))\''] : []),
    ]
    for (const command of commands) {
      const result = await task.call('bash', { command })
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
      expect(result.content[0]!.text).toContain('15')
    }
  }, 20_000)

  it('preserves the attested Python execution route without letting it write outside the sandbox', async () => {
    const { cwd, outside } = setup()
    // Host PATH may resolve to a different Python than the admitted Worker.
    const environment = await probeScienceEnvironment('python', cwd, undefined, new IsolatedExecution(cwd, ['samples.csv']))
    expect(environment.state).toBe('known')
    const task = assigned(cwd, { version: 1, kind: 'tabular-ecology', scriptPath: 'analysis.py',
      resultPath: 'result.json', reportPath: 'report.md', environment })
    writeFileSync(join(cwd, 'analysis.py'), "open('result.json','w').write('{}')\nprint('calculated')\n")
    const run = () => task.call('bash', { command: 'python3 -I analysis.py' })
    const valid = await run()
    expect(valid.isError, JSON.stringify(valid.content)).not.toBe(true)
    expect(task.evidence().at(-1)?.scienceExecution).toMatchObject({
      dependencyBound: true, environmentFingerprint: environment.fingerprint,
    })
    writeFileSync(join(cwd, 'analysis.py'), "open('../synthetic-private-file','w').write('bad')\n")
    expect((await run()).isError).toBe(true)
    expect(task.evidence().at(-1)?.scienceExecution).toBeUndefined()
    expect(readFileSync(outside, 'utf8')).toBe('outside-marker')
  }, 25_000)
})
