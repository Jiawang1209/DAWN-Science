import { z } from 'zod'
import { projectPaperLimit } from '../protocol/literature-window.js'
import { PdfRectSchema } from '../protocol/pdf-reading.js'
import { PdfOcrResultSchema } from '../protocol/pdf-ocr.js'

const page = z.number().int().nonnegative().max(100_000)
const paperId = z.string().min(1).max(512)
const projectPapers = z
  .object({
    // Only the manifest travels through the main process. Never accept payloads here.
    id: z.uuid(),
    label: z
      .string()
      .min(1)
      .max(96)
      .regex(/^[^/\\\u0000-\u001f]+$/),
    key: z.string().regex(/^[a-f0-9]{16}$/),
    files: z
      .array(
        z
          .object({
            name: z
              .string()
              .max(512)
              .regex(/^[^/\\\u0000-\u001f]+\.pdf$/i),
          })
          .strict(),
      )
      .min(1)
      .max(projectPaperLimit),
  })
  .strict()
export const literatureOpen = z
  .object({
    // Passed by the analysis renderer from an already-authorized preview. A
    // path is only a display name. It grants no new filesystem access.
    origin: z.uuid().optional(),
    projectPapers: projectPapers.optional(),
    base64: z.string().min(1).max(140_000_000).optional(),
    path: z.string().max(4096).optional(),
    page: page.optional(),
    paperId: paperId.optional(),
  })
  .strict()
  .refine((value) =>
    value.projectPapers
      ? Object.keys(value).every((key) => key === 'projectPapers' || key === 'origin')
      : value.paperId || (value.base64 && value.page !== 0),
  )
// Imported PDFs use their SHA-256 fingerprint, PDFs attached to existing
// bibliography entries keep that record's UUID. Neither form conveys a path.
export const dockPaperId = z.union([z.uuid(), z.string().regex(/^[a-f0-9]{64}$/)])
const dockMark = z.object({
  id: z.uuid(),
  paperId: dockPaperId,
  createdAt: z.number().int().nonnegative(),
  page: page.positive(),
  kind: z.enum(['note','method','figure','result','highlight','intro','question','translation']),
  text: z.string().max(1_000_000),
  note: z.string().max(150_000).optional(),
  image: z.string().max(6_000_000).regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/).optional(),
  rects: z.array(PdfRectSchema).max(1000).optional(),
}).strict().refine(m => m.text.trim() || m.note?.trim() || m.image)
export const literatureDock = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('project'),
    source: z.object({projectPapers, origin:z.uuid().optional()}).strict(),
  }).strict(),
  z.object({op:z.literal('read'), paperId:dockPaperId, textOnly:z.boolean(), omitMarks:z.boolean().optional()}).strict(),
  z.object({op:z.literal('save'), mark:dockMark}).strict(),
  z.object({
    op:z.literal('text'), paperId:dockPaperId, page:page.positive(),
    text:z.string().min(1).max(1_000_000), origin:z.enum(['edited','ocr']),
    ocr:PdfOcrResultSchema.optional(), before:z.string().max(1_000_000).optional(),
  }).strict(),
])
export const literatureTarget = z
  .object({
    id: z.uuid(),
    origin: z.uuid().optional(),
    title: z.string().max(200),
    project: z.string().max(200),
    remote: z.boolean(),
    canReviewScript: z.boolean().optional(),
  })
  .strict()
export const literatureReference = z
  .object({
    title: z.string().min(1).max(1000),
    paperId,
    page,
    text: z.string().min(1).max(20_000),
    kind: z.enum(['pin', 'quote']),
    reviewScript: z.enum(['method', 'figure']).optional(),
    draft: z
      .object({ language: z.enum(['R', 'Python']), code: z.string().min(1).max(16000) })
      .strict()
      .optional(),
    image: z
      .string()
      .max(6_000_000)
      .refine((image) => /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(image))
      .optional(),
  })
  .strict()
  .refine((item) => !item.draft || item.text.includes(item.draft.code), '代码必须在预览文本中完整显示')
  .refine((item) => !item.reviewScript || item.kind === 'pin', '脚本对照需要原文参考')
export const literatureDelivery = z.union([
  literatureReference,
  z.object({
    kind: z.literal('open'),
    paperId: dockPaperId,
    title: z.string().min(1).max(1000),
    page: page.positive(),
  }).strict(),
])
export const literaturePreferences = z
  .object({
    theme: z.enum(['light', 'dark', 'system']).nullable(),
    lang: z.enum(['zh', 'en']).nullable(),
    accent: z
      .string()
      .regex(/^#[A-Fa-f0-9]{6}$/)
      .nullable(),
  })
  .strict()
// Only the main-window comparison dialog can attach these already previewed plots.
export const literatureReview = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(2049),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  prompt: z.string().trim().min(1).max(150_000),
  images: z.array(z.object({
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
    data: z.string().min(4).max(6_000_000).regex(/^[a-zA-Z0-9+/]+={0,2}$/),
  }).strict()).max(5),
}).strict().refine(value => value.images.reduce((n, image) => n + image.data.length, 0) <= 16_000_000)
// Only in-memory PNG data from the locally previewed page regions. Never
// accept a source path, external URL or executable tool request here.
export const literatureCrops = z.array(
  z.string().min(32).max(6_000_000).regex(/^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/)
    .refine((data) => data.length % 4 === 0),
).min(1).max(2)

export function checkLiteraturePrompt(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 150_000)
    throw Error('文献问答需要非空内容，单次最多 150000 字符，请缩小范围')
  return value
}

// Explicitly reviewed in the analysis host. Do not transfer session ids,
// workspace roots, non-selected cells, code buffers or unrelated attachments.
export const analysisExcerpt = z
  .object({
    paperId,
    page,
    project: z.string().max(200),
    session: z.string().max(200),
    kind: z.enum(['script', 'result', 'executed', 'answer']),
    label: z.string().min(1).max(320),
    text: z.string().min(1).max(12_000),
  })
  .strict()
