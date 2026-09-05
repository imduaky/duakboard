import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { InstancesProvider } from './state/instances'
import { PreferencesProvider } from './state/preferences'
import { RuntimeProvider } from './state/runtime'
import { I18nProvider } from './i18n'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <InstancesProvider>
        <PreferencesProvider>
          <RuntimeProvider>
            <App />
          </RuntimeProvider>
        </PreferencesProvider>
      </InstancesProvider>
    </I18nProvider>
  </React.StrictMode>,
)
