import type { BackendInstance, BackendKind } from '../types'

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
  const port = query.get('port')

  if (!host || !port) return null

  const kind = (query.get('kind') as BackendKind | null) ?? 'clash'
  const protocol = query.get('protocol')

  return {
    label: query.get('label') || `${host}:${port}`,
    kind,
    protocol: protocol === 'https' ? 'https' : 'http',
    host,
    port,
    basePath: query.get('secondaryPath') || query.get('basePath') || '',
    token: query.get('secret') || '',
  }
}
