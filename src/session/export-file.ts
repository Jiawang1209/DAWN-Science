import { writeFile } from 'node:fs/promises'
import { extname, basename, join } from 'node:path'

/** Reserve the destination atomically; concurrent exports and existing files all survive. */
export async function writeUniqueExport(directory: string, name: string, text: string): Promise<string> {
  const extension = extname(name)
  const stem = basename(name, extension)
  for (let index = 0; ; index++) {
    const path = join(directory, index === 0 ? name : `${stem} (${index})${extension}`)
    try { await writeFile(path, text, { encoding: 'utf8', flag: 'wx' }); return path }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
  }
}
