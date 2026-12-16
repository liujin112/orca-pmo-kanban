// Pure, render-independent 4-second undo & delivery queue used for Needs-you item answers and
// PMO proposal dispatches. Timers live outside Preact component state so background Phase B pushes
// (`board.done.changed`, `board.health.changed`, `board.changed`) never drop or reset active timers.
import type { BotItem } from '../protocol'

export const UNDO_MS = 4_000

export type DeliveryState = 'pending' | 'sending' | 'sent' | { error: string }

export type QueueEntry<Payload> = {
  state: DeliveryState
  payload: Payload
  questionId: string | null
}

/** Stable composite item key preventing collisions between local and paired-server item numbers. */
export function itemKey(item: Pick<BotItem, 'bot' | 'number'>): string {
  return `${item.bot}:${item.number}`
}

export type TimerApi = {
  setTimeout: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void
}

export type DeliveryResult = { ok: true } | { ok: false; reason: string }

export type UndoQueueOptions<Payload> = {
  undoMs?: number
  timers?: TimerApi
  onChange?: (entries: ReadonlyMap<string, QueueEntry<Payload>>) => void
  deliver: (key: string, payload: Payload) => Promise<DeliveryResult>
}

export function createUndoQueue<Payload>(options: UndoQueueOptions<Payload>) {
  const undoMs = options.undoMs ?? UNDO_MS
  const timerApi: TimerApi = options.timers ?? {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle)
  }

  const entries = new Map<string, QueueEntry<Payload>>()
  const handles = new Map<string, ReturnType<typeof setTimeout>>()

  const emit = () => {
    options.onChange?.(new Map(entries))
  }

  const clearTimer = (key: string) => {
    const handle = handles.get(key)
    if (handle !== undefined) {
      timerApi.clearTimeout(handle)
      handles.delete(key)
    }
  }

  async function execute(key: string): Promise<DeliveryResult> {
    clearTimer(key)
    const current = entries.get(key)
    if (!current || current.state === 'sending' || current.state === 'sent') {
      return { ok: false, reason: 'No pending delivery' }
    }
    const payload = current.payload
    entries.set(key, { ...current, state: 'sending' })
    emit()
    try {
      const result = await options.deliver(key, payload)
      const latest = entries.get(key)
      if (!latest || latest.payload !== payload) return result
      entries.set(key, {
        ...latest,
        state: result.ok ? 'sent' : { error: result.reason }
      })
      emit()
      return result
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure)
      const latest = entries.get(key)
      if (latest && latest.payload === payload) {
        entries.set(key, { ...latest, state: { error: reason } })
        emit()
      }
      return { ok: false, reason }
    }
  }

  return {
    /** Starts a 4-second undo countdown; ignored while the same key is already pending, sending, or sent. */
    schedule(key: string, payload: Payload, questionId: string | null = null): boolean {
      const existing = entries.get(key)
      if (existing && typeof existing.state === 'string') {
        // Allow re-scheduling if a brand-new question arrived after a previous sent answer
        const superseded =
          existing.state === 'sent' &&
          questionId !== null &&
          existing.questionId !== null &&
          existing.questionId !== questionId
        if (!superseded) return false
      }
      clearTimer(key)
      entries.set(key, { state: 'pending', payload, questionId })
      emit()
      const handle = timerApi.setTimeout(() => {
        void execute(key)
      }, undoMs)
      handles.set(key, handle)
      return true
    },

    /** Cancels a pending countdown cleanly before delivery begins. */
    undo(key: string): boolean {
      const existing = entries.get(key)
      if (!existing || existing.state !== 'pending') return false
      clearTimer(key)
      entries.delete(key)
      emit()
      return true
    },

    /** Cancels the countdown and delivers immediately. */
    sendNow(key: string): Promise<DeliveryResult> {
      return execute(key)
    },

    /** Reads the active entry for `key`, clearing an old `'sent'` state only if a newer question superseded it. */
    get(key: string, currentQuestionId: string | null = null): QueueEntry<Payload> | undefined {
      const entry = entries.get(key)
      if (!entry) return undefined
      if (
        entry.state === 'sent' &&
        currentQuestionId !== null &&
        entry.questionId !== null &&
        entry.questionId !== currentQuestionId
      ) {
        return undefined
      }
      return entry
    },

    /** Snapshot copy of all entries for Preact state updates. */
    snapshot(): ReadonlyMap<string, QueueEntry<Payload>> {
      return new Map(entries)
    },

    /** Count of currently pending timers (for tests & diagnostics). */
    pendingCount(): number {
      return handles.size
    },

    /** Cancels all pending timers (call only on full App teardown). */
    dispose(): void {
      for (const handle of handles.values()) timerApi.clearTimeout(handle)
      handles.clear()
    }
  }
}
