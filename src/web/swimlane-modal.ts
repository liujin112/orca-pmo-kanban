// Modal dialog for creating, editing, reordering, deleting, importing, and exporting
// user-configurable workstream swimlanes.
import { html, useEffect, useRef, useState } from '../vendor/preact.mjs'
import { t } from '../i18n'
import {
  parseSwimlanesJson,
  serializeSwimlanes,
  slugifyLaneId,
  SWIMLANE_COLORS,
  type SwimlaneColor
} from '../swimlanes'
import type { SwimlaneConfig } from '../protocol'

type DraftLane = {
  key: string
  id: string
  name: string
  color: SwimlaneColor
  bots: string[]
  keywordsText: string
}

function toDrafts(lanes: readonly SwimlaneConfig[]): DraftLane[] {
  return lanes.map((lane, index) => ({
    key: `${lane.id}-${index}`,
    id: lane.id,
    name: lane.name,
    color: (SWIMLANE_COLORS.includes(lane.color as SwimlaneColor)
      ? lane.color
      : SWIMLANE_COLORS[index % SWIMLANE_COLORS.length]) as SwimlaneColor,
    bots: [...lane.bots],
    keywordsText: (lane.keywords ?? []).join(', ')
  }))
}

function fromDrafts(drafts: readonly DraftLane[]): SwimlaneConfig[] {
  const used = new Set<string>()
  const out: SwimlaneConfig[] = []
  for (const draft of drafts) {
    const name = draft.name.trim()
    if (!name) continue
    const id = draft.id.trim() && !used.has(draft.id.trim()) ? draft.id.trim() : slugifyLaneId(name, used)
    used.add(id)
    const keywords = draft.keywordsText
      .split(/[,，\n]/)
      .map((part) => part.trim())
      .filter(Boolean)
    const lane: SwimlaneConfig = {
      id,
      name,
      color: draft.color,
      bots: draft.bots.map((b) => b.trim()).filter(Boolean)
    }
    if (keywords.length) lane.keywords = keywords
    out.push(lane)
  }
  return out
}

export function SwimlaneModal({
  lanes,
  discoveredBots,
  onSave,
  onClose
}: {
  lanes: readonly SwimlaneConfig[]
  discoveredBots: readonly string[]
  onSave: (next: SwimlaneConfig[]) => void
  onClose: () => void
}) {
  const strings = t().panel.swimlanes
  const [drafts, setDrafts] = useState<DraftLane[]>(() => toDrafts(lanes))
  const [customBotInput, setCustomBotInput] = useState<Record<string, string>>({})
  const [ioMode, setIoMode] = useState<'none' | 'export' | 'import'>('none')
  const [importText, setImportText] = useState('')
  const [ioMessage, setIoMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const exportRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const updateDraft = (index: number, patch: Partial<DraftLane>) =>
    setDrafts((list) => list.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)))

  const toggleBot = (index: number, bot: string) => {
    setDrafts((list) =>
      list.map((entry, at) => {
        if (at !== index) return entry
        const exists = entry.bots.some((b) => b.toLowerCase() === bot.toLowerCase())
        return {
          ...entry,
          bots: exists ? entry.bots.filter((b) => b.toLowerCase() !== bot.toLowerCase()) : [...entry.bots, bot]
        }
      })
    )
  }

  const addCustomBot = (index: number, key: string) => {
    const raw = (customBotInput[key] ?? '').trim()
    if (!raw) return
    setDrafts((list) =>
      list.map((entry, at) => {
        if (at !== index) return entry
        if (entry.bots.some((b) => b.toLowerCase() === raw.toLowerCase())) return entry
        return { ...entry, bots: [...entry.bots, raw] }
      })
    )
    setCustomBotInput((all) => ({ ...all, [key]: '' }))
  }

  const moveLane = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= drafts.length) return
    setDrafts((list) => {
      const copy = [...list]
      const [moved] = copy.splice(index, 1)
      copy.splice(target, 0, moved!)
      return copy
    })
  }

  const deleteLane = (index: number) => setDrafts((list) => list.filter((_, at) => at !== index))

  const addLane = () => {
    const seq = Date.now()
    const color = SWIMLANE_COLORS[drafts.length % SWIMLANE_COLORS.length]!
    setDrafts((list) => [
      ...list,
      {
        key: `new-${seq}`,
        id: '',
        name: '',
        color,
        bots: [],
        keywordsText: ''
      }
    ])
  }

  const exportedJson = serializeSwimlanes(fromDrafts(drafts))

  const copyExported = async () => {
    try {
      await navigator.clipboard.writeText(exportedJson)
      setIoMessage({ kind: 'ok', text: strings.copied })
    } catch {
      exportRef.current?.select()
      setIoMessage({ kind: 'ok', text: strings.copied })
    }
  }

  const saveExportedFile = async () => {
    try {
      await orca.files?.saveAs({
        suggestedName: 'pmo-swimlanes.json',
        mimeType: 'application/json',
        data: exportedJson
      })
    } catch {
      // ignore cancelled save dialogs
    }
  }

  const applyImport = () => {
    const parsed = parseSwimlanesJson(importText)
    if (parsed.error) {
      setIoMessage({ kind: 'error', text: parsed.error })
      return
    }
    setDrafts(toDrafts(parsed.lanes))
    setIoMessage({ kind: 'ok', text: strings.importApplied(parsed.lanes.length) })
    setIoMode('none')
  }

  const handleSave = () => {
    onSave(fromDrafts(drafts))
    onClose()
  }

  return html`<div
    class="modal-backdrop"
    onClick=${(event: MouseEvent) => {
      if (event.target === event.currentTarget) onClose()
    }}
  >
    <div class="modal" role="dialog" aria-modal="true" aria-label=${strings.modalTitle}>
      <div class="modal-head">
        <div>
          <h2 class="modal-title">${strings.modalTitle}</h2>
          <p class="muted modal-sub">${strings.modalSubtitle}</p>
        </div>
        <button class="icon-button" aria-label=${strings.close} title=${strings.close} onClick=${onClose}>✕</button>
      </div>

      <div class="modal-toolbar">
        <button class="quiet" onClick=${addLane}>+ ${strings.addLane}</button>
        <button
          class=${`quiet${ioMode === 'export' ? ' on' : ''}`}
          onClick=${() => {
            setIoMessage(null)
            setIoMode(ioMode === 'export' ? 'none' : 'export')
          }}
        >
          ${strings.exportJson}
        </button>
        <button
          class=${`quiet${ioMode === 'import' ? ' on' : ''}`}
          onClick=${() => {
            setIoMessage(null)
            if (ioMode !== 'import') setImportText(exportedJson)
            setIoMode(ioMode === 'import' ? 'none' : 'import')
          }}
        >
          ${strings.importJson}
        </button>
        ${
          drafts.length
            ? html`<button
                class="quiet"
                style="margin-left:auto"
                onClick=${() => {
                  setDrafts([])
                  setIoMessage(null)
                }}
              >
                ${strings.resetAuto}
              </button>`
            : null
        }
      </div>

      ${
        ioMessage
          ? html`<p class=${`note${ioMessage.kind === 'error' ? ' error' : ' ok'}`} role="status">${ioMessage.text}</p>`
          : null
      }
      ${
        ioMode === 'export'
          ? html`<div class="io-box">
              <textarea ref=${exportRef} class="io-textarea" readonly rows="7" value=${exportedJson}></textarea>
              <div class="io-actions">
                <button class="answer" onClick=${() => void copyExported()}>${strings.copyJson}</button>
                ${
                  typeof orca !== 'undefined' && orca.files?.saveAs
                    ? html`<button class="quiet" onClick=${() => void saveExportedFile()}>${strings.saveFile}</button>`
                    : null
                }
              </div>
            </div>`
          : null
      }
      ${
        ioMode === 'import'
          ? html`<div class="io-box">
              <textarea
                class="io-textarea"
                rows="7"
                placeholder=${strings.importPlaceholder}
                value=${importText}
                onInput=${(event: Event) => setImportText((event.target as HTMLTextAreaElement).value)}
              ></textarea>
              <div class="io-actions">
                <button class="answer" onClick=${applyImport}>${strings.applyImport}</button>
              </div>
            </div>`
          : null
      }

      <div class="modal-body">
        ${
          drafts.length === 0
            ? html`<div class="lane-empty-box">
                <p class="muted">${strings.emptyLanes}</p>
                <button class="answer" onClick=${addLane}>+ ${strings.addLane}</button>
              </div>`
            : drafts.map((draft, index) => {
                const knownSet = new Set(discoveredBots.map((b) => b.toLowerCase()))
                const extraBots = draft.bots.filter((b) => !knownSet.has(b.toLowerCase()))
                const chipPool = [...discoveredBots, ...extraBots]
                return html`<div class="lane-editor-card" key=${draft.key}>
                  <div class="lane-editor-top">
                    <div class="color-picker" role="group" aria-label=${strings.colorLabel}>
                      ${SWIMLANE_COLORS.map(
                        (c) =>
                          html`<button
                            type="button"
                            class=${`swatch lane-c-${c}${draft.color === c ? ' active' : ''}`}
                            aria-label=${c}
                            aria-pressed=${draft.color === c}
                            onClick=${() => updateDraft(index, { color: c })}
                          ></button>`
                      )}
                    </div>
                    <input
                      class="own lane-name-input"
                      type="text"
                      placeholder=${strings.laneNamePlaceholder}
                      value=${draft.name}
                      onInput=${(event: Event) =>
                        updateDraft(index, { name: (event.target as HTMLInputElement).value })}
                    />
                    <div class="lane-order-btns">
                      <button
                        class="icon-button small"
                        disabled=${index === 0}
                        title=${strings.moveUp}
                        aria-label=${strings.moveUp}
                        onClick=${() => moveLane(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        class="icon-button small"
                        disabled=${index === drafts.length - 1}
                        title=${strings.moveDown}
                        aria-label=${strings.moveDown}
                        onClick=${() => moveLane(index, 1)}
                      >
                        ↓
                      </button>
                      <button
                        class="icon-button small"
                        title=${strings.deleteLane}
                        aria-label=${strings.deleteLane}
                        onClick=${() => deleteLane(index)}
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  <div class="lane-field">
                    <span class="lane-field-label">${strings.botsLabel}</span>
                    ${
                      chipPool.length
                        ? html`<div class="bot-chip-grid">
                            ${chipPool.map((bot) => {
                              const picked = draft.bots.some((b) => b.toLowerCase() === bot.toLowerCase())
                              return html`<button
                                type="button"
                                class=${`bot-pick-chip${picked ? ' picked' : ''}`}
                                aria-pressed=${picked}
                                onClick=${() => toggleBot(index, bot)}
                              >
                                ${bot}
                              </button>`
                            })}
                          </div>`
                        : html`<p class="muted small">${strings.noBotsYet}</p>`
                    }
                    <div class="add-bot-row">
                      <input
                        class="own"
                        type="text"
                        placeholder=${strings.addBotPlaceholder}
                        value=${customBotInput[draft.key] ?? ''}
                        onInput=${(event: Event) =>
                          setCustomBotInput((all) => ({
                            ...all,
                            [draft.key]: (event.target as HTMLInputElement).value
                          }))}
                        onKeyDown=${(event: KeyboardEvent) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            addCustomBot(index, draft.key)
                          }
                        }}
                      />
                      <button type="button" class="quiet" onClick=${() => addCustomBot(index, draft.key)}>
                        ${strings.addBotButton}
                      </button>
                    </div>
                  </div>

                  <div class="lane-field">
                    <span class="lane-field-label">${strings.keywordsLabel}</span>
                    <input
                      class="own"
                      type="text"
                      placeholder=${strings.keywordsPlaceholder}
                      value=${draft.keywordsText}
                      onInput=${(event: Event) =>
                        updateDraft(index, { keywordsText: (event.target as HTMLInputElement).value })}
                    />
                  </div>
                </div>`
              })
        }
      </div>

      <div class="modal-foot">
        <button class="quiet" onClick=${onClose}>${strings.cancel}</button>
        <button class="answer" onClick=${handleSave}>${strings.save}</button>
      </div>
    </div>
  </div>`
}
