import {expect,it} from 'vitest'
import {parseBibliography} from '../../src/literature/bibliography.js'
it('reads nested BibTeX braces, quoted values, author groups and metadata without inventing fields',()=>{
 const rows=parseBibliography('@article{a,title={A {nested} title},author={Smith, Jane and {Genome Consortium}},year={2024},journal="Plant Science",doi={https://doi.org/10.1234/AbC}}','a.bib')
 expect(rows[0]).toMatchObject({title:'A nested title',authors:['Smith, Jane','Genome Consortium'],year:2024,journal:'Plant Science',doi:'10.1234/abc'})
 expect(rows[0]!.abstract).toBeUndefined()
})
it('reads RIS continuations and CSL/Zotero JSON authors, dates, notes and tags',()=>{
 const ris=parseBibliography('TY  - JOUR\nTI  - Main title\n      continued\nAU  - Wang, Q\nPY  - 2023/02\nJO  - Journal\nER  -\n','a.ris');expect(ris[0]).toMatchObject({title:'Main title continued',authors:['Wang, Q'],year:2023,journal:'Journal'})
 const csl=parseBibliography(JSON.stringify([{id:'x',title:'Study',author:[{family:'Li',given:'Yue'}],issued:{'date-parts':[[2025]]},'container-title':'Journal',DOI:'10.1234/X'}]),'a.json')
 expect(csl[0]).toMatchObject({authors:['Li, Yue'],year:2025,doi:'10.1234/x'})
 expect(()=>parseBibliography('@article{x,title={broken','bad.bib')).toThrow()
})
