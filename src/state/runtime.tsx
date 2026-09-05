import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPanelClient } from '../api/client'
import type { PanelSocket } from '../api/client'
import type {
  ClashConnectionSnapshot,
  ConnectionRecord,
  ConnectionSnapshot,
  MemorySnapshot,
  NativeRuntimeStatus,
  PanelConfig,
  ProxyNode,
  ProxyProvider,
  LogRecord,
  Rule,
  RuleProvider,
  TelemetryPoint,
  TrafficSnapshot,
  VersionInfo,
} from '../types'
import { useInstances } from './instances'
import { hasCapability, resolveBackendProfile, type BackendProfile } from '../utils/capabilities'

type RuntimeContextValue = {
  status: 'idle' | 'connecting' | 'ready' | 'error'
  error: string
  version: string
  config: PanelConfig | null
  proxies: Record<string, ProxyNode>
  providers: Record<string, ProxyProvider>
  rules: Rule[]
  ruleProviders: RuleProvider[]
  logs: LogRecord[]
  activeConnections: ConnectionRecord[]
  closedConnections: ConnectionRecord[]
  downloadTotal?: number
  uploadTotal?: number
  memory?: number
  runtimeStatus: NativeRuntimeStatus | null
  traffic: TrafficSnapshot
  refresh: () => void
  clearLogs: () => void
  history: TelemetryPoint[]
  client: ReturnType<typeof createPanelClient> | null
  backendProfile: BackendProfile
}

const RuntimeContext = createContext<RuntimeContextValue | null>(null)

function normalizeProxies(raw: Record<string, ProxyNode>) {
  return Object.fromEntries(
    Object.entries(raw).map(([name, proxy]) => [
      name,
      {
        ...proxy,
        providerName:
          proxy.providerName ??
          (proxy as unknown as { 'provider-name'?: string })['provider-name'],
      },
    ]),
  )
}

function normalizeRules(raw: Rule[]) {
  return raw.map((rule, index) => ({
    ...rule,
    // sing-box's Clash API intentionally omits Mihomo's index field.
    index: Number.isFinite(rule.index) ? rule.index : index,
  }))
}

function normalizeProxyProviders(raw: unknown): Record<string, ProxyProvider> {
  if (Array.isArray(raw)) {
    return Object.fromEntries(raw
      .filter((item): item is ProxyProvider => Boolean(item && typeof item === 'object' && typeof (item as ProxyProvider).name === 'string'))
      .map((item) => [item.name, item]))
  }
  if (!raw || typeof raw !== 'object') return {}
  return raw as Record<string, ProxyProvider>
}

function normalizeRuleProviders(raw: unknown): RuleProvider[] {
  if (Array.isArray(raw)) {
    return raw.filter((item): item is RuleProvider => Boolean(item && typeof item === 'object'))
  }
  if (!raw || typeof raw !== 'object') return []
  return Object.values(raw as Record<string, RuleProvider>)
}

function isClashConnectionSnapshot(value: unknown): value is ClashConnectionSnapshot {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as ClashConnectionSnapshot).connections))
}

function getSingBoxLogId(payload: string) {
  return payload.match(/^\[([^\]\s]+)\s+\d+(?:\.\d+)?ms\]/)?.[1]
}

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const { activeInstance } = useInstances()
  const [status, setStatus] = useState<RuntimeContextValue['status']>('idle')
  const [error, setError] = useState('')
  const [version, setVersion] = useState('')
  const [backendMeta, setBackendMeta] = useState(false)
  const [config, setConfig] = useState<PanelConfig | null>(null)
  const [proxies, setProxies] = useState<Record<string, ProxyNode>>({})
  const [providers, setProviders] = useState<Record<string, ProxyProvider>>({})
  const [rules, setRules] = useState<Rule[]>([])
  const [ruleProviders, setRuleProviders] = useState<RuleProvider[]>([])
  const [logs, setLogs] = useState<LogRecord[]>([])
  const [activeConnections, setActiveConnections] = useState<ConnectionRecord[]>([])
  const [closedConnections, setClosedConnections] = useState<ConnectionRecord[]>([])
  const [downloadTotal, setDownloadTotal] = useState<number | undefined>(undefined)
  const [uploadTotal, setUploadTotal] = useState<number | undefined>(undefined)
  const [memory, setMemory] = useState<number | undefined>(undefined)
  const [runtimeStatus, setRuntimeStatus] = useState<NativeRuntimeStatus | null>(null)
  const [traffic, setTraffic] = useState<TrafficSnapshot>({})
  const [historyByInstance, setHistoryByInstance] = useState<Record<string, TelemetryPoint[]>>({})
  const [tick, setTick] = useState(0)
  const runtimeInstanceRef = useRef<string | null>(null)

  const client = useMemo(() => (activeInstance ? createPanelClient(activeInstance) : null), [activeInstance])

  useEffect(() => {
    if (!client) {
      runtimeInstanceRef.current = null
      setStatus('idle')
      setError('')
      setVersion('')
      setBackendMeta(false)
      setConfig(null)
      setProxies({})
      setProviders({})
      setRules([])
      setRuleProviders([])
      setLogs([])
      setActiveConnections([])
      setClosedConnections([])
      setDownloadTotal(undefined)
      setUploadTotal(undefined)
      setMemory(undefined)
      setRuntimeStatus(null)
      setTraffic({})
      return
    }
    if (!activeInstance) return

    const switchedInstance = runtimeInstanceRef.current !== client.instance.id
    runtimeInstanceRef.current = client.instance.id
    if (switchedInstance) {
      setVersion('')
      setBackendMeta(false)
      setConfig(null)
      setProxies({})
      setProviders({})
      setRules([])
      setRuleProviders([])
      setLogs([])
      setActiveConnections([])
      setClosedConnections([])
      setDownloadTotal(undefined)
      setUploadTotal(undefined)
      setMemory(undefined)
      setRuntimeStatus(null)
      setTraffic({})
    }

    let cancelled = false
    let connectionsSocket: PanelSocket | null = null
    let trafficSocket: PanelSocket | null = null
    let memorySocket: PanelSocket | null = null
    let logsSocket: PanelSocket | null = null
    let previousConnections = new Map<string, ConnectionRecord>()
    let logSequence = 0
    let detectedVersion = ''
    let detectedMeta = false
    let reconnectTimer: number | null = null
    let pollTimer: number | null = null

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer != null) return
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null
        if (!cancelled) setTick((value) => value + 1)
      }, 3000)
    }

    const appendHistory = (patch: Partial<TelemetryPoint>) => {
      const now = Date.now()
      setHistoryByInstance((current) => {
        const points = current[activeInstance.id] ?? []
        const previous = points[points.length - 1]
        const base: TelemetryPoint = previous ?? {
          time: now,
          down: 0,
          up: 0,
          memory: 0,
          connections: 0,
        }
        const next: TelemetryPoint = { ...base, ...patch, time: now }
        const merged = previous && now - previous.time < 800
          ? [...points.slice(0, -1), next]
          : [...points, next]
        return { ...current, [activeInstance.id]: merged.slice(-120) }
      })
    }

    const load = async () => {
      setStatus('connecting')
      setError('')
      try {
        const [versionInfo, proxyInfo, configInfo, providerInfo, ruleInfo, ruleProviderInfo] = await Promise.all([
          client.probe(),
          client.proxies(),
          client.config().catch(() => null),
          client.providers().catch(() => ({ providers: {} })),
          client.rules().catch(() => ({ rules: [] })),
          client.ruleProviders().catch(() => ({ providers: {} })),
        ])
        if (cancelled) return

        detectedVersion = (versionInfo as VersionInfo).version ?? ''
        setVersion(detectedVersion)
        detectedMeta = Boolean((versionInfo as VersionInfo).meta)
        setBackendMeta(detectedMeta)
        setConfig(configInfo)
        setProxies(normalizeProxies(proxyInfo.proxies ?? {}))
        setProviders(normalizeProxyProviders(providerInfo.providers))
        setRules(normalizeRules(ruleInfo.rules ?? []))
        setRuleProviders(normalizeRuleProviders(ruleProviderInfo.providers))
        setStatus('ready')
      } catch (err) {
        if (cancelled) return
        setStatus('error')
        setError(err instanceof Error ? err.message : String(err))
        scheduleReconnect()
        return
      }

      const detectedProfile = resolveBackendProfile(activeInstance, detectedVersion, detectedMeta)
      const canConnections = hasCapability(detectedProfile, 'connections', detectedVersion)
      const canRuntimeStatus = hasCapability(detectedProfile, 'runtime-status', detectedVersion)
      const canMemory = hasCapability(detectedProfile, 'memory', detectedVersion)
      const canLogs = hasCapability(detectedProfile, 'logs', detectedVersion)

      // Do not keep values from a previous connection when the detected
      // backend does not expose one of the streams.
      if (!canConnections) {
        setActiveConnections([])
        setClosedConnections([])
        setDownloadTotal(undefined)
        setUploadTotal(undefined)
      }
      if (!canRuntimeStatus) setTraffic({})
      if (!canRuntimeStatus) setRuntimeStatus(null)
      if (!canMemory) setMemory(undefined)

      connectionsSocket = canConnections ? client.connectionsSocket() : null
      trafficSocket = canRuntimeStatus ? client.trafficSocket() : null
      // Native sing-box includes memory and runtime counters in the same
      // SubscribeStatus stream used for traffic. Opening a second status
      // stream only duplicates websocket traffic, so keep the dedicated
      // memory stream for Clash REST backends.
      memorySocket = canMemory && detectedProfile.api !== 'singbox' ? client.memorySocket() : null
      logsSocket = canLogs ? client.logsSocket() : null

      if (connectionsSocket) connectionsSocket.onmessage = (event) => {
        if (cancelled) return
        let raw: unknown
        try {
          raw = JSON.parse(String(event.data)) as unknown
        } catch {
          return
        }

        if (isClashConnectionSnapshot(raw)) {
          const currentConnections = new Map<string, ConnectionRecord>()
          const active = raw.connections.map((connection) => {
            const previous = previousConnections.get(connection.id)
            const normalized = {
              ...connection,
              downloadSpeed: previous ? connection.download - previous.download : 0,
              uploadSpeed: previous ? connection.upload - previous.upload : 0,
            }
            currentConnections.set(connection.id, normalized)
            return normalized
          })
          const closed = [...previousConnections.values()].filter((item) => !currentConnections.has(item.id))
          previousConnections = currentConnections
          setActiveConnections(active)
          setClosedConnections((current) => [...closed, ...current].slice(0, 80))
          if (canMemory) {
            setMemory(raw.memory)
            appendHistory({ memory: raw.memory ?? 0, connections: active.length })
          } else {
            appendHistory({ connections: active.length })
          }
          setDownloadTotal(raw.downloadTotal)
          setUploadTotal(raw.uploadTotal)
          return
        }

        if (!raw || typeof raw !== 'object' || !Array.isArray((raw as ConnectionSnapshot).active)) return
        const payload = raw as ConnectionSnapshot
        const active = payload.active ?? []
        previousConnections = new Map(active.map((connection) => [connection.id, connection]))
        setActiveConnections(active)
        appendHistory({ connections: active.length })
        setClosedConnections((current) => [...(payload.closed ?? []), ...current].slice(0, 80))
        setDownloadTotal(payload.downloadTotal)
        setUploadTotal(payload.uploadTotal)
      }

      if (trafficSocket) trafficSocket.onmessage = (event) => {
        if (cancelled) return
        try {
          const payload = JSON.parse(String(event.data)) as TrafficSnapshot & Partial<NativeRuntimeStatus>
          setTraffic(payload)
          if (detectedProfile.api === 'singbox' && typeof (payload as TrafficSnapshot & Partial<NativeRuntimeStatus>).goroutines === 'number') {
            const statusPayload = payload as TrafficSnapshot & Partial<NativeRuntimeStatus>
            setRuntimeStatus({
              memory: Number(statusPayload.memory ?? 0),
              goroutines: Number(statusPayload.goroutines ?? 0),
              connectionsIn: Number(statusPayload.connectionsIn ?? 0),
              connectionsOut: Number(statusPayload.connectionsOut ?? 0),
              trafficAvailable: Boolean(statusPayload.trafficAvailable),
            })
            setMemory(Number(statusPayload.memory ?? 0))
            appendHistory({ memory: Number(statusPayload.memory ?? 0) })
          }
          appendHistory({ down: payload.down ?? 0, up: payload.up ?? 0 })
        } catch {
          // Ignore malformed frames from a reconnecting backend.
        }
      }

      if (memorySocket) {
        memorySocket.onmessage = (event) => {
          if (cancelled) return
          try {
            const payload = JSON.parse(String(event.data)) as MemorySnapshot
            setMemory(payload.inuse)
            appendHistory({ memory: payload.inuse ?? 0 })
          } catch {
            // Ignore malformed frames from a reconnecting backend.
          }
        }
      }

      if (logsSocket) logsSocket.onmessage = (event) => {
        if (cancelled) return
        try {
          const payload = JSON.parse(String(event.data)) as { type?: string; payload?: string }
          const message = payload?.payload
          if (typeof message !== 'string') return
          if (payload.type === 'reset') {
            setLogs([])
            return
          }
          logSequence += 1
          setLogs((current) => [
            ...current,
            {
              seq: logSequence,
              time: new Date().toISOString(),
              // sing-box calls the warning level `warn`; Mihomo uses
              // `warning`. Keep one UI value so filtering works for both.
              type: payload.type === 'warn' ? 'warning' : payload.type ?? 'info',
              payload: message,
              connectionId: getSingBoxLogId(message),
            },
          ].slice(-1000))
        } catch {
          // Ignore malformed frames from a reconnecting backend.
        }
      }

      if (connectionsSocket) {
        connectionsSocket.onerror = () => {
          if (!cancelled) setError('connections websocket disconnected')
        }
        connectionsSocket.onclose = scheduleReconnect
      }
      if (trafficSocket) {
        trafficSocket.onerror = () => {
          if (!cancelled) setError('traffic websocket disconnected')
        }
        trafficSocket.onclose = scheduleReconnect
      }
      if (memorySocket) {
        memorySocket.onerror = () => {
          if (!cancelled) setError('memory websocket disconnected')
        }
        memorySocket.addEventListener('close', scheduleReconnect)
      }
      if (logsSocket) {
        logsSocket.onerror = () => {
          if (!cancelled) setError('logs websocket disconnected')
        }
        logsSocket.onclose = scheduleReconnect
      }

      // REST snapshots and native group/config streams are not all exposed as
      // subscriptions. Refresh their inexpensive snapshots in place so a
      // backend change becomes visible without tearing down live sockets.
      const pollSnapshots = async () => {
        if (cancelled) return
        try {
          const [proxyInfo, configInfo, providerInfo, ruleInfo, ruleProviderInfo] = await Promise.all([
            client.proxies().catch(() => null),
            client.config().catch(() => null),
            client.providers().catch(() => null),
            client.rules().catch(() => null),
            client.ruleProviders().catch(() => null),
          ])
          if (cancelled) return
          if (proxyInfo?.proxies) setProxies(normalizeProxies(proxyInfo.proxies))
          if (configInfo) setConfig(configInfo)
          if (providerInfo?.providers) setProviders(normalizeProxyProviders(providerInfo.providers))
          if (ruleInfo?.rules) setRules(normalizeRules(ruleInfo.rules))
          if (ruleProviderInfo?.providers) setRuleProviders(normalizeRuleProviders(ruleProviderInfo.providers))
        } catch {
          // The live streams continue to provide telemetry when a snapshot is
          // temporarily unavailable.
        }
      }
      pollTimer = window.setInterval(() => { void pollSnapshots() }, 5000)
    }

    load()

    return () => {
      cancelled = true
      if (reconnectTimer != null) window.clearTimeout(reconnectTimer)
      if (pollTimer != null) window.clearInterval(pollTimer)
      connectionsSocket?.close()
      trafficSocket?.close()
      memorySocket?.close()
      logsSocket?.close()
    }
  }, [client, tick])

  const value = useMemo<RuntimeContextValue>(
    () => ({
      status,
      error,
      version,
      config,
      proxies,
      providers,
      rules,
      ruleProviders,
      logs,
      activeConnections,
      closedConnections,
      downloadTotal,
      uploadTotal,
      memory,
      runtimeStatus,
      traffic,
      refresh: () => setTick((value) => value + 1),
      clearLogs: () => setLogs([]),
      history: activeInstance ? historyByInstance[activeInstance.id] ?? [] : [],
      client,
      backendProfile: resolveBackendProfile(activeInstance ?? undefined, version, backendMeta),
    }),
    [status, error, version, backendMeta, config, proxies, providers, rules, ruleProviders, logs, activeConnections, closedConnections, downloadTotal, uploadTotal, memory, runtimeStatus, traffic, historyByInstance, client, activeInstance],
  )

  return <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>
}

export function useRuntime() {
  const context = useContext(RuntimeContext)
  if (!context) {
    throw new Error('useRuntime must be used inside RuntimeProvider')
  }
  return context
}
