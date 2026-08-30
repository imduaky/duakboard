import type { BackendApiKind, BackendKind } from '../types'

const units = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBackendKind(kind: BackendKind | undefined) {
  return kind === 'singbox' ? 'sing-box API' : kind === 'mihomo' ? 'Mihomo' : kind === 'clash' ? 'Clash API' : '-'
}

export function formatApiSurface(api: BackendApiKind | undefined, kind: BackendKind | undefined) {
  if (kind === 'singbox' && api === 'singbox') return 'sing-box API'
  if (kind === 'singbox') return 'Clash API compatibility'
  return 'Clash API'
}

export function formatBytes(value: number | undefined, digits = 1) {
  const safe = Number.isFinite(value ?? NaN) ? Math.max(0, value ?? 0) : 0
  if (safe < 1024) return `${safe.toFixed(0)} B`

  let current = safe
  let unit = 0
  while (current >= 1024 && unit < units.length - 1) {
    current /= 1024
    unit += 1
  }
  return `${current.toFixed(digits)} ${units[unit]}`
}

export function formatSpeed(value: number | undefined) {
  return `${formatBytes(value ?? 0)}/s`
}

export function formatLatency(value?: number) {
  if (value == null || !Number.isFinite(value)) return '-'
  return `${Math.round(value)}`
}

export function formatRelativeTime(input: string | number) {
  const date = new Date(input)
  if (Number.isNaN(date.getTime())) return '-'

  const diff = Date.now() - date.getTime()
  const seconds = Math.round(diff / 1000)
  if (Math.abs(seconds) < 60) return `${seconds}s`
  const minutes = Math.round(seconds / 60)
  if (Math.abs(minutes) < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  return `${days}d`
}
