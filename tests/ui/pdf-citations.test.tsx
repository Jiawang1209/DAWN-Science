import {afterEach,expect,it} from 'vitest'
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import {AgentMarkdown} from '../../src/ui/markdown.js'
import {$pdfJump} from '../../src/ui/pdf-reading-context.js'
import {pdfReferenceUrl} from '../../src/ui/pdf-reading-model.js'
import {formatSelectionQuotes,SelectionQuoteSchema} from '../../src/protocol/selection-quotes.js'
afterEach(()=>{cleanup();$pdfJump.set(undefined)})
const location={scope:'local:/project',path:'/project/paper.pdf',fingerprint:'a'.repeat(64),page:3,quote:'effect = -1.25; p < 0.05'}
it('opens an explicit version-bound PDF reference without navigating to an external URL',()=>{
 render(<AgentMarkdown text={`Evidence [page 3](${pdfReferenceUrl(location)})`} streaming={false}/>)
 fireEvent.click(screen.getByRole('link',{name:'page 3'}))
 expect($pdfJump.get()?.location).toEqual(location)
})
it('preserves unbalanced parentheses in scientific quotes and file names through Markdown',()=>{
 const target={...location,path:'/project/study (draft.pdf',quote:'effect (n=3'}
 render(<AgentMarkdown text={`[source](${pdfReferenceUrl(target)})`} streaming={false}/>)
 fireEvent.click(screen.getByRole('link',{name:'source'}))
 expect($pdfJump.get()?.location).toEqual(target)
})
it('keeps the source identity and exact scientific text in an unsent quotation',()=>{
 const quote=SelectionQuoteSchema.parse({id:'00000000-0000-4000-8000-000000000001',text:location.quote,source:{kind:'pdf',label:'paper.pdf p.3',sessionId:'s',pdf:location}})
 const prompt=formatSelectionQuotes([quote],'Explain this result')
 expect(prompt).toContain('p < 0.05');expect(prompt).toContain('#dawn-pdf=')
 expect(SelectionQuoteSchema.safeParse({...quote,source:{kind:'pdf',label:'missing position'}}).success).toBe(false)
})
