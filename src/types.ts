/** `clash` is retained only for old saved URLs/configurations. */
export type BackendKind = 'clash' | 'mihomo' | 'singbox'
export type BackendApiKind = 'clashapi' | 'singbox'

export type BackendInstance = {
  id: string
  label: string
  kind: BackendKind
  /** Selected transport. `clashapi` is the REST-compatible surface; `singbox` is native gRPC. */
  api?: BackendApiKind
  protocol: 'http' | 'https'
  host: string
  port: string
  basePath: string
  token: string
  description?: string
}

export type ProxyNode = {
  name: string
  type: string
  latency?: number
  udp?: boolean
  xudp?: boolean
  history?: { time: string; delay: number }[]
  now?: string
  all?: string[]
  extra?: Record<string, { alive: boolean; history: { time: string; delay: number }[] }>
  hidden?: boolean
  selectable?: boolean
  fixed?: string
  testUrl?: string
  providerName?: string
  icon?: string
}

export type ProxyProvider = {
  name: string
  proxies: ProxyNode[]
  subscriptionInfo?: {
    Download?: number
    Upload?: number
    Total?: number
    Expire?: number
  }
  updatedAt?: string
  vehicleType?: string
  testUrl?: string
}

export type Rule = {
  type: string
  payload: string
  proxy: string
  size?: number
  uuid?: string
  disabled?: boolean
  index: number
  extra?: {
    disabled?: boolean
    hitAt?: string
    hitCount?: number
    missAt?: string
    missCount?: number
  }
}

export type RuleProvider = {
  behavior?: string
  format?: string
  name: string
  ruleCount?: number
  type?: string
  updatedAt?: string
  vehicleType?: string
}

export type DNSQuery = {
  AD?: boolean
  CD?: boolean
  RA?: boolean
  RD?: boolean
  TC?: boolean
  status?: number
  Question?: { Name: string; Qtype: number; Qclass: number }[]
  Answer?: { TTL: number; data: string; name: string; type: number }[]
}

export type NodeRank = {
  Name: string
  Rank: string
  Weight: number
}

export type HonkStats = {
  outbounds: {
    name: string
    totalConns: number
    activeConns: number
    upload: number
    download: number
    errors: number
  }[]
}

export type LogRecord = {
  seq: number
  time: string
  type: string
  payload: string
  connectionId?: string
}

export type PanelConfig = {
  mode?: string
  'allow-lan'?: boolean
  ipv6?: boolean
  tun?: { enable?: boolean }
  [key: string]: unknown
}

export type ConnectionRecord = {
  id: string
  chains: string[]
  rule?: string
  rulePayload?: string
  download: number
  upload: number
  downloadSpeed?: number
  uploadSpeed?: number
  start: string | number
  metadata: {
    [key: string]: unknown
    destinationIP?: string
    destinationPort?: string
    host?: string
    sniffHost?: string
    network?: string
    process?: string
    processPath?: string
    remoteDestination?: string
    sourceIP?: string
    sourcePort?: string
    inboundName?: string
    inboundPort?: string
    inboundUser?: string
    type?: string
  }
}

export type ConnectionSnapshot = {
  active: ConnectionRecord[]
  closed: ConnectionRecord[]
  downloadTotal?: number
  uploadTotal?: number
}

export type ClashConnectionSnapshot = {
  connections: ConnectionRecord[]
  downloadTotal?: number
  uploadTotal?: number
  memory?: number
}

export type TrafficSnapshot = {
  downTotal?: number
  upTotal?: number
  down?: number
  up?: number
}

export type NativeRuntimeStatus = {
  memory: number
  goroutines: number
  connectionsIn: number
  connectionsOut: number
  trafficAvailable: boolean
}

export type TelemetryPoint = {
  time: number
  down: number
  up: number
  memory: number
  connections: number
}

export type MemorySnapshot = {
  inuse?: number
}

export type VersionInfo = {
  version?: string
  meta?: boolean
  premium?: boolean
  apiVersion?: number
}

export type NativeServiceStatus = {
  status: 'idle' | 'starting' | 'started' | 'stopping' | 'fatal'
  errorMessage?: string
}

export type NativeNetworkQualityRequest = {
  configURL?: string
  outboundTag?: string
  serial?: boolean
  maxRuntimeSeconds?: number
  http3?: boolean
}

export type NativeNetworkQualityProgress = {
  phase: number
  downloadCapacity: number
  uploadCapacity: number
  downloadRPM: number
  uploadRPM: number
  idleLatencyMs: number
  elapsedMs: number
  isFinal: boolean
  error?: string
  downloadCapacityAccuracy: number
  uploadCapacityAccuracy: number
  downloadRPMAccuracy: number
  uploadRPMAccuracy: number
}

export type NativeStunRequest = {
  server?: string
  outboundTag?: string
}

export type NativeStunProgress = {
  phase: number
  externalAddr?: string
  latencyMs: number
  natMapping: number
  natFiltering: number
  isFinal: boolean
  error?: string
  natTypeSupported: boolean
}

export type NativeTailscalePeer = {
  hostName?: string
  dnsName?: string
  os?: string
  tailscaleIPs: string[]
  online: boolean
  exitNode: boolean
  exitNodeOption: boolean
  active: boolean
  rxBytes: number
  txBytes: number
  keyExpiry: number
  stableID?: string
  expired: boolean
  sshHostKeys: string[]
  shareeNode: boolean
  lastSeen: number
  canReceiveFiles: boolean
}

export type NativeTailscaleEndpoint = {
  endpointTag: string
  backendState?: string
  stateText?: string
  authURL?: string
  networkName?: string
  magicDNSSuffix?: string
  self?: NativeTailscalePeer
  userGroups: { userID: number; loginName?: string; displayName?: string; profilePicURL?: string; peers: NativeTailscalePeer[] }[]
  exitNode?: NativeTailscalePeer
  keyAuth: boolean
  canShareFiles: boolean
  waitingFileCount: number
  receivingFileCount: number
  unreadFileCount: number
  certDomains: string[]
}

export type NativeTailscalePingRequest = {
  endpointTag: string
  peerIP: string
}

export type NativeTailscalePingResponse = {
  latencyMs: number
  isDirect: boolean
  endpoint?: string
  derpRegionID: number
  derpRegionCode?: string
  error?: string
  peerRelay?: string
}

export type NativeTailscaleSSHEvent =
  | { kind: 'banner'; message: string }
  | { kind: 'ready' }
  | { kind: 'output'; data: number[] }
  | { kind: 'exit'; exitCode: number; signal?: string; errorMessage?: string }
  | { kind: 'error'; message: string }

export type NativeTaildropInbox = {
  endpointTag: string
  files: { name: string; size: number; senderName?: string; modifiedAt: number }[]
  receiving: { name: string; size: number; receivedBytes: number; senderID?: string; senderName?: string }[]
}

export type NativeOpenConnectStatus = {
  endpoints: {
    endpointTag: string
    state: string
    stateText: string
    error?: string
    authChallenge?: { id: string; banner?: string; message?: string; error?: string; fields: { submissionKey: string; name?: string; label?: string; kind?: string; value?: string; options: { value: string; label: string }[] }[]; browser?: { url?: string; finalURL?: string; cookieNames: string[]; headerNames: string[]; callbackURLPrefixes: string[]; earlyCookieNames: string[]; cacheID?: string } }
    tunnelInfo?: { server?: string; flavor?: string; transport?: string; ipv4: string[]; ipv6: string[]; dns: string[]; mtu: number; connectedSince: number }
  }[]
}

export type NativeOpenVPNStatus = {
  endpoints: {
    endpointTag: string
    state: string
    stateText: string
    error?: string
    challenge?: { id: string; kind?: string; username?: string; message?: string; url?: string; secretMessage?: string; echo: boolean; previousError?: string; deadline: number }
    tunnelInfo?: { server?: string; network?: string; ipv4: string[]; ipv6: string[]; dns: string[]; mtu: number; connectedSince: number; cipher?: string }
  }[]
}

export type NativeNotification = {
  identifier: string
  typeName?: string
  typeID: number
  title?: string
  subtitle?: string
  body?: string
  openURL?: string
  cancelled?: boolean
}
