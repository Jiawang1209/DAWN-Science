import {build} from 'esbuild'
await build({entryPoints:['src/files/pdf-analysis-worker.ts'],outfile:'dist/native/pdf-analysis-worker.mjs',bundle:true,platform:'node',format:'esm',target:'node22',packages:'external'})

await build({entryPoints:['src/files/literature-import-worker.ts'],outfile:'dist/native/literature-import-worker.mjs',bundle:true,platform:'node',format:'esm',target:'node22',packages:'external'})

await build({entryPoints:['src/files/pdf-export-worker.ts'],outfile:'dist/native/pdf-export-worker.mjs',bundle:true,platform:'node',format:'esm',target:'node22',packages:'external'})

await build({entryPoints:['src/project/analysis-summary-worker.ts'],outfile:'dist/native/analysis-summary-worker.mjs',bundle:true,platform:'node',format:'esm',target:'node22',packages:'external'})
