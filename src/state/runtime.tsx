import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPanelClient } from '../api/client'
import type {
  ClashConnectionSnapshot,
  ConnectionRecord,
  ConnectionSnapshot,
  MemorySnapshot,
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
      setTraffic({})
    }

    // Native sing-box is gRPC. Keep the REST client from being used against it
    // until a gRPC-Web transport is added.
    if (resolveBackendProfile(activeInstance).api === 'singbox') {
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
      setTraffic({})
      return
    }

    let cancelled = false
    let connectionsSocket: WebSocket | null = null
    let trafficSocket: WebSocket | null = null
    let memorySocket: WebSocket | null = null
    let logsSocket: WebSocket | null = null
    let previousConnections = new Map<string, ConnectionRecord>()
    let logSequence = 0
    let detectedVersion = ''
    let detectedMeta = false
    let reconnectTimer: number | null = null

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
        setProviders(providerInfo.providers ?? {})
        setRules(ruleInfo.rules ?? [])
        setRuleProviders(Object.values(ruleProviderInfo.providers ?? {}))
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
      if (!canMemory) setMemory(undefined)

      connectionsSocket = canConnections ? client.connectionsSocket() : null
      trafficSocket = canRuntimeStatus ? client.trafficSocket() : null
      memorySocket = canMemory ? client.memorySocket() : null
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
          const payload = JSON.parse(String(event.data)) as TrafficSnapshot
          setTraffic(payload)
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
          logSequence += 1
          setLogs((current) => [
            ...current,
            {
              seq: logSequence,
              time: new Date().toISOString(),
              type: payload.type ?? 'info',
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
    }

    load()

    return () => {
      cancelled = true
      if (reconnectTimer != null) window.clearTimeout(reconnectTimer)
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
      traffic,
      refresh: () => setTick((value) => value + 1),
      clearLogs: () => setLogs([]),
      history: activeInstance ? historyByInstance[activeInstance.id] ?? [] : [],
      client,
      backendProfile: resolveBackendProfile(activeInstance ?? undefined, version, backendMeta),
    }),
    [status, error, version, backendMeta, config, proxies, providers, rules, ruleProviders, logs, activeConnections, closedConnections, downloadTotal, uploadTotal, memory, traffic, historyByInstance, client, activeInstance],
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
