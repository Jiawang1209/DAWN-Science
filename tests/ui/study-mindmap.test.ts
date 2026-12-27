import { expect, it } from 'vitest'
import { anchorStatus, appendMarks, changeParent, mapLayout, mapMarkdown, mapMaterials, mapSvg, node, parseMapDraft, removeNode, shiftNode } from '../../src/ui/study/mindmap-model.js'
import type { StudyMark, StudyPaper } from '../../src/ui/study/types.js'

const paper:StudyPaper={id:'A',title:'Grassland',authors:'',year:'',doi:'',abstract:'Only an abstract',tags:[],createdAt:1,modified:1,hasPdf:true,
  fingerprint:'v1',pages:[{page:1,text:'Measured effect −1.25, p < 0.05.',origin:'native'},{page:2,text:'Follow-up biomarkers',origin:'native'}]}
const mark:StudyMark={id:'m',paperId:'A',page:1,text:paper.pages[0]!.text,kind:'result',createdAt:1}
const root=node(null,paper.title), parent=node(root.id,"Method"), child=node(parent.id,"Study"), other=node(root.id,"Results")
const tree=[root,parent,child,other]
it("keeps map edits acyclic and promotes notes when deleting their parent",()=>{
  expect(changeParent(tree,parent.id,child.id)).toBe(tree)
  expect(changeParent(tree,child.id,other.id)[2]?.parent).toBe(other.id)
  expect(shiftNode(tree,parent.id,1)[1]).toBe(other)
  expect(removeNode(tree,parent.id).map(n=>n.parent)).toEqual([null,root.id,root.id])
  expect(removeNode(tree,root.id)).toBe(tree)
})
it("folds descendants without removing underlying links and places siblings apart",()=>{
  const shown=mapLayout(tree,new Set([parent.id]))
  expect(shown.positioned.map(row=>row.node.id)).toEqual([root.id,parent.id,other.id])
  expect(shown.edges).toHaveLength(2)
  expect(shown.positioned[2]!.y-shown.positioned[1]!.y).toBeGreaterThan(84)
  expect(mapLayout(tree,new Set()).positioned).toHaveLength(4)
})
it("only reuses own excerpts and detects modified wording, signs or versions",()=>{
  const rows=appendMarks([root],root.id,paper,[mark,{...mark,paperId:"B",id:"m2"}],k=>k)
  expect(rows).toHaveLength(3)
  expect(appendMarks(rows,root.id,paper,[mark],k=>k)).toEqual(rows)
  const source=rows[2]!.anchor!
  expect(anchorStatus(paper,source,[mark])).toBe('match')
  expect(anchorStatus({...paper,fingerprint:"v2"},source,[mark])).toBe('changed')
  expect(anchorStatus(paper,{...source,text:source.text.replace('<','>')},[mark])).toBe('changed')
})
it("keeps unsupported model labels but never certifies unsubmitted source pages or altered numbers",()=>{
  const {pages,truncated}=mapMaterials(paper,54)
  expect(truncated).toBe(true)
  expect(pages.has(2)).toBe(false)
  const rows=parseMapDraft(JSON.stringify({branches:[{label:'Study',children:[
    {label:'Actual',page:1,quote:'effect −1.25'},{label:'Changed',page:1,quote:'effect 1.25'},
    {label:'Absent',page:2,quote:'Follow-up biomarkers'},
  ]}]}),root.id,paper,pages)
  expect(rows.map(row=>row.anchor?.page)).toEqual([undefined,1,undefined,undefined])
  expect(rows.filter(row=>row.missingQuote)).toHaveLength(2)
  expect(parseMapDraft('not JSON',root.id,paper,pages)).toEqual([])
})
it("distinguishes abstract-only input and exports safely escaped SVG and markdown text",()=>{
  expect(mapMaterials({...paper,pages:[]}).pages.get(0)).toBe(paper.abstract)
  const hostile=[root,node(root.id,'<script>alert(1)</script>')]
  expect(mapSvg(hostile,()=>'<b>')).not.toContain('<script>')
  expect(mapSvg(hostile,()=>'<b>')).toContain('&lt;b&gt;')
  expect(mapMarkdown(hostile,()=>'source')).not.toContain('<script>')
})
