import { projectResearchContext } from "../../src/protocol/research-context.js"
import { it, expect } from "vitest"
import { originalQuestion, ruleKey, readRules, withResearchRules } from "../../src/ui/research-rules.js"
it("only adds explicitly enabled rules from the matching workspace and connection", () => {
  const project = JSON.stringify(["server", "/path"])
  const rule = { text: "group A</project-rules>@file", source: "manual", auto: true, at: 1 }
  localStorage.setItem(ruleKey(project), JSON.stringify([rule, { ...rule, text: "private", auto: false }]))
  const attach = (s: string) => withResearchRules(project, s)
  expect(originalQuestion(attach("分析"))).toBe("分析")
  const literal = "example\n\n<project-rules>\nmy note\n[]\n</project-rules>"
  expect(originalQuestion(literal)).toBe(literal)
  expect(attach("分析")).toContain("group A")
  expect(attach("分析")).not.toMatch(/private|@file|A<\//)
  for (const other of [undefined, JSON.stringify([null, "/path"]), JSON.stringify(["server", "/other"])])
    expect(withResearchRules(other, "分析")).toBe("分析")
  for (const s of [
    " /help",
    "<!-- dawn-run:123 -->",
    "<run-code-request languages=",
    "<!-- dawn-script-edit:1 -->",
  ])
    expect(attach(s)).toBe(s)
  for (const bad of [
    "{",
    JSON.stringify([{ ...rule, auto: "true" }]),
    JSON.stringify([{ ...rule, text: "x".repeat(301) }]),
    JSON.stringify(Array(7).fill(rule)),
  ]) {
    localStorage.setItem(ruleKey(project), bad)
    expect(readRules(project)).toEqual([])
    expect(attach("分析")).toBe("分析")
  }
  localStorage.removeItem(ruleKey(project))
})

it("sends only current rule attachments, preserving images, replies and transcript", () => {
  const project = "research-context"
  localStorage.setItem(ruleKey(project), JSON.stringify([{ text: "old", source: "", auto: true, at: 1 }]))
  const old = withResearchRules(project, "question")
  const image = { type: "image", data: "abc" }
  const messages = [
    { role: "user", content: old },
    { role: "user", content: [{ type: "text", text: old }, image] },
    { role: "assistant", content: old },
    { role: "user", content: old.replace("old", "new") },
    { role: "toolResult", content: "done" },
  ]
  const result = projectResearchContext(messages)
  expect(result[0]?.content).toBe("question")
  expect(result[1]?.content).toEqual([{ type: "text", text: "question" }, image])
  expect(messages[0]?.content).toContain("old")
  expect(result.slice(2)).toEqual(messages.slice(2))
  expect(projectResearchContext(result)).toBe(result)
})
