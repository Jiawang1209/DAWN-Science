import { posix } from 'node:path'
import { ArtifactPath } from '../artifacts/model.js'
import { 单引号 as quote } from '../remote/ssh.js'
import { 分类预览 } from '../files/access.js'
import { checkTarget, readSnapshot, type RemoteReportTarget } from './remote-report-files.js'

// Read-only. The path travels on stdin, never through the shell. Only use the
// configured interpreter, with isolated imports, no installs and no output files.
const thumbnail = String.raw`
import base64, json, os, stat, sys
from PIL import Image
root, path = json.load(sys.stdin)
if os.path.realpath(root) != root: sys.exit(1)
flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
fd = os.open(root, flags)
for part in path.split('/')[:-1]:
    child = os.open(part, flags, dir_fd=fd)
    os.close(fd)
    fd = child
with os.fdopen(os.open(os.path.basename(path), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd), 'rb') as src:
    s = os.fstat(src.fileno())
    if not stat.S_ISREG(s.st_mode) or s.st_size > 64*1024*1024: sys.exit(1)
    with Image.open(src, formats=['PNG','JPEG','WEBP','TIFF','BMP','GIF']) as image:
        if image.width * image.height > 40000000: sys.exit(1)
        image.thumbnail((520,360))
        import io
        out = io.BytesIO()
        image.convert('RGBA').save(out, format='PNG')
        print(base64.b64encode(out.getvalue()).decode('ascii'))
`

export async function remoteThumbnail(target: RemoteReportTarget & { python?: string | undefined }, path: string) {
  checkTarget(target)
  ArtifactPath.parse(path)
  if (!/\.(png|jpe?g|gif|svg|webp|bmp|tiff?)$/i.test(path)) throw Error('无法预览该文件')
  const fallbackLimit = 512 * 1024
  const python = target.python
  if (python && posix.isAbsolute(python) && !/\.svg$/i.test(path)) {
    const absolute = posix.join(target.root, path)
    const stat = await target.executor.lstat(absolute)
    checkTarget(target)
    if (stat.kind !== 'file' || (await target.executor.realpath(absolute)) !== absolute)
      throw Error('无法预览该文件')
    checkTarget(target)
    if (stat.size > 96 * 1024 && stat.size <= 64 * 1024 * 1024) {
      const cmd = [python, '-I', '-B', '-c', thumbnail].map(quote).join(' ')
      const result = await target.executor
        .exec(cmd, {
          stdin: Buffer.from(JSON.stringify([target.root, path])),
          timeoutSec: 10,
          streamLimit: 1024 * 1024,
        })
        .catch(() => undefined)
      checkTarget(target)
      const base64 = result?.stdout.trim()
      if (
        result?.code === 0 &&
        base64?.startsWith('iVBORw0KGgo') &&
        base64.length <= 1024 * 1024 &&
        /^[a-zA-Z0-9+/]+=*$/.test(base64)
      ) {
        return {
          kind: 'image' as const,
          mediaType: 'image/png',
          base64,
          bytes: Buffer.byteLength(base64, 'base64'),
        }
      }
    }
  }
  // Without Pillow, never download a large image just to populate a tile.
  const snapshot = await readSnapshot(target, path, fallbackLimit)
  checkTarget(target)
  if (!snapshot) throw Error('文件已不存在')
  return 分类预览(path, snapshot.bytes.length, () => snapshot.bytes)
}
