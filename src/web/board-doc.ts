// Pure codec and three-way merge for `.pmoboard` files opened in the PMO Kanban custom editor.
import type { ViewMode } from '../protocol'

export type BoardDoc = {
  version: 1
  view: ViewMode
  showDone: boolean
}

export const DEFAULT_BOARD_DOC: BoardDoc = {
  version: 1,
  view: 'swimlanes',
  showDone: true
}

const VALID_VIEWS = new Set<ViewMode>(['inbox', 'lanes', 'pmo', 'overview', 'kanban', 'swimlanes'])

export function parseBoardDoc(text: string): BoardDoc {
  const trimmed = text.trim()
  if (!trimmed) return { ...DEFAULT_BOARD_DOC }
  try {
    const raw = JSON.parse(trimmed) as Record<string, unknown>
    const view =
      typeof raw?.view === 'string' && VALID_VIEWS.has(raw.view as ViewMode)
        ? (raw.view as ViewMode)
        : DEFAULT_BOARD_DOC.view
    const showDone = typeof raw?.showDone === 'boolean' ? raw.showDone : DEFAULT_BOARD_DOC.showDone
    return { version: 1, view, showDone }
  } catch {
    return { ...DEFAULT_BOARD_DOC }
  }
}

export function encodeBoardDoc(doc: BoardDoc): string {
  return `${JSON.stringify({ version: 1, view: doc.view, showDone: doc.showDone }, null, 2)}\n`
}

/** Three-way field merge for concurrent `.pmoboard` edits. */
export function mergeBoardDoc(base: BoardDoc, outside: BoardDoc, mine: BoardDoc): BoardDoc {
  return {
    version: 1,
    view: mine.view !== base.view ? mine.view : outside.view,
    showDone: mine.showDone !== base.showDone ? mine.showDone : outside.showDone
  }
}
