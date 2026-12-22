import { fileRef, type ResultFileRef } from './result-model.js'
import type { Artifact, RouteArtifact } from '../protocol/index.js'
import type { ArtifactList } from './state/catalog.js'

/** Recorded paths in the same order as the chat card, before file moves. */
export type ArtifactTurn = { paths: string[]; unknownCount: number }
export type OpenArtifact = (path: string, turn?: ArtifactTurn) => void

export type DisplayedArtifact = ResultFileRef | import('../protocol/task-artifacts.js').TaskArtifact | Artifact | RouteArtifact | import('../protocol/entities.js').ObservedArtifact

/** 展示时合并，生成事实仍只在 artifacts 中，不给路线引用捏造 Run。 */
export function artifactEntries(data: ArtifactList | undefined): DisplayedArtifact[] {
  const entries = new Map<string, DisplayedArtifact>()
  for (const file of data?.artifacts ?? []) entries.set(file.path, file)
  for (const file of data?.observedArtifacts ?? []) if (!entries.has(file.path)) entries.set(file.path,file)
  for (const file of data?.routeArtifacts ?? []) if (!entries.has(file.path)) entries.set(file.path, file)
  for(const file of data?.taskArtifacts??[])if(!entries.has(file.path))entries.set(file.path,file)
  // The verified analysis ledger also records server outputs absent from the local file probe.
  for (const step of data?.analysisSteps ?? []) {
    for (const path of [...step.outputs, ...(step.script ? [step.script] : [])]) {
      if (!entries.has(path)) entries.set(path, fileRef(path))
    }
  }
  for (const path of data?.offlineResults ?? []) if (!entries.has(path)) entries.set(path,fileRef(path))
  for (const path of data?.removedResults ?? []) {
    const entry=entries.get(path)
    if(entry)entries.set(path,{...entry,exists:false})
  }
  return [...entries.values()]
}
