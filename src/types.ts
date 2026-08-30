export type BackendKind = 'clash' | 'mihomo' | 'singbox'
export type BackendApiKind = 'clashapi' | 'singbox'

export type BackendInstance = {
  id: string
  label: string
  kind: BackendKind
  /** Native sing-box API is gRPC; old instances default to the Clash REST surface. */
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
}
