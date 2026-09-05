import type { BackendApiKind, BackendInstance } from '../types'

export type BackendFamily = 'clash' | 'mihomo' | 'singbox'

export type BackendProfile = {
  family: BackendFamily
  api: BackendApiKind
}

export type CapabilityVariant = 'clash' | 'mihomo' | 'singbox-clashapi' | 'singbox-api'

export type ApiCapability = {
  id: string
  label: string
  category: string
  endpoint: string
  variants: readonly CapabilityVariant[]
  since: Partial<Record<CapabilityVariant, string>>
  panel: boolean
  route?: 'overview' | 'proxies' | 'connections' | 'logs' | 'services'
}

/*
 * The Clash REST entries are based on zashboard's clash.ts and the copied
 * sing-box experimental/clashapi router. Native sing-box entries are taken
 * from daemon/started_service.proto. `since` is the first release line in
 * which the endpoint is safe to expose, not the date of the original source
 * commit. Unsupported variants are intentionally absent from the rendered
 * list instead of being shown as disabled UI.
 */
export const API_CAPABILITIES: readonly ApiCapability[] = [
  {
    id: 'version', label: 'Version', category: 'Runtime', endpoint: 'GET /version | GetVersion', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true,
  },
  {
    id: 'logs', label: 'Logs stream', category: 'Runtime', endpoint: 'WS /logs | SubscribeLog', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true, route: 'logs',
  },
  {
    id: 'runtime-status', label: 'Traffic and connection status', category: 'Runtime', endpoint: 'WS /traffic, /connections | SubscribeStatus/SubscribeConnections', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true, route: 'overview',
  },
  {
    id: 'configs', label: 'Configuration read and update', category: 'Runtime', endpoint: 'GET/PATCH/PUT /configs', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi'], panel: true,
  },
  {
    id: 'proxies', label: 'Proxy groups and nodes', category: 'Proxy routing', endpoint: 'GET/PUT /proxies | SubscribeGroups', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true, route: 'proxies',
  },
  {
    id: 'proxy-delay', label: 'Proxy URL test', category: 'Proxy routing', endpoint: 'GET /proxies/:name/delay | URLTest', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true, route: 'proxies',
  },
  {
    id: 'group-delay', label: 'Group URL test', category: 'Proxy routing', endpoint: 'GET /group/:name/delay', since: { mihomo: '1.11.2', 'singbox-clashapi': '1.3.0' },
    variants: ['mihomo', 'singbox-clashapi'], panel: true, route: 'proxies',
  },
  {
    id: 'proxy-providers', label: 'Proxy providers and health checks', category: 'Proxy routing', endpoint: 'GET/PUT /providers/proxies', since: { clash: '0.17.0', mihomo: '0.17.0', 'singbox-clashapi': '1.0.0' },
    variants: ['clash', 'mihomo'], panel: true, route: 'proxies',
  },
  {
    id: 'proxy-provider-node', label: 'Provider node health checks', category: 'Proxy routing', endpoint: 'GET /providers/proxies/:provider/:name/healthcheck', since: { mihomo: '1.16.0' },
    variants: ['mihomo'], panel: true, route: 'proxies',
  },
  {
    id: 'rules', label: 'Rules and rule providers', category: 'Routing', endpoint: 'GET /rules, /providers/rules', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi'], panel: true, route: 'overview',
  },
  {
    id: 'connections', label: 'Connections and close actions', category: 'Runtime', endpoint: 'WS/GET/DELETE /connections | SubscribeConnections', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true, route: 'connections',
  },
  {
    id: 'dns', label: 'DNS query', category: 'Network', endpoint: 'GET /dns/query', since: { mihomo: '1.14.2', 'singbox-clashapi': '1.2.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi'], panel: true,
  },
  {
    id: 'cache', label: 'Fake-IP and DNS cache flush', category: 'Network', endpoint: 'POST /cache/fakeip/flush, /cache/dns/flush', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi'], panel: true,
  },
  {
    id: 'memory', label: 'Memory usage', category: 'Runtime', endpoint: 'GET/WS /memory | SubscribeStatus', since: { clash: '1.14.4', mihomo: '1.14.4', 'singbox-clashapi': '1.3.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true, route: 'overview',
  },
  {
    id: 'group-control', label: 'Proxy group selection', category: 'Proxy routing', endpoint: 'PUT /proxies/:name | SelectOutbound', since: { clash: '0.1.0', mihomo: '0.1.0', 'singbox-clashapi': '1.0.0', 'singbox-api': '1.14.0' },
    variants: ['clash', 'mihomo', 'singbox-clashapi', 'singbox-api'], panel: true, route: 'proxies',
  },
  {
    id: 'rule-disable', label: 'Rule enable and disable', category: 'Routing', endpoint: 'PATCH /rules/disable', since: { mihomo: '1.19.19' },
    variants: ['mihomo'], panel: true,
  },
  {
    id: 'fixed-proxy-delete', label: 'Fixed proxy deletion', category: 'Proxy routing', endpoint: 'DELETE /proxies/:name', since: { mihomo: '1.18.9' },
    variants: ['mihomo'], panel: true,
  },
  {
    id: 'storage', label: 'zashboard storage sync', category: 'Panel integration', endpoint: 'GET/PUT/DELETE /storage/:key', since: { mihomo: '1.19.24' },
    variants: ['mihomo'], panel: true,
  },
  {
    id: 'maintenance', label: 'Core restart, upgrade and Geo update', category: 'Maintenance', endpoint: 'POST /restart, /upgrade, /configs/geo', since: { mihomo: '1.14.3' },
    variants: ['mihomo'], panel: true,
  },
  {
    id: 'ui-upgrade', label: 'External UI upgrade', category: 'Maintenance', endpoint: 'POST /upgrade/ui', since: { mihomo: '1.14.3', 'singbox-clashapi': '1.12.0-beta.5' },
    variants: ['mihomo', 'singbox-clashapi'], panel: true,
  },
  {
    id: 'native-log-control', label: 'Log level and log clearing', category: 'Native sing-box', endpoint: 'GetDefaultLogLevel/ClearLogs', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'native-mode', label: 'Clash mode subscription and switching', category: 'Native sing-box', endpoint: 'GetClashModeStatus/SubscribeClashMode/SetClashMode', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'native-outbounds', label: 'Outbound subscription', category: 'Native sing-box', endpoint: 'SubscribeOutbounds', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'network-quality', label: 'Network quality test', category: 'Native sing-box', endpoint: 'StartNetworkQualityTest', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'stun', label: 'STUN test', category: 'Native sing-box', endpoint: 'StartSTUNTest', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'tailscale', label: 'Tailscale status, ping and exit node', category: 'Native sing-box', endpoint: 'SubscribeTailscaleStatus/StartTailscalePing/SetTailscaleExitNode/TailscaleLogout', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'tailscale-ssh', label: 'Tailscale SSH', category: 'Native sing-box', endpoint: 'StartTailscaleSSHSession', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'taildrop', label: 'Taildrop file operations', category: 'Native sing-box', endpoint: 'SubscribeTaildropInbox/SendTaildropFiles/DownloadTaildropFile/DeleteTaildropFile', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'usbip', label: 'USB/IP', category: 'Native sing-box', endpoint: 'ProvideUSBDevices/SubscribeUSBIPServerStatus', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'vpn-auth', label: 'OpenConnect and OpenVPN status/auth', category: 'Native sing-box', endpoint: 'SubscribeOpenConnectStatus/SubmitOpenConnectAuthResponse/SubscribeOpenVPNStatus/SubmitOpenVPNChallengeResponse', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'notifications', label: 'Notifications', category: 'Native sing-box', endpoint: 'SubscribeNotifications', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: false,
  },
  {
    id: 'native-services', label: 'Native service tools', category: 'Native sing-box', endpoint: 'NetworkQuality/STUN/Tailscale/Taildrop/USBIP/VPN', since: { 'singbox-api': '1.14.0' }, variants: ['singbox-api'], panel: true, route: 'services',
  },
]

export function resolveBackendProfile(
  instance: Pick<BackendInstance, 'kind' | 'api'> | undefined,
  version = '',
  meta = false,
): BackendProfile {
  const api: BackendApiKind = instance?.api === 'singbox' ? 'singbox' : 'clashapi'
  // Native sing-box is explicitly selected. For Clash API instances, the
  // version response distinguishes sing-box's compatibility router from
  // Mihomo's standard Clash API.
  void meta
  const family: BackendFamily = api === 'singbox' || /sing[- ]?box/i.test(version)
    ? 'singbox'
    : 'mihomo'
  return { family, api }
}

function variantFor(profile: BackendProfile): CapabilityVariant {
  if (profile.family === 'mihomo') return 'mihomo'
  if (profile.family === 'clash') return 'clash'
  return profile.api === 'singbox' ? 'singbox-api' : 'singbox-clashapi'
}

type ParsedVersion = {
  major: number
  minor: number
  patch: number
  prerelease: string
}

function parseVersion(value: string): ParsedVersion | null {
  const match = value.match(/(?:^|[^\d])v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3] ?? 0),
    prerelease: match[4] ?? '',
  }
}

function compareVersion(left: ParsedVersion, right: ParsedVersion) {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) return left[key] - right[key]
  }
  if (!left.prerelease && right.prerelease) return 1
  if (left.prerelease && !right.prerelease) return -1
  return left.prerelease.localeCompare(right.prerelease, undefined, { numeric: true })
}

function isVersionSupported(capability: ApiCapability, profile: BackendProfile, version: string) {
  const since = capability.since[variantFor(profile)]
  if (!since) return false
  // Native sing-box exposes GetVersion through gRPC. The selected native
  // surface is enough to gate capabilities before the first probe completes.
  if (profile.api === 'singbox' && !version) return true
  const current = parseVersion(version)
  const minimum = parseVersion(since)
  return current != null && minimum != null && compareVersion(current, minimum) >= 0
}

export function getCapabilitySince(capability: ApiCapability, profile: BackendProfile) {
  return capability.since[variantFor(profile)]
}

export function getVisibleCapabilities(profile: BackendProfile, version = '') {
  const variant = variantFor(profile)
  return API_CAPABILITIES.filter((capability) => capability.variants.includes(variant) && isVersionSupported(capability, profile, version))
}

export function hasCapability(profile: BackendProfile, id: string, version = '') {
  const variant = variantFor(profile)
  return API_CAPABILITIES.some((capability) => capability.id === id && capability.variants.includes(variant) && isVersionSupported(capability, profile, version))
}

export function hasPanelCapability(profile: BackendProfile, id: string, version = '') {
  if (profile.api === 'singbox' && id === 'configs') {
    // Native sing-box exposes mode through Get/SetClashMode rather than the
    // Clash REST /configs resource, but the shared quick mode control can use it.
    return hasCapability(profile, 'native-mode', version)
  }
  const capability = API_CAPABILITIES.find((item) => item.id === id)
  return Boolean(capability?.panel && hasCapability(profile, id, version))
}
