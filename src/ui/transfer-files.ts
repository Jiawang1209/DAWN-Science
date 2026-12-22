// DataTransfer.files 与 items 是同一批文件的两种视图。优先取 FileList，
// 仅在没有图片时回退到 items，避免把不同目录下同名同大小的图片合并。
export function pictureFiles(data: DataTransfer | null): File[] {
  if (!data) return []
  const pictures = Array.from(data.files ?? []).filter(file => file.type.startsWith("image/"))
  if (pictures.length) return pictures
  return Array.from(data.items ?? [])
    .filter(item => item.kind === "file")
    .map(item => item.getAsFile())
    .filter((file): file is File => !!file && file.type.startsWith("image/"))
}

// 只排除应用自身向外拖拽时生成的临时副本，同名外部文件仍然接收。
export function externalDropFile(file: File) {
  return !window.dawn?.isDragExport?.(file)
}
