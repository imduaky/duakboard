import type { BackendApiKind, BackendInstance, BackendKind } from '../types'

export function normalizeBasePath(basePath: string) {
  if (!basePath) return ''
  if (basePath === '/') return ''
  return `/${basePath.replace(/^\/+|\/+$/g, '')}`
}

export function normalizeHost(host: string) {
  const value = host.trim()
  if (!value) return ''
  if (value.startsWith('[') && value.endsWith(']')) return value
  return value.includes(':') ? `[${value}]` : value
}

export function instanceBaseUrl(instance: Pick<BackendInstance, 'protocol' | 'host' | 'port' | 'basePath'>) {
  const host = normalizeHost(instance.host)
  const port = instance.port.trim()
  return `${instance.protocol}://${host}${port ? `:${port}` : ''}${normalizeBasePath(instance.basePath)}`
}

export function instanceWsUrl(
  instance: Pick<BackendInstance, 'protocol' | 'host' | 'port' | 'basePath'>,
  path: string,
  token?: string,
) {
  const url = new URL(`${instanceBaseUrl(instance)}${path.startsWith('/') ? path : `/${path}`}`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  if (token != null) {
    url.searchParams.set('token', token)
  }
  return url
}

export function parseBootstrapInstance(search: string): Partial<BackendInstance> | null {
  const query = new URLSearchParams(search)
  const host = query.get('hostname') || query.get('host')
  const rawPort = query.get('port')?.trim() || ''

  if (!host) return null
  if (rawPort && (!/^\d{1,5}$/.test(rawPort) || Number(rawPort) < 1 || Number(rawPort) > 65535)) return null

  const rawKind = query.get('kind')
  const api = query.get('api') as BackendApiKind | null
  const kind: BackendKind = api === 'singbox'
    ? 'singbox'
    : rawKind === 'mihomo' || rawKind === 'singbox' ? rawKind : 'clash'
  const protocol = query.get('protocol')

  return {
    label: query.get('label') || `${host}${rawPort ? `:${rawPort}` : ''}`,
    kind,
    ...(api === 'singbox' || api === 'clashapi' ? { api } : {}),
    protocol: protocol === 'https' ? 'https' : 'http',
    host,
    port: rawPort,
    basePath: query.get('secondaryPath') || query.get('basePath') || '',
    token: query.get('secret') || '',
  }
}
