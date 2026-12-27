import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { Element, Root } from 'hast'
import {
  CodeBlockContainer,
  CodeBlockCopyButton,
  CodeBlockDownloadButton,
  CodeBlockHeader,
  defaultRehypePlugins,
  Streamdown,
  type Components,
  type ExtraProps,
} from 'streamdown'
import { createMathPlugin } from '@streamdown/math'
import 'katex/dist/katex.min.css'
import { Button } from '../primitives.js'
import { x } from './common.js'
import { visualRequests } from './visual-index.js'
import './inline-citation.css'
import { MarkdownTable } from '../markdown-table.js'
import { observeCodeBlockVisibility } from '../code-block-visibility.js'
import { CODE_LANGUAGES } from '../code-languages.js'
import { CodeLines, useScriptHighlight } from '../code-lines.js'

export type StudyCitation = (
  label: string,
  occurrence: number,
) =>
  | {
      title: string
      active: boolean
      onClick: () => void
    }
  | undefined

// Streamdown memoizes both the Markdown processor and its rendered components.
// Keep the live paper, target and actions in context, never in the cached parser.
const CitationContext = createContext<StudyCitation | undefined>(undefined)

// Match on the displayed text so panel letters, original spacing and full-width
// numbers survive. The paper index owns the canonical number and supplement.
const referenceToken =
  /\[\s*S[1-9]\d*(?:\s*[,，、;；]\s*S[1-9]\d*)*\s*\]|(?:(?<![a-z_])(?:fig(?:ure)?|tab(?:le)?)|[图表])[.．]?[ \t\u00a0\u3000]*(?:[sｓＳ][ \t\u00a0\u3000]*)?[\d０-９]{1,4}(?:[a-zａ-ｚＡ-Ｚ]|[ \t]*[(（][a-zａ-ｚＡ-Ｚ][)）])?(?![a-z_\d０-９]|[.．][\d０-９])/gi

function studyCitationPlugin() {
  return (tree: Root) => {
    // In static mode one tree covers the whole reply, including lists and tables.
    const counts = new Map<string, number>()
    function visit(parent: Root | Element) {
      const children: Element['children'] = []
      for (const child of parent.children) {
        if (child.type === 'element' && !['code', 'pre', 'a', 'math', 'svg'].includes(child.tagName)) visit(child)
        if (child.type !== 'text' || !/\[|fig|tab|图|表/i.test(child.value)) {
          if (child.type !== 'doctype') children.push(child)
          continue
        }
        let last = 0
        for (const match of child.value.matchAll(referenceToken)) {
          const labels = match[0].startsWith('[')
            ? match[0].toUpperCase().match(/S\d+/g)!
            : visualRequests(match[0]).map((item) => item.kind + ':' + item.number + (item.panel ?? ''))
          if (labels.length !== 1 && !match[0].startsWith('[')) continue
          if (last < match.index) children.push({ type: 'text', value: child.value.slice(last, match.index) })
          const occurrences = labels.map((label) => {
            const key = label.replace(/^(figure:s?\d+)[a-z]$/, '$1')
            const n = counts.get(key) ?? 0
            counts.set(key, n + 1)
            return n
          })
          children.push({
            type: 'element',
            tagName: 'study-citation',
            properties: { labels, occurrences, original: match[0] },
            children: [],
          })
          last = match.index + match[0].length
        }
        if (last < child.value.length) children.push({ type: 'text', value: child.value.slice(last) })
      }
      parent.children = children
    }
    visit(tree)
  }
}

function InlineCitation({ node }: ExtraProps & Record<string, unknown>) {
  const resolve = useContext(CitationContext)
  const { labels, occurrences, original } = node?.properties ?? {}
  if (!resolve || !Array.isArray(labels) || !Array.isArray(occurrences)) return String(original ?? '')
  return labels.map((raw, i) => {
    const occurrence = occurrences[i]
    if (typeof raw !== 'string' || typeof occurrence !== 'number') return String(original ?? '')
    let label = raw
    let citation = resolve(label, occurrence)
    if (!citation && /^figure:s?\d+[a-z]$/.test(label)) {
      label = label.slice(0, -1)
      citation = resolve(label, occurrence)
    }
    const visual = typeof label === 'string' && label.includes(':')
    const text = visual ? String(original) : '[' + label + ']'
    if (!citation) return text
    return (
      <Button
        key={i}
        size="inline"
        variant="text"
        className="study-inline-citation"
        data-source={visual ? undefined : label}
        data-visual-name={visual ? label : undefined}
        data-occurrence={occurrence}
        aria-label={x('查看原文 ', 'View source ') + (visual ? text : label)}
        aria-current={citation.active || undefined}
        title={citation.title}
        onClick={(e) => {
          e.currentTarget.closest<HTMLDialogElement>('dialog[data-streamdown="table-fullscreen"]')?.close()
          citation.onClick()
        }}
      >
        {text}
      </Button>
    )
  })
}

// No raw HTML, external links, file resolution or execution in this window.
// Only the local KaTeX renderer (trust=false) may generate math markup.
const rehype = [defaultRehypePlugins.sanitize!, defaultRehypePlugins.harden!, studyCitationPlugin]
const plugins = { math: createMathPlugin({ singleDollarTextMath: true, errorColor: 'var(--dawn-danger)' }) }

// Some providers return LaTeX delimiters even for a Markdown answer. Preserve
// fenced scripts and code spans literally. Never change the saved reply.
function mathDelimiters(text: string) {
  if (!text.includes('\\[') && !text.includes('\\(')) return text
  return text.replace(
    /^( {0,3})(~{3,}|`{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[ \t]*$|(?![\s\S]))|(`+)[^`\n]*?\3|\\\[([\s\S]*?)\\\]|\\\(([^\n]*?)\\\)/gm,
    (original, _indent, _fence, _ticks, block, inline) => {
      if (block !== undefined) return '\n$$\n' + block.trim() + '\n$$\n'
      if (inline !== undefined) return '$' + inline + '$'
      return original
    },
  )
}

function StudyCode({ code, language }: { code: string; language: string }) {
  const element = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!visible && element.current) return observeCodeBlockVisibility(element.current, () => setVisible(true))
  }, [visible])
  const text = code.replace(/\n$/, '')
  const syntax = language === 'python3' ? 'python' : language
  const highlight = useScriptHighlight(text, visible ? CODE_LANGUAGES.find((id) => id === syntax) : undefined)
  return (
    <div ref={element}>
      <CodeBlockContainer language={language} dir="ltr">
        <CodeBlockHeader language={language} />
        <div>
          <div data-streamdown="code-block-actions">
            <CodeBlockDownloadButton code={code} language={language} />
            <CodeBlockCopyButton code={code} />
          </div>
        </div>
        <div data-streamdown="code-block-body" data-language={language}>
          <pre>
            <code>
              <CodeLines text={text} tokens={highlight?.tokens} />
            </code>
          </pre>
        </div>
      </CodeBlockContainer>
    </div>
  )
}

const components: Components = {
  'study-citation': InlineCitation,
  strong: ({ children }) => <strong>{children}</strong>,
  em: ({ children }) => <em>{children}</em>,
  a: ({ children }) => <span>{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
  code: ({ children, className, node, ...props }) => {
    if (!('data-block' in props)) return <code data-streamdown="inline-code">{children}</code>
    const code =
      typeof children === 'string'
        ? children
        : (node?.children.map((c) => (c.type === 'text' ? c.value : '')).join('') ?? '')
    return <StudyCode code={code} language={className?.match(/language-([^\s]+)/)?.[1]?.toLowerCase() ?? ''} />
  },
}

export default function StudyAnswer({
  text,
  user,
  citation,
}: {
  text: string
  user?: boolean
  citation?: StudyCitation | undefined
}) {
  return (
    <div className={user ? 'md text' : 'md study-answer'}>
      <CitationContext.Provider value={user ? undefined : citation}>
        <Streamdown
          mode="static"
          skipHtml
          rehypePlugins={rehype}
          plugins={plugins}
          tableMaxHeight={0}
          codeBlockMaxHeight={0}
          components={components}
          controls={false}
        >
          {mathDelimiters(text)}
        </Streamdown>
      </CitationContext.Provider>
    </div>
  )
}
