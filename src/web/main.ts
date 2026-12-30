// Sidebar panel entry: Orca wraps this module in an isolated frame. Preact renders the PMO Kanban UI.
import { html, render } from '../vendor/preact.mjs'
import { language, resolveLanguage, setLanguage } from '../i18n'
import type { ViewMode } from '../protocol'
import { App } from './app'
import { STYLES } from './style'

const style = document.createElement('style')
style.textContent = STYLES
document.head.append(style)

orca.on('theme', ({ colorScheme }) => document.documentElement.classList.toggle('light', colorScheme === 'light'))

const root = document.createElement('div')
document.body.append(root)

const VALID_VIEWS = new Set<ViewMode>(['inbox', 'lanes', 'pmo', 'overview', 'kanban', 'swimlanes'])

async function draw(): Promise<void> {
  const [langSetting, viewSetting, motion] = await Promise.all([
    orca.settings.get('language').catch(() => undefined),
    orca.settings.get('defaultView').catch(() => undefined),
    orca.settings.get('motion').catch(() => undefined)
  ])
  setLanguage(resolveLanguage(langSetting))
  const defaultView: ViewMode =
    typeof viewSetting === 'string' && VALID_VIEWS.has(viewSetting as ViewMode) ? (viewSetting as ViewMode) : 'inbox'
  render(html`<${App} key=${language()} surface="panel" defaultView=${defaultView} motion=${motion !== false} />`, root)
}

orca.settings.onDidChange(() => void draw())
void draw()
