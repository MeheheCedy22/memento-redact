import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { applyStoredTheme } from './theme'
import './styles.css'

applyStoredTheme()

// The demo build loads the redaction before the first render; the normal build leaves this branch and demo.ts out.
const ready = import.meta.env.MODE === 'demo' ? import('./demo').then((m) => m.install()) : Promise.resolve()

void ready.then(() =>
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  ),
)
