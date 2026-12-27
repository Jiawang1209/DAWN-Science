import { describe, expect, it } from "vitest"
import { pageNumber, pageMarks, pageScale, pageParagraphs, pairedPassages, readerPages, searchPages } from "../../src/ui/study/reader-model.js"
import { pageLayout } from "../../src/ui/pdf-reading-model.js"
import type { StudyMark, StudyPage } from "../../src/ui/study/types.js"

const pages: StudyPage[] = [
  { page: 1, text: "Treatment 1.25\n\np < 0.05", origin: "native" },
  { page: 2, text: "Treatment 12.5\n\np > 0.05", origin: "ocr" },
]
const mark: StudyMark = { id: "1", paperId: "A", kind: "highlight", createdAt: 0, text: "Treatment 1.25", page: 1, rects: [[0,0,1,.1]] }

describe("independent document panes", () => {
  it("opens a dock tab on its saved page without decoding hidden pages", () => {
    const layout = pageLayout(20, 800, new Map())
    expect(readerPages(layout, undefined, 600, 13, true)).toEqual({ start: 12, end: 12 })
    expect(readerPages(layout, 12 * 812 + 400, 600, 13, true)).toEqual({ start: 12, end: 13 })
    expect(readerPages(layout, 12 * 812 + 400, 600, 13, false)).toEqual({ start: 11, end: 14 })
  })
  it("fills the bottom of a zoomed-out dock with earlier pages and respects mixed heights", () => {
    const layout = pageLayout(20, 320, new Map([[19, 180]]))
    expect(readerPages(layout, undefined, 600, 20, true)).toEqual({ start: 17, end: 19 })
    expect(readerPages(layout, layout.offsets[18], 165, 19, true)).toEqual({ start: 18, end: 18 })
  })
  it("keeps case from the original text and distinguishes numeric signs and punctuation", () => {
    expect(searchPages(pages, " treatment  1.25 ")).toEqual([{page: 1, quote: "Treatment 1.25"}])
    expect(searchPages(pages, "p > 0.05")).toEqual([{page: 2, quote: "p > 0.05"}])
    expect(searchPages(pages, " ")).toEqual([])
  })
  it("separates annotations by paper, including side by side views", () => {
    const annotations = pageMarks("A", [mark, {...mark,paperId:"B"}, {...mark,kind:"translation"}])
    expect(annotations.get(1)).toHaveLength(1)
    expect(annotations.get(1)?.[0]?.kind).toBe("highlight")
  })
  it("supports whole-page fit and leaves an invalid page input in place", () => {
    expect(pageScale({width: 600, height: 900}, {width:624,height:474}, true, 1)).toBe(.5)
    expect(pageNumber("", 5, 21)).toBe(5)
    expect(pageNumber("1e3", 5, 21)).toBe(5)
    expect(pageNumber(22, 5, 21)).toBe(21)
  })
  it("only reuses translations whose source still agrees with the latest page", () => {
    const translated: StudyMark = {...mark, kind:"translation", note:"处理组"}
    const rows = pairedPassages(pages, "A", [translated])
    expect(rows).toHaveLength(4)
    expect(rows.map(row=>row.translation)).toEqual(["处理组", undefined, undefined, undefined])
    expect(pairedPassages([{...pages[0]!, text:"Treatment 1.26"}], "A", [translated])[0]?.translation).toBeUndefined()
    expect(pairedPassages(pages, "B", [translated])[0]?.translation).toBeUndefined()
  })
  it("handles long tables without dropping tails or splitting emoji in half", () => {
    const text = "a".repeat(3199) + "🧫" + "b".repeat(3900)
    const blocks = pageParagraphs(text)
    expect(blocks.join("")).toBe(text)
    expect(blocks[1]?.startsWith("🧫")).toBe(true)
    expect(Math.max(...blocks.map(b=>b.length))).toBeLessThanOrEqual(3200)
  })
})
