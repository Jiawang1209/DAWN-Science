import { mkdirSync, readFileSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { applyLayout } from './science-layout.js'
import { 我们写的指令文件 } from '../policy/science-layout.js'
import { validProjectFolderName } from '../protocol/project-name.js'

export interface CreateProjectInput {
  parentDirectory: string
  name: string
  description?: string | undefined
  scienceLayout?: boolean | undefined
  agentContext?: string | undefined
}

/** Claim a new directory exclusively. Never initialize an existing directory. */
export function initializeProject(input: CreateProjectInput): { workspace: string; rollback: () => void } {
  if (!validProjectFolderName(input.name)) throw new Error('项目名称必须是有效的单个文件夹名称')
  if (!isAbsolute(input.parentDirectory)) throw new Error('父目录必须是绝对路径')
  const parent = realpathSync(input.parentDirectory)
  if (!statSync(parent).isDirectory()) throw new Error('父目录必须是文件夹')
  const workspace = join(parent, input.name)
  try { mkdirSync(workspace) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`目标目录已存在，请使用“打开项目”：${workspace}`)
    throw error
  }
  let undoLayout: (() => void) | undefined
  const instructions = input.agentContext?.trim()
  const contextFile = join(workspace, 我们写的指令文件)
  let wroteContext = false
  const rollback = () => {
    const problems: unknown[] = []
    if (wroteContext) {
      try {
        if (readFileSync(contextFile, 'utf8') !== instructions + '\n') throw new Error('指令文件已被修改')
        unlinkSync(contextFile)
      } catch (error) { problems.push(error) }
    }
    try { undoLayout?.() } catch (error) { problems.push(error) }
    try { rmdirSync(workspace) } catch (error) { problems.push(error) }
    if (problems.length) throw new Error(`新建项目未完成，残留文件保留在：${workspace}`)
  }
  try {
    if (input.scienceLayout) undoLayout = applyLayout(workspace, undefined, instructions).rollback
    else if (instructions) { writeFileSync(contextFile, instructions + '\n', { encoding: 'utf8', flag: 'wx' }); wroteContext = true }
    return { workspace, rollback }
  } catch (error) {
    try { rollback() }
    catch (cleanupError) { throw new Error(`${String(error)}；${String(cleanupError)}`) }
    throw error
  }
}
