import {queryLanguageServer} from "./code-lsp.js"
import { execFile } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { relative, resolve, isAbsolute, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { UserFacingError } from '../errors.js'
import { assistResult, type AssistInput } from '../protocol/code-assist.js'

// Source is data on stdin. Never import the user's script into the interpreter.
const python = String.raw`
import sys,json,ast,keyword
from pathlib import Path
q=json.load(sys.stdin)
root=Path(q['root'])
path=Path(q['path'])
text=q['text']
out=dict(engine="Python AST",docs="",signature="",names=[],issues=[],definitions=[],references=[],edits=[])
def point(p,l,c,s):
 return dict(path=str(p).replace(chr(92),'/'),line=l or 1,column=c or 0,label=s[:500])
def local(p):
 if not p:return False
 p=Path(p).resolve()
 return root in p.parents and p.suffix.lower()=='.py'
try:ast.parse(text)
except SyntaxError as e:out['issues'].append(point(path,e.lineno,max(0,(e.offset or 1)-1),e.msg))
try:
 import jedi
except ImportError:
 print(json.dumps(out));sys.exit()
jedi.settings.auto_import_modules=[]
project=jedi.Project(path=root,smart_sys_path=False,added_sys_path=[str(root)],load_unsafe_extensions=False)
script=jedi.Script(text,path=path,project=project)
l=q['line'];c=len(text.split('\n')[l-1].encode('utf-16-le')[:q['column']*2].decode('utf-16-le','ignore'))
out['engine']='Jedi '+jedi.__version__
def points(items,limit):
 return [point(x.module_path,x.line,x.column,x.description) for x in items if local(x.module_path)][:limit]
def attempt(fn,default):
 try:return fn()
 except Exception:return default
out['names']=attempt(lambda:[x.name for x in script.complete(l,c) if not x.name.startswith('__')][:100],[])
out['signature']=attempt(lambda:script.get_signatures(l,c)[0].to_string()[:512],"")
out['docs']=attempt(lambda:script.help(l,c)[0].docstring()[:1500],"")
out['definitions']=attempt(lambda:points(script.goto(l,c,follow_imports=True),100),[])
out['references']=attempt(lambda:points(script.get_references(l,c),200),[])
if 'rename' in q:
 name=q['rename']
 if not name.isidentifier() or keyword.iskeyword(name):raise ValueError('Invalid Python identifier')
 changed=script.rename(l,c,new_name=name).get_changed_files()
 if len(changed)>10:raise ValueError('Too many files')
 for p,v in changed.items():
  if not local(p):raise ValueError('Outside project')
  before=text if p==path else p.read_bytes().decode('utf-8')
  out['edits'].append(dict(path=p.as_posix(),before=before,after=v.get_new_code()))
print(json.dumps(out))
`
const r = String.raw`
s <- readLines(file("stdin"),warn=FALSE,encoding="UTF-8")
tryCatch({
 a <- parse(text=s,keep.source=TRUE)
 d <- utils::getParseData(a)
 if(!is.null(d) && nrow(d)>0){
  x <- d[d$token %in% c("SYMBOL","SYMBOL_FUNCTION_CALL"),]
  for(i in seq_len(min(nrow(x),2000))) cat(x$line1[i],x$col1[i],paste0(x$text[i],"\n"),sep="\t")
 }
},error=function(e)cat("!",conditionMessage(e),sep=""))
`
export async function analyzeCode(root: string, q: AssistInput, exe: string | undefined) {
  const workspace = await realpath(root)
  const p = resolve(workspace, q.path || 'analysis.' + (q.language === 'R' ? 'R' : 'py'))
  const path = await realpath(p).catch(() => p)
  const rel = relative(workspace, path)
  if (!rel || rel.startsWith('..' + sep) || rel === '..' || isAbsolute(rel))
    throw new UserFacingError('Script outside project')
  const isR = q.language === 'R'
  const bin = exe || (isR ? 'R' : 'python3')
  if(q.lsp) return assistResult.parse(await queryLanguageServer(workspace,path,q,bin))
  const input = isR ? q.text : JSON.stringify({ ...q, path, root: workspace })
  const out = await new Promise<string>((ok, fail) => {
    const proc = execFile(
      bin,
      isR ? ['--vanilla', '--slave', '-e', r] : ['-I', '-B', '-c', python],
      { timeout: 12000, cwd: tmpdir(), maxBuffer: 2 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) fail(new UserFacingError((stderr || err.message).trim().slice(-300)))
        else ok(stdout)
      },
    )
    proc.stdin?.on('error', () => {}).end(input)
  })
  if (!isR) return assistResult.parse(JSON.parse(out))
  const result = assistResult.parse({
    engine: 'R parse',
    docs: '',
    signature: '',
    names: [],
    issues: [],
    definitions: [],
    references: [],
    edits: [],
  })
  if (out.startsWith('!')) {
    const m = /<text>:(\d+):(\d+)/.exec(out)
    result.issues.push({
      path,
      line: Number(m?.[1]) || 1,
      column: Math.max(0, Number(m?.[2] || 1) - 1),
      label: out.slice(1, 400),
    })
  } else {
    const lines = q.text.split('\n')
    const tokens = out
      .trim()
      .split('\n')
      .flatMap((row) => {
        const [l, c, name] = row.split('\t')
        return name ? [{ path, line: Number(l), column: Number(c) - 1, label: name }] : []
      })
    const hit = tokens.find((t) => t.line === q.line && t.column <= q.column && t.column + t.label.length >= q.column)
    result.names = [...new Set(tokens.map((t) => t.label))].slice(0, 100)
    if (hit) {
      const refs = tokens.filter((t) => t.label === hit.label)
      result.references = refs.slice(0, 200)
      result.definitions = refs
        .filter((t) => /^\s*(<-|=(?!=))/.test(lines[t.line - 1]!.slice(t.column + t.label.length)))
        .slice(0, 100)
      const def = result.definitions[0]
      if (def) result.signature = lines[def.line - 1]!.match(/function\s*\([^)]*\)/)?.[0] ?? ''
    }
  }
  return result
}
