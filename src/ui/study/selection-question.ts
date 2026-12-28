import { x } from './common.js'
import { labelDiscussionSources } from './citation-sources.js'
import type { PaperCrop } from './visual-sources.js'
import type { Material } from './model.js'
import type { StudyClip } from './types.js'

// An explicit action is required. A caption-only question can originate from
// exactly the same crop and must never inherit permission to attach it.
export type QuestionSeed = StudyClip & { imageQuestion?: 'formula' | 'figure'; suggestion?: string }

export function imagePrompt(formula: boolean) {
  return formula
    ? x(
        '识别截图中的公式，写出 LaTeX，逐项核对符号、上下标、单位和换算。看不清的地方请标明。',
        'Transcribe this equation to LaTeX and check symbols, units, and conversions. Flag uncertain parts.',
      )
    : x(
        '解释截图中的图表、分组、坐标和误差线，哪些细节还需核对原文？',
        'Explain the plot, groups, axes and uncertainty, noting what requires checking.',
      )
}

// One label covers the exact selected rectangle, including a multi-line caption.
// Store only its geometry in the transcript. The PNG stays in the pending request.
export function selectionSources(paper: { id: string; title: string }, seed: QuestionSeed) {
  const source: Material = {
    id: paper.id, title: paper.title, page: seed.page, label: 'S1', text: seed.text, cut: false,
  }
  if (!seed.imageQuestion) return { materials: labelDiscussionSources([source]), crops: [] }
  const prefix = 'data:image/png;base64,'
  if (!seed.image?.startsWith(prefix) || seed.image.length <= prefix.length)
    throw Error(x('截图不可用，请重新框选。', 'Select the image again.'))
  source.passage = true
  if (seed.rects?.[0]) source.region = seed.rects[0]
  const crop: PaperCrop = {
    label: source.label,
    title: paper.title,
    page: seed.page,
    name: seed.imageQuestion === 'formula' ? x('公式截图', 'Equation crop') : x('图表截图', 'Figure crop'),
    data: seed.image.slice(prefix.length),
  }
  return { materials: labelDiscussionSources([], [source]), crops: [crop] }
}
