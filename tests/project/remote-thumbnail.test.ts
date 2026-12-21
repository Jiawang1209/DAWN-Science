import { execFileSync } from 'node:child_process'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Client } from 'ssh2'
import { expect, it, vi } from 'vitest'
import { remoteThumbnail } from '../../src/project/remote-thumbnail.js'
import { RemoteExecutor } from '../../src/remote/ssh.js'
import { startLoopbackSsh } from '../helpers/loopback-ssh.js'

const python = process.env.DAWN_FAKE_SSH_PYTHON

it('reads only bounded project images over SFTP and rejects stale connections', async () => {
  const fixture = await startLoopbackSsh()
  const executor = new RemoteExecutor({ config: fixture, createClient: () => new Client() })
  try {
    await executor.connect()
    const target = { executor, root: fixture.workspace, connectionId: 'test', valid: () => true }
    const path = '图形/图 1.svg'
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="80"></svg>'
    await mkdir(join(target.root, '图形'))
    await writeFile(join(target.root, path), svg)
    await symlink(join(target.root, path), join(target.root, 'link.svg'))
    await writeFile(join(target.root, 'large.png'), Buffer.alloc(512 * 1024 + 1))
    const read = vi.spyOn(executor, 'readFileBounded')
    for (const unsafe of ['../test.png', '/test.png', 'link.svg', 'large.png', 'secret.txt']) {
      await expect(remoteThumbnail(target, unsafe)).rejects.toThrow()
    }
    expect(read).not.toHaveBeenCalled()
    await expect(remoteThumbnail(target, path)).resolves.toMatchObject({
      kind: 'image',
      mediaType: 'image/svg+xml',
      base64: Buffer.from(svg).toString('base64'),
    })
    await expect(remoteThumbnail({ ...target, valid: () => false }, path)).rejects.toThrow(/连接/)
    expect(fixture.connections).toBe(1)
  } finally {
    executor.close()
    await fixture.close()
  }
})

it.skipIf(!python)(
  'downsamples on the SSH host with a configured Python and never transfers the large original',
  async () => {
    const fixture = await startLoopbackSsh()
    const executor = new RemoteExecutor({ config: fixture, createClient: () => new Client() })
    try {
      await executor.connect()
      const target = { executor, root: fixture.workspace, connectionId: 'test', valid: () => true, python }
      const path = "差异 ' 1.png"
      execFileSync(python!, [
        '-I',
        '-B',
        '-c',
        "from PIL import Image; import sys; Image.new('RGB',(1200,600),'green').save(sys.argv[1],compress_level=0)",
        join(target.root, path),
      ])
      const read = vi.spyOn(executor, 'readFileBounded')
      const result = await remoteThumbnail(target, path)
      if (result.kind !== 'image') throw Error('expected thumbnail')
      const bytes = Buffer.from(result.base64, 'base64')
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([520, 260])
      expect(bytes.length).toBeLessThan(16384)
      expect(read).not.toHaveBeenCalled()
    } finally {
      executor.close()
      await fixture.close()
    }
  },
  20000,
)
