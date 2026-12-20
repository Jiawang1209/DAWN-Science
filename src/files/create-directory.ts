import { mkdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { validProjectFolderName } from '../protocol/project-name.js'
import type { RemoteExecutor } from '../remote/ssh.js'
import { missingFile } from '../remote/transfer-io.js'

export class FolderCreationError extends Error {
  constructor(readonly reason: 'invalid-name' | 'outside' | 'exists' | 'changed') { super(reason) }
}

function checkName(name: string) {
  if (!validProjectFolderName(name)) throw new FolderCreationError('invalid-name')
}

export function createLocalDirectory(workspace: string, path: string, name: string) {
  checkName(name)
  const parent = realpathSync(path)
  const child = relative(realpathSync(workspace), parent)
  if (!isAbsolute(path) || resolve(path) !== parent || isAbsolute(child) || child === '..' || child.startsWith('..' + sep))
    throw new FolderCreationError('outside')
  try { mkdirSync(join(parent, name)) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new FolderCreationError('exists')
    throw error
  }
}

export async function createRemoteDirectory(remote: RemoteExecutor, path: string, name: string) {
  checkName(name)
  if (!posix.isAbsolute(path) || posix.normalize(path) !== path || await remote.realpath(path) !== path)
    throw new FolderCreationError('changed')
  const target = posix.join(path, name)
  const found = await remote.lstat(target).catch(error => { if (!missingFile(error)) throw error })
  if (found) throw new FolderCreationError('exists')
  await remote.mkdir(target)
}
