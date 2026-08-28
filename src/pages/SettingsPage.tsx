import { useEffect, useMemo } from 'react'
import { Panel, Select } from '../components/Ui'
import { useInstances } from '../state/instances'
import { useProxyPreferences } from '../state/preferences'
import { useRuntime } from '../state/runtime'
import { formatBackendKind } from '../utils/format'
import { getCurrentMode, getDefaultGlobalMode, getModeOptions, isGlobalGroupName, isProxyGroup, isSingBoxBackend } from '../utils/proxy'
import { instanceBaseUrl } from '../utils/url'

export function SettingsPage() {
  const { activeInstance } = useInstances()
  const { preferences, setGlobalGroup, setGlobalMode } = useProxyPreferences()
  const runtime = useRuntime()

  const endpoint = useMemo(() => {
    if (!activeInstance) return '-'
    return instanceBaseUrl(activeInstance)
  }, [activeInstance])

  const groupOptions = useMemo(() => {
    const options = Object.values(runtime.proxies)
      .filter((proxy) => isProxyGroup(proxy) && !isGlobalGroupName(proxy.name))
      .map((proxy) => proxy.name)
    return preferences.globalGroup && !options.includes(preferences.globalGroup) ? [preferences.globalGroup, ...options] : options
  }, [preferences.globalGroup, runtime.proxies])
  const isSingBox = isSingBoxBackend(activeInstance?.kind, runtime.version)
  const modeOptions = getModeOptions(runtime.config)
  const globalMode = preferences.globalMode || getDefaultGlobalMode(runtime.config)

  useEffect(() => {
    if (isSingBox && activeInstance && !preferences.globalMode && globalMode) {
      setGlobalMode(globalMode)
    }
  }, [activeInstance, globalMode, isSingBox, preferences.globalMode, setGlobalMode])

  return (
    <div className="stack">
      <Panel title="Preferences">
        <div className="info-grid">
          <div>
            <span>Active endpoint</span>
            <strong>{endpoint}</strong>
          </div>
          <div>
            <span>Mode</span>
            <strong>{getCurrentMode(runtime.config) || '-'}</strong>
          </div>
          <div>
            <span>Polling</span>
                <strong>3s</strong>
          </div>
          <div>
            <span>API family</span>
            <strong>{formatBackendKind(activeInstance?.kind)}</strong>
          </div>
        </div>
      </Panel>

      {isSingBox ? (
        <Panel title="Global proxy mapping">
          <div className="settings-controls">
            <Select
              label="Global mode"
              value={globalMode}
              onChange={setGlobalMode}
              options={modeOptions.map((mode) => ({ value: mode, label: mode }))}
            />
            <Select
              label="Global group"
              value={preferences.globalGroup}
              onChange={setGlobalGroup}
              options={groupOptions.length ? [{ value: '', label: 'Not set' }, ...groupOptions.map((group) => ({ value: group, label: group }))] : [{ value: '', label: 'Not detected' }]}
            />
          </div>
        </Panel>
      ) : null}

    </div>
  )
}
