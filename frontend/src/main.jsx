import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { SideProvider } from './shell/SidePanel'
import './theme'
import './styles/ledger.css'
import './styles/pollock.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <SideProvider>
      <App />
    </SideProvider>
  </React.StrictMode>
)
