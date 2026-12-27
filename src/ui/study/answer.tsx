import { useEffect, useRef, useState } from 'react'
import {
  CodeBlockContainer,
  CodeBlockCopyButton,
  CodeBlockDownloadButton,
  CodeBlockHeader,
  defaultRehypePlugins,
  Streamdown,
  type Components,
} from 'streamdown'
import { createMathPlugin } from '@streamdown/math'
import 'katex/dist/katex.min.css'
import { MarkdownTable } from '../markdown-table.js'
import { observeCodeBlockVisibility } from '../code-block-visibility.js'
import { CODE_LANGUAGES } from '../code-languages.js'
import { CodeLines, useScriptHighlight } from '../code-lines.js'

// No raw HTML, external links, file resolution or execution in this window.
// Only the local KaTeX renderer (trust=false) may generate math markup.
const rehype = [defaultRehypePlugins.sanitize!, defaultRehypePlugins.harden!]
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

export default function StudyAnswer({ text, user }: { text: string; user?: boolean }) {
  return (
    <div className={user ? 'md text' : 'md study-answer'}>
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
    </div>
  )
}
