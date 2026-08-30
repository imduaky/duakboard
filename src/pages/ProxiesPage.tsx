import { CircleDot, ChevronDown, Gauge, GitBranch, LoaderCircle, RefreshCw, Trash2, Unplug, Zap } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, EmptyState, IconButton, Input, Panel, Toggle, ToolbarItem, TopbarPortal } from '../components/Ui'
import { useInstances } from '../state/instances'
import { useProxyPreferences } from '../state/preferences'
import { useRuntime } from '../state/runtime'
import type { ProxyNode, ProxyProvider } from '../types'
import { formatLatency } from '../utils/format'
import { findGlobalGroup, getCurrentMode, getDefaultGlobalMode, getNodeLatency, isGlobalGroupName, isProxyGroup, isSingBoxBackend } from '../utils/proxy'
import { readStorage, writeStorage } from '../utils/storage'
import { hasPanelCapability } from '../utils/capabilities'

const TEST_URL = 'https://www.gstatic.com/generate_204'

function nodeFor(runtime: ReturnType<typeof useRuntime>, name: string) {
  if (runtime.proxies[name]) return runtime.proxies[name]
  for (const provider of Object.values(runtime.providers)) {
    const node = provider.proxies.find((item) => item.name === name)
    if (node) return node
  }
  return undefined
}

function latencyTone(value?: number) {
  if (value == null || value <= 0) return 'neutral'
  if (value < 300) return 'good'
  if (value < 800) return 'warn'
  return 'bad'
}

function AnimatedLatency({ value, animationVersion = 0 }: { value?: number; animationVersion?: number }) {
  const target = value != null && Number.isFinite(value) && value > 0 ? value : undefined
  const [display, setDisplay] = useState<number | undefined>(target)
  const previousVersion = useRef(animationVersion)

  useEffect(() => {
    if (target == null) {
      previousVersion.current = animationVersion
      setDisplay(undefined)
      return
    }

    if (previousVersion.current === animationVersion) {
      setDisplay(target)
      return
    }

    previousVersion.current = animationVersion

    let frame = 0
    const started = performance.now()
    const animate = (now: number) => {
      const progress = Math.min(1, (now - started) / 620)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(target * eased)
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [animationVersion, target])

  return <>{formatLatency(display)}</>
}

function groupIcon(type: string) {
  const value = type.trim().toLowerCase().replace(/[-_ ]/g, '')
  if (value === 'urltest' || value === 'fallback' || value === 'loadbalance') return Gauge
  if (value === 'selector' || value === 'select') return GitBranch
  return CircleDot
}

type TestingMap = Record<string, boolean>

function groupNodeKey(groupName: string, nodeName: string) {
  return `node:${groupName}:${nodeName}`
}

function providerNodeKey(providerName: string, nodeName: string) {
  return `provider:${providerName}:${nodeName}`
}

function groupTestKey(groupName: string) {
  return `group:${groupName}`
}

function groupPreview(group: ProxyNode, runtime: ReturnType<typeof useRuntime>, latencyOverrides: Record<string, number>) {
  return (group.all ?? []).slice(0, 32).map((name) => {
    const node = nodeFor(runtime, name)
    const latency = latencyOverrides[`${group.name}:${name}`] ?? getNodeLatency(node)
    return { name, active: name === group.now, tone: latencyTone(latency) }
  })
}

function ProxyNodeCard({
  name,
  node,
  active,
  testing,
  latency,
  latencyVersion,
  onSelect,
  onTest,
}: {
  name: string
  node?: ProxyNode
  active?: boolean
  testing: boolean
  latency?: number
  latencyVersion: number
  onSelect?: () => void
  onTest?: () => void
}) {
  const select = onSelect ? (
    <button className="proxy-node__select" onClick={onSelect} title={`Select ${name}`}>
      <span className="proxy-node__topline"><span className="proxy-node__name">{name}</span></span>
      <span className="proxy-node__meta">{node?.type || 'Proxy'}</span>
    </button>
  ) : (
    <div className="proxy-node__select">
      <span className="proxy-node__topline"><span className="proxy-node__name">{name}</span></span>
      <span className="proxy-node__meta">{node?.type || 'Proxy'}</span>
    </div>
  )

  return (
    <div className={`proxy-node ${active ? 'is-active' : ''}`}>
      {select}
      {onTest ? <button className={`proxy-node__latency-button proxy-node__action--${latencyTone(latency)}`} title={`Test ${name}`} aria-label={`Test ${name}`} disabled={testing} onClick={onTest}>
          {testing ? <LoaderCircle size={14} className="is-spinning" /> : latency != null && latency > 0 ? <AnimatedLatency value={latency} animationVersion={latencyVersion} /> : <Zap size={14} />}
        </button> : null}
    </div>
  )
}

function ProxyNodeGrid({
  group,
  runtime,
  testingKeys,
  query,
  latencyOverrides,
  latencyVersions,
  onSelect,
  onTest,
  canTest,
}: {
  group: ProxyNode
  runtime: ReturnType<typeof useRuntime>
  testingKeys: TestingMap
  query: string
  latencyOverrides: Record<string, number>
  latencyVersions: Record<string, number>
  onSelect?: (name: string) => void
  onTest: (name: string, groupName: string) => void
  canTest: boolean
}) {
  const text = query.trim().toLowerCase()
  const names = (group.all ?? []).filter((name) => !text || name.toLowerCase().includes(text) || `${group.name} ${group.type} ${group.now || ''}`.toLowerCase().includes(text))
  return (
    <div className="proxy-node-grid">
      {names.map((name) => {
        const node = nodeFor(runtime, name)
        const latencyKey = `${group.name}:${name}`
        const latency = latencyOverrides[latencyKey] ?? latencyOverrides[name] ?? getNodeLatency(node)
        const active = name === group.now
        const key = groupNodeKey(group.name, name)
        return <ProxyNodeCard key={name} name={name} node={node} active={active} testing={Boolean(testingKeys[key])} latency={latency} latencyVersion={latencyVersions[latencyKey] ?? 0} onSelect={onSelect ? () => onSelect(name) : undefined} onTest={canTest ? () => onTest(name, group.name) : undefined} />
      })}
    </div>
  )
}

function CurrentProxy({ group }: {
  group: ProxyNode
}) {
  return <span className="proxy-group-current" title={`Selected node: ${group.now || 'No node selected'}`}>{group.now || '-'}</span>
}

function ProviderNodes({ provider, runtime, testingKeys, query, latencyOverrides, latencyVersions, onTest, canTest }: { provider: ProxyProvider; runtime: ReturnType<typeof useRuntime>; testingKeys: TestingMap; query: string; latencyOverrides: Record<string, number>; latencyVersions: Record<string, number>; onTest: (name: string, provider: string) => void; canTest: boolean }) {
  const text = query.trim().toLowerCase()
  return (
    <div className="proxy-node-grid">
      {(provider.proxies ?? []).filter((node) => !text || node.name.toLowerCase().includes(text) || provider.name.toLowerCase().includes(text)).map((node) => {
        const latencyKey = `${provider.name}:${node.name}`
        const latency = latencyOverrides[latencyKey] ?? getNodeLatency(node)
        const key = providerNodeKey(provider.name, node.name)
        return <ProxyNodeCard key={node.name} name={node.name} node={node} testing={Boolean(testingKeys[key])} latency={latency} latencyVersion={latencyVersions[latencyKey] ?? 0} onTest={canTest ? () => onTest(node.name, provider.name) : undefined} />
      })}
    </div>
  )
}

export function ProxiesPage() {
  const { activeInstance } = useInstances()
  const { preferences, setBreakConnectionsOnSwitch } = useProxyPreferences()
  const runtime = useRuntime()
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'groups' | 'providers'>('groups')
  const [testingKeys, setTestingKeys] = useState<TestingMap>({})
  const instanceId = activeInstance?.id ?? runtime.client?.instance.id ?? ''
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => readStorage(`duakboard.proxyCollapsed.${instanceId}`, {}))
  const collapsedInstanceRef = useRef(instanceId)
  const [latencyOverrides, setLatencyOverrides] = useState<Record<string, number>>({})
  const [latencyVersions, setLatencyVersions] = useState<Record<string, number>>({})
  const globalGroup = findGlobalGroup(runtime.proxies)
  const singBoxBackend = isSingBoxBackend(activeInstance?.kind, runtime.version)
  const canTest = hasPanelCapability(runtime.backendProfile, 'proxy-delay', runtime.version)
  const canProviders = hasPanelCapability(runtime.backendProfile, 'proxy-providers', runtime.version)
  const canProviderNodeTest = hasPanelCapability(runtime.backendProfile, 'proxy-provider-node', runtime.version)
  const canDeleteFixed = hasPanelCapability(runtime.backendProfile, 'fixed-proxy-delete', runtime.version)
  const canCloseGroupConnections = hasPanelCapability(runtime.backendProfile, 'connections', runtime.version)
  const canSelect = hasPanelCapability(runtime.backendProfile, 'group-control', runtime.version)

  useEffect(() => {
    if (collapsedInstanceRef.current === instanceId) return
    collapsedInstanceRef.current = instanceId
    setCollapsed(readStorage(`duakboard.proxyCollapsed.${instanceId}`, {}))
  }, [instanceId])

  useEffect(() => {
    if (instanceId && collapsedInstanceRef.current === instanceId) {
      writeStorage(`duakboard.proxyCollapsed.${instanceId}`, collapsed)
    }
  }, [collapsed, instanceId])

  useEffect(() => {
    setLatencyOverrides({})
    setLatencyVersions({})
    setTestingKeys({})
  }, [runtime.client?.instance.id])

  useEffect(() => {
    if (!canProviders && view === 'providers') setView('groups')
  }, [canProviders, view])

  const applyLatencyResults = (results: Record<string, number>) => {
    const valid = Object.fromEntries(Object.entries(results).filter(([, delay]) => typeof delay === 'number'))
    setLatencyOverrides((current) => ({ ...current, ...valid }))
    setLatencyVersions((current) => Object.keys(valid).reduce((next, key) => ({ ...next, [key]: (next[key] ?? 0) + 1 }), current))
  }

  const groups = useMemo(() => {
    const text = query.trim().toLowerCase()
    const proxyGroups = Object.values(runtime.proxies).filter((item) => isProxyGroup(item))
    const configuredGlobalGroup = preferences.globalGroup.trim().toLowerCase()
    const configuredGlobalMode = (preferences.globalMode || getDefaultGlobalMode(runtime.config)).trim()
    const isGlobalMode = singBoxBackend
      ? Boolean(configuredGlobalMode) && getCurrentMode(runtime.config) === configuredGlobalMode
      : getCurrentMode(runtime.config).toLowerCase() === 'global'
    const source = isGlobalMode
      ? singBoxBackend
        ? proxyGroups.filter((item) => !isGlobalGroupName(item.name) && item.name.trim().toLowerCase() === configuredGlobalGroup)
        : globalGroup ? [globalGroup.group] : []
      : singBoxBackend
        ? proxyGroups.filter((item) => !isGlobalGroupName(item.name))
        : proxyGroups
    const order = globalGroup?.group.all ?? []
    const orderIndex = new Map(order.map((name, index) => [name, index]))
    return source
      .filter((item) => !text || `${item.name} ${item.type} ${item.now || ''} ${(item.all ?? []).join(' ')}`.toLowerCase().includes(text))
      .sort((a, b) => {
        const ai = orderIndex.get(a.name)
        const bi = orderIndex.get(b.name)
        if (ai != null && bi != null) return ai - bi
        if (ai != null) return -1
        if (bi != null) return 1
        return 0
      })
  }, [globalGroup, preferences.globalGroup, preferences.globalMode, query, runtime.config, runtime.proxies, singBoxBackend])

  const providers = useMemo(() => {
    const text = query.trim().toLowerCase()
    return Object.values(runtime.providers).filter((provider) => !text || `${provider.name} ${provider.vehicleType || ''}`.toLowerCase().includes(text))
  }, [query, runtime.providers])

  const testNode = async (name: string, providerName?: string, groupName?: string, refreshAfter = true) => {
    if (!runtime.client || !canTest) return
    const key = providerName ? providerNodeKey(providerName, name) : groupNodeKey(groupName || '', name)
    setTestingKeys((current) => ({ ...current, [key]: true }))
    try {
      const provider = providerName || (!groupName ? Object.values(runtime.providers).find((item) => item.proxies.some((node) => node.name === name))?.name : undefined)
      const url = providerName ? runtime.providers[providerName]?.testUrl || TEST_URL : nodeFor(runtime, name)?.testUrl || TEST_URL
      const result = provider
        ? await runtime.client.providerDelay(provider, name, url, 5000)
        : await runtime.client.proxyDelay(name, url, 5000)
      if (typeof result?.delay === 'number') {
        applyLatencyResults({ [provider ? `${provider}:${name}` : groupName ? `${groupName}:${name}` : name]: result.delay })
      }
      if (refreshAfter) runtime.refresh()
    } catch {
      // A failed health check is represented by its last latency after refresh.
    } finally {
      setTestingKeys((current) => ({ ...current, [key]: false }))
    }
  }

  const testGroup = async (group: ProxyNode) => {
    if (!runtime.client || !canTest) return
    const key = groupTestKey(group.name)
    setTestingKeys((current) => ({ ...current, [key]: true }))
    try {
      const names = group.all ?? []
      await Promise.allSettled(names.map((name) => testNode(name, undefined, group.name, false)))
      runtime.refresh()
    } catch {
      // The backend will report unavailable nodes on the next proxy snapshot.
    } finally {
      setTestingKeys((current) => ({ ...current, [key]: false }))
    }
  }

  const testAll = async () => {
    if (!runtime.client || !canTest || testingKeys.all) return
    setTestingKeys((current) => ({ ...current, all: true }))
    try {
      const [, providerResults] = await Promise.all([
        Promise.allSettled(groups.map((group) => testGroup(group))),
        Promise.allSettled(Object.values(runtime.providers).map((provider) => runtime.client?.providerHealthCheck(provider.name))),
      ])
      const providerUpdates = providerResults.flatMap((result, index) => {
        if (result.status !== 'fulfilled' || !result.value) return []
        const provider = Object.values(runtime.providers)[index]
        return Object.entries(result.value).map(([name, delay]) => [`${provider.name}:${name}`, delay] as const)
      })
      applyLatencyResults(Object.fromEntries(providerUpdates))
      runtime.refresh()
    } finally {
      setTestingKeys((current) => ({ ...current, all: false }))
    }
  }

  const testProvider = async (provider: ProxyProvider) => {
    if (!runtime.client || !canProviders) return
    const key = `provider:${provider.name}`
    setTestingKeys((current) => ({ ...current, [key]: true }))
    try {
      const result = await runtime.client.providerHealthCheck(provider.name)
      applyLatencyResults(Object.fromEntries(Object.entries(result).map(([name, delay]) => [`${provider.name}:${name}`, delay])))
      runtime.refresh()
    } catch {
      // Keep the previous provider results when a health check fails.
    } finally {
      setTestingKeys((current) => ({ ...current, [key]: false }))
    }
  }

  const deleteFixedProxy = async (group: ProxyNode) => {
    if (!runtime.client || !canDeleteFixed || !group.fixed) return
    await runtime.client.deleteFixedProxy(group.name).catch(() => {})
    runtime.refresh()
  }

  const disconnectGroupConnections = async (groupName: string) => {
    if (!runtime.client) return
    const connections = runtime.activeConnections.filter((connection) => connection.chains.some((chain) => chain === groupName))
    await Promise.allSettled(connections.map((connection) => runtime.client?.deleteConnection(connection.id)))
  }

  const selectNode = async (group: ProxyNode, name: string) => {
    if (!runtime.client || !canSelect || group.now === name) return
    await runtime.client.selectProxy(group.name, name).catch(() => {})
    if (preferences.breakConnectionsOnSwitch && canCloseGroupConnections) await disconnectGroupConnections(group.name)
    runtime.refresh()
  }

  const toggleGroup = (name: string) => setCollapsed((current) => ({ ...current, [name]: !current[name] }))

  return (
    <>
      <TopbarPortal>
        <div className="topbar-tool topbar-tool--proxies">
          <ToolbarItem id="proxy-search" grow><Input type="search" value={query} onChange={setQuery} placeholder="Search groups or nodes" /></ToolbarItem>
          <ToolbarItem id="proxy-view-tabs">
            <div className="segmented-tabs" role="tablist" aria-label="Proxy view">
              <button className={view === 'groups' ? 'is-active' : ''} onClick={() => setView('groups')} role="tab" aria-selected={view === 'groups'}>Groups <span>{groups.length}</span></button>
              {canProviders ? <button className={view === 'providers' ? 'is-active' : ''} onClick={() => setView('providers')} role="tab" aria-selected={view === 'providers'}>Providers <span>{providers.length}</span></button> : null}
            </div>
          </ToolbarItem>
          {canCloseGroupConnections ? <ToolbarItem id="proxy-break-connections"><Toggle ariaLabel="Disconnect group connections when switching nodes" checked={Boolean(preferences.breakConnectionsOnSwitch)} onChange={setBreakConnectionsOnSwitch} icon={<Unplug size={15} />} /></ToolbarItem> : null}
          {canTest ? <ToolbarItem id="proxy-test-all"><IconButton label="Test all groups" icon={<Zap size={16} />} disabled={!groups.length || Boolean(testingKeys.all)} onClick={testAll} /></ToolbarItem> : null}
        </div>
      </TopbarPortal>
      <div className="stack">
      {view === 'groups' ? (
        <div className="proxy-group-list">
          {groups.length ? groups.map((group) => {
            const isCollapsed = Boolean(collapsed[group.name])
            const currentNode = nodeFor(runtime, group.now || '')
            const GroupIcon = groupIcon(group.type)
            return (
              <Panel key={group.name}>
                <div
                  className="proxy-group-head"
                  role="button"
                  tabIndex={0}
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleGroup(group.name)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      toggleGroup(group.name)
                    }
                  }}
                >
                  <div className="proxy-group-head__copy">
                    <div className="proxy-group-head__title"><GroupIcon size={16} /><strong>{group.name}</strong><span className="proxy-group-type">{group.type}</span></div>
                    <span>{group.all?.length ?? 0} nodes</span>
                  </div>
                  <CurrentProxy group={group} />
                  <div className="proxy-group-preview" aria-label={`Current nodes in ${group.name}`}>
                    {groupPreview(group, runtime, latencyOverrides).map((item) => (
                      <button
                        key={item.name}
                        className={`proxy-group-preview__dot proxy-group-preview__dot--${item.tone} ${item.active ? 'is-active' : ''}`}
                        data-tooltip={item.name}
                        title={item.name}
                        aria-label={`Select ${item.name}`}
                        onClick={(event) => { event.stopPropagation(); void selectNode(group, item.name) }}
                      />
                    ))}
                  </div>
                  <div className="group-actions">
                    {canTest ? <button className={`proxy-group-latency-button proxy-group-latency--${latencyTone(latencyOverrides[`${group.name}:${group.now || ''}`] ?? getNodeLatency(currentNode))}`} title={`Test ${group.name}`} aria-label={`Test ${group.name}`} disabled={Boolean(testingKeys[groupTestKey(group.name)])} onClick={(event) => { event.stopPropagation(); testGroup(group) }}>
                        {testingKeys[groupTestKey(group.name)] ? <LoaderCircle size={14} className="is-spinning" /> : (latencyOverrides[`${group.name}:${group.now || ''}`] ?? getNodeLatency(currentNode)) != null && (latencyOverrides[`${group.name}:${group.now || ''}`] ?? getNodeLatency(currentNode))! > 0 ? <AnimatedLatency value={latencyOverrides[`${group.name}:${group.now || ''}`] ?? getNodeLatency(currentNode)} animationVersion={latencyVersions[`${group.name}:${group.now || ''}`] ?? 0} /> : <Zap size={14} />}
                    </button> : null}
                    {canDeleteFixed && group.fixed ? <IconButton label={`Remove fixed proxy ${group.name}`} icon={<Trash2 size={14} />} tone="danger" onClick={(event) => { event.stopPropagation(); void deleteFixedProxy(group) }} /> : null}
                    <ChevronDown size={16} className={`proxy-group-toggle ${isCollapsed ? 'is-collapsed' : ''}`} aria-hidden="true" />
                  </div>
                </div>
                  <div className={`proxy-group-collapse ${isCollapsed ? 'is-collapsed' : ''}`} aria-hidden={isCollapsed}>
                  <div className="proxy-group-body"><ProxyNodeGrid group={group} runtime={runtime} testingKeys={testingKeys} query={query} latencyOverrides={latencyOverrides} latencyVersions={latencyVersions} onSelect={canSelect ? (name) => { void selectNode(group, name) } : undefined} onTest={(name, groupName) => { void testNode(name, undefined, groupName) }} canTest={canTest} /></div>
                </div>
              </Panel>
            )
          }) : <EmptyState title="No proxy groups" description={query ? 'No group matches the current search.' : 'Proxy groups will appear after the active backend is connected.'} />}
        </div>
      ) : (
        <div className="proxy-group-list">
          {providers.length ? providers.map((provider) => (
            <Panel key={provider.name}>
              <div className="proxy-group-head">
                <div className="proxy-group-head__copy"><div className="proxy-group-head__title"><strong>{provider.name}</strong><Badge tone="info">{provider.vehicleType || 'Provider'}</Badge></div><span>{provider.proxies.length} nodes · updated {provider.updatedAt || '-'}</span></div>
                <div className="group-actions">
                  <IconButton label={`Health check ${provider.name}`} icon={<Zap size={15} />} disabled={Boolean(testingKeys[`provider:${provider.name}`])} onClick={() => { void testProvider(provider) }} />
                  <IconButton label={`Update ${provider.name}`} icon={<RefreshCw size={15} />} onClick={async () => { await runtime.client?.updateProxyProvider(provider.name).catch(() => {}); runtime.refresh() }} />
                </div>
              </div>
                <div className="proxy-group-body"><ProviderNodes provider={provider} runtime={runtime} testingKeys={testingKeys} query={query} latencyOverrides={latencyOverrides} latencyVersions={latencyVersions} onTest={testNode} canTest={canProviderNodeTest} /></div>
            </Panel>
          )) : <EmptyState title="No proxy providers" description={query ? 'No provider matches the current search.' : 'Proxy providers will appear after the active backend is connected.'} />}
        </div>
      )}
      </div>
    </>
  )
}
