import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { createIndexedDbRepository } from './persistence/indexedDbRepository'
import { startPersistence } from './state/persistenceCommands'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element #root not found')

// The composition root: the one place that chooses where projects are stored. Everything else
// receives the repository through `startPersistence`. The editor is locked until it finishes.
void startPersistence(createIndexedDbRepository())

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
