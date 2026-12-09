import type {ResponseOf} from '../protocol/index.js'
import type {z} from 'zod'
import type {pdfResearchOperations} from '../protocol/pdf-research.js'
import type {advancedLibraryOperations} from '../protocol/literature-library.js'
type ResearchOperations=typeof pdfResearchOperations & typeof advancedLibraryOperations
import type {WorkbenchClient} from './client.js'
export function researchRequest<N extends keyof ResearchOperations>(client:WorkbenchClient,operation:N,request:z.input<ResearchOperations[N]['request']>):Promise<ResponseOf<N>>{return client.get<ResponseOf<N>>(operation,request)}
