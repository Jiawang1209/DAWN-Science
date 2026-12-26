import { useFigureMenu } from "./figure-menu.js"
import { useImageInspection } from "./image-inspection.js"
import { fileMenuKey } from "./file-tool-menu.js"
import {PdfFilePreview} from './pdf-file-preview.js'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './primitives.js'
import { PreviewCloseButton } from './preview-close-button.js'
import { 图片文件图标, 返回图标, 下载图标, 关闭图标, 放大预览图标, 外部打开图标, 文件夹描边图标 } from './icons.js'
import { t, tf } from './i18n/index.js'
import type { FileContent } from './files.js'

type VisualContent = Extract<FileContent, { kind: 'image' | 'pdf' }>
export type PreviewNavigation = { fileMenu?: React.ReactNode; menuProps?: import("./figure-menu.js").FigureMenuProps | undefined; onAttach?: (() => void) | undefined; onBack: () => void; onLocate: () => void }
export function VisualFilePreview({ path, content, onOpenExternally, onDownload, onDelete, 进废纸篓, navigation, fitContainer = false, onClosePreview, onLocate }: {
  onLocate?: (() => void) | undefined
  path: string; content: VisualContent; onOpenExternally?: ((path: string) => void) | undefined
  onDownload?: ((path: string) => void) | undefined
  onDelete?: ((path: string) => void) | undefined
  进废纸篓?: boolean | undefined
  navigation?: PreviewNavigation | undefined
  fitContainer?: boolean
  onClosePreview?: (() => void) | undefined
}) {
  const figureMenu = useFigureMenu()
  const [failed,setFailed] = useState<VisualContent>()
  const [expanded, setExpanded] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuRoot = useRef<HTMLDivElement>(null)
  const inspection = useImageInspection()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const name = path.split(/[\\/]/).pop() ?? path
  useEffect(() => { if (expanded) dialog.current?.showModal() }, [expanded])
  useEffect(() => { setExpanded(false); setMenu(false) }, [path])
  useEffect(() => {
    if (!menu) return
    menuRoot.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    const outside = (e: PointerEvent) => { if (!menuRoot.current?.contains(e.target as Node)) setMenu(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [menu])
  const open = (button: HTMLButtonElement) => {
    trigger.current = button
    inspection.fit()
    setExpanded(true)
  }
  const close = () => { dialog.current?.close(); setExpanded(false); trigger.current?.focus({ preventScroll: true }) }
  if (content.kind === 'pdf') return <PdfFilePreview path={path} base64={content.base64} range={content.range} onOpenExternally={onOpenExternally} onClosePreview={onClosePreview} onDownload={onDownload} onLocate={onLocate} onDelete={onDelete} navigation={navigation} 进废纸篓={进废纸篓}/>
  const source = `data:${content.mediaType};base64,${content.base64}`
  const image = (full = false) => failed === content
    ? <span role="alert" className="caveat">{t("图片解码失败")}</span>
    : <img onError={() => setFailed(content)} className="preview-img" src={source} alt={tf("预览：{0}", path)}
        draggable={full ? false : undefined} style={full ? inspection.style : undefined} />
  return <div className="preview visual-preview image-preview">
    <header className="preview-head visual-preview-head">
      {navigation ? <Button variant="ghost" size="icon" aria-label={t("回到清单")} onClick={navigation.onBack}><返回图标 /></Button> : null}
      <span className="visual-file-icon"><图片文件图标 /></span>
      <span className="name" title={path}>{name}</span>
      <div className="visual-preview-actions">
        {onLocate ? <Button variant="ghost" size="icon" aria-label={t("打开所在目录")} onClick={onLocate}><文件夹描边图标 /></Button> : null}
        <Button variant="ghost" size="icon" aria-label={t("放大预览")} disabled={failed === content} onClick={event => open(event.currentTarget)}><放大预览图标 /></Button>
        {onOpenExternally ? <Button variant="ghost" size="icon" aria-label={t("用系统程序打开")} onClick={() => onOpenExternally(path)}><外部打开图标 /></Button> : null}
        {onDownload ? <Button variant="ghost" size="icon" aria-label={t("下载")} onClick={() => onDownload(path)}><下载图标 /></Button> : null}
        {navigation?.fileMenu ?? (navigation || onDelete ? <div className="visual-preview-more" ref={menuRoot}>
          <Button variant="ghost" size="icon" aria-label={t("文件操作")} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(v => !v)}>⋯</Button>
          {menu ? <div className="visual-preview-menu" role="menu" onKeyDown={event => fileMenuKey(event, () => {
            setMenu(false)
            menuRoot.current?.querySelector<HTMLButtonElement>("button")?.focus()
          })}>
            {navigation ? <Button variant="ghost" size="sm" role="menuitem" onClick={() => { setMenu(false); navigation.onLocate() }}>{t("在文件里定位")}</Button> : null}
            {onDelete ? <Button variant="ghost" size="sm" role="menuitem" onClick={() => { setMenu(false); onDelete(path) }}>{进废纸篓 ? t("移到废纸篓") : t("永久删除")}</Button> : null}
          </div> : null}
        </div> : null)}
        {onClosePreview ? <PreviewCloseButton onClose={onClosePreview} /> : null}
      </div>
    </header>
    {figureMenu.menu}
    <Button {...(navigation?.menuProps ?? figureMenu.bind(navigation?.onAttach))} variant="ghost" size="inline" className="visual-preview-stage image-zoom" aria-label={tf("放大图片 {0}", name)}
      disabled={failed === content} onClick={event => open(event.currentTarget)}>{image()}</Button>
    {expanded ? createPortal(<dialog ref={dialog} className="visual-preview-dialog image-preview-dialog" aria-label={name} onKeyDown={inspection.onKeyDown} onCancel={e => { e.preventDefault(); close() }} onClick={e => { if (e.target === e.currentTarget) close() }}>
      <header>
        <span title={path}>{name}</span>
        <div className="kernel-plot-actions">
          {inspection.controls}
          <Button variant="ghost" size="icon" aria-label={t("关闭预览")} onClick={close}><关闭图标 /></Button>
        </div>
      </header>
      <div className={`visual-preview-stage${inspection.original ? " image-original" : ""}`} {...inspection.stage}
        {...(navigation?.menuProps ?? figureMenu.bind(navigation?.onAttach && (() => { close(); navigation.onAttach?.() })))}>{image(true)}</div>
    </dialog>, document.body) : null}
  </div>
}
