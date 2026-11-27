/**
 * How each element type is shown in the UI: its icon and its label.
 *
 * Display concerns live here (src/ui), not in src/domain, because the domain layer
 * must stay free of UI libraries. Using `Record<ElementType, …>` means TypeScript
 * reports an error here if a new element type is added and this table is forgotten.
 */
import { Circle, MousePointerClick, Square, Type, type LucideIcon } from 'lucide-react'
import type { ElementType } from '../domain/types'

interface ElementMeta {
  icon: LucideIcon
  label: string
}

export const ELEMENT_META: Record<ElementType, ElementMeta> = {
  text: { icon: Type, label: 'Text' },
  rectangle: { icon: Square, label: 'Rectangle' },
  circle: { icon: Circle, label: 'Circle' },
  button: { icon: MousePointerClick, label: 'Button' },
}

/** Order shown in the toolbox. */
export const TOOLBOX_ORDER: readonly ElementType[] = ['text', 'rectangle', 'circle', 'button']
