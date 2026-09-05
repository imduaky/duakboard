import { Navigate } from 'react-router-dom'
import { NativeServices } from './SettingsPage'
import { useRuntime } from '../state/runtime'
import { useTranslation } from '../i18n'

export function ServicesPage() {
  const { t } = useTranslation()
  const runtime = useRuntime()
  // The selected API is authoritative. During the first probe the profile can
  // still be in its initial state, so do not redirect a native instance before
  // the runtime has had a chance to resolve its client.
  if (runtime.client?.instance.api === 'singbox') return <div className="stack services-page"><NativeServices runtime={runtime} /></div>
  if (runtime.status === 'idle' || runtime.status === 'connecting') return <div className="stack services-page"><div className="services-loading">{t('Connecting to sing-box API...')}</div></div>
  if (runtime.backendProfile.api !== 'singbox') return <Navigate to="/settings" replace />
  return <div className="stack services-page"><NativeServices runtime={runtime} /></div>
}
