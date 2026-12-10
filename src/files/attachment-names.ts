/** Shared by the composer and disk storage; no Node dependencies. */
import { 引用令牌, 尾随标点, 粘贴标记 } from './mentions.js'

// Derive allowed characters from the recognition contract rather than copying it.
const 引用字符 = new RegExp(`^(?:${引用令牌.source})$`, 'u')
export function 安全文件名(名: string): string {
  let n = 名.normalize('NFC').replace(/[/\\<>:"|?*\u0000-\u001f]/g, '_').replace(/\s+/g, '_')
  n = Array.from(n, c => c !== 粘贴标记 && 引用字符.test(`@${c}`) ? c : '_').join('')
  n = n.replace(尾随标点, '_')
  return n === '' || n === '.' || n === '..' ? '_' : n
}
