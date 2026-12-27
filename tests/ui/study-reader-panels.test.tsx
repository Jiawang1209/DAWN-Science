import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { PDFDocumentProxy } from "pdfjs-dist"
import { $lang } from "../../src/ui/i18n/index.js"
import { StudyPageText, StudyTranslation } from "../../src/ui/study/reader-panels.js"
import type { StudyPaper } from "../../src/ui/study/types.js"

vi.mock("../../src/ui/study/scan.js", () => ({
  recogniseScan: vi.fn(async (_doc, _page, _signal, ocr) => ocr("png"))
}))

const paper:StudyPaper = {
  id:"A",title:"Example",hasPdf:true,authors:"",abstract:"",doi:"",year:"",tags:[],createdAt:0,modified:0,
  pages:[{page:1, text:"first\n\nsecond",origin:"native"},{page:2,text:"third",origin:"native"}],
}
const language = $lang.get()
beforeEach(() => { $lang.set("zh") })
afterEach(() => { $lang.set(language) })

it("previews whole-page OCR before indexing and identifies corrected text separately", async () => {
  const onText = vi.fn(), onClip = vi.fn(), close = vi.fn()
  const result = {engine:"system" as const, lines:[{text:"OCR +0.05",rect:[0,0,1,.1] as [number,number,number,number],confidence:.7}]}
  const ocr = vi.fn(async () => result)
  render(<StudyPageText row={paper.pages[0]!} doc={{} as PDFDocumentProxy} ocr={ocr} onText={onText} onClip={onClip} close={close}/>)
  fireEvent.click(screen.getByRole("button",{name:"本机 OCR 当前页"}))
  const text = await screen.findByDisplayValue("OCR +0.05")
  expect(ocr).toHaveBeenCalledWith("png")
  expect(onText).not.toHaveBeenCalled()
  fireEvent.change(text,{target:{value:"OCR −0.05"}})
  fireEvent.click(screen.getByRole("button",{name:"采用这版文字"}))
  expect(onText).toHaveBeenCalledWith(1,"OCR −0.05","edited",result)
  expect(close).toHaveBeenCalledOnce()
})

it("does not replace existing text with an empty OCR result", async () => {
  const onText = vi.fn()
  render(<StudyPageText row={paper.pages[0]!} doc={{} as PDFDocumentProxy} ocr={async()=>({engine:"system",lines:[]})} onText={onText} onClip={vi.fn()} close={vi.fn()}/>)
  fireEvent.click(screen.getByRole("button",{name:"本机 OCR 当前页"}))
  await screen.findByRole("alert")
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(paper.pages[0]!.text)
  expect(onText).not.toHaveBeenCalled()
})

it("translates only the current page by default and keeps the original wording for each passage", async () => {
  const ask = vi.fn(async (_:string, material:string) => "译文-" + material), save = vi.fn()
  render(<StudyTranslation paper={paper} page={1} marks={[]} ask={ask} onClip={save} locate={vi.fn()}/>)
  expect(ask).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button",{name:"翻译 · 2"}))
  await waitFor(()=>expect(save).toHaveBeenCalledTimes(2))
  expect(ask.mock.calls.map(call => call[1])).toEqual(["first","second"])
  expect(save).toHaveBeenLastCalledWith({page:1,text:"second",note:"译文-second",kind:"translation"},"save")
})

it("discards a translation received after closing its pane", async () => {
  const save = vi.fn()
  const deferred = Promise.withResolvers<string>()
  const ask = vi.fn((_instruction:string,_material:string,_signal?:AbortSignal) => deferred.promise)
  const {unmount} = render(<StudyTranslation paper={paper} page={1} marks={[]} ask={ask} onClip={save} locate={vi.fn()}/>)
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"all"}})
  fireEvent.click(screen.getByRole("button",{name:"翻译 · 3"}))
  expect(ask).toHaveBeenCalledOnce()
  unmount()
  expect(ask.mock.calls[0]![2]?.aborted).toBe(true)
  await act(async()=>{ deferred.resolve("too late"); await deferred.promise })
  expect(save).not.toHaveBeenCalled()
})
