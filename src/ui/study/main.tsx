import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from '../ErrorBoundary.js'
import { loadTheme } from '../state/theme.js'
import { loadAccent } from '../state/accent.js'
import { loadLang } from '../i18n/index.js'
import '../styles.css'
import '../preview-surfaces.css'
import '../research-surfaces.css'
import './study.css'
import '../session-layout.css'
import './pane-layout.css'
import { StudyWorkspace } from './workspace.js'
loadTheme()
loadAccent()
loadLang()
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <StudyWorkspace />
  </ErrorBoundary>,
)
