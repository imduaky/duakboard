import * as Dialog from '@radix-ui/react-dialog'
import { Activity, ArrowLeft, Check, ChevronDown, ChevronRight, Database, Download, FileCog, Globe2, LogOut, RefreshCw, RotateCcw, Search, ServerCog, ShieldCheck, Terminal, Trash2, Upload, Usb, Wifi, Wrench, X, Zap } from 'lucide-react'
import { encode as encodeQR } from 'uqr'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, MouseEvent, ReactNode } from 'react'
import { JsonViewer } from '../components/JsonViewer'
import { TelemetryChart } from '../components/TelemetryChart'
import { Badge, Button, IconButton, Input, Panel, Select, Toggle } from '../components/Ui'
import { useInstances } from '../state/instances'
import { useProxyPreferences } from '../state/preferences'
import { useRuntime } from '../state/runtime'
import { formatApiSurface, formatBackendKind } from '../utils/format'
import { getCurrentMode, getDefaultGlobalMode, getModeOptions, isGlobalGroupName, isProxyGroup } from '../utils/proxy'
import { instanceBaseUrl } from '../utils/url'
import { getCapabilitySince, getVisibleCapabilities, hasPanelCapability } from '../utils/capabilities'
import type { DNSQuery } from '../types'
import { useTranslation } from '../i18n'
import { useSessionState } from '../utils/sessionState'
import type { PanelSocket } from '../api/client'
import type { NativeNetworkQualityProgress, NativeOpenConnectStatus, NativeOpenVPNStatus, NativeStunProgress, NativeTaildropInbox, NativeTailscaleEndpoint, NativeTailscalePingResponse, NativeTailscaleSSHEvent, ProxyNode } from '../types'

const dnsRecordTypes = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SRV', 'SOA', 'PTR', 'CAA']

function parseSocketValue<T>(event: MessageEvent<string>) {
  try { return JSON.parse(String(event.data)) as T } catch { return null }
}

function NativeMetric({ label, value }: { label: string; value: string | number }) {
  return <div className="native-result-metric"><span>{label}</span><strong>{value}</strong></div>
}

function LocalQRCode({ value }: { value: string }) {
  const qr = useMemo(() => encodeQR(value, { border: 2 }), [value])
  const path = useMemo(() => qr.data.flatMap((row, y) => row.flatMap((dark, x) => dark ? [`M${x} ${y}h1v1h-1z`] : [])).join(''), [qr])
  return <svg className="native-auth-qr" viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="Tailscale authentication QR code"><path d={path} fill="currentColor" shapeRendering="crispEdges" /></svg>
}

function OutboundSelector({ value, outbounds, onChange, disabled = false }: { value: string; outbounds: ProxyNode[]; onChange: (value: string) => void; disabled?: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const filtered = outbounds.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase()))
  const choose = (next: string) => { onChange(next); setOpen(false) }
  return <>
    <div className="native-outbound-field">
      <span>{t('Outbound')}</span>
      <button type="button" className="native-outbound-trigger" disabled={disabled} onClick={() => { setQuery(''); setOpen(true) }}><span>{value || t('Default')}</span><ChevronRight size={16} /></button>
    </div>
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <div className="settings-modal-layer">
          <Dialog.Overlay className="settings-modal-backdrop" />
          <Dialog.Content className="settings-modal native-outbound-modal">
            <header className="settings-modal__head"><Dialog.Title asChild><h2>{t('Outbound')}</h2></Dialog.Title><Dialog.Close asChild><IconButton label={t('Close outbound selector')} icon={<X size={16} />} /></Dialog.Close></header>
            <div className="settings-modal__body"><Input type="search" ariaLabel={t('Search outbounds')} value={query} onChange={setQuery} placeholder={t('Search')} /><div className="native-outbound-list"><button type="button" className="native-outbound-option" onClick={() => choose('')}><span><strong>{t('Default')}</strong><small>{t('Use the backend default')}</small></span>{value === '' ? <Check size={16} /> : null}</button>{filtered.map((item) => <button type="button" className="native-outbound-option" key={item.name} onClick={() => choose(item.name)}><span><strong>{item.name}</strong><small>{item.type || t('Outbound')}</small></span>{value === item.name ? <Check size={16} /> : null}</button>)}</div></div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  </>
}

function formatNativeBitrate(value: number) {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)} Gbps`
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} Mbps`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)} kbps`
  return `${Math.round(value)} bps`
}

type NetworkQualitySample = NativeNetworkQualityProgress & { sampleTime: number }
type TailscalePingSample = { time: number; latency: number }

type NativeServiceView = 'menu' | 'runtime' | 'network' | 'stun' | 'tailscale' | 'taildrop' | 'vpn' | 'usbip'

const nativeServiceViewByInstance = new Map<string, NativeServiceView>()

function NativeServiceMenuRow({ icon, title, description, onClick }: { icon: ReactNode; title: string; description: string; onClick: () => void }) {
  return (
    <button type="button" className="native-service-menu-row" onClick={onClick}>
      <span className="native-service-menu-row__icon">{icon}</span>
      <span className="native-service-menu-row__copy"><strong>{title}</strong><small>{description}</small></span>
      <ChevronRight size={17} className="native-service-menu-row__arrow" />
    </button>
  )
}

function activateQualityRow(event: MouseEvent<HTMLDivElement>) {
  const target = event.target as HTMLElement
  if (target.closest('button, input, select, textarea, a')) return
  const control = event.currentTarget.querySelector('input, select, button') as HTMLElement | null
  control?.focus()
  control?.click()
}

function formatCapabilityEndpoint(endpoint: string, profile: ReturnType<typeof useRuntime>['backendProfile']) {
  // Keep the audit column consistent: a selected native instance exposes RPC
  // methods, while Clash-compatible instances expose REST paths.
  if (profile.api === 'singbox') {
    const rpcPart = endpoint.split('|').slice(1).join('|').trim() || endpoint
    return `RPC ${rpcPart.replace(/^RPC\s+/i, '')}`
  }
  const rest = endpoint.split('|')[0]?.trim() || endpoint
  return `REST ${rest}`
}

export function NativeServices({ runtime }: { runtime: ReturnType<typeof useRuntime> }) {
  const { t } = useTranslation()
  const sockets = useRef<PanelSocket[]>([])
  const progressSockets = useRef<Record<string, PanelSocket | undefined>>({})
  const serviceStateInstance = useRef<string | null>(null)
  const instanceKey = runtime.client?.instance.id ?? ''
  const [serviceStatus, setServiceStatus] = useState<unknown>(null)
  const [defaultLogLevel, setDefaultLogLevel] = useState('')
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [warnings, setWarnings] = useState<unknown[]>([])
  const [outbounds, setOutbounds] = useState<ProxyNode[]>([])
  const [selectedOutbound, setSelectedOutbound] = useSessionState(`services:${instanceKey}:network-outbound`, '')
  const [networkForm, setNetworkForm] = useSessionState(`services:${instanceKey}:network-form`, { configURL: 'https://mensura.cdn-apple.com/api/v1/gm/config', maxRuntimeSeconds: '20', serial: false, http3: false })
  const [networkProgress, setNetworkProgress] = useState<NativeNetworkQualityProgress | null>(null)
  const [networkHistory, setNetworkHistory] = useState<NetworkQualitySample[]>([])
  const networkStartedAt = useRef<number | null>(null)
  const networkLastElapsed = useRef(0)
  const [runningTests, setRunningTests] = useState<Record<string, boolean>>({})
  const [stunForm, setStunForm] = useSessionState(`services:${instanceKey}:stun-form`, { server: 'stun.voipgate.com:3478', outboundTag: '' })
  const [stunProgress, setStunProgress] = useState<NativeStunProgress | null>(null)
  const [tailscale, setTailscale] = useState<NativeTailscaleEndpoint[]>([])
  const [tailscaleError, setTailscaleError] = useState('')
  const [tailscaleEndpoint, setTailscaleEndpoint] = useSessionState(`services:${instanceKey}:tailscale-endpoint`, '')
  const tailscaleEndpointTags = useRef<string[]>([])
  const [tailscalePeer, setTailscalePeer] = useSessionState(`services:${instanceKey}:tailscale-peer`, '')
  const [tailscalePing, setTailscalePing] = useState<NativeTailscalePingResponse | null>(null)
  const [tailscalePingHistory, setTailscalePingHistory] = useSessionState<TailscalePingSample[]>(`services:${instanceKey}:tailscale-ping-history`, [])
  const [tailscaleSSH, setTailscaleSSH] = useState<PanelSocket | null>(null)
  const [tailscaleSSHOutput, setTailscaleSSHOutput] = useState('')
  const [tailscaleSSHInput, setTailscaleSSHInput] = useState('')
  const [certificateDomain, setCertificateDomain] = useSessionState(`services:${instanceKey}:certificate-domain`, '')
  const [taildropEndpoint, setTaildropEndpoint] = useSessionState(`services:${instanceKey}:taildrop-endpoint`, '')
  const [taildrop, setTaildrop] = useState<NativeTaildropInbox | null>(null)
  const [taildropDownload, setTaildropDownload] = useState('')
  const [taildropPeer, setTaildropPeer] = useSessionState(`services:${instanceKey}:taildrop-peer`, '')
  const [taildropUpload, setTaildropUpload] = useState<{ name: string; size: number; sentBytes: number; completed: boolean; error?: string }[]>([])
  const [taildropDragging, setTaildropDragging] = useState(false)
  const taildropDragDepth = useRef(0)
  const taildropUploadSocket = useRef<PanelSocket | null>(null)
  const taildropFileInput = useRef<HTMLInputElement | null>(null)
  const [openConnect, setOpenConnect] = useState<unknown>(null)
  const [openVPN, setOpenVPN] = useState<unknown>(null)
  const [usbip, setUSBIP] = useState<unknown>(null)
  const [notifications, setNotifications] = useState<unknown[]>([])
  const [openConnectValues, setOpenConnectValues] = useState<Record<string, string>>({})
  const [openVPNValues, setOpenVPNValues] = useState<Record<string, string>>({})
  const [serviceView, setServiceView] = useSessionState<NativeServiceView>(`services:${instanceKey}:view`, nativeServiceViewByInstance.get(instanceKey) ?? 'menu')
  const [tailscaleDetailPeer, setTailscaleDetailPeer] = useSessionState<string | null>(`services:${instanceKey}:tailscale-detail-peer`, null)

  useEffect(() => {
    if (serviceView !== 'taildrop') return () => undefined
    const isFileDrag = (event: globalThis.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')
    const dragOver = (event: globalThis.DragEvent) => {
      if (!isFileDrag(event)) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
    }
    const enter = (event: globalThis.DragEvent) => {
      if (!isFileDrag(event)) return
      event.preventDefault()
      taildropDragDepth.current += 1
      setTaildropDragging(true)
    }
    const leave = (event: globalThis.DragEvent) => {
      if (!isFileDrag(event)) return
      taildropDragDepth.current = Math.max(0, taildropDragDepth.current - 1)
      if (!taildropDragDepth.current) setTaildropDragging(false)
    }
    const drop = (event: globalThis.DragEvent) => {
      if (!isFileDrag(event)) return
      event.preventDefault()
      taildropDragDepth.current = 0
      setTaildropDragging(false)
      void uploadTaildrop(Array.from(event.dataTransfer?.files ?? []))
    }
    // Capture at the window boundary. This prevents the browser from opening
    // the file and makes the complete Taildrop workspace a valid drop target.
    window.addEventListener('dragover', dragOver, true)
    window.addEventListener('dragenter', enter, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('drop', drop, true)
    return () => {
      window.removeEventListener('dragover', dragOver, true)
      window.removeEventListener('dragenter', enter, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('drop', drop, true)
      taildropDragDepth.current = 0
    }
  }, [runtime.client, serviceView, t, taildropEndpoint, taildropPeer])

  useEffect(() => {
    setServiceView(nativeServiceViewByInstance.get(instanceKey) ?? 'menu')
  }, [instanceKey])

  useEffect(() => {
    if (instanceKey) nativeServiceViewByInstance.set(instanceKey, serviceView)
  }, [instanceKey, serviceView])

  useEffect(() => {
    const returnHome = () => {
      setServiceView('menu')
      setTailscaleDetailPeer(null)
    }
    window.addEventListener('duakboard:services-home', returnHome)
    return () => window.removeEventListener('duakboard:services-home', returnHome)
  }, [])

  const closeSockets = () => {
    sockets.current.forEach((socket) => socket.close())
    sockets.current = []
    progressSockets.current = {}
    setRunningTests({})
  }

  const attach = (socket: PanelSocket, onMessage: (value: unknown) => void) => {
    sockets.current.push(socket)
    socket.onmessage = (event) => {
      const value = parseSocketValue<unknown>(event)
      if (value !== null) onMessage(value)
    }
  }

  useEffect(() => {
    if (runtime.backendProfile.api !== 'singbox' || !runtime.client) return () => undefined
    let cancelled = false
    const switchedInstance = serviceStateInstance.current !== runtime.client.instance.id
    serviceStateInstance.current = runtime.client.instance.id
    if (switchedInstance) {
      setServiceStatus(null)
      setDefaultLogLevel('')
      setStartedAt(null)
      setWarnings([])
      setOutbounds([])
      setNetworkProgress(null)
      setNetworkHistory([])
      networkStartedAt.current = null
      networkLastElapsed.current = 0
      setStunProgress(null)
      setTailscale([])
      tailscaleEndpointTags.current = []
      setTailscaleError('')
      setTailscalePing(null)
      setTailscalePingHistory([])
      setTaildrop(null)
      setTaildropUpload([])
      setTaildropDragging(false)
      taildropUploadSocket.current?.close()
      taildropUploadSocket.current = null
      setOpenConnect(null)
      setOpenVPN(null)
      setUSBIP(null)
      setNotifications([])
      setOpenConnectValues({})
      setOpenVPNValues({})
    }
    closeSockets()
    const client = runtime.client
    if (serviceView === 'runtime') {
      attach(client.serviceStatusSocket(), (value) => { if (!cancelled) setServiceStatus(value) })
      void client.defaultLogLevel().then((value) => { if (!cancelled) setDefaultLogLevel(String((value as { level?: string }).level ?? '')) }).catch(() => {})
      void client.startedAt().then((value) => { if (!cancelled) setStartedAt(Number((value as { startedAt?: number }).startedAt ?? 0)) }).catch(() => {})
      void client.deprecatedWarnings().then((value) => { if (!cancelled) setWarnings(Array.isArray(value) ? value : []) }).catch(() => {})
    }
    if (serviceView === 'network' || serviceView === 'stun' || serviceView === 'tailscale' || serviceView === 'taildrop') {
      void client.outbounds().then((value) => {
        if (cancelled) return
        const items = value as ProxyNode[]
        setOutbounds(items)
        if ((serviceView === 'tailscale' || serviceView === 'taildrop') && items.length) {
          const endpointTags = items.filter((item) => /tailscale/i.test(item.type)).map((item) => item.name)
          tailscaleEndpointTags.current = endpointTags
          if (endpointTags.length) setTailscale((current) => current.length ? current : endpointTags.map((endpointTag) => ({ endpointTag, backendState: 'Unknown', stateText: t('Status unavailable'), userGroups: [], keyAuth: false, canShareFiles: false, waitingFileCount: 0, receivingFileCount: 0, unreadFileCount: 0, certDomains: [] })))
        }
      }).catch(() => {})
    }
    if (serviceView === 'tailscale' || serviceView === 'taildrop') {
      let retryTimer: number | null = null
      const connectTailscaleStatus = () => {
        if (cancelled) return
        const tailscaleSocket = client.tailscaleStatusSocket()
        tailscaleSocket.onerror = (event) => {
          if (cancelled) return
          const reason = (event as ErrorEvent).error
          setTailscaleError(reason instanceof Error ? reason.message : t('Tailscale status stream unavailable'))
        }
        attach(tailscaleSocket, (value) => {
          if (cancelled || !value) return
          const endpoints = Array.isArray(value)
            ? value as NativeTailscaleEndpoint[]
            : Array.isArray((value as { endpoints?: unknown }).endpoints)
              ? (value as { endpoints: NativeTailscaleEndpoint[] }).endpoints
              : [value as NativeTailscaleEndpoint]
          const valid = endpoints
            .filter((endpoint): endpoint is NativeTailscaleEndpoint => Boolean(endpoint))
            .map((endpoint, index) => ({ ...endpoint, endpointTag: endpoint.endpointTag || tailscaleEndpointTags.current[index] || '' }))
            .filter((endpoint) => endpoint.endpointTag)
          setTailscaleError('')
          if (!valid.length) return
          setTailscaleEndpoint((selected) => selected || valid[0].endpointTag)
          // A status stream may emit one endpoint per frame. Merge by tag so a
          // later update does not make the other configured endpoints vanish.
          setTailscale((current) => {
            const next = new Map(current.map((endpoint) => [endpoint.endpointTag, endpoint]))
            valid.forEach((endpoint) => next.set(endpoint.endpointTag, endpoint))
            return [...next.values()]
          })
        })
        tailscaleSocket.onclose = () => {
          if (!cancelled) retryTimer = window.setTimeout(connectTailscaleStatus, 3000)
        }
      }
      connectTailscaleStatus()
      // The effect cleanup closes the socket; this timer only exists to bridge
      // a transient native stream disconnect.
      return () => { cancelled = true; if (retryTimer != null) window.clearTimeout(retryTimer); closeSockets() }
    }
    if (serviceView === 'vpn') {
      attach(client.openConnectStatusSocket(), (value) => { if (!cancelled) setOpenConnect(value) })
      attach(client.openVPNStatusSocket(), (value) => { if (!cancelled) setOpenVPN(value) })
    }
    if (serviceView === 'usbip') {
      attach(client.usbipStatusSocket(), (value) => { if (!cancelled) setUSBIP(value) })
      attach(client.notificationsSocket(), (value) => { if (!cancelled) setNotifications((current) => [...current, value].slice(-40)) })
    }
    return () => { cancelled = true; closeSockets() }
  }, [runtime.backendProfile.api, runtime.client, serviceView, t])

  useEffect(() => {
    if (runtime.backendProfile.api !== 'singbox' || !runtime.client || serviceView !== 'taildrop' || !taildropEndpoint) return () => undefined
    const socket = runtime.client.taildropSocket(taildropEndpoint)
    attach(socket, (value) => setTaildrop(value as NativeTaildropInbox))
    return () => socket.close()
  }, [runtime.backendProfile.api, runtime.client, serviceView, taildropEndpoint])

  if (runtime.backendProfile.api !== 'singbox') return null

  const runProgress = (key: string, socket: PanelSocket, setValue: (value: never) => void) => {
    progressSockets.current[key]?.close()
    progressSockets.current[key] = socket
    setRunningTests((current) => ({ ...current, [key]: true }))
    sockets.current.push(socket)
    socket.onmessage = (event) => {
      const value = parseSocketValue<never>(event)
      if (value !== null) setValue(value)
    }
    socket.addEventListener('close', () => {
      if (progressSockets.current[key] === socket) progressSockets.current[key] = undefined
      setRunningTests((current) => ({ ...current, [key]: false }))
    })
  }

  const stopProgress = (key: string) => {
    progressSockets.current[key]?.close()
    progressSockets.current[key] = undefined
    setRunningTests((current) => ({ ...current, [key]: false }))
  }

  const startNetworkQuality = () => {
    if (!runtime.client) return
    setNetworkProgress(null)
    setNetworkHistory([])
    networkStartedAt.current = Date.now()
    networkLastElapsed.current = 0
    runProgress('network-quality', runtime.client.networkQualitySocket({ configURL: networkForm.configURL.trim() || undefined, outboundTag: selectedOutbound || undefined, maxRuntimeSeconds: Number(networkForm.maxRuntimeSeconds) || undefined, serial: networkForm.serial, http3: networkForm.http3 }), ((value: never) => {
      const progress = value as unknown as NativeNetworkQualityProgress
      setNetworkProgress(progress)
      if (progress.isFinal) {
        setRunningTests((current) => ({ ...current, 'network-quality': false }))
      }
      const startedAt = networkStartedAt.current ?? Date.now()
      const elapsedMs = Number(progress.elapsedMs)
      const fallbackElapsed = Math.max(0, Date.now() - startedAt)
      const sampleElapsed = elapsedMs > 0
        ? Math.max(networkLastElapsed.current, elapsedMs)
        : Math.max(networkLastElapsed.current + (progress.isFinal ? 1 : 0), fallbackElapsed)
      networkLastElapsed.current = sampleElapsed
      const sampleTime = startedAt + sampleElapsed
      // Keep the full test window (with a generous cap) so the horizontal
      // axis represents elapsed seconds rather than an arbitrary sample count.
      setNetworkHistory((current) => [...current, { ...progress, sampleTime }].slice(-240))
    }))
  }

  const startStun = () => {
    if (!runtime.client) return
    setStunProgress(null)
    runProgress('stun', runtime.client.stunSocket({ server: stunForm.server.trim(), outboundTag: stunForm.outboundTag.trim() || undefined }), setStunProgress as (value: never) => void)
  }

  const pingTailscale = () => {
    if (!runtime.client || !tailscaleEndpoint || !tailscalePeer) return
    setTailscalePing(null)
    setTailscalePingHistory([])
    runProgress('tailscale-ping', runtime.client.tailscalePingSocket({ endpointTag: tailscaleEndpoint, peerIP: tailscalePeer }), ((value: never) => {
      const ping = value as unknown as NativeTailscalePingResponse
      setTailscalePing(ping)
      if (!ping.error && Number.isFinite(Number(ping.latencyMs)) && Number(ping.latencyMs) > 0) {
        setTailscalePingHistory((current) => [...current, { time: Date.now(), latency: Number(ping.latencyMs) }].slice(-30))
      }
    }))
  }

  const uploadTaildrop = async (files: File[]) => {
    if (!runtime.client || !taildropEndpoint || !taildropPeer || !files.length) return
    taildropUploadSocket.current?.close()
    const initial = files.map((file) => ({ name: file.name, size: file.size, sentBytes: 0, completed: false }))
    setTaildropUpload(initial)
    const socket = runtime.client.taildropSendSocket(taildropEndpoint, taildropPeer, files.map((file) => ({ name: file.name, size: file.size })))
    taildropUploadSocket.current = socket
    socket.onmessage = (event) => {
      const value = parseSocketValue<{ type?: string; fileIndex?: number; sentBytes?: number; fileCompleted?: boolean }>(event)
      if (!value || value.type !== 'progress' || value.fileIndex == null) return
      setTaildropUpload((current) => current.map((file, index) => index === value.fileIndex
        ? { ...file, sentBytes: value.fileCompleted ? file.size : Math.max(file.sentBytes, Number(value.sentBytes) || 0), completed: Boolean(value.fileCompleted) }
        : file))
    }
    socket.onerror = () => setTaildropUpload((current) => current.map((file) => file.completed ? file : { ...file, error: t('Upload failed') }))
    socket.onclose = () => { if (taildropUploadSocket.current === socket) taildropUploadSocket.current = null }
    const chunkSize = 16 * 1024 - 64
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          if (taildropUploadSocket.current !== socket) return
          const data = new Uint8Array(await file.slice(offset, Math.min(offset + chunkSize, file.size)).arrayBuffer())
          socket.sendMessage?.(runtime.client.encodeTaildropChunk(data))
        }
        socket.sendMessage?.(runtime.client.encodeTaildropFileDone())
      }
      socket.finishRequest?.()
    } catch (error) {
      setTaildropUpload((current) => current.map((file) => file.completed ? file : { ...file, error: error instanceof Error ? error.message : String(error) }))
      socket.close()
    }
  }

  const cancelTaildropUpload = () => {
    taildropUploadSocket.current?.close()
    taildropUploadSocket.current = null
    setTaildropUpload([])
  }

  const connectTailscaleSSH = () => {
    if (!runtime.client || !tailscaleEndpoint || !detailPeer?.online || !detailPeer.tailscaleIPs[0]) return
    tailscaleSSH?.close()
    setTailscaleSSHOutput('')
    const socket = runtime.client.tailscaleSSHSocket({ endpointTag: tailscaleEndpoint, peerAddress: detailPeer.tailscaleIPs[0], hostKeys: detailPeer.sshHostKeys, terminalType: 'xterm-256color', columns: 100, rows: 30 })
    sockets.current.push(socket)
    socket.onmessage = (event) => {
      try {
        const value = JSON.parse(String(event.data)) as NativeTailscaleSSHEvent
        if (value.kind === 'output') setTailscaleSSHOutput((current) => `${current}${new TextDecoder().decode(Uint8Array.from(value.data))}`.slice(-12000))
        if (value.kind === 'banner') setTailscaleSSHOutput((current) => `${current}${value.message}\n`.slice(-12000))
        if (value.kind === 'ready') setTailscaleSSHOutput((current) => `${current}[${t('SSH session ready')}]\n`.slice(-12000))
        if (value.kind === 'error') setTailscaleSSHOutput((current) => `${current}${value.message}\n`.slice(-12000))
        if (value.kind === 'exit') setTailscaleSSHOutput((current) => `${current}\n[${t('SSH session ended')}]\n`.slice(-12000))
      } catch { /* ignore malformed stream frame */ }
    }
    socket.onclose = () => setTailscaleSSH(null)
    setTailscaleSSH(socket)
  }

  const sendTailscaleSSHInput = () => {
    if (!tailscaleSSH || !tailscaleSSHInput) return
    if (runtime.client) tailscaleSSH.sendMessage?.(runtime.client.encodeTailscaleSSHInput(`${tailscaleSSHInput}\r`))
    setTailscaleSSHInput('')
  }

  const downloadCertificate = async () => {
    if (!runtime.client || !tailscaleEndpoint || !certificateDomain.trim()) return
    const value = await runtime.client.tailscaleCertificate(tailscaleEndpoint, certificateDomain.trim()).catch(() => null)
    if (!value) return
    const certificate = value as { certificatePEM: string; privateKeyPEM?: string }
    const decode = (encoded: string) => Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))
    const save = (encoded: string | undefined, filename: string) => {
      if (!encoded) return
      const bytes = decode(encoded)
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'application/x-pem-file' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      anchor.click()
      URL.revokeObjectURL(url)
    }
    save(certificate.certificatePEM, `${certificateDomain.trim()}.crt.pem`)
    save(certificate.privateKeyPEM, `${certificateDomain.trim()}.key.pem`)
  }

  const downloadTaildrop = (name: string) => {
    if (!runtime.client || !taildropEndpoint || taildropDownload) return
    setTaildropDownload(name)
    const chunks: ArrayBuffer[] = []
    const socket = runtime.client.downloadTaildropSocket(taildropEndpoint, name)
    sockets.current.push(socket)
    socket.onmessage = (event) => {
      const value = parseSocketValue<{ data?: number[] }>(event)
      if (!value?.data?.length) return
      const chunk = Uint8Array.from(value.data)
      chunks.push(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength) as ArrayBuffer)
    }
    socket.onerror = () => setTaildropDownload('')
    socket.onclose = () => {
      setTaildropDownload('')
      if (!chunks.length) return
      const blob = new Blob(chunks, { type: 'application/octet-stream' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.click()
      URL.revokeObjectURL(url)
    }
  }

  const selectedTaildrop = taildrop?.files ?? []
  const receivingTaildrop = taildrop?.receiving ?? []
  const networkChartPoints = networkHistory.map((item) => ({ time: item.sampleTime, down: item.downloadCapacity, up: item.uploadCapacity, memory: item.downloadRPM, connections: item.uploadRPM }))
  const networkSeconds = Math.max(1, Number(networkForm.maxRuntimeSeconds) || 20)
  // The native progress stream reports about twice per second. Reserve the
  // whole configured test window up front so the x scale stays fixed while
  // new samples arrive instead of moving the existing curve sideways.
  const networkChartWindow = Math.max(2, Math.min(240, Math.ceil(networkSeconds * 2) + 1))
  const networkAxisLabels = { left: '0s', middle: `${networkSeconds / 2}s`, right: `${networkSeconds}s` }
  const openConnectEndpoints = (openConnect as NativeOpenConnectStatus | null)?.endpoints ?? []
  const openVPNEndpoints = (openVPN as NativeOpenVPNStatus | null)?.endpoints ?? []
  const endpointOptions = [...new Map([
    ...tailscale.filter((endpoint) => endpoint.endpointTag).map((endpoint) => [endpoint.endpointTag, { value: endpoint.endpointTag, label: endpoint.endpointTag }] as const),
    ...outbounds.filter((item) => /tailscale/i.test(item.type)).map((item) => [item.name, { value: item.name, label: item.name }] as const),
  ]).values()]
  const selectedEndpoint = tailscale.find((endpoint) => endpoint.endpointTag === tailscaleEndpoint)
  const peerOptions = selectedEndpoint?.userGroups.flatMap((group) => group.peers).filter((peer) => peer.tailscaleIPs.length) ?? []
  const taildropSelectedEndpoint = tailscale.find((endpoint) => endpoint.endpointTag === taildropEndpoint)
  const taildropPeerOptions = taildropSelectedEndpoint?.userGroups.flatMap((group) => group.peers).filter((peer) => peer.tailscaleIPs.length) ?? []
  const detailPeer = tailscaleDetailPeer === 'self'
    ? selectedEndpoint?.self
    : peerOptions.find((peer) => peer.stableID === tailscaleDetailPeer || peer.tailscaleIPs.includes(tailscaleDetailPeer ?? ''))
  const detailIPv4 = detailPeer?.tailscaleIPs.filter((address) => !address.includes(':')) ?? []
  const detailIPv6 = detailPeer?.tailscaleIPs.filter((address) => address.includes(':')) ?? []
  const detailMagicDNS = detailPeer
    ? detailPeer.dnsName || (detailPeer.hostName && selectedEndpoint?.magicDNSSuffix ? `${detailPeer.hostName}.${selectedEndpoint.magicDNSSuffix}`.replace(/\.+$/, '') : '')
    : ''

  useEffect(() => {
    if (!tailscaleEndpoint && endpointOptions.length) {
      setTailscaleEndpoint(endpointOptions[0].value)
      return
    }
    if (tailscaleEndpoint && !selectedEndpoint) {
      setTailscaleEndpoint(endpointOptions[0]?.value ?? '')
      setTailscalePeer('')
      setTailscaleDetailPeer(null)
    }
  }, [endpointOptions, selectedEndpoint, tailscale, tailscaleEndpoint])

  useEffect(() => {
    if (!taildropEndpoint && endpointOptions.length) setTaildropEndpoint(endpointOptions[0].value)
    if (taildropEndpoint && !endpointOptions.some((option) => option.value === taildropEndpoint)) {
      setTaildropEndpoint(endpointOptions[0]?.value ?? '')
    }
  }, [endpointOptions, taildropEndpoint])

  useEffect(() => {
    const candidate = taildropPeerOptions.find((peer) => peer.canReceiveFiles && peer.stableID) ?? taildropPeerOptions.find((peer) => peer.stableID)
    if (!taildropPeer || !taildropPeerOptions.some((peer) => peer.stableID === taildropPeer)) setTaildropPeer(candidate?.stableID ?? '')
  }, [taildropPeerOptions, taildropPeer])
  const serviceTitles: Record<Exclude<NativeServiceView, 'menu'>, string> = {
    runtime: t('Runtime service'),
    network: t('Network quality'),
    stun: t('STUN test'),
    tailscale: t('Tailscale'),
    taildrop: t('Taildrop'),
    vpn: t('VPN endpoints'),
    usbip: t('USB/IP and notifications'),
  }

  if (serviceView === 'menu') {
    return <Panel >
      <div className="native-service-menu">
        <NativeServiceMenuRow icon={<Wifi size={18} />} title={t('Network quality')} description={t('Measure capacity, latency and request rate')} onClick={() => setServiceView('network')} />
        <NativeServiceMenuRow icon={<ShieldCheck size={18} />} title={t('STUN test')} description={t('Inspect address discovery and NAT behavior')} onClick={() => setServiceView('stun')} />
        <NativeServiceMenuRow icon={<Globe2 size={18} />} title={t('Tailscale')} description={t('Manage endpoints, peers, exit nodes and ping')} onClick={() => setServiceView('tailscale')} />
        <NativeServiceMenuRow icon={<Download size={18} />} title={t('Taildrop')} description={t('Browse, download and remove received files')} onClick={() => setServiceView('taildrop')} />
        <NativeServiceMenuRow icon={<ServerCog size={18} />} title={t('VPN endpoints')} description={t('OpenConnect and OpenVPN status and authentication')} onClick={() => setServiceView('vpn')} />
        <NativeServiceMenuRow icon={<Usb size={18} />} title={t('USB/IP and notifications')} description={t('Native service events and USB/IP status')} onClick={() => setServiceView('usbip')} />
      </div>
    </Panel>
  }

  const returnToServiceMenu = () => { setServiceView('menu'); setTailscaleDetailPeer(null) }
  return <div className={`native-service-page ${taildropDragging ? 'is-taildrop-dragging' : ''}`}>
    <Panel title={<div role="button" tabIndex={0} className="native-service-title" onClick={returnToServiceMenu} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); returnToServiceMenu() } }}><IconButton label={t('Back')} icon={<ArrowLeft size={16} />} onClick={(event) => { event.stopPropagation(); returnToServiceMenu() }} />{serviceTitles[serviceView]}</div>}>
    <div className="native-services-grid" data-service-view={serviceView}>
      <section className="native-service-card native-service-card--runtime">
        <header><Activity size={15} /><strong>{t('Runtime service')}</strong></header>
        <div className="native-service-meta"><span>{t('Status')}</span><b>{String((serviceStatus as { status?: string } | null)?.status ?? '-')}</b></div>
        <div className="native-service-meta"><span>{t('Default log level')}</span><b>{defaultLogLevel || '-'}</b></div>
        <div className="native-service-meta"><span>{t('Started at')}</span><b>{startedAt ? new Date(startedAt).toLocaleString() : '-'}</b></div>
        {warnings.length ? <JsonViewer value={warnings} className="native-service-json" /> : null}
        <Button icon={<Trash2 size={14} />} onClick={() => void runtime.client?.clearLogs()}>{t('Clear native logs')}</Button>
      </section>

      <section className="native-service-card native-service-card--network">
        <div className="native-quality-section-title">{t('Configuration')}</div>
        <div className="native-quality-config">
          <div className="native-quality-row" onClick={activateQualityRow}><span>{t('URL')}</span><Input ariaLabel={t('Config URL')} value={networkForm.configURL} onChange={(value) => setNetworkForm((current) => ({ ...current, configURL: value }))} /></div>
          <div className="native-quality-row" onClick={activateQualityRow}><span>{t('Serial')}</span><Toggle ariaLabel={t('Serial')} checked={networkForm.serial} onChange={(checked) => setNetworkForm((current) => ({ ...current, serial: checked }))} /></div>
          <div className="native-quality-row" onClick={activateQualityRow}><span>HTTP/3</span><Toggle ariaLabel="HTTP/3" checked={networkForm.http3} onChange={(checked) => setNetworkForm((current) => ({ ...current, http3: checked }))} /></div>
          <div className="native-quality-row" onClick={activateQualityRow}><span>{t('Max runtime')}</span><Input ariaLabel={t('Max seconds')} type="number" value={networkForm.maxRuntimeSeconds} onChange={(value) => setNetworkForm((current) => ({ ...current, maxRuntimeSeconds: value }))} /></div>
          <div className="native-quality-row" onClick={activateQualityRow}><span>{t('Outbound')}</span><OutboundSelector value={selectedOutbound} outbounds={outbounds} onChange={setSelectedOutbound} disabled={runningTests['network-quality']} /></div>
        </div>
        <div className="native-quality-section-title native-quality-section-title--action">{t('Action')}</div>
        <div className="native-quality-action"><Button icon={<Zap size={14} />} tone={runningTests['network-quality'] ? 'danger' : 'neutral'} onClick={() => runningTests['network-quality'] ? stopProgress('network-quality') : startNetworkQuality()}>{runningTests['network-quality'] ? t('Cancel test') : t('Start test')}</Button></div>
        {runningTests['network-quality'] || networkHistory.length ? <div className="native-quality-charts">
          <div>
            <div className="native-chart-heading"><div className="native-chart-title">{t('Capacity')}</div><div className="native-chart-legend"><span><i style={{ background: '#0f8f66' }} />{t('Download')}</span><span><i style={{ background: '#2864dc' }} />{t('Upload')}</span></div></div>
            <TelemetryChart points={networkChartPoints} windowSize={networkChartWindow} anchor="end" axisLabels={networkAxisLabels} series={[{ key: 'down', label: t('Download'), color: '#0f8f66' }, { key: 'up', label: t('Upload'), color: '#2864dc' }]} area valueFormatter={(value) => formatNativeBitrate(value)} />
          </div>
          <div>
            <div className="native-chart-heading"><div className="native-chart-title">{t('Requests per minute')}</div><div className="native-chart-legend"><span><i style={{ background: '#b56b00' }} />{t('Download RPM')}</span><span><i style={{ background: '#8a45a8' }} />{t('Upload RPM')}</span></div></div>
            <TelemetryChart points={networkChartPoints} windowSize={networkChartWindow} anchor="end" axisLabels={networkAxisLabels} series={[{ key: 'memory', label: t('Download RPM'), color: '#b56b00' }, { key: 'connections', label: t('Upload RPM'), color: '#8a45a8' }]} area valueFormatter={(value) => `${Math.round(value)}`} />
          </div>
        </div> : null}
        {networkProgress ? <div className="native-result-grid"><NativeMetric label={t('Idle latency')} value={networkProgress.idleLatencyMs > 0 ? `${networkProgress.idleLatencyMs} ms` : '-'} /><NativeMetric label={t('Download capacity')} value={networkProgress.downloadCapacity > 0 ? formatNativeBitrate(networkProgress.downloadCapacity) : '-'} /><NativeMetric label={t('Upload capacity')} value={networkProgress.uploadCapacity > 0 ? formatNativeBitrate(networkProgress.uploadCapacity) : '-'} /><NativeMetric label={t('Download RPM')} value={networkProgress.downloadRPM || '-'} /><NativeMetric label={t('Upload RPM')} value={networkProgress.uploadRPM || '-'} /><NativeMetric label={t('Elapsed')} value={`${(networkProgress.elapsedMs / 1000).toFixed(1)}s`} />{networkProgress.error ? <div className="native-service-error">{networkProgress.error}</div> : null}</div> : null}
      </section>

      <section className="native-service-card native-service-card--stun">
        <header><ShieldCheck size={15} /><strong>{t('STUN test')}</strong></header>
        <div className="native-quality-section-title">{t('Configuration')}</div><div className="native-quality-config"><div className="native-quality-row" onClick={activateQualityRow}><span>{t('STUN server')}</span><Input ariaLabel={t('STUN server')} value={stunForm.server} onChange={(value) => setStunForm((current) => ({ ...current, server: value }))} /></div><div className="native-quality-row" onClick={activateQualityRow}><span>{t('Outbound')}</span><OutboundSelector value={stunForm.outboundTag} outbounds={outbounds} onChange={(value) => setStunForm((current) => ({ ...current, outboundTag: value }))} disabled={runningTests.stun} /></div></div>
        <div className="native-quality-section-title native-quality-section-title--action">{t('Action')}</div>
        <div className="native-quality-action"><Button icon={<Zap size={14} />} tone={runningTests.stun ? 'danger' : 'neutral'} onClick={() => runningTests.stun ? stopProgress('stun') : startStun()}>{runningTests.stun ? t('Cancel test') : t('Start STUN test')}</Button></div>
        {stunProgress ? <div className="native-result-grid native-result-grid--stun"><NativeMetric label={t('External address')} value={stunProgress.externalAddr || '-'} /><NativeMetric label={t('Latency')} value={stunProgress.latencyMs > 0 ? `${stunProgress.latencyMs} ms` : '-'} /><NativeMetric label={t('NAT mapping')} value={stunProgress.natMapping || '-'} /><NativeMetric label={t('NAT filtering')} value={stunProgress.natFiltering || '-'} />{stunProgress.error ? <div className="native-service-error">{stunProgress.error}</div> : null}</div> : null}
      </section>

      <section className="native-service-card native-service-card--wide native-service-card--tailscale">
        <header><Globe2 size={15} /><strong>{t('Tailscale')}</strong></header>
        {tailscaleError ? <div className="native-service-error">{tailscaleError}</div> : null}
        {tailscale.length ? <div className="native-tailscale-endpoints">{tailscale.map((endpoint) => {
          const endpointPeers = endpoint.userGroups.flatMap((group) => group.peers)
          const endpointSelected = endpoint.endpointTag === tailscaleEndpoint
          return <section className={`native-tailscale-endpoint ${endpointSelected ? 'is-selected' : ''}`} key={endpoint.endpointTag}>
            <div className="native-tailscale-status__headline">
              <div><strong>{endpoint.networkName || endpoint.endpointTag}</strong><small>{endpoint.endpointTag}</small></div>
              <Badge tone={endpoint.backendState === 'Running' ? 'good' : /needs|blocked|fatal|error/i.test(endpoint.backendState || '') ? 'bad' : endpoint.backendState ? 'warn' : 'neutral'}>{endpoint.stateText || endpoint.backendState || t('Unknown')}</Badge>
            </div>
            <div className="native-result-grid native-result-grid--compact">
              <NativeMetric label={t('Backend state')} value={endpoint.backendState || '-'} />
              <NativeMetric label={t('Peers')} value={endpointPeers.length} />
              <NativeMetric label={t('Taildrop')} value={endpoint.canShareFiles ? `${endpoint.waitingFileCount} ${t('waiting')}` : t('Unavailable')} />
              <NativeMetric label={t('Certificate domains')} value={endpoint.certDomains.length || '-'} />
            </div>
            {endpoint.self ? <button type="button" className="native-self-row" onClick={() => { setTailscaleEndpoint(endpoint.endpointTag); setTailscalePeer(endpoint.self?.tailscaleIPs[0] || ''); setTailscaleDetailPeer('self') }}><span className="native-state-dot is-good" /><span><strong>{t('This device')}</strong><small>{endpoint.self.hostName || endpoint.self.tailscaleIPs.join(', ') || '-'}</small></span><ChevronRight size={16} /></button> : null}
            {endpoint.backendState === 'NeedsMachineAuth' ? <div className="native-auth-status"><span>{t('Device approval is required')}</span><a className="btn btn--neutral" href="https://login.tailscale.com/admin/machines" target="_blank" rel="noreferrer"><Globe2 size={13} /><span>{t('Approve in Tailscale console')}</span></a></div> : null}
            {endpoint.authURL && endpoint.backendState !== 'Running' ? <div className="native-auth-status"><span>{t('Authentication required')}</span><span className="native-auth-actions"><a className="btn btn--neutral" href={endpoint.authURL} target="_blank" rel="noreferrer"><Globe2 size={13} /><span>{t('Open auth URL')}</span></a><a href={endpoint.authURL} target="_blank" rel="noreferrer" aria-label={t('Open auth URL')}><LocalQRCode value={endpoint.authURL} /></a></span></div> : null}
            {endpoint.userGroups.map((group) => group.peers.length ? <div className="native-tailscale-group" key={`${endpoint.endpointTag}:${group.userID}`}><div className="native-tailscale-group__title">{group.displayName || group.loginName || t('Peers')}</div><div className="native-peer-list">{group.peers.map((peer) => <button type="button" className="native-peer-row" key={peer.stableID || peer.tailscaleIPs[0]} onClick={() => { setTailscaleEndpoint(endpoint.endpointTag); setTailscalePeer(peer.tailscaleIPs[0] || ''); setTailscaleDetailPeer(peer.stableID || peer.tailscaleIPs[0]) }}><span className={`native-state-dot ${peer.online ? 'is-good' : ''}`} /><span><strong>{peer.hostName || peer.dnsName || peer.tailscaleIPs[0]}</strong><small>{peer.tailscaleIPs.join(', ')}{peer.online ? ` · ${t('Online')}` : ` · ${t('Offline')}`}</small></span>{peer.exitNode ? <Badge tone="info">{t('Exit node')}</Badge> : null}<ChevronRight size={16} /></button>)}</div></div> : null)}
          </section>
        })}</div> : <div className="settings-empty-inline">{t('No Tailscale endpoints')}</div>}
        {selectedEndpoint && detailPeer ? <div className="native-peer-detail"><div className="native-peer-detail__head"><div><strong>{detailPeer.hostName || detailPeer.dnsName || detailPeer.tailscaleIPs[0]}</strong><small>{selectedEndpoint.networkName || selectedEndpoint.endpointTag} · {detailPeer.os || '-'}</small></div><IconButton label={t('Close details')} icon={<X size={15} />} onClick={() => setTailscaleDetailPeer(null)} /></div><div className="native-result-grid"><NativeMetric label={t('IPv4')} value={detailIPv4.join(', ') || '-'} /><NativeMetric label={t('IPv6')} value={detailIPv6.join(', ') || '-'} /><NativeMetric label={t('MagicDNS')} value={detailMagicDNS || '-'} /><NativeMetric label={t('Status')} value={detailPeer.online ? t('Online') : t('Offline')} /><NativeMetric label={t('Received')} value={`${detailPeer.rxBytes} B`} /><NativeMetric label={t('Sent')} value={`${detailPeer.txBytes} B`} /></div><div className="native-tailscale-actions"><Button icon={<Terminal size={14} />} onClick={connectTailscaleSSH} disabled={!detailPeer.online || !detailPeer.sshHostKeys.length || Boolean(tailscaleSSH)}>{tailscaleSSH ? t('SSH connected') : t('Connect via SSH')}</Button></div>{tailscaleSSH ? <div className="native-ssh-console"><pre>{tailscaleSSHOutput || t('Connecting...')}</pre><form onSubmit={(event) => { event.preventDefault(); sendTailscaleSSHInput() }}><Input ariaLabel={t('SSH command')} value={tailscaleSSHInput} onChange={setTailscaleSSHInput} placeholder={t('Type a command')} /><Button type="submit" icon={<Terminal size={14} />} disabled={!tailscaleSSHInput}>{t('Send')}</Button></form><Button tone="danger" onClick={() => { tailscaleSSH.close(); setTailscaleSSH(null) }}>{t('Disconnect')}</Button></div> : null}</div> : null}
        <div className="native-tailscale-actions">{tailscaleDetailPeer !== 'self' ? <><Button icon={<Wifi size={14} />} tone={runningTests['tailscale-ping'] ? 'danger' : 'neutral'} onClick={() => runningTests['tailscale-ping'] ? stopProgress('tailscale-ping') : pingTailscale()} disabled={!tailscaleEndpoint || !tailscalePeer}>{runningTests['tailscale-ping'] ? t('Cancel test') : t('Ping peer')}</Button><Button icon={<ShieldCheck size={14} />} onClick={() => { const peer = peerOptions.find((item) => item.tailscaleIPs.includes(tailscalePeer)); if (peer?.stableID) void runtime.client?.setTailscaleExitNode(tailscaleEndpoint, peer.stableID) }} disabled={!tailscaleEndpoint || !tailscalePeer}>{t('Set exit node')}</Button></> : null}<Button icon={<LogOut size={14} />} tone="danger" onClick={() => void runtime.client?.tailscaleLogout(tailscaleEndpoint)} disabled={!tailscaleEndpoint}>{t('Log out')}</Button></div><div className="native-tailscale-certificate"><Input label={t('Certificate domain')} value={certificateDomain} onChange={setCertificateDomain} /><Button icon={<Download size={14} />} onClick={() => void downloadCertificate()} disabled={!tailscaleEndpoint || !certificateDomain.trim()}>{t('Download certificate')}</Button></div>
        {tailscalePing || tailscalePingHistory.length ? <div className="native-ping-panel">
          {tailscalePing ? <div className="native-ping-result">{tailscalePing.error ? <strong>{tailscalePing.error}</strong> : <><div className="native-ping-result__summary"><strong>{Number(tailscalePing.latencyMs).toFixed(1)} ms</strong><span>{tailscalePing.isDirect ? t('Direct connection') : tailscalePing.peerRelay ? t('Peer relay connection') : t('DERP-relayed connection')}</span></div><div className="native-ping-result__path"><span>{t('This device')}</span><i /><span>{tailscalePing.isDirect ? tailscalePing.endpoint || t('Direct connection') : tailscalePing.peerRelay || `${t('DERP region')} ${tailscalePing.derpRegionCode || tailscalePing.derpRegionID || '-'}`}</span><i /><span>{detailPeer?.hostName || detailPeer?.dnsName || tailscalePeer}</span></div></>}</div> : null}
          {tailscalePingHistory.length ? <TelemetryChart points={tailscalePingHistory.map((sample) => ({ time: sample.time, down: sample.latency, up: 0, memory: 0, connections: 0 }))} series={[{ key: 'down', label: t('Latency'), color: '#2864dc' }]} area anchor="end" windowSize={30} showAxes={false} valueFormatter={(value) => `${value.toFixed(1)} ms`} /> : null}
        </div> : null}
      </section>

      <section className="native-service-card native-service-card--taildrop">
        <header><Download size={15} /><strong>{t('Taildrop')}</strong></header>
        <div className="native-quality-section-title">{t('Send files')}</div>
        <div className="native-taildrop-send">
          <div className="native-quality-row"><span>{t('Endpoint')}</span><b>{taildropEndpoint || t('No Tailscale endpoints')}</b></div>
          <div className="native-quality-row"><span>{t('Peer')}</span><div className="native-endpoint-picker native-endpoint-picker--peers">{taildropPeerOptions.filter((peer) => peer.stableID).length ? taildropPeerOptions.filter((peer) => peer.stableID).map((peer) => <button type="button" className={peer.stableID === taildropPeer ? 'is-selected' : ''} key={peer.stableID} onClick={() => setTaildropPeer(peer.stableID ?? '')}><span className={`native-state-dot ${peer.online ? 'is-good' : ''}`} /><span>{peer.hostName || peer.dnsName || peer.tailscaleIPs[0]}</span></button>) : <span className="settings-empty-inline">{t('No peers available')}</span>}</div></div>
          <input ref={taildropFileInput} className="native-taildrop-input" type="file" multiple onChange={(event) => { void uploadTaildrop(Array.from(event.target.files ?? [])); event.currentTarget.value = '' }} />
          <Button icon={<Upload size={15} />} onClick={() => taildropFileInput.current?.click()}>{t('Choose files')}</Button>
          {taildropUpload.length ? <div className="native-taildrop-upload-list">{taildropUpload.map((file) => <div key={file.name}><div><span>{file.name}</span><small>{file.error || `${Math.round((file.sentBytes / Math.max(file.size, 1)) * 100)}%`}</small></div><progress max={file.size || 1} value={file.sentBytes} /></div>)}<Button icon={<X size={14} />} tone="neutral" onClick={cancelTaildropUpload}>{t('Cancel upload')}</Button></div> : null}
        </div>
        {taildrop && (selectedTaildrop.length || receivingTaildrop.length) ? <>
          {selectedTaildrop.length ? <><div className="native-quality-section-title">{t('Received files')}</div><div className="native-service-meta"><span>{t('Files')}</span><b>{selectedTaildrop.length}</b></div><div className="native-file-list">{selectedTaildrop.map((file) => <div key={file.name}><span>{file.name}</span><small>{file.size} B</small><span className="native-file-list__actions"><IconButton label={t('Download {name}', { name: file.name })} icon={<Download size={14} />} onClick={() => downloadTaildrop(file.name)} disabled={Boolean(taildropDownload && taildropDownload !== file.name)} /><IconButton label={t('Delete {name}', { name: file.name })} icon={<Trash2 size={14} />} onClick={() => void runtime.client?.deleteTaildropFile(taildropEndpoint, file.name)} /></span></div>)}</div></> : null}
          {receivingTaildrop.length ? <><div className="native-quality-section-title">{t('Receiving')}</div><div className="native-service-meta"><span>{t('Files')}</span><b>{receivingTaildrop.length}</b></div><div className="native-file-list">{receivingTaildrop.map((file) => <div key={`${file.senderID ?? ''}:${file.name}`}><span>{file.name}</span><small>{file.receivedBytes} / {file.size} B</small><IconButton label={t('Cancel receive {name}', { name: file.name })} icon={<X size={14} />} onClick={() => file.senderID ? void runtime.client?.cancelTaildropReceiving(taildropEndpoint, file.senderID, file.name) : undefined} disabled={!file.senderID} /></div>)}</div></> : null}
          <div className="native-quality-section-title native-quality-section-title--action">{t('Action')}</div><div className="native-quality-action"><Button icon={<RefreshCw size={14} />} onClick={() => void runtime.client?.markTaildropRead(taildropEndpoint)}>{t('Mark as read')}</Button></div>
        </> : null}
      </section>

      <section className="native-service-card native-service-card--vpn native-service-card--usbip">
        <header><ServerCog size={15} /><strong>{t('Native service streams')}</strong></header>
        {openConnectEndpoints.map((endpoint) => <div className="native-vpn-status" key={`oc-${endpoint.endpointTag}`}><div className="native-service-meta"><span>OpenConnect · {endpoint.endpointTag}</span><b>{endpoint.stateText || endpoint.state || endpoint.error || '-'}</b></div>{endpoint.authChallenge?.fields.length ? <div className="native-auth-form">{endpoint.authChallenge.fields.map((field) => <Input key={field.submissionKey} label={field.label || field.name || field.submissionKey} value={openConnectValues[`${endpoint.endpointTag}:${field.submissionKey}`] ?? field.value ?? ''} onChange={(value) => setOpenConnectValues((current) => ({ ...current, [`${endpoint.endpointTag}:${field.submissionKey}`]: value }))} />)}<div className="native-service-actions"><Button onClick={() => { const values = Object.fromEntries(endpoint.authChallenge!.fields.map((field) => [field.submissionKey, openConnectValues[`${endpoint.endpointTag}:${field.submissionKey}`] ?? field.value ?? ''])); void runtime.client?.submitOpenConnectAuth(endpoint.endpointTag, endpoint.authChallenge!.id, values) }}>{t('Submit')}</Button><Button tone="neutral" onClick={() => void runtime.client?.cancelOpenConnectAuth(endpoint.endpointTag, endpoint.authChallenge!.id)}>{t('Cancel')}</Button></div></div> : endpoint.authChallenge?.browser?.url ? <a className="native-service-link" href={endpoint.authChallenge.browser.url} target="_blank" rel="noreferrer">{endpoint.authChallenge.browser.url}</a> : null}</div>)}
        {openVPNEndpoints.map((endpoint) => <div className="native-vpn-status" key={`ov-${endpoint.endpointTag}`}><div className="native-service-meta"><span>OpenVPN · {endpoint.endpointTag}</span><b>{endpoint.stateText || endpoint.state || endpoint.error || '-'}</b></div>{endpoint.challenge ? <div className="native-auth-form"><Input label={t('Username')} value={openVPNValues[`${endpoint.endpointTag}:username`] ?? endpoint.challenge.username ?? ''} onChange={(value) => setOpenVPNValues((current) => ({ ...current, [`${endpoint.endpointTag}:username`]: value }))} /><Input label={t('Password')} type="password" value={openVPNValues[`${endpoint.endpointTag}:password`] ?? ''} onChange={(value) => setOpenVPNValues((current) => ({ ...current, [`${endpoint.endpointTag}:password`]: value }))} /><Input label={endpoint.challenge.secretMessage || t('Secret')} type={endpoint.challenge.echo ? 'text' : 'password'} value={openVPNValues[`${endpoint.endpointTag}:secret`] ?? ''} onChange={(value) => setOpenVPNValues((current) => ({ ...current, [`${endpoint.endpointTag}:secret`]: value }))} /><div className="native-service-actions"><Button onClick={() => void runtime.client?.submitOpenVPNChallenge(endpoint.endpointTag, endpoint.challenge!.id, openVPNValues[`${endpoint.endpointTag}:username`] ?? endpoint.challenge!.username ?? '', openVPNValues[`${endpoint.endpointTag}:password`] ?? '', openVPNValues[`${endpoint.endpointTag}:secret`] ?? '')}>{t('Submit')}</Button><Button tone="neutral" onClick={() => void runtime.client?.cancelOpenVPNChallenge(endpoint.endpointTag, endpoint.challenge!.id)}>{t('Cancel')}</Button></div></div> : null}</div>)}
        {usbip ? <JsonViewer value={usbip} className="native-service-json" /> : null}
        {notifications.length ? <JsonViewer value={notifications} className="native-service-json" /> : <span className="settings-empty-inline">{t('No native events')}</span>}
      </section>
    </div>
    </Panel>
  </div>
}

function CapabilityList({ profile, version }: { profile: ReturnType<typeof useRuntime>['backendProfile']; version: string }) {
  const { t } = useTranslation()
  const capabilities = getVisibleCapabilities(profile, version)
  const categories = [...new Set(capabilities.map((capability) => capability.category))]

  return (
    <div className="capability-groups">
      {categories.map((category) => (
        <section className="capability-group" key={category}>
          <div className="capability-group__label">{t(category)}</div>
          <div className="capability-list">
            {capabilities.filter((capability) => capability.category === category).map((capability) => (
              <div className="capability-row" key={capability.id}>
                <strong>{t(capability.label)}</strong>
                <code>{formatCapabilityEndpoint(capability.endpoint, profile)}</code>
                <small>{t('since {version}', { version: getCapabilitySince(capability, profile) ?? '-' })}</small>
                {capability.panel && profile.api === 'clashapi' ? <Badge tone="good">{t('Panel')}</Badge> : null}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function SettingsPage() {
  const { t } = useTranslation()
  const { activeInstance } = useInstances()
  const { preferences, setGlobalGroup, setGlobalMode } = useProxyPreferences()
  const runtime = useRuntime()
  const instanceKey = activeInstance?.id ?? runtime.client?.instance.id ?? 'default'
  const [runningAction, setRunningAction] = useState('')
  const [feedback, setFeedback] = useState<{ key: string; tone: 'good' | 'bad'; text: string } | null>(null)
  const [dnsName, setDnsName] = useSessionState(`settings:${instanceKey}:dns-name`, 'www.google.com')
  const [dnsType, setDnsType] = useSessionState(`settings:${instanceKey}:dns-type`, 'A')
  const [dnsResult, setDnsResult] = useSessionState<DNSQuery | null>(`settings:${instanceKey}:dns-result`, null)
  const [selectedDnsAnswer, setSelectedDnsAnswer] = useSessionState<number | null>(`settings:${instanceKey}:dns-answer`, null)
  const [configPath, setConfigPath] = useSessionState(`settings:${instanceKey}:config-path`, '')
  const [configPayload, setConfigPayload] = useSessionState(`settings:${instanceKey}:config-payload`, '')
  const [configEditorOpen, setConfigEditorOpen] = useSessionState(`settings:${instanceKey}:config-editor-open`, false)
  const [upgradeChannel, setUpgradeChannel] = useSessionState<'auto' | 'release' | 'alpha'>(`settings:${instanceKey}:upgrade-channel`, 'auto')
  const [remoteStorage, setRemoteStorage] = useSessionState<unknown>(`settings:${instanceKey}:remote-storage`, null)

  const endpoint = useMemo(() => {
    if (!activeInstance) return '-'
    return instanceBaseUrl(activeInstance)
  }, [activeInstance])

  const groupOptions = useMemo(() => {
    const options = Object.values(runtime.proxies)
      .filter((proxy) => isProxyGroup(proxy) && !isGlobalGroupName(proxy.name))
      .map((proxy) => proxy.name)
    return preferences.globalGroup && !options.includes(preferences.globalGroup) ? [preferences.globalGroup, ...options] : options
  }, [preferences.globalGroup, runtime.proxies])
  const isSingBox = runtime.backendProfile.family === 'singbox'
  const modeOptions = getModeOptions(runtime.config)
  const globalMode = preferences.globalMode || getDefaultGlobalMode(runtime.config)
  const canConfig = hasPanelCapability(runtime.backendProfile, 'configs', runtime.version)
  const canDNS = hasPanelCapability(runtime.backendProfile, 'dns', runtime.version)
  const canCache = hasPanelCapability(runtime.backendProfile, 'cache', runtime.version)
  const canMaintenance = hasPanelCapability(runtime.backendProfile, 'maintenance', runtime.version)
  const canStorage = hasPanelCapability(runtime.backendProfile, 'storage', runtime.version)
  const canUIUpgrade = hasPanelCapability(runtime.backendProfile, 'ui-upgrade', runtime.version)

  useEffect(() => {
    if (isSingBox && runtime.backendProfile.api === 'clashapi' && activeInstance && !preferences.globalMode && globalMode) {
      setGlobalMode(globalMode)
    }
  }, [activeInstance, globalMode, isSingBox, preferences.globalMode, runtime.backendProfile.api, setGlobalMode])

  useEffect(() => {
    setRunningAction('')
    setFeedback(null)
  }, [activeInstance?.id])

  const runAction = async (key: string, action: () => Promise<unknown>, success: string, refresh = true) => {
    if (!runtime.client) return
    setRunningAction(key)
    setFeedback(null)
    try {
      await action()
      if (refresh) runtime.refresh()
      setFeedback({ key, tone: 'good', text: success })
    } catch (error) {
      setFeedback({ key, tone: 'bad', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setRunningAction('')
    }
  }

  const patchConfig = (patch: Record<string, unknown>, key: string) => {
    void runAction(key, () => runtime.client!.setConfig(patch), t('Configuration updated.'))
  }

  const queryDNS = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = dnsName.trim()
    if (!name || !runtime.client) return
    void runAction('dns-query', async () => {
      const result = await runtime.client!.queryDNS({ name, type: dnsType.trim().toUpperCase() || 'A' })
      setDnsResult(result)
      setSelectedDnsAnswer(null)
    }, t('DNS query completed.'), false)
  }

  const localStorageSnapshot = () => {
    const read = (key: string) => {
      try {
        return JSON.parse(localStorage.getItem(key) || 'null')
      } catch {
        return null
      }
    }
    return {
      source: 'duakboard',
      version: 1,
      theme: localStorage.getItem('duakboard.theme') || 'light',
      navOrder: read('duakboard.navOrder'),
      proxyPreferences: read('duakboard.proxyPreferences'),
    }
  }

  return (
    <div className="stack settings-page">
      <Panel title={t('Preferences')}>
        <div className="info-grid">
          <div>
            <span>{t('Active endpoint')}</span>
            <strong>{endpoint}</strong>
          </div>
          <div>
            <span>{t('Mode')}</span>
            <strong>{getCurrentMode(runtime.config) || '-'}</strong>
          </div>
          <div>
            <span>{t('Polling')}</span>
                <strong>3s</strong>
          </div>
          <div>
            <span>{t('Backend')}</span>
            <strong>{t(formatBackendKind(runtime.backendProfile.family))}</strong>
          </div>
          <div>
            <span>{t('API surface')}</span>
            <strong>{t(formatApiSurface(runtime.backendProfile.api))}</strong>
          </div>
        </div>
      </Panel>

      {isSingBox && runtime.backendProfile.api === 'clashapi' ? (
        <Panel title={t('Global proxy mapping')}>
          <div className="settings-controls">
            <Select
              label={t('Global mode')}
              value={globalMode}
              onChange={setGlobalMode}
              options={modeOptions.map((mode) => ({ value: mode, label: mode }))}
            />
            <Select
              label={t('Global group')}
              value={preferences.globalGroup}
              onChange={setGlobalGroup}
              options={groupOptions.length ? [{ value: '', label: t('Not set') }, ...groupOptions.map((group) => ({ value: group, label: group }))] : [{ value: '', label: t('Not detected') }]}
            />
          </div>
        </Panel>
      ) : null}

      {canConfig && !isSingBox ? (
        <Panel title={t('Backend controls')}>
          <div className="settings-control-stack">
            <div className="settings-toggle-grid">
              <Toggle
                ariaLabel={t('Allow LAN')}
                checked={Boolean(runtime.config?.['allow-lan'])}
                onChange={(checked) => patchConfig({ 'allow-lan': checked }, 'config-allow-lan')}
                icon={<Globe2 size={14} />}
              />
              <span>{t('Allow LAN')}</span>
              <Toggle
                ariaLabel={t('IPv6')}
                checked={runtime.config?.ipv6 !== false}
                onChange={(checked) => patchConfig({ ipv6: checked }, 'config-ipv6')}
                icon={<Globe2 size={14} />}
              />
              <span>{t('IPv6')}</span>
              {runtime.config?.tun ? <>
                <Toggle
                  ariaLabel={t('TUN mode')}
                  checked={Boolean(runtime.config.tun.enable)}
                  onChange={(checked) => patchConfig({ tun: { enable: checked } }, 'config-tun')}
                  icon={<ServerCog size={14} />}
                />
                <span>{t('TUN mode')}</span>
              </> : null}
            </div>
            <div className="settings-form-grid">
              <Select
                label={t('Log level')}
                value={String(runtime.config?.['log-level'] ?? 'info')}
                onChange={(value) => patchConfig({ 'log-level': value }, 'config-log-level')}
                options={['silent', 'error', 'warning', 'info', 'debug'].map((value) => ({ value, label: t(value[0].toUpperCase() + value.slice(1)) }))}
              />
              <div className="settings-button-row">
                <Button icon={<RefreshCw size={14} />} disabled={runningAction === 'config-reload'} onClick={() => void runAction('config-reload', () => runtime.client!.reloadConfigs(), t('Configuration reloaded.'))}>{t('Reload config')}</Button>
                <Button icon={<Wrench size={14} />} disabled={runningAction === 'geo-update'} onClick={() => void runAction('geo-update', () => runtime.client!.updateGeoData(), t('Geo data update started.'))}>{t('Update Geo')}</Button>
              </div>
            </div>
            <Dialog.Root open={configEditorOpen} onOpenChange={setConfigEditorOpen}>
              <Dialog.Trigger asChild>
                <button type="button" className="btn btn--neutral settings-config-trigger">
                  <FileCog size={14} />
                  <span>{t('Update config file')}</span>
                </button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <div className="settings-drawer-layer">
                  <Dialog.Overlay className="settings-drawer-backdrop" />
                  <Dialog.Content className="settings-drawer">
                    <header className="settings-drawer__head">
                      <Dialog.Title asChild><h2>{t('Update config file')}</h2></Dialog.Title>
                      <Dialog.Close asChild><IconButton label={t('Close details')} icon={<X size={16} />} /></Dialog.Close>
                    </header>
                    <div className="settings-drawer__body">
                      <Input label={t('Absolute path')} value={configPath} onChange={setConfigPath} placeholder="/path/to/config.yaml" />
                      <label className="field">
                        <span className="field__label">{t('YAML or JSON payload')}</span>
                        <textarea className="field__control settings-textarea" value={configPayload} onChange={(event) => setConfigPayload(event.target.value)} placeholder={t('Leave empty to load the path')} />
                      </label>
                    </div>
                    <footer className="settings-drawer__foot">
                      <Dialog.Close asChild><button type="button" className="btn btn--neutral">{t('Cancel')}</button></Dialog.Close>
                      <Button
                        tone="primary"
                        icon={<FileCog size={14} />}
                        disabled={runningAction === 'config-update' || (!configPath.trim() && !configPayload.trim())}
                        onClick={() => void runAction('config-update', () => runtime.client!.updateConfigs({ path: configPath.trim(), payload: configPayload }), t('Configuration applied.'))}
                      >{t('Apply configuration')}</Button>
                    </footer>
                  </Dialog.Content>
                </div>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </Panel>
      ) : null}

      {canDNS ? (
        <Panel title={t('DNS query')}>
          <form className="settings-inline-form" onSubmit={queryDNS}>
            <Input ariaLabel={t('Domain name')} value={dnsName} onChange={setDnsName} placeholder={t('Domain name')} />
            <Input ariaLabel={t('DNS record type')} value={dnsType} onChange={setDnsType} placeholder="A" list="dns-record-types" />
            <datalist id="dns-record-types">
              {dnsRecordTypes.map((recordType) => <option key={recordType} value={recordType} />)}
            </datalist>
            <Button type="submit" icon={<Search size={14} />} disabled={runningAction === 'dns-query'}>{t('Query')}</Button>
          </form>
          {dnsResult?.Answer?.length ? <div className="dns-result-list">
            {dnsResult.Answer.map((answer, index) => {
              const isSelected = selectedDnsAnswer === index
              const answerRaw = { ...dnsResult, Answer: [answer] }
              return <div className="dns-result-entry" key={`${answer.name}-${answer.type}-${answer.data}-${index}`}>
                <button
                  className={`dns-result ${isSelected ? 'is-selected' : ''}`}
                  type="button"
                  aria-expanded={isSelected}
                  onClick={() => setSelectedDnsAnswer((current) => current === index ? null : index)}
                >
                  <div><strong>{answer.name}</strong><small>TTL {answer.TTL} / TYPE {answer.type}</small></div>
                  <code>{answer.data}</code>
                  <ChevronDown className="dns-result__chevron" size={14} aria-hidden="true" />
                </button>
                {isSelected ? <JsonViewer className="settings-raw dns-result__raw" value={answerRaw} /> : null}
              </div>
            })}
          </div> : dnsResult ? <div className="settings-empty-inline">{t('No DNS answers.')}</div> : null}
          {feedback?.key === 'dns-query' ? <div className={`settings-feedback settings-feedback--${feedback.tone}`} role="status">{feedback.text}</div> : null}
        </Panel>
      ) : null}

      {canCache ? (
        <Panel title={t('Cache')}>
          <div className="settings-button-row">
            <Button icon={<Trash2 size={14} />} disabled={runningAction === 'flush-fakeip'} onClick={() => void runAction('flush-fakeip', () => runtime.client!.flushFakeIP(), t('Fake-IP cache flushed.'))}>{t('Flush Fake-IP')}</Button>
            <Button icon={<Trash2 size={14} />} disabled={runningAction === 'flush-dns'} onClick={() => void runAction('flush-dns', () => runtime.client!.flushDNSCache(), t('DNS cache flushed.'))}>{t('Flush DNS cache')}</Button>
          </div>
        </Panel>
      ) : null}

      {canMaintenance || canUIUpgrade ? (
        <Panel title={t('Maintenance')}>
          <div className="settings-form-grid">
            {canMaintenance ? <Select label={t('Core update channel')} value={upgradeChannel} onChange={(value) => setUpgradeChannel(value as typeof upgradeChannel)} options={[{ value: 'auto', label: t('Auto') }, { value: 'release', label: t('Release') }, { value: 'alpha', label: t('Alpha') }]} /> : <span />}
            <div className={`settings-button-row ${!canMaintenance ? 'settings-button-row--full' : ''}`}>
              {canMaintenance ? <>
                <Button icon={<RotateCcw size={14} />} tone="danger" disabled={runningAction === 'restart'} onClick={() => void runAction('restart', () => runtime.client!.restartCore(), t('Core restart requested.'))}>{t('Restart core')}</Button>
                <Button icon={<Upload size={14} />} disabled={runningAction === 'upgrade-core'} onClick={() => void runAction('upgrade-core', () => runtime.client!.upgradeCore(upgradeChannel), t('Core upgrade requested.'))}>{t('Upgrade core')}</Button>
              </> : null}
              {canUIUpgrade ? <Button icon={<Upload size={14} />} disabled={runningAction === 'upgrade-ui'} onClick={() => void runAction('upgrade-ui', () => runtime.client!.upgradeUI(), t('UI upgrade requested.'))}>{t('Upgrade UI')}</Button> : null}
            </div>
          </div>
        </Panel>
      ) : null}

      {canStorage ? (
        <Panel title={t('Dashboard storage')}>
          <div className="settings-button-row">
            <Button icon={<Database size={14} />} disabled={runningAction === 'storage-pull'} onClick={() => void runAction('storage-pull', async () => setRemoteStorage(await runtime.client!.getStorage()), t('Remote settings loaded.'), false)}>{t('Load remote')}</Button>
            <Button icon={<Upload size={14} />} disabled={runningAction === 'storage-push'} onClick={() => void runAction('storage-push', () => runtime.client!.setStorage(localStorageSnapshot()), t('Local settings uploaded.'), false)}>{t('Save local')}</Button>
            <Button icon={<Trash2 size={14} />} tone="danger" disabled={runningAction === 'storage-delete'} onClick={() => void runAction('storage-delete', () => runtime.client!.deleteStorage(), t('Remote settings deleted.'), false)}>{t('Delete remote')}</Button>
          </div>
          {remoteStorage !== null ? <JsonViewer className="settings-raw" value={remoteStorage} /> : null}
        </Panel>
      ) : null}

      {feedback && feedback.key !== 'dns-query' ? <div className={`settings-feedback settings-feedback--${feedback.tone}`} role="status">{feedback.text}</div> : null}

      {activeInstance ? (
        <Panel title={t('API capabilities')}>
          <CapabilityList profile={runtime.backendProfile} version={runtime.version} />
        </Panel>
      ) : null}

    </div>
  )
}
