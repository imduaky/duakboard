import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { InstancesProvider } from './state/instances'
import { PreferencesProvider } from './state/preferences'
import { RuntimeProvider } from './state/runtime'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <InstancesProvider>
      <PreferencesProvider>
        <RuntimeProvider>
          <App />
        </RuntimeProvider>
      </PreferencesProvider>
    </InstancesProvider>
  </React.StrictMode>,
)
