import type { BackendApiKind, PanelConfig, ProxyNode } from '../types'

export function isProxyGroup(node: ProxyNode) {
  return Array.isArray(node.all) && node.all.length > 0
}

export function isGlobalGroupName(name: string) {
  const value = name.trim().toLowerCase()
  return value === 'global' || value === '全局'
}

export function isSingBoxBackend(kind: string | undefined, version: string | undefined, api?: BackendApiKind) {
  return api === 'singbox' || kind === 'singbox' || /sing[- ]?box/i.test(version ?? '')
}

export function findGlobalGroup(proxies: Record<string, ProxyNode>) {
  const entry = Object.entries(proxies).find(([name, proxy]) => isGlobalGroupName(name) && isProxyGroup(proxy))
  return entry ? { name: entry[0], group: entry[1] } : null
}

export function getModeOptions(config: PanelConfig | null) {
  const configured = [config?.['mode-list'], config?.modes].find((value) => Array.isArray(value))
  const modes = (configured as unknown[] | undefined)?.filter((value): value is string => typeof value === 'string')
  return modes?.length ? modes : ['rule', 'global', 'direct']
}

export function getDefaultGlobalMode(config: PanelConfig | null) {
  const modes = getModeOptions(config)
  return modes.find((mode) => mode.trim().toLowerCase() === 'global')
    ?? modes.find((mode) => mode.trim().toLowerCase().includes('global'))
    ?? modes[0]
    ?? ''
}

export function getCurrentMode(config: PanelConfig | null) {
  const value = [config?.clash_mode, config?.['clash-mode'], config?.mode].find((item) => typeof item === 'string')
  return typeof value === 'string' ? value : ''
}

export function getModeField(config: PanelConfig | null) {
  if (config && typeof config.clash_mode === 'string') return 'clash_mode'
  if (config && typeof config['clash-mode'] === 'string') return 'clash-mode'
  return 'mode'
}

export function getNodeLatency(node: ProxyNode | undefined) {
  const history = node?.history
  if (!history?.length) return undefined
  return history[history.length - 1]?.delay
}
