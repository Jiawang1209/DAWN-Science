import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// The feature that owns a task keeps its state, cancellation and consent flow.
// Only the controls move into the discussion column of the literature window.
export const DiscussionSlot = createContext<HTMLDivElement | null | undefined>(undefined)

export function DiscussionTools({ children, result = false }: { children: ReactNode; result?: boolean }) {
  const target = useContext(DiscussionSlot)
  if (result || target === undefined) return children
  return target && createPortal(children, target)
}
