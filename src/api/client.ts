import type {
  BackendInstance,
  ClashConnectionSnapshot,
  DNSQuery,
  HonkStats,
  NativeNetworkQualityRequest,
  NativeStunRequest,
  NativeTailscalePingRequest,
  NodeRank,
  PanelConfig,
  ProxyNode,
  ProxyProvider,
  Rule,
  RuleProvider,
  TrafficSnapshot,
  VersionInfo,
} from '../types'
import { instanceBaseUrl, instanceWsUrl } from '../utils/url'
import { createSingBoxClient } from './singbox'

type RequestOptions = {
  method?: string
  body?: unknown
  signal?: AbortSignal
}

export type PanelSocket = {
  onmessage: ((event: MessageEvent<string>) => void) | null
  onerror: ((event: Event) => void) | null
  onclose: ((event: CloseEvent) => void) | null
  addEventListener: (type: 'close', listener: () => void) => void
  close: () => void
  /** Native sing-box bidi streams expose these methods; REST sockets omit them. */
  sendMessage?: (payload: Uint8Array) => void
  finishRequest?: () => void
}

export class PanelError extends Error {
  status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

function unsupportedNative<T>(operation: string): Promise<T> {
  return Promise.reject(new PanelError(`${operation} is available only on the native sing-box API`))
}

function unsupportedNativeSocket(operation: string): never {
  throw new PanelError(`${operation} is available only on the native sing-box API`)
}

function authHeaders(instance: BackendInstance) {
  const headers: Record<string, string> = {}
  if (instance.token) {
    headers.Authorization = `Bearer ${instance.token}`
  }
  return headers
}

async function requestJSON<T>(instance: BackendInstance, path: string, options: RequestOptions = {}) {
  const requestBody = options.body == null ? undefined : JSON.stringify(options.body)
  const headers: Record<string, string> = {
    ...authHeaders(instance),
  }
  if (requestBody !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(`${instanceBaseUrl(instance)}${path}`, {
    method: options.method ?? 'GET',
    signal: options.signal,
    headers,
    body: requestBody,
  })

  if (!response.ok) {
    throw new PanelError(await readError(response), response.status)
  }

  if (response.status === 204) return undefined as T
  const responseBody = await response.text()
  if (!responseBody) return undefined as T
  try {
    return JSON.parse(responseBody) as T
  } catch {
    return responseBody as T
  }
}

async function readError(response: Response) {
  try {
    const data = await response.json()
    if (typeof data?.message === 'string') return data.message
  } catch {
    // ignore
  }
  return `${response.status} ${response.statusText}`.trim()
}

export function createPanelClient(instance: BackendInstance) {
  if (instance.api === 'singbox') return createSingBoxClient(instance)
  return {
    instance,
    probe: () => requestJSON<VersionInfo>(instance, '/version'),
    serviceStatusSocket: () => unsupportedNativeSocket('Service status'),
    defaultLogLevel: () => unsupportedNative('Default log level'),
    clearLogs: () => unsupportedNative('Clear logs'),
    startedAt: () => unsupportedNative('Started-at'),
    deprecatedWarnings: () => unsupportedNative('Deprecated warnings'),
    config: () => requestJSON<PanelConfig>(instance, '/configs'),
    clashModeSocket: () => unsupportedNativeSocket('Clash mode subscription'),
    proxies: () =>
      requestJSON<{ proxies: Record<string, ProxyNode> }>(instance, '/proxies'),
    outbounds: () => unsupportedNative('Outbound list'),
    providers: () =>
      requestJSON<{ providers: Record<string, ProxyProvider> | ProxyProvider[] }>(instance, '/providers/proxies'),
    rules: () => requestJSON<{ rules: Rule[] }>(instance, '/rules'),
    ruleProviders: () =>
      requestJSON<{ providers: Record<string, RuleProvider> | RuleProvider[] }>(instance, '/providers/rules'),
    trafficSocket: () => new WebSocket(instanceWsUrl(instance, '/traffic', instance.token)) as unknown as PanelSocket,
    memorySocket: () => new WebSocket(instanceWsUrl(instance, '/memory', instance.token)) as unknown as PanelSocket,
    connectionsSocket: () => new WebSocket(instanceWsUrl(instance, '/connections', instance.token)) as unknown as PanelSocket,
    logsSocket: (level = 'info') => new WebSocket(instanceWsUrl(instance, `/logs?level=${encodeURIComponent(level)}`, instance.token)) as unknown as PanelSocket,
    networkQualitySocket: (_request?: NativeNetworkQualityRequest) => unsupportedNativeSocket('Network quality test'),
    stunSocket: (_request?: NativeStunRequest) => unsupportedNativeSocket('STUN test'),
    tailscaleStatusSocket: () => unsupportedNativeSocket('Tailscale status'),
    tailscalePingSocket: (_request: NativeTailscalePingRequest) => unsupportedNativeSocket('Tailscale ping'),
    setTailscaleExitNode: (_endpointTag: string, _stableID: string) => unsupportedNative('Tailscale exit node'),
    tailscaleLogout: (_endpointTag: string) => unsupportedNative('Tailscale logout'),
    tailscaleCertificate: (_endpointTag: string, _domain: string, _minValiditySeconds?: number) => unsupportedNative('Tailscale certificate'),
    taildropSocket: (_endpointTag: string) => unsupportedNativeSocket('Taildrop inbox'),
    markTaildropRead: (_endpointTag: string) => unsupportedNative('Mark Taildrop inbox read'),
    downloadTaildropSocket: (_endpointTag: string, _name: string) => unsupportedNativeSocket('Download Taildrop file'),
    deleteTaildropFile: (_endpointTag: string, _name: string) => unsupportedNative('Delete Taildrop file'),
    cancelTaildropReceiving: (_endpointTag: string, _senderID: string, _name: string) => unsupportedNative('Cancel Taildrop receive'),
    usbipStatusSocket: () => unsupportedNativeSocket('USB/IP status'),
    openConnectStatusSocket: () => unsupportedNativeSocket('OpenConnect status'),
    openVPNStatusSocket: () => unsupportedNativeSocket('OpenVPN status'),
    cancelOpenConnectAuth: (_endpointTag: string, _challengeID: string) => unsupportedNative('OpenConnect auth cancellation'),
    submitOpenConnectAuth: (_endpointTag: string, _challengeID: string, _values: Record<string, string>) => unsupportedNative('OpenConnect auth response'),
    submitOpenConnectBrowser: (_endpointTag: string, _challengeID: string, _result: { finalURL?: string; cookies?: { name: string; value: string }[]; headers?: { name: string; values: string[] }[] }) => unsupportedNative('OpenConnect browser response'),
    submitOpenVPNChallenge: (_endpointTag: string, _challengeID: string, _username: string, _password: string, _secret: string) => unsupportedNative('OpenVPN auth response'),
    cancelOpenVPNChallenge: (_endpointTag: string, _challengeID: string) => unsupportedNative('OpenVPN auth cancellation'),
    notificationsSocket: () => unsupportedNativeSocket('Notifications'),
    tailscaleSSHSocket: (_options: Record<string, unknown>) => unsupportedNativeSocket('Tailscale SSH'),
    encodeTailscaleSSHInput: (_data: string) => new Uint8Array(),
    taildropSendSocket: (_endpointTag: string, _peerStableID: string, _files: { name: string; size: number }[]) => unsupportedNativeSocket('Send Taildrop files'),
    encodeTaildropChunk: (_data: Uint8Array) => new Uint8Array(),
    encodeTaildropFileDone: () => new Uint8Array(),
    usbipDevicesSocket: () => unsupportedNativeSocket('Provide USB devices'),
    connectionsSnapshot: () => requestJSON<ClashConnectionSnapshot>(instance, '/connections'),
    selectProxy: (group: string, name: string) =>
      requestJSON(instance, `/proxies/${encodeURIComponent(group)}`, {
        method: 'PUT',
        body: { name },
      }),
    setGroupExpand: (_group: string, _expanded: boolean) => unsupportedNative('Group expansion'),
    deleteConnection: (id: string) =>
      requestJSON(instance, `/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    deleteAllConnections: () => requestJSON(instance, '/connections', { method: 'DELETE' }),
    blockConnection: (id: string) =>
      requestJSON(instance, `/connections/smart/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    proxyDelay: (name: string, url: string, timeout: number) =>
      requestJSON<{ delay: number }>(instance, `/proxies/${encodeURIComponent(name)}/delay?url=${encodeURIComponent(url)}&timeout=${timeout}`),
    groupDelay: (name: string, url: string, timeout: number) =>
      requestJSON<Record<string, number>>(
        instance,
        `/group/${encodeURIComponent(name)}/delay?url=${encodeURIComponent(url)}&timeout=${timeout}`,
      ),
    providerDelay: (provider: string, proxy: string, url: string, timeout: number) =>
      requestJSON<{ delay: number }>(
        instance,
        `/providers/proxies/${encodeURIComponent(provider)}/${encodeURIComponent(proxy)}/healthcheck?url=${encodeURIComponent(url)}&timeout=${timeout}`,
      ),
    providerHealthCheck: (provider: string) =>
      requestJSON<Record<string, number>>(
        instance,
        `/providers/proxies/${encodeURIComponent(provider)}/healthcheck`,
      ),
    updateProxyProvider: (provider: string) =>
      requestJSON(instance, `/providers/proxies/${encodeURIComponent(provider)}`, { method: 'PUT' }),
    deleteFixedProxy: (group: string) =>
      requestJSON(instance, `/proxies/${encodeURIComponent(group)}`, { method: 'DELETE' }),
    toggleRuleDisabled: (disabled: Record<number, boolean>) =>
      requestJSON(instance, '/rules/disable', { method: 'PATCH', body: disabled }),
    toggleRuleDisabledRefind: (uuid: string) =>
      requestJSON(instance, `/rules/${encodeURIComponent(uuid)}`, { method: 'PUT' }),
    updateRuleProvider: (provider: string) =>
      requestJSON(instance, `/providers/rules/${encodeURIComponent(provider)}`, { method: 'PUT' }),
    setConfig: (patch: Record<string, unknown>) =>
      requestJSON(instance, '/configs', { method: 'PATCH', body: patch }),
    flushFakeIP: () => requestJSON(instance, '/cache/fakeip/flush', { method: 'POST' }),
    flushDNSCache: () => requestJSON(instance, '/cache/dns/flush', { method: 'POST' }),
    queryDNS: (params: { name: string; type: string }) =>
      requestJSON<DNSQuery>(
        instance,
        `/dns/query?name=${encodeURIComponent(params.name)}&type=${encodeURIComponent(params.type)}`,
      ),
    reloadConfigs: () =>
      requestJSON(instance, '/configs?reload=true', {
        method: 'PUT',
        body: { path: '', payload: '' },
      }),
    updateConfigs: (config: { path?: string; payload?: string }, force = false) =>
      requestJSON(instance, `/configs${force ? '?force=true' : ''}`, {
        method: 'PUT',
        body: { path: config.path || '', payload: config.payload || '' },
      }),
    updateGeoData: () => requestJSON(instance, '/configs/geo', { method: 'POST' }),
    upgradeCore: (channel: 'release' | 'alpha' | 'auto') =>
      requestJSON(instance, channel === 'auto' ? '/upgrade' : `/upgrade?channel=${channel}`, { method: 'POST' }),
    restartCore: () => requestJSON(instance, '/restart', { method: 'POST' }),
    upgradeUI: () => requestJSON(instance, '/upgrade/ui', { method: 'POST' }),
    getStorage: () => requestJSON<Record<string, unknown>>(instance, '/storage/zashboard'),
    setStorage: (value: Record<string, unknown>) =>
      requestJSON(instance, '/storage/zashboard', { method: 'PUT', body: value }),
    deleteStorage: () => requestJSON(instance, '/storage/zashboard', { method: 'DELETE' }),
    smartWeights: () =>
      requestJSON<{ message: string; weights: Record<string, NodeRank[]> }>(instance, '/group/weights'),
    flushSmartGroupWeights: () =>
      requestJSON(instance, '/cache/smart/flush', { method: 'POST' }),
    honkStats: () => requestJSON<HonkStats>(instance, '/stats'),
    rawRequest: <T>(path: string, options?: RequestOptions) => requestJSON<T>(instance, path, options),
  }
}

export async function fetchConnectionsSnapshot(instance: BackendInstance) {
  return createPanelClient(instance).connectionsSnapshot()
}

export type PanelClient = ReturnType<typeof createPanelClient>
