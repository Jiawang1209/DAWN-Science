import {debugInput,debugResult,assistInput,assistResult} from './code-assist.js'
import { validProjectFolderName } from './project-name.js'
import { z } from 'zod'
import { FileContentSchema } from './file-content.js'

export const remoteProjectPath = z.string().startsWith('/').refine(path => !/[\0\r\n]/.test(path))

const owner = {
  projectId: z.string().min(1).optional(),
  sessionId: z.string().min(1).optional(),
  connectionId: z.string().min(1).optional(),
}
const oneOwner = (r: { projectId?: string | undefined; sessionId?: string | undefined; connectionId?: string | undefined }) =>
  [r.projectId, r.sessionId, r.connectionId].filter(Boolean).length === 1
const ownerMessage = { message: 'projectId、sessionId 与 connectionId 要给且只给一个' }

export const BrowserDirectorySchema = z.object({
  path: z.string().min(1),
  parentPath: z.string().min(1).nullable(),
  projectPath: z.string().min(1),
  entries: z.array(z.object({
    name: z.string(),
    kind: z.enum(['file', 'dir']),
    size: z.int().min(0).optional(),
    modifiedAt: z.string().min(1),
  }).strict()),
  ignored: z.int().min(0),
  omitted: z.int().min(0),
}).strict()

export const BrowserSearchSchema = z.object({
  matches: z.array(z.object({ path: z.string(), kind: z.enum(['file', 'dir']) }).strict()),
  visited: z.int().min(0),
  skippedDirs: z.int().min(0),
  unreadable: z.int().min(0),
  truncated: z.enum(['matches', 'visited', 'time']).optional(),
}).strict()

const source = z.string().min(1).refine(path => !path.includes("\0"))
export const DockFileCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), source, name: z.string().refine(validProjectFolderName) }).strict(),
  z.object({ action: z.enum(["copy", "move", "import"]), source, directory: source }).strict(),
  z.object({ action: z.enum(["saveAs", "reveal", "parent", "dragOut"]), source }).strict(),
])
export type DockFileCommand = z.infer<typeof DockFileCommandSchema>

/** Dedicated UI operations. Do not expose these through agent tool registries. */
export const fileBrowserOperations = {
  interpretAnalysis: {
    request: z.object({sessionId:z.string().min(1), execution:z.string().min(1)}).strict(),
    response: z.object({cached:z.boolean()}).strict(),
    mutating:true,
  },
  generateAnalysisReport: {
    request: z.object({sessionId:z.string().min(1)}).strict(),
    response: z.object({path:z.string()}).strict(),
    mutating:true,
  },
  debugCode:{request:debugInput,response:debugResult,mutating:true},
  analyzeCode:{request:assistInput,response:assistResult,mutating:true},
  searchScripts: {
    request: z.object({ sessionId: z.string().min(1), query: z.string().trim().min(1).max(160), content: z.boolean() }).strict(),
    response: z.object({ matches: z.array(z.object({ path:z.string(), line:z.int().positive(), snippet:z.string() }).strict()).max(100), truncated:z.boolean() }).strict(),
    mutating: false,
  },
  formatScript: {
    request: z.object({sessionId:z.string().min(1),language:z.enum(['python','R']),text:z.string().min(1).max(524288)}).strict(),
    response: z.object({text:z.string()}).strict(),
    mutating: true,
  },
  codeProgress: {
    request:z.object({sessionId:z.string().min(1),ticket:z.string().uuid(),stop:z.boolean()}).strict(),
    response:z.object({text:z.string().max(4000)}).strict(),mutating:true,
  },
  suggestCode: {
    request: z.object({
      sessionId: z.string().min(1),
      ticket:z.string().uuid().optional(),
      kind: z.enum(['inline', 'selection', 'project', 'explain']),
      context: z.string().min(1).max(160_000),
    }).strict().refine(r => r.kind !== 'inline' || r.context.length <= 16_000),
    response: z.object({ text: z.string().max(256_000), model: z.string() }).strict(),
    mutating: true, // Explicitly gated in read-only mode. A provider call can incur usage.
  },
  readCodeDocument: {
    request: z.object({ ...owner, path: z.string().min(1) }).strict().refine(oneOwner, ownerMessage),
    response: z.object({ path: z.string().min(1), text: z.string(), version: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
    mutating: false,
  },
  saveCodeDocument: {
    request: z.object({ ...owner, path: z.string().min(1), text: z.string(), expectedVersion: z.string().nullable(),
      runSessionId:z.string().min(1).optional(),
    }).strict().refine(oneOwner, ownerMessage).refine(r=>!r.runSessionId || (!!r.connectionId && !!r.expectedVersion)),
    response: z.object({ path: z.string().min(1), version: z.string().regex(/^[a-f0-9]{64}$/), bytes: z.int().min(0) }).strict(),
    mutating: true,
  },
  assignRemoteProject: {
    request: z.object({
      connectionId: z.string().min(1), sessionId: z.string().min(1), path: remoteProjectPath.nullable(),
      expectedProject: remoteProjectPath.nullable(),
    }).strict(),
    response: z.object({}).strict(), mutating: true,
  },
  updateRemoteProject: {
    request: z.object({
      connectionId: z.string().min(1), path: remoteProjectPath,
      name: z.string().trim().min(1).max(120), description: z.string().trim().max(4000),
    }).strict(),
    response: z.object({}).strict(), mutating: true,
  },
  removeRemoteProject: {
    request: z.object({ connectionId: z.string().min(1), path: remoteProjectPath }).strict(),
    response: z.object({}).strict(), mutating: true,
  },
  setRemoteProject: {
    request: z.object({
      sessionId: z.string().min(1),
      connectionId: z.string().min(1),
      path: remoteProjectPath,
      expectedCwd: z.string().min(1),
      expectedProject: z.string().min(1).nullable(),
    }).strict(),
    response: z.object({ path: z.string().min(1) }).strict(),
    mutating: true,
  },
  manageBrowserEntry: {
    request: z.object({ ...owner, command: DockFileCommandSchema, remoteRoot: remoteProjectPath.optional() })
      .strict().refine(oneOwner, ownerMessage).refine(r => !!r.connectionId === !!r.remoteRoot),
    response: z.object({ path: z.string().optional(), cancelled: z.boolean().optional() }).strict(),
    mutating: true,
  },
  createBrowserDirectory: {
    request: z.object({
      ...owner, path: z.string().min(1), name: z.string().refine(validProjectFolderName),
      serverProject: z.object({ description: z.string().trim().max(4000) }).strict().optional(),
    }).strict().refine(oneOwner, ownerMessage).refine(r => !r.serverProject || !!r.connectionId),
    response: z.object({}).strict(),
    mutating: true,
  },
  browseDirectory: {
    request: z.object({
      ...owner,
      path: z.string().default(''),
      /** Remote origin cwd. Local origins always come from the authoritative owner. */
      initialPath: z.string().min(1).optional(),
    }).strict().refine(oneOwner, ownerMessage),
    response: BrowserDirectorySchema,
    mutating: false,
  },
  readBrowserFile: {
    request: z.object({ ...owner, previewSessionId:z.string().min(1).optional(), path: z.string().min(1) }).strict().refine(oneOwner, ownerMessage),
    response: FileContentSchema,
    mutating: false,
  },
  searchBrowserFiles: {
    request: z.object({ ...owner, path: z.string().default(''), query: z.string().min(1) }).strict().refine(oneOwner, ownerMessage),
    response: BrowserSearchSchema,
    mutating: false,
  },
  openBrowserFile: {
    request: z.object({
      projectId: owner.projectId,
      sessionId: owner.sessionId,
      path: z.string().min(1).refine(path => path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || /^\\\\[^\\]/.test(path), { message: '需要绝对文件路径' }),
    }).strict().refine(oneOwner, ownerMessage),
    response: z.object({ problem: z.string().optional() }).strict(),
    mutating: false,
    sideEffects: true,
  },
} as const
