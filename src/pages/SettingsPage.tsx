import { ChevronDown, Database, FileCog, Globe2, RefreshCw, RotateCcw, Search, ServerCog, Trash2, Upload, Wrench } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { JsonViewer } from '../components/JsonViewer'
import { Badge, Button, Input, Panel, Select, Toggle } from '../components/Ui'
import { useInstances } from '../state/instances'
import { useProxyPreferences } from '../state/preferences'
import { useRuntime } from '../state/runtime'
import { formatApiSurface, formatBackendKind } from '../utils/format'
import { getCurrentMode, getDefaultGlobalMode, getModeOptions, isGlobalGroupName, isProxyGroup } from '../utils/proxy'
import { instanceBaseUrl } from '../utils/url'
import { getCapabilitySince, getVisibleCapabilities, hasPanelCapability } from '../utils/capabilities'
import type { DNSQuery } from '../types'

function CapabilityList({ profile, version }: { profile: ReturnType<typeof useRuntime>['backendProfile']; version: string }) {
  const capabilities = getVisibleCapabilities(profile, version)
  const categories = [...new Set(capabilities.map((capability) => capability.category))]

  return (
    <div className="capability-groups">
      {categories.map((category) => (
        <section className="capability-group" key={category}>
          <div className="capability-group__label">{category}</div>
          <div className="capability-list">
            {capabilities.filter((capability) => capability.category === category).map((capability) => (
              <div className="capability-row" key={capability.id}>
                <strong>{capability.label}</strong>
                <code>{capability.endpoint}</code>
                <small>since {getCapabilitySince(capability, profile)}</small>
                {capability.panel && profile.api === 'clashapi' ? <Badge tone="good">Panel</Badge> : null}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function SettingsPage() {
  const { activeInstance } = useInstances()
  const { preferences, setGlobalGroup, setGlobalMode } = useProxyPreferences()
  const runtime = useRuntime()
  const [runningAction, setRunningAction] = useState('')
  const [feedback, setFeedback] = useState<{ key: string; tone: 'good' | 'bad'; text: string } | null>(null)
  const [dnsName, setDnsName] = useState('www.google.com')
  const [dnsType, setDnsType] = useState('A')
  const [dnsResult, setDnsResult] = useState<DNSQuery | null>(null)
  const [selectedDnsAnswer, setSelectedDnsAnswer] = useState<number | null>(null)
  const [configPath, setConfigPath] = useState('')
  const [configPayload, setConfigPayload] = useState('')
  const [upgradeChannel, setUpgradeChannel] = useState<'auto' | 'release' | 'alpha'>('auto')
  const [remoteStorage, setRemoteStorage] = useState<unknown>(null)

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
  const isSingBox = runtime.backendProfile.family === 'singbox'
  const modeOptions = getModeOptions(runtime.config)
  const globalMode = preferences.globalMode || getDefaultGlobalMode(runtime.config)
  const canConfig = hasPanelCapability(runtime.backendProfile, 'configs', runtime.version)
  const canDNS = hasPanelCapability(runtime.backendProfile, 'dns', runtime.version)
  const canCache = hasPanelCapability(runtime.backendProfile, 'cache', runtime.version)
  const canMaintenance = hasPanelCapability(runtime.backendProfile, 'maintenance', runtime.version)
  const canStorage = hasPanelCapability(runtime.backendProfile, 'storage', runtime.version)
  const canUIUpgrade = hasPanelCapability(runtime.backendProfile, 'ui-upgrade', runtime.version)

  useEffect(() => {
    if (isSingBox && runtime.backendProfile.api === 'clashapi' && activeInstance && !preferences.globalMode && globalMode) {
      setGlobalMode(globalMode)
    }
  }, [activeInstance, globalMode, isSingBox, preferences.globalMode, runtime.backendProfile.api, setGlobalMode])

  useEffect(() => {
    setRunningAction('')
    setFeedback(null)
    setDnsResult(null)
    setSelectedDnsAnswer(null)
    setConfigPath('')
    setConfigPayload('')
    setRemoteStorage(null)
  }, [activeInstance?.id])

  const runAction = async (key: string, action: () => Promise<unknown>, success: string, refresh = true) => {
    if (!runtime.client) return
    setRunningAction(key)
    setFeedback(null)
    try {
      await action()
      if (refresh) runtime.refresh()
      setFeedback({ key, tone: 'good', text: success })
    } catch (error) {
      setFeedback({ key, tone: 'bad', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setRunningAction('')
    }
  }

  const patchConfig = (patch: Record<string, unknown>, key: string) => {
    void runAction(key, () => runtime.client!.setConfig(patch), 'Configuration updated.')
  }

  const queryDNS = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = dnsName.trim()
    if (!name || !runtime.client) return
    void runAction('dns-query', async () => {
      const result = await runtime.client!.queryDNS({ name, type: dnsType.trim().toUpperCase() || 'A' })
      setDnsResult(result)
      setSelectedDnsAnswer(null)
    }, 'DNS query completed.', false)
  }

  const localStorageSnapshot = () => {
    const read = (key: string) => {
      try {
        return JSON.parse(localStorage.getItem(key) || 'null')
      } catch {
        return null
      }
    }
    return {
      source: 'duakboard',
      version: 1,
      theme: localStorage.getItem('duakboard.theme') || 'light',
      navOrder: read('duakboard.navOrder'),
      proxyPreferences: read('duakboard.proxyPreferences'),
    }
  }

  return (
    <div className="stack settings-page">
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
            <span>Backend</span>
            <strong>{formatBackendKind(activeInstance?.kind)}</strong>
          </div>
          <div>
            <span>API surface</span>
            <strong>{formatApiSurface(runtime.backendProfile.api, activeInstance?.kind)}</strong>
          </div>
        </div>
      </Panel>

      {isSingBox && runtime.backendProfile.api === 'clashapi' ? (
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

      {canConfig ? (
        <Panel title="Backend controls">
          <div className="settings-control-stack">
            <div className="settings-toggle-grid">
              <Toggle
                ariaLabel="Allow LAN"
                checked={Boolean(runtime.config?.['allow-lan'])}
                onChange={(checked) => patchConfig({ 'allow-lan': checked }, 'config-allow-lan')}
                icon={<Globe2 size={14} />}
              />
              <span>Allow LAN</span>
              <Toggle
                ariaLabel="IPv6"
                checked={runtime.config?.ipv6 !== false}
                onChange={(checked) => patchConfig({ ipv6: checked }, 'config-ipv6')}
                icon={<Globe2 size={14} />}
              />
              <span>IPv6</span>
              {runtime.config?.tun ? <>
                <Toggle
                  ariaLabel="TUN mode"
                  checked={Boolean(runtime.config.tun.enable)}
                  onChange={(checked) => patchConfig({ tun: { enable: checked } }, 'config-tun')}
                  icon={<ServerCog size={14} />}
                />
                <span>TUN mode</span>
              </> : null}
            </div>
            <div className="settings-form-grid">
              <Select
                label="Log level"
                value={String(runtime.config?.['log-level'] ?? 'info')}
                onChange={(value) => patchConfig({ 'log-level': value }, 'config-log-level')}
                options={['silent', 'error', 'warning', 'info', 'debug'].map((value) => ({ value, label: value }))}
              />
              <div className="settings-button-row">
                <Button icon={<RefreshCw size={14} />} disabled={runningAction === 'config-reload'} onClick={() => void runAction('config-reload', () => runtime.client!.reloadConfigs(), 'Configuration reloaded.')}>Reload config</Button>
                <Button icon={<Wrench size={14} />} disabled={runningAction === 'geo-update'} onClick={() => void runAction('geo-update', () => runtime.client!.updateGeoData(), 'Geo data update started.')}>Update Geo</Button>
              </div>
            </div>
            <details className="settings-disclosure">
              <summary>Update config file</summary>
              <div className="settings-form-grid">
                <Input label="Absolute path" value={configPath} onChange={setConfigPath} placeholder="/path/to/config.yaml" />
                <label className="field">
                  <span className="field__label">YAML or JSON payload</span>
                  <textarea className="field__control settings-textarea" value={configPayload} onChange={(event) => setConfigPayload(event.target.value)} placeholder="Leave empty to load the path" />
                </label>
              </div>
              <div className="settings-button-row">
                <Button
                  tone="primary"
                  icon={<FileCog size={14} />}
                  disabled={runningAction === 'config-update' || (!configPath.trim() && !configPayload.trim())}
                  onClick={() => void runAction('config-update', () => runtime.client!.updateConfigs({ path: configPath.trim(), payload: configPayload }), 'Configuration applied.')}
                >Apply configuration</Button>
              </div>
            </details>
          </div>
        </Panel>
      ) : null}

      {canDNS ? (
        <Panel title="DNS query">
          <form className="settings-inline-form" onSubmit={queryDNS}>
            <Input ariaLabel="Domain name" value={dnsName} onChange={setDnsName} placeholder="Domain name" />
            <Input ariaLabel="DNS record type" value={dnsType} onChange={setDnsType} placeholder="A" />
            <Button type="submit" icon={<Search size={14} />} disabled={runningAction === 'dns-query'}>Query</Button>
          </form>
          {dnsResult?.Answer?.length ? <div className="dns-result-list">
            {dnsResult.Answer.map((answer, index) => {
              const isSelected = selectedDnsAnswer === index
              const answerRaw = { ...dnsResult, Answer: [answer] }
              return <div className="dns-result-entry" key={`${answer.name}-${answer.type}-${answer.data}-${index}`}>
                <button
                  className={`dns-result ${isSelected ? 'is-selected' : ''}`}
                  type="button"
                  aria-expanded={isSelected}
                  onClick={() => setSelectedDnsAnswer((current) => current === index ? null : index)}
                >
                  <div><strong>{answer.name}</strong><small>TTL {answer.TTL} / TYPE {answer.type}</small></div>
                  <code>{answer.data}</code>
                  <ChevronDown className="dns-result__chevron" size={14} aria-hidden="true" />
                </button>
                {isSelected ? <JsonViewer className="settings-raw dns-result__raw" value={answerRaw} /> : null}
              </div>
            })}
          </div> : dnsResult ? <div className="settings-empty-inline">No DNS answers.</div> : null}
          {feedback?.key === 'dns-query' ? <div className={`settings-feedback settings-feedback--${feedback.tone}`} role="status">{feedback.text}</div> : null}
        </Panel>
      ) : null}

      {canCache ? (
        <Panel title="Cache">
          <div className="settings-button-row">
            <Button icon={<Trash2 size={14} />} disabled={runningAction === 'flush-fakeip'} onClick={() => void runAction('flush-fakeip', () => runtime.client!.flushFakeIP(), 'Fake-IP cache flushed.')}>Flush Fake-IP</Button>
            <Button icon={<Trash2 size={14} />} disabled={runningAction === 'flush-dns'} onClick={() => void runAction('flush-dns', () => runtime.client!.flushDNSCache(), 'DNS cache flushed.')}>Flush DNS cache</Button>
          </div>
        </Panel>
      ) : null}

      {canMaintenance || canUIUpgrade ? (
        <Panel title="Maintenance">
          <div className="settings-form-grid">
            {canMaintenance ? <Select label="Core update channel" value={upgradeChannel} onChange={(value) => setUpgradeChannel(value as typeof upgradeChannel)} options={[{ value: 'auto', label: 'Auto' }, { value: 'release', label: 'Release' }, { value: 'alpha', label: 'Alpha' }]} /> : <span />}
            <div className={`settings-button-row ${!canMaintenance ? 'settings-button-row--full' : ''}`}>
              {canMaintenance ? <>
                <Button icon={<RotateCcw size={14} />} tone="danger" disabled={runningAction === 'restart'} onClick={() => void runAction('restart', () => runtime.client!.restartCore(), 'Core restart requested.')}>Restart core</Button>
                <Button icon={<Upload size={14} />} disabled={runningAction === 'upgrade-core'} onClick={() => void runAction('upgrade-core', () => runtime.client!.upgradeCore(upgradeChannel), 'Core upgrade requested.')}>Upgrade core</Button>
              </> : null}
              {canUIUpgrade ? <Button icon={<Upload size={14} />} disabled={runningAction === 'upgrade-ui'} onClick={() => void runAction('upgrade-ui', () => runtime.client!.upgradeUI(), 'UI upgrade requested.')}>Upgrade UI</Button> : null}
            </div>
          </div>
        </Panel>
      ) : null}

      {canStorage ? (
        <Panel title="Dashboard storage">
          <div className="settings-button-row">
            <Button icon={<Database size={14} />} disabled={runningAction === 'storage-pull'} onClick={() => void runAction('storage-pull', async () => setRemoteStorage(await runtime.client!.getStorage()), 'Remote settings loaded.', false)}>Load remote</Button>
            <Button icon={<Upload size={14} />} disabled={runningAction === 'storage-push'} onClick={() => void runAction('storage-push', () => runtime.client!.setStorage(localStorageSnapshot()), 'Local settings uploaded.', false)}>Save local</Button>
            <Button icon={<Trash2 size={14} />} tone="danger" disabled={runningAction === 'storage-delete'} onClick={() => void runAction('storage-delete', () => runtime.client!.deleteStorage(), 'Remote settings deleted.', false)}>Delete remote</Button>
          </div>
          {remoteStorage !== null ? <JsonViewer className="settings-raw" value={remoteStorage} /> : null}
        </Panel>
      ) : null}

      {feedback && feedback.key !== 'dns-query' ? <div className={`settings-feedback settings-feedback--${feedback.tone}`} role="status">{feedback.text}</div> : null}

      {activeInstance ? (
        <Panel title="API capabilities">
          <CapabilityList profile={runtime.backendProfile} version={runtime.version} />
        </Panel>
      ) : null}

    </div>
  )
}
