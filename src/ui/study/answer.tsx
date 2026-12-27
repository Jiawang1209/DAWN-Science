import { Streamdown, type Components } from 'streamdown'

// Share conversation typography, without loading the IDE, running code or resolving
// model-authored links and media in the isolated literature window.
const elements = [
  'p',
  'br',
  'hr',
  'strong',
  'em',
  'del',
  'blockquote',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'code',
  'pre',
  'sup',
  'sub',
  'img',
  'a',
]
const components: Components = {
  strong: ({ children }) => <strong>{children}</strong>,
  em: ({ children }) => <em>{children}</em>,
  a: ({ children }) => <span>{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => <table>{children}</table>,
  pre: ({ children }) => <pre>{children}</pre>,
  code: ({ children }) => <code>{children}</code>,
}

export default function StudyAnswer({ text }: { text: string }) {
  return (
    <div className="md study-answer">
      <Streamdown mode="static" skipHtml allowedElements={elements} components={components} controls={false}>
        {text}
      </Streamdown>
    </div>
  )
}
