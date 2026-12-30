// Wide main-area `.pmoboard` custom editor entry: shares the exact live worker data via
// `orca.plugin.request` and `orca.plugin.on`, while syncing board view preferences with the file.
import { html, render } from '../vendor/preact.mjs'
import { language, resolveLanguage, setLanguage } from '../i18n'
import { App } from './app'
import { DEFAULT_BOARD_DOC, encodeBoardDoc, mergeBoardDoc, parseBoardDoc, type BoardDoc } from './board-doc'
import { STYLES } from './style'

document.documentElement.classList.add('wide-editor')

const style = document.createElement('style')
style.textContent = STYLES
document.head.append(style)

orca.on('theme', ({ colorScheme }) => document.documentElement.classList.toggle('light', colorScheme === 'light'))

const root = document.createElement('div')
document.body.append(root)

let currentDoc: BoardDoc = { ...DEFAULT_BOARD_DOC }
let sessionChange: ((next: BoardDoc) => void) | null = null

async function draw(): Promise<void> {
  const [langSetting, motion] = await Promise.all([
    orca.settings.get('language').catch(() => undefined),
    orca.settings.get('motion').catch(() => undefined)
  ])
  setLanguage(resolveLanguage(langSetting))
  render(
    html`<${App}
      key=${language()}
      surface="editor"
      defaultView=${currentDoc.view}
      initialShowDone=${currentDoc.showDone}
      motion=${motion !== false}
      onSurfaceStateChange=${(next: { view: BoardDoc['view']; showDone: boolean }) => {
        currentDoc = { version: 1, view: next.view, showDone: next.showDone }
        sessionChange?.(currentDoc)
      }}
    />`,
    root
  )
}

async function boot(): Promise<void> {
  if (orca.document?.session) {
    try {
      const session = await orca.document.session<BoardDoc>({
        decode: (content) => (content.kind === 'text' ? parseBoardDoc(content.text) : { ...DEFAULT_BOARD_DOC }),
        encode: (doc) => ({ kind: 'text', text: encodeBoardDoc(doc) }),
        merge: (base, outside, mine) => mergeBoardDoc(base, outside, mine)
      })
      currentDoc = session.value
      sessionChange = (next) => session.change(next)
      session.onReplace((next) => {
        currentDoc = next
        void draw()
      })
    } catch {
      // Fall back to default view state if document session is unavailable
    }
  }
  await draw()
}

orca.settings.onDidChange(() => void draw())
void boot()
