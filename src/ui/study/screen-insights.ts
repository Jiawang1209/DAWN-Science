import type { StudyPaper } from './types.js'

interface Signal {
  kind: 'tag' | 'journal' | 'word'
  text: string
  included: number
  excluded: number
  waiting: number
}
const stop = new Set('from this that into with without under between among over across using based case effects effect their study and the studies'.split(' '))

// These are descriptive counts within this topic, never automatic screening
// decisions. Count a repeated title word only once per article.
function features(paper: StudyPaper) {
  const values = new Map<string, Pick<Signal, 'kind' | 'text'>>()
  const add = (kind: Signal['kind'], value: string) => {
    const text = value.trim()
    if (text) values.set(kind + '/' + text.toLowerCase(), { kind, text })
  }
  for (const tag of paper.tags) add('tag', tag)
  add('journal', paper.journal ?? '')
  const words = paper.title.toLowerCase().match(/[\p{Script=Latin}]{4,}|[\p{Script=Han}]{2,}/gu) ?? []
  for (const word of words.slice(0, 32)) {
    if (!stop.has(word) && word.length <= 40) add('word', word)
  }
  return values
}

export function screeningSignals(papers: StudyPaper[], topic: string) {
  let included = 0, excluded = 0
  const counts = new Map<string, Signal>()
  for (const paper of papers) {
    const status = paper.decisions?.findLast(d => d.topic === topic)?.status
    if (status === 'unsure') continue
    if (status === 'include') included++
    if (status === 'exclude') excluded++
    for (const [id, pair] of features(paper)) {
      const row = counts.get(id) ?? { ...pair, included: 0, excluded: 0, waiting: 0 }
      row[status === 'include' ? 'included' : status === 'exclude' ? 'excluded' : 'waiting']++
      counts.set(id, row)
    }
  }
  const rows = included && excluded ? [...counts.entries()]
    .filter(([, v]) => v.waiting && Math.max(v.included, v.excluded) >= 2)
    .map(([id, v]) => ({ id, ...v, diff: v.included / included - v.excluded / excluded }))
    .filter(v => v.diff !== 0)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || b.waiting - a.waiting)
    .slice(0, 8) : []
  return { included, excluded, rows }
}

export const matchesSignal = (paper: StudyPaper, id: string) => features(paper).has(id)

export function screeningRows(papers: StudyPaper[], topic: string, en: boolean) {
  const header = en ? ['Topic','Title','Authors','Year','DOI','Current decision','Reason','Time (UTC)','Batch ID']
    : ['专题','题名','作者','年份','DOI','当前人工决定','理由','时间 (UTC)','批次编号']
  return [header, ...papers.map(p => {
    const d = p.decisions?.findLast(item => item.topic === topic)
    const status = d ? (en ? d.status : { include: '纳入', unsure: '待定', exclude: '排除' }[d.status]) : (en ? 'Unreviewed' : '未核')
    return [topic || (en ? 'All papers' : '全部文献'), p.title, p.authors, p.year, p.doi, status,
      d?.reason ?? '', d ? new Date(d.at).toISOString() : '', d?.batch?.id ?? '']
  })]
}
