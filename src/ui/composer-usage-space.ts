import { useEffect, useState } from "react"
import { atom } from "nanostores"
import { useStore } from "@nanostores/react"

// 只同步当前可见输入卡下方的占位高度，不共享任何会话统计。
const heights = new Map<HTMLElement, number>()
const $height = atom(0)
const update = () => $height.set(Math.max(0, ...heights.values()))

/** 测量内容本身，避免把同步后的 min-height 再读回来形成反馈。 */
export function useComposerUsageSpace() {
  const [el, ref] = useState<HTMLElement | null>(null)
  const height = useStore($height)
  useEffect(() => {
    if (!el) return
    const measure = () => {
      heights.set(el, Math.ceil(el.getBoundingClientRect().height))
      update()
    }
    measure()
    // 统计换行会同时改变两个会话区的高度。下一帧再同步，避免在尺寸通知中
    // 触发布局回写，导致浏览器跳过同一轮中对话区的 ResizeObserver 通知。
    let frame: number | undefined
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => {
      if (frame !== undefined) return
      frame = requestAnimationFrame(() => {
        frame = undefined
        measure()
      })
    })
    observer?.observe(el)
    return () => {
      observer?.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
      heights.delete(el)
      update()
    }
  }, [el])
  return { ref, height }
}
