import { expect, it } from "vitest"
import { fileRowPaths, absoluteFilePath, fileAncestors, parentFilePath, relativeFilePath, browserWorkspacePath, toggleExpandedFiles, normalizeFilePath } from "../../src/ui/file-navigation.js"

it("复制相对于项目的路径，插入引用时跟随会话当前目录", () => {
  const project = "/home/dawn/project", cwd = project + "/data"
  expect(fileRowPaths(cwd + "/a.txt", project, cwd)).toEqual({ 相对: "data/a.txt", 绝对: cwd + "/a.txt", 插入: "@a.txt" })
  expect(fileRowPaths(project + "/README.md", project, cwd)).toEqual({ 相对: "README.md", 绝对: project + "/README.md", 插入: project + "/README.md" })
  expect(fileRowPaths("/elsewhere/report", project, cwd).相对).toBeUndefined()
  expect(fileRowPaths("data/a.txt", project).插入).toBe("@data/a.txt")
})

it("preserves literal backslashes and drive-like names on POSIX while normalizing Windows paths", () => {
  expect(normalizeFilePath("/work/project/run\\final.csv")).toBe("/work/project/run\\final.csv")
  expect(absoluteFilePath("run\\final.csv", "/work/project")).toBe("/work/project/run\\final.csv")
  expect(absoluteFilePath("C:\\result.csv", "/work/project")).toBe("/work/project/C:\\result.csv")
  expect(absoluteFilePath("a.csv", "/work/project\\")).toBe("/work/project\\/a.csv")
  expect(fileAncestors("/work/folder\\name").at(-1)).toEqual({ label: "folder\\name", path: "/work/folder\\name" })
  expect(absoluteFilePath("results\\a.csv", "C:\\Project")).toBe("C:/Project/results/a.csv")
  expect(absoluteFilePath("D:\\Other\\a.csv", "C:/Project")).toBe("D:/Other/a.csv")
})

it("maps canonical browser paths back to the original workspace, including macOS /var aliases", () => {
  expect(browserWorkspacePath("/private/var/proj", "/var/proj", "/var/proj", "/private/var/proj/data/a.csv")).toBe("data/a.csv")
  expect(browserWorkspacePath("/private/var/proj/session", "/var/proj/session", "/var/proj", "/private/var/proj/session/data/a.csv")).toBe("session/data/a.csv")
  expect(browserWorkspacePath("/private/var/other", "/var/other", "/var/proj", "/private/var/other/a.csv")).toBeUndefined()
  expect(toggleExpandedFiles(["results", "results/deep"], "/work/results", false, "/work")).toEqual([])
})

it("keeps POSIX roots and distinguishes sibling paths", () => {
  expect(parentFilePath("/")).toBeNull()
  expect(parentFilePath("/work/project/results/")).toBe("/work/project")
  expect(relativeFilePath("/work/project", "/work/project/results/a.png")).toBe("results/a.png")
  expect(relativeFilePath("/work/project", "/work/project-other/a.png")).toBeUndefined()
  expect(absoluteFilePath("results/a.png", "/work/project")).toBe("/work/project/results/a.png")
  expect(fileAncestors("/work/project")).toEqual([{ label: "/", path: "/" }, { label: "work", path: "/work" }, { label: "project", path: "/work/project" }])
})

it("handles Windows drive and UNC roots without depending on the host OS", () => {
  expect(parentFilePath("C:\\")).toBeNull()
  expect(parentFilePath("C:/data")).toBe("C:/")
  expect(parentFilePath("C:\\研究项目\\results")).toBe("C:/研究项目")
  expect(parentFilePath("//server/share")).toBeNull()
  expect(parentFilePath("//server/share/data")).toBe("//server/share")
  expect(relativeFilePath("C:\\Project", "c:/project/data.csv")).toBe("data.csv")
  expect(relativeFilePath("C:/Project", "D:/Project/a.csv")).toBeUndefined()
  expect(fileAncestors("//server/share/研究")[0]).toEqual({ label: "//server/share", path: "//server/share" })
  expect(absoluteFilePath("file.csv", "C:/")).toBe("C:/file.csv")
})
