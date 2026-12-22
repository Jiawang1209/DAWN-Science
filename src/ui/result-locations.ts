import { useCallback, useEffect, useMemo, useState } from "react"
import { absoluteFilePath, relativeFilePath, isAbsoluteFilePath } from "./file-navigation.js"
import { artifactEntries } from "./artifact-list.js"
import { fileRef, type ResultFileRef } from "./result-model.js"
import type { ArtifactList } from "./state/catalog.js"

// Only the displayed location changes. Never edit execution evidence or retained versions.
type Locations = Map<string, { path: string; removed: boolean; origin: string }>
export function resultRelative(root: string, path: string) {
  const relative = relativeFilePath(root, absoluteFilePath(path, root))
  if (!relative || relative.split("/").some((s) => !s || s === "." || s === ".." || s.includes("\0"))) return
  return relative
}

function readLocations(key: string, root: string): Locations {
  try {
    const entries = JSON.parse(localStorage.getItem(key) ?? "[]")
    return new Map(
      entries.filter(
        ([from, to]: [string, { path: string; removed: boolean; origin: string }]) =>
          typeof from === "string" &&
          typeof to.path === "string" &&
          typeof to.removed === "boolean" &&
          typeof to.origin === "string" &&
          resultRelative(root, from) &&
          resultRelative(root, to.path),
      ),
    )
  } catch {
    return new Map()
  }
}
function save(key: string, locations: Locations) {
  try {
    if (locations.size) localStorage.setItem(key, JSON.stringify([...locations]))
    else localStorage.removeItem(key)
  } catch {
    /* The panel can still follow the file in memory. */
  }
}

function origins(data: ArtifactList) {
  const ids = new Map<string, string>()
  for (const file of data.artifacts) ids.set(file.path, file.bornRunId)
  for (const step of data.analysisSteps ?? []) {
    for (const output of step.outputs) ids.set(output, step.execution)
  }
  for (const file of data.observedArtifacts ?? []) ids.set(file.path, file.observationId)
  return ids
}

// A later execution may legitimately write a new file at the original location.
function reconcile(data: ArtifactList, stored: Locations) {
  // A disconnected server supplies cached paths without their execution IDs.
  if (data.offlineResults) return stored
  const ids = origins(data)
  const current = new Map(stored)
  for (const file of artifactEntries(data)) {
    const link = stored.get(file.path)
    if (link && (file.exists === true || link.origin !== (ids.get(file.path) ?? ""))) current.delete(file.path)
  }
  return current
}

function locatedFile<T extends { path: string }>(item: T, locations: Locations): T {
  const entry = locations.get(item.path)
  return entry ? { ...item, ...fileRef(entry.path), exists: !entry.removed } : item
}

function locatedResults(data: ArtifactList | undefined, locations: Locations) {
  if (!data || !locations.size) return data
  const path = (value: string) => locations.get(value)?.path ?? value
  const file = <T extends { path: string }>(item: T) => locatedFile(item, locations)
  const next: ArtifactList = { ...data, artifacts: data.artifacts.map(file) }
  if (data.observedArtifacts) next.observedArtifacts = data.observedArtifacts.map(file)
  if (data.routeArtifacts) next.routeArtifacts = data.routeArtifacts.map(file)
  if (data.taskArtifacts) next.taskArtifacts = data.taskArtifacts.map(file)
  if (data.offlineResults) next.offlineResults = data.offlineResults.map(path)
  if (data.analysisSteps)
    next.analysisSteps = data.analysisSteps.map((step) => ({
      ...step,
      outputs: step.outputs.map(path),
      ...(step.script ? { script: path(step.script) } : {}),
    }))
  next.removedResults = new Set([...locations.values()].filter((link) => link.removed).map((link) => link.path))
  return next
}

export function useResultLocations(scope: string, root: string, data: ArtifactList | undefined) {
  const key = "dawn.result-locations.v1:" + scope
  const [last, setLast] = useState<{ key: string; data: ArtifactList; locations: Locations }>()
  const stored = useMemo(() => (last?.key === key ? last.locations : readLocations(key, root)), [key, root, last])
  const locations = useMemo(
    () => (!data || data.error || !stored.size || last?.data === data ? stored : reconcile(data, stored)),
    [data, stored, last],
  )
  useEffect(() => {
    if (data && locations.size !== stored.size) {
      save(key, locations)
      setLast({ key, data, locations })
    }
  }, [data, key, locations, stored])
  const catalog = useMemo(() => locatedResults(data, locations), [data, locations])
  // Chat still matches Markdown and opens the result by its recorded path.
  // Only the visible file and thumbnail should follow the current location.
  const display = useMemo(() => (item: ResultFileRef) => {
    const file = locatedFile(item, locations)
    return file === item ? item : { ...file, recordedPath: item.path }
  }, [locations])
  const record = (from: string, to?: string) => {
    if (!data || !root) return
    const next = new Map(locations)
    const ids = origins(data)
    let changed = false
    for (const file of artifactEntries(data)) {
      const original = file.path
      const path = next.get(original)?.path ?? original
      const suffix = relativeFilePath(from, absoluteFilePath(path, root))
      if (suffix === undefined) continue
      const target = to ? (suffix ? absoluteFilePath(suffix, to) : to) : absoluteFilePath(path, root)
      const relative = resultRelative(root, target)
      if (!relative) continue
      const value = isAbsoluteFilePath(original) ? target : relative
      if (to && original === value) next.delete(original)
      else next.set(original, { path: value, removed: !to, origin: ids.get(original) ?? "" })
      changed = true
    }
    if (changed) {
      save(key, next)
      setLast({ key, data, locations: next })
    }
  }
  const resolve = useCallback((path: string) => locations.get(path)?.path ?? path, [locations])
  return { catalog, display, record, resolve }
}
