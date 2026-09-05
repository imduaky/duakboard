import type {
  BackendInstance,
  ClashConnectionSnapshot,
  ConnectionRecord,
  MemorySnapshot,
  NativeNetworkQualityProgress,
  NativeNetworkQualityRequest,
  NativeNotification,
  NativeOpenConnectStatus,
  NativeOpenVPNStatus,
  NativeRuntimeStatus,
  NativeTailscaleSSHEvent,
  NativeServiceStatus,
  NativeStunProgress,
  NativeStunRequest,
  NativeTaildropInbox,
  NativeTailscaleEndpoint,
  NativeTailscalePeer,
  NativeTailscalePingRequest,
  NativeTailscalePingResponse,
  PanelConfig,
  ProxyNode,
  TrafficSnapshot,
  VersionInfo,
} from '../types'
import { instanceBaseUrl } from '../utils/url'

type ProtoValue = number | string | Uint8Array
type ProtoField = { wire: number; value: ProtoValue }

function concatBytes(left: Uint8Array, right: Uint8Array) {
  const result = new Uint8Array(left.length + right.length)
  result.set(left)
  result.set(right, left.length)
  return result
}

function encodeVarint(value: number) {
  const result: number[] = []
  let current = Math.max(0, Math.trunc(value))
  do {
    let byte = current % 128
    current = Math.floor(current / 128)
    if (current > 0) byte |= 0x80
    result.push(byte)
  } while (current > 0)
  return Uint8Array.from(result)
}

function encodeField(field: number, value: ProtoValue, wire: 0 | 2) {
  const key = encodeVarint(field * 8 + wire)
  if (wire === 0) return concatBytes(key, encodeVarint(Number(value)))
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value as Uint8Array
  return concatBytes(concatBytes(key, encodeVarint(bytes.length)), bytes)
}

function encodeMessage(fields: { field: number; value: ProtoValue; wire?: 0 | 2 }[]) {
  return fields.reduce((result, item) => concatBytes(result, encodeField(item.field, item.value, item.wire ?? (typeof item.value === 'number' ? 0 : 2))), new Uint8Array())
}

function readVarint(bytes: Uint8Array, offset: number) {
  let value = 0
  let multiplier = 1
  let index = offset
  while (index < bytes.length) {
    const byte = bytes[index++]
    value += (byte & 0x7f) * multiplier
    if (!(byte & 0x80)) return { value, offset: index }
    multiplier *= 128
    if (multiplier > Number.MAX_SAFE_INTEGER) return { value: Number.MAX_SAFE_INTEGER, offset: index }
  }
  return null
}

function decodeMessage(bytes: Uint8Array) {
  const fields = new Map<number, ProtoField[]>()
  let offset = 0
  while (offset < bytes.length) {
    const key = readVarint(bytes, offset)
    if (!key) break
    offset = key.offset
    const field = Math.floor(key.value / 8)
    const wire = key.value % 8
    let value: ProtoValue
    if (wire === 0) {
      const parsed = readVarint(bytes, offset)
      if (!parsed) break
      value = parsed.value
      offset = parsed.offset
    } else if (wire === 2) {
      const length = readVarint(bytes, offset)
      if (!length) break
      offset = length.offset
      value = bytes.slice(offset, offset + length.value)
      offset += length.value
    } else if (wire === 1) {
      value = bytes.slice(offset, offset + 8)
      offset += 8
    } else if (wire === 5) {
      value = bytes.slice(offset, offset + 4)
      offset += 4
    } else {
      break
    }
    const current = fields.get(field) ?? []
    current.push({ wire, value })
    fields.set(field, current)
  }
  return fields
}

function fieldValue(fields: Map<number, ProtoField[]>, field: number) {
  return fields.get(field)?.[0]?.value
}

function fieldNumber(fields: Map<number, ProtoField[]>, field: number) {
  const value = fieldValue(fields, field)
  return typeof value === 'number' ? value : 0
}

function fieldDouble(fields: Map<number, ProtoField[]>, field: number) {
  const value = fieldValue(fields, field)
  if (!(value instanceof Uint8Array) || value.length < 8) return 0
  return new DataView(value.buffer, value.byteOffset, value.byteLength).getFloat64(0, true)
}

function fieldString(fields: Map<number, ProtoField[]>, field: number) {
  const value = fieldValue(fields, field)
  return value instanceof Uint8Array ? new TextDecoder().decode(value) : ''
}

function fieldStrings(fields: Map<number, ProtoField[]>, field: number) {
  return (fields.get(field) ?? [])
    .map((entry) => entry.value instanceof Uint8Array ? new TextDecoder().decode(entry.value) : '')
    .filter(Boolean)
}

function fieldMessages(fields: Map<number, ProtoField[]>, field: number) {
  return (fields.get(field) ?? [])
    .map((entry) => entry.value)
    .filter((value): value is Uint8Array => value instanceof Uint8Array)
    .map(decodeMessage)
}

function frame(payload: Uint8Array, trailer = false) {
  const result = new Uint8Array(5 + payload.length)
  result[0] = trailer ? 0x80 : 0
  // gRPC-Web uses a fixed-width big-endian length, unlike protobuf varints.
  result[1] = (payload.length >>> 24) & 0xff
  result[2] = (payload.length >>> 16) & 0xff
  result[3] = (payload.length >>> 8) & 0xff
  result[4] = payload.length & 0xff
  result.set(payload, 5)
  return result
}

function grpcStatus(trailer: Uint8Array) {
  const text = new TextDecoder().decode(trailer)
  const match = text.match(/(?:^|\r?\n)grpc-status:\s*(\d+)/i)
  return match ? Number(match[1]) : 0
}

function parseFrames(buffer: Uint8Array, onData: (payload: Uint8Array) => void, onTrailer: (payload: Uint8Array) => void) {
  let offset = 0
  while (buffer.length - offset >= 5) {
    const flags = buffer[offset]
    const length = buffer[offset + 1] * 0x1000000 + buffer[offset + 2] * 0x10000 + buffer[offset + 3] * 0x100 + buffer[offset + 4]
    if (buffer.length - offset - 5 < length) break
    const payload = buffer.slice(offset + 5, offset + 5 + length)
    if (flags & 0x80) onTrailer(payload)
    else onData(payload)
    offset += 5 + length
  }
  return buffer.slice(offset)
}

function nativeHeaders(instance: BackendInstance) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/grpc-web+proto',
    Accept: 'application/grpc-web+proto',
    'X-Grpc-Web': '1',
  }
  if (instance.token) headers.Authorization = `Bearer ${instance.token}`
  return headers
}

function nativeWebSocketUrl(instance: BackendInstance, method: string) {
  const url = new URL(`${instanceBaseUrl(instance)}${method}`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}

function nativeWebSocketMetadata(instance: BackendInstance) {
  const lines = ['Content-Type: application/grpc-web+proto', 'X-Grpc-Web: 1']
  if (instance.token) lines.push(`Authorization: Bearer ${instance.token}`)
  return new TextEncoder().encode(`${lines.join('\r\n')}\r\n\r\n`)
}

function nativeWebSocketBody(request: Uint8Array) {
  const body = new Uint8Array(request.length + 1)
  body.set(request, 1)
  return body
}

async function unary<T>(instance: BackendInstance, method: string, request: Uint8Array, decode: (payload: Uint8Array) => T, allowEmpty = false) {
  const response = await fetch(`${instanceBaseUrl(instance)}${method}`, {
    method: 'POST',
    headers: nativeHeaders(instance),
    body: frame(request),
  })
  if (!response.ok) throw new Error(`sing-box API ${response.status}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  let result: T | undefined
  let received = false
  let status = 0
  parseFrames(bytes, (payload) => { received = true; result = decode(payload) }, (payload) => { status = grpcStatus(payload) })
  if (status !== 0) throw new Error(`sing-box API request failed (${status})`)
  if (!received) {
    if (allowEmpty && status === 0) return decode(new Uint8Array())
    throw new Error('sing-box API returned no data')
  }
  return result as T
}

async function first<T>(instance: BackendInstance, method: string, request: Uint8Array, decode: (payload: Uint8Array) => T) {
  const controller = new AbortController()
  const response = await fetch(`${instanceBaseUrl(instance)}${method}`, {
    method: 'POST',
    headers: nativeHeaders(instance),
    body: frame(request),
    signal: controller.signal,
  })
  if (!response.ok || !response.body) throw new Error(`sing-box API ${response.status}`)
  const reader = response.body.getReader()
  let buffer = new Uint8Array()
  return new Promise<T>((resolve, reject) => {
    const read = async () => {
      let found = false
      try {
        const next = await reader.read()
        if (next.done) throw new Error('sing-box API stream returned no data')
        buffer = concatBytes(buffer, next.value)
        buffer = parseFrames(buffer, (payload) => {
          if (found) return
          found = true
          resolve(decode(payload))
          controller.abort()
          void reader.cancel()
        }, (payload) => {
          if (grpcStatus(payload) !== 0 && !found) reject(new Error(`sing-box API request failed (${grpcStatus(payload)})`))
        })
        if (!found) await read()
      } catch (error) {
        if (!found) reject(error)
      }
    }
    void read()
  })
}

export class GrpcWebStream {
  private abortController = new AbortController()
  private messageHandler: ((event: MessageEvent<string>) => void) | null = null
  private errorHandler: ((event: Event) => void) | null = null
  private closeHandler: ((event: CloseEvent) => void) | null = null
  private closeListeners: (() => void)[] = []
  private pending: string[] = []
  private closed = false
  private socket: WebSocket | null = null
  private duplex = false
  private socketOpened = false
  private outgoing: Uint8Array[] = []
  private finishQueued = false

  get onmessage() { return this.messageHandler }
  set onmessage(handler: ((event: MessageEvent<string>) => void) | null) {
    this.messageHandler = handler
    if (handler) {
      this.pending.splice(0).forEach((data) => handler(new MessageEvent('message', { data })))
    }
  }
  get onerror() { return this.errorHandler }
  set onerror(handler: ((event: Event) => void) | null) { this.errorHandler = handler }
  get onclose() { return this.closeHandler }
  set onclose(handler: ((event: CloseEvent) => void) | null) {
    this.closeHandler = handler
    if (handler && this.closed) handler(new CloseEvent('close'))
  }

  constructor(
    instance: BackendInstance,
    method: string,
    request: Uint8Array,
    decode: (payload: Uint8Array) => unknown,
    emit: (value: unknown) => string = (value) => JSON.stringify(value),
    options: { duplex?: boolean } = {},
  ) {
    this.duplex = Boolean(options.duplex)
    void this.run(instance, method, request, decode, emit)
  }

  addEventListener(type: 'close', listener: () => void) {
    if (type !== 'close') return
    if (this.closed) listener()
    else this.closeListeners.push(listener)
  }

  close() {
    if (this.closed) return
    this.abortController.abort()
    this.socket?.close()
    this.finish()
  }

  sendMessage(payload: Uint8Array) {
    if (this.closed || !this.duplex) return
    const message = nativeWebSocketBody(frame(payload))
    if (this.socketOpened && this.socket) this.socket.send(message)
    else this.outgoing.push(message)
  }

  finishRequest() {
    if (this.closed || !this.duplex) return
    if (this.socketOpened && this.socket) this.socket.send(Uint8Array.of(1))
    else this.finishQueued = true
  }

  private send(value: string) {
    if (this.messageHandler) this.messageHandler(new MessageEvent('message', { data: value }))
    else this.pending.push(value)
  }

  private finish() {
    if (this.closed) return
    this.closed = true
    this.closeHandler?.(new CloseEvent('close'))
    this.closeListeners.forEach((listener) => listener())
  }

  private async run(instance: BackendInstance, method: string, request: Uint8Array, decode: (payload: Uint8Array) => unknown, emit: (value: unknown) => string) {
    // sing-box's regular unary and server-streaming RPCs use gRPC-Web HTTP,
    // including authenticated requests. WebSocket is reserved for the
    // bidirectional sessions (Tailscale SSH and USB device forwarding).
    if (this.duplex) {
      await this.runWebSocket(instance, method, request, decode, emit)
      return
    }
    try {
      const response = await fetch(`${instanceBaseUrl(instance)}${method}`, {
        method: 'POST',
        headers: nativeHeaders(instance),
        body: frame(request),
        signal: this.abortController.signal,
      })
      if (!response.ok) throw new Error(`sing-box API ${response.status}`)
      if (!response.body) throw new Error('sing-box API stream is unavailable')
      const reader = response.body.getReader()
      let buffer = new Uint8Array()
      let status = 0
      while (!this.closed) {
        const next = await reader.read()
        if (next.done) break
        buffer = concatBytes(buffer, next.value)
        buffer = parseFrames(buffer, (payload) => {
          const decoded = decode(payload)
          if (Array.isArray(decoded)) decoded.forEach((item) => this.send(emit(item)))
          else this.send(emit(decoded))
        }, (payload) => { status = grpcStatus(payload) })
      }
      if (status !== 0 && !this.abortController.signal.aborted) throw new Error(`sing-box API stream failed (${status})`)
      this.finish()
    } catch (error) {
      if (!this.abortController.signal.aborted) this.errorHandler?.(new ErrorEvent('error', { error }))
      this.finish()
    }
  }

  private runWebSocket(instance: BackendInstance, method: string, request: Uint8Array, decode: (payload: Uint8Array) => unknown, emit: (value: unknown) => string) {
    return new Promise<void>((resolve) => {
      const socket = new WebSocket(nativeWebSocketUrl(instance, method), 'grpc-websockets')
      this.socket = socket
      socket.binaryType = 'arraybuffer'
      let buffer = new Uint8Array()
      let status = 0
      socket.onopen = () => {
        this.socketOpened = true
        socket.send(nativeWebSocketMetadata(instance))
        if (request.length) socket.send(nativeWebSocketBody(frame(request)))
        this.outgoing.splice(0).forEach((message) => socket.send(message))
        if (!this.duplex || this.finishQueued) socket.send(Uint8Array.of(1))
      }
      socket.onmessage = (event) => {
        const payload = event.data instanceof ArrayBuffer ? new Uint8Array(event.data) : new Uint8Array(event.data as ArrayBuffer)
        buffer = concatBytes(buffer, payload)
        buffer = parseFrames(buffer, (data) => {
          const decoded = decode(data)
          if (Array.isArray(decoded)) decoded.forEach((item) => this.send(emit(item)))
          else this.send(emit(decoded))
        }, (trailer) => { status = grpcStatus(trailer) })
      }
      socket.onerror = () => {
        if (!this.abortController.signal.aborted) this.errorHandler?.(new ErrorEvent('error', { error: new Error('sing-box API websocket error') }))
      }
      socket.onclose = () => {
        this.socket = null
        if (status !== 0 && !this.abortController.signal.aborted) this.errorHandler?.(new ErrorEvent('error', { error: new Error(`sing-box API stream failed (${status})`) }))
        this.finish()
        resolve()
      }
    })
  }
}

function decodeVersion(payload: Uint8Array): VersionInfo {
  const fields = decodeMessage(payload)
  return { version: `sing-box ${fieldString(fields, 1)}`, apiVersion: fieldNumber(fields, 2) }
}

function decodeServiceStatus(payload: Uint8Array): NativeServiceStatus {
  const status = ['idle', 'starting', 'started', 'stopping', 'fatal'][fieldNumber(decodeMessage(payload), 1)] ?? 'idle'
  const fields = decodeMessage(payload)
  return { status: status as NativeServiceStatus['status'], errorMessage: fieldString(fields, 2) || undefined }
}

function decodeDefaultLogLevel(payload: Uint8Array) {
  const levels = ['panic', 'fatal', 'error', 'warning', 'info', 'debug', 'trace']
  return { level: levels[fieldNumber(decodeMessage(payload), 1)] ?? 'info' }
}

function decodeStartedAt(payload: Uint8Array) {
  return { startedAt: fieldNumber(decodeMessage(payload), 1) }
}

function decodeDeprecatedWarnings(payload: Uint8Array) {
  return fieldMessages(decodeMessage(payload), 1).map((fields) => ({
    message: fieldString(fields, 1),
    impending: Boolean(fieldNumber(fields, 2)),
    migrationLink: fieldString(fields, 3),
    description: fieldString(fields, 4),
    deprecatedVersion: fieldString(fields, 5),
    scheduledVersion: fieldString(fields, 6),
  }))
}

function decodeOutbounds(payload: Uint8Array) {
  return fieldMessages(decodeMessage(payload), 1).map((fields) => ({
    name: fieldString(fields, 1),
    type: fieldString(fields, 2),
    history: fieldNumber(fields, 4) > 0 ? [{ time: new Date(fieldNumber(fields, 3) * 1000).toISOString(), delay: fieldNumber(fields, 4) }] : [],
  } satisfies ProxyNode)).filter((item) => item.name)
}

function decodeNetworkQuality(payload: Uint8Array): NativeNetworkQualityProgress {
  const fields = decodeMessage(payload)
  return {
    phase: fieldNumber(fields, 1),
    downloadCapacity: fieldNumber(fields, 2),
    uploadCapacity: fieldNumber(fields, 3),
    downloadRPM: fieldNumber(fields, 4),
    uploadRPM: fieldNumber(fields, 5),
    idleLatencyMs: fieldNumber(fields, 6),
    elapsedMs: fieldNumber(fields, 7),
    isFinal: Boolean(fieldNumber(fields, 8)),
    error: fieldString(fields, 9) || undefined,
    downloadCapacityAccuracy: fieldNumber(fields, 10),
    uploadCapacityAccuracy: fieldNumber(fields, 11),
    downloadRPMAccuracy: fieldNumber(fields, 12),
    uploadRPMAccuracy: fieldNumber(fields, 13),
  }
}

function decodeStun(payload: Uint8Array): NativeStunProgress {
  const fields = decodeMessage(payload)
  return {
    phase: fieldNumber(fields, 1),
    externalAddr: fieldString(fields, 2) || undefined,
    latencyMs: fieldNumber(fields, 3),
    natMapping: fieldNumber(fields, 4),
    natFiltering: fieldNumber(fields, 5),
    isFinal: Boolean(fieldNumber(fields, 6)),
    error: fieldString(fields, 7) || undefined,
    natTypeSupported: Boolean(fieldNumber(fields, 8)),
  }
}

function decodeTailscalePeer(payload: Uint8Array | Map<number, ProtoField[]>): NativeTailscalePeer {
  const fields = payload instanceof Uint8Array ? decodeMessage(payload) : payload
  return {
    hostName: fieldString(fields, 1) || undefined,
    dnsName: fieldString(fields, 2) || undefined,
    os: fieldString(fields, 3) || undefined,
    tailscaleIPs: fieldStrings(fields, 4),
    online: Boolean(fieldNumber(fields, 5)),
    exitNode: Boolean(fieldNumber(fields, 6)),
    exitNodeOption: Boolean(fieldNumber(fields, 7)),
    active: Boolean(fieldNumber(fields, 8)),
    rxBytes: fieldNumber(fields, 9),
    txBytes: fieldNumber(fields, 10),
    keyExpiry: fieldNumber(fields, 11),
    stableID: fieldString(fields, 12) || undefined,
    expired: Boolean(fieldNumber(fields, 13)),
    sshHostKeys: fieldStrings(fields, 14),
    shareeNode: Boolean(fieldNumber(fields, 15)),
    lastSeen: fieldNumber(fields, 16),
    canReceiveFiles: Boolean(fieldNumber(fields, 17)),
  }
}

function decodeTailscale(payload: Uint8Array) {
  const fields = decodeMessage(payload)
  const directEndpoint = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].some((field) => fields.has(field))
  const endpointFields = (fields.get(1) ?? [])
    .filter((entry) => entry.wire === 2 && entry.value instanceof Uint8Array)
    .map((entry) => decodeMessage(entry.value as Uint8Array))
    .filter((message) => message.get(1)?.some((entry) => entry.wire === 2) ?? false)
  // SubscribeTailscaleStatus returns a wrapper with repeated endpoint
  // messages. A few native transports/proxies have also been observed to
  // forward an endpoint message directly, so accept that shape as well.
  const messages = directEndpoint ? [fields] : endpointFields
  return messages.map((fields) => ({
    endpointTag: fieldString(fields, 1),
    backendState: fieldString(fields, 2) || undefined,
    stateText: fieldString(fields, 3) || undefined,
    authURL: fieldString(fields, 4) || undefined,
    networkName: fieldString(fields, 5) || undefined,
    magicDNSSuffix: fieldString(fields, 6) || undefined,
    self: fieldMessages(fields, 7)[0] ? decodeTailscalePeer(fieldMessages(fields, 7)[0]) : undefined,
    userGroups: fieldMessages(fields, 8).map((group) => ({
      userID: fieldNumber(group, 1),
      loginName: fieldString(group, 2) || undefined,
      displayName: fieldString(group, 3) || undefined,
      profilePicURL: fieldString(group, 4) || undefined,
      peers: fieldMessages(group, 5).map((peer) => decodeTailscalePeer(peer)),
    })),
    exitNode: fieldMessages(fields, 9)[0] ? decodeTailscalePeer(fieldMessages(fields, 9)[0]) : undefined,
    keyAuth: Boolean(fieldNumber(fields, 10)),
    canShareFiles: Boolean(fieldNumber(fields, 11)),
    waitingFileCount: fieldNumber(fields, 12),
    receivingFileCount: fieldNumber(fields, 13),
    unreadFileCount: fieldNumber(fields, 14),
    certDomains: fieldStrings(fields, 15),
  } satisfies NativeTailscaleEndpoint))
}

function decodeTailscaleUpdate(payload: Uint8Array) {
  return { endpoints: decodeTailscale(payload) }
}

function decodeTailscalePing(payload: Uint8Array): NativeTailscalePingResponse {
  const fields = decodeMessage(payload)
  return {
    latencyMs: fieldDouble(fields, 1),
    isDirect: Boolean(fieldNumber(fields, 2)),
    endpoint: fieldString(fields, 3) || undefined,
    derpRegionID: fieldNumber(fields, 4),
    derpRegionCode: fieldString(fields, 5) || undefined,
    error: fieldString(fields, 6) || undefined,
    peerRelay: fieldString(fields, 7) || undefined,
  }
}

function decodeTailscaleSSH(payload: Uint8Array): NativeTailscaleSSHEvent {
  const fields = decodeMessage(payload)
  const banner = fieldMessages(fields, 1)[0]
  if (banner) return { kind: 'banner', message: fieldString(banner, 1) }
  if (fields.has(2)) return { kind: 'ready' }
  const output = fieldMessages(fields, 3)[0]
  if (output) {
    const data = fieldValue(output, 1)
    return { kind: 'output', data: data instanceof Uint8Array ? Array.from(data) : [] }
  }
  const exit = fieldMessages(fields, 4)[0]
  if (exit) return { kind: 'exit', exitCode: fieldNumber(exit, 1), signal: fieldString(exit, 2) || undefined, errorMessage: fieldString(exit, 3) || undefined }
  const error = fieldMessages(fields, 5)[0]
  if (error) return { kind: 'error', message: fieldString(error, 1) }
  return { kind: 'error', message: 'Unknown SSH response' }
}

function decodeTaildrop(payload: Uint8Array): NativeTaildropInbox {
  const fields = decodeMessage(payload)
  return {
    endpointTag: fieldString(fields, 1),
    files: fieldMessages(fields, 2).map((file) => ({ name: fieldString(file, 1), size: fieldNumber(file, 2), senderName: fieldString(file, 3) || undefined, modifiedAt: fieldNumber(file, 4) })),
    receiving: fieldMessages(fields, 3).map((file) => ({ name: fieldString(file, 1), size: fieldNumber(file, 2), receivedBytes: fieldNumber(file, 3), senderID: fieldString(file, 4) || undefined, senderName: fieldString(file, 5) || undefined })),
  }
}

function decodeTaildropSend(payload: Uint8Array) {
  const fields = decodeMessage(payload)
  const progress = fieldMessages(fields, 1)[0]
  if (progress) {
    return {
      type: 'progress' as const,
      fileIndex: fieldNumber(progress, 1),
      sentBytes: fieldNumber(progress, 2),
      fileCompleted: Boolean(fieldNumber(progress, 3)),
    }
  }
  return { type: 'received' as const, receivedBytes: fieldNumber(fields, 2) }
}

function decodeCertificate(payload: Uint8Array) {
  const fields = decodeMessage(payload)
  const toBase64 = (bytes: Uint8Array) => {
    let value = ''
    for (let index = 0; index < bytes.length; index += 0x8000) value += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(value)
  }
  return {
    certificatePEM: fieldValue(fields, 1) instanceof Uint8Array ? toBase64(fieldValue(fields, 1) as Uint8Array) : '',
    privateKeyPEM: fieldValue(fields, 2) instanceof Uint8Array ? toBase64(fieldValue(fields, 2) as Uint8Array) : '',
  }
}

function decodeOpenConnectChallenge(fields: Map<number, ProtoField[]>) {
  const form = fieldMessages(fields, 5)[0]
  const browser = fieldMessages(fields, 6)[0]
  return {
    id: fieldString(fields, 1),
    banner: fieldString(fields, 2) || undefined,
    message: fieldString(fields, 3) || undefined,
    error: fieldString(fields, 4) || undefined,
    fields: form ? fieldMessages(form, 1).map((item) => ({
      submissionKey: fieldString(item, 1),
      name: fieldString(item, 2) || undefined,
      label: fieldString(item, 3) || undefined,
      kind: fieldString(item, 4) || undefined,
      value: fieldString(item, 5) || undefined,
      options: fieldMessages(item, 6).map((option) => ({ value: fieldString(option, 1), label: fieldString(option, 2) })),
    })) : [],
    browser: browser ? {
      url: fieldString(browser, 1) || undefined,
      finalURL: fieldString(browser, 2) || undefined,
      cookieNames: fieldStrings(browser, 3),
      headerNames: fieldStrings(browser, 4),
      callbackURLPrefixes: fieldStrings(browser, 5),
      earlyCookieNames: fieldStrings(browser, 6),
      cacheID: fieldString(browser, 7) || undefined,
    } : undefined,
  }
}

function decodeOpenConnect(payload: Uint8Array): NativeOpenConnectStatus {
  return { endpoints: fieldMessages(decodeMessage(payload), 1).map((fields) => ({
    endpointTag: fieldString(fields, 1),
    state: fieldString(fields, 2),
    stateText: fieldString(fields, 3),
    authChallenge: fieldMessages(fields, 4)[0] ? decodeOpenConnectChallenge(fieldMessages(fields, 4)[0]) : undefined,
    error: fieldString(fields, 5) || undefined,
    tunnelInfo: fieldMessages(fields, 6)[0] ? (() => {
      const tunnel = fieldMessages(fields, 6)[0]
      return { server: fieldString(tunnel, 1) || undefined, flavor: fieldString(tunnel, 2) || undefined, transport: fieldString(tunnel, 3) || undefined, ipv4: fieldStrings(tunnel, 4), ipv6: fieldStrings(tunnel, 5), dns: fieldStrings(tunnel, 6), mtu: fieldNumber(tunnel, 7), connectedSince: fieldNumber(tunnel, 8) }
    })() : undefined,
  })) }
}

function decodeOpenVPN(payload: Uint8Array): NativeOpenVPNStatus {
  return { endpoints: fieldMessages(decodeMessage(payload), 1).map((fields) => ({
    endpointTag: fieldString(fields, 1),
    state: fieldString(fields, 2),
    stateText: fieldString(fields, 3),
    challenge: fieldMessages(fields, 4)[0] ? (() => {
      const challenge = fieldMessages(fields, 4)[0]
      return { id: fieldString(challenge, 1), kind: fieldString(challenge, 2) || undefined, username: fieldString(challenge, 3) || undefined, message: fieldString(challenge, 4) || undefined, url: fieldString(challenge, 5) || undefined, secretMessage: fieldString(challenge, 6) || undefined, echo: Boolean(fieldNumber(challenge, 7)), previousError: fieldString(challenge, 8) || undefined, deadline: fieldNumber(challenge, 9) }
    })() : undefined,
    error: fieldString(fields, 5) || undefined,
    tunnelInfo: fieldMessages(fields, 6)[0] ? (() => {
      const tunnel = fieldMessages(fields, 6)[0]
      return { server: fieldString(tunnel, 1) || undefined, network: fieldString(tunnel, 3) || undefined, ipv4: fieldStrings(tunnel, 4), ipv6: fieldStrings(tunnel, 5), dns: fieldStrings(tunnel, 6), mtu: fieldNumber(tunnel, 7), connectedSince: fieldNumber(tunnel, 8), cipher: fieldString(tunnel, 9) || undefined }
    })() : undefined,
  })) }
}

function decodeNotifications(payload: Uint8Array): NativeNotification[] {
  const fields = decodeMessage(payload)
  const notifications = fieldMessages(fields, 1).map((item) => ({ identifier: fieldString(item, 1), typeName: fieldString(item, 2), typeID: fieldNumber(item, 3), title: fieldString(item, 4), subtitle: fieldString(item, 5), body: fieldString(item, 6), openURL: fieldString(item, 7) }))
  const cancelled = fieldMessages(fields, 2).map((item) => ({ identifier: fieldString(item, 1), typeID: fieldNumber(item, 2), cancelled: true }))
  return [...notifications, ...cancelled]
}

function encodeNetworkQualityRequest(request: NativeNetworkQualityRequest) {
  return encodeMessage([
    ...(request.configURL ? [{ field: 1, value: request.configURL }] : []),
    ...(request.outboundTag ? [{ field: 2, value: request.outboundTag }] : []),
    ...(request.serial == null ? [] : [{ field: 3, value: request.serial ? 1 : 0 }]),
    ...(request.maxRuntimeSeconds == null ? [] : [{ field: 4, value: request.maxRuntimeSeconds }]),
    ...(request.http3 == null ? [] : [{ field: 5, value: request.http3 ? 1 : 0 }]),
  ])
}

function encodeStunRequest(request: NativeStunRequest) {
  return encodeMessage([
    ...(request.server ? [{ field: 1, value: request.server }] : []),
    ...(request.outboundTag ? [{ field: 2, value: request.outboundTag }] : []),
  ])
}

function encodeTailscaleSSHStart(options: { endpointTag: string; peerAddress: string; username?: string; terminalType?: string; columns?: number; rows?: number; widthPixels?: number; heightPixels?: number; hostKeys?: string[]; forwardAgent?: boolean }) {
  return encodeMessage([{ field: 1, value: encodeMessage([
    { field: 1, value: options.endpointTag },
    { field: 2, value: options.peerAddress },
    ...(options.username ? [{ field: 3, value: options.username }] : []),
    ...(options.terminalType ? [{ field: 4, value: options.terminalType }] : []),
    ...(options.columns == null ? [] : [{ field: 5, value: options.columns }]),
    ...(options.rows == null ? [] : [{ field: 6, value: options.rows }]),
    ...(options.widthPixels == null ? [] : [{ field: 7, value: options.widthPixels }]),
    ...(options.heightPixels == null ? [] : [{ field: 8, value: options.heightPixels }]),
    ...(options.hostKeys ?? []).map((hostKey) => ({ field: 9, value: hostKey })),
    ...(options.forwardAgent == null ? [] : [{ field: 10, value: options.forwardAgent ? 1 : 0 }]),
  ]) }])
}

function encodeTailscaleSSHInput(data: string) {
  return encodeMessage([{ field: 2, value: encodeMessage([{ field: 1, value: new TextEncoder().encode(data) }]) }])
}

function encodeTaildropChunk(data: Uint8Array) {
  return encodeMessage([{ field: 2, value: encodeMessage([{ field: 1, value: data }]) }])
}

function encodeTaildropFileDone() {
  return encodeMessage([{ field: 3, value: new Uint8Array() }])
}

function encodeOpenConnectForm(values: Record<string, string>) {
  return encodeMessage(Object.entries(values).map(([key, value]) => ({ field: 1, value: encodeMessage([{ field: 1, value: key }, { field: 2, value }]) })))
}

function encodeOpenConnectBrowser(result: { finalURL?: string; cookies?: { name: string; value: string }[]; headers?: { name: string; values: string[] }[] }) {
  return encodeMessage([
    ...(result.finalURL ? [{ field: 1, value: result.finalURL }] : []),
    ...(result.cookies ?? []).map((cookie) => ({ field: 2, value: encodeMessage([{ field: 1, value: cookie.name }, { field: 2, value: cookie.value }]) })),
    ...(result.headers ?? []).map((header) => ({ field: 3, value: encodeMessage([{ field: 1, value: header.name }, ...header.values.map((value) => ({ field: 2, value }))]) })),
  ])
}

function decodeMode(payload: Uint8Array): PanelConfig {
  const fields = decodeMessage(payload)
  const modes = (fields.get(1) ?? []).map((item) => item.value instanceof Uint8Array ? new TextDecoder().decode(item.value) : '').filter(Boolean)
  return { mode: fieldString(fields, 2), 'mode-list': modes }
}

function decodeClashMode(payload: Uint8Array) {
  return { mode: fieldString(decodeMessage(payload), 3) }
}

function decodeGroups(payload: Uint8Array) {
  const proxies: Record<string, ProxyNode> = {}
  fieldMessages(decodeMessage(payload), 1).forEach((groupFields) => {
    const name = fieldString(groupFields, 1)
    if (!name) return
    const nodes = fieldMessages(groupFields, 6)
    const all = nodes.map((item) => fieldString(item, 1)).filter(Boolean)
    proxies[name] = {
      name,
      type: fieldString(groupFields, 2),
      selectable: Boolean(fieldNumber(groupFields, 3)),
      now: fieldString(groupFields, 4),
      all,
      history: [],
    }
    nodes.forEach((item) => {
      const nodeName = fieldString(item, 1)
      if (!nodeName || proxies[nodeName]) return
      const delay = fieldNumber(item, 4)
      proxies[nodeName] = {
        name: nodeName,
        type: fieldString(item, 2),
        history: delay > 0 ? [{ time: new Date(fieldNumber(item, 3) * 1000).toISOString(), delay }] : [],
      }
    })
  })
  return { proxies }
}

function splitAddress(value: string) {
  const match = value.match(/^(.+):(\d+)$/)
  return match ? { address: match[1], port: match[2] } : { address: value, port: '' }
}

function decodeConnection(payload: Uint8Array): ConnectionRecord {
  const fields = decodeMessage(payload)
  const source = splitAddress(fieldString(fields, 6))
  const destination = splitAddress(fieldString(fields, 7))
  const process = fieldMessages(fields, 22)[0]
  return {
    id: fieldString(fields, 1),
    chains: (fields.get(21) ?? []).map((item) => item.value instanceof Uint8Array ? new TextDecoder().decode(item.value) : '').filter(Boolean),
    rule: fieldString(fields, 18),
    download: fieldNumber(fields, 17),
    upload: fieldNumber(fields, 16),
    start: new Date(fieldNumber(fields, 12)).toISOString(),
    metadata: {
      network: fieldString(fields, 5),
      type: `${fieldString(fields, 3)}/${fieldString(fields, 2)}`.replace(/\/$/, ''),
      sourceIP: source.address,
      sourcePort: source.port,
      destinationIP: destination.address,
      destinationPort: destination.port,
      host: fieldString(fields, 8) || destination.address,
      processPath: process ? fieldString(process, 4) : undefined,
      inboundName: fieldString(fields, 2),
      inboundPort: source.port,
    },
  }
}

function decodeConnections(payload: Uint8Array, active: Map<string, ConnectionRecord>) {
  const fields = decodeMessage(payload)
  if (fieldNumber(fields, 2)) active.clear()
  fieldMessages(fields, 1).forEach((event) => {
    const eventType = fieldNumber(event, 1)
    const connectionBytes = fieldValue(event, 3)
    const id = fieldString(event, 2)
    if (eventType === 2) {
      active.delete(id)
      return
    }
    if (connectionBytes instanceof Uint8Array) {
      active.set(id, decodeConnection(connectionBytes))
      return
    }
    // UPDATE events carry only per-interval deltas. Keep the full connection
    // snapshot and accumulate them so the shared UI can calculate speeds.
    const current = active.get(id)
    if (!current) return
    const uploadDelta = fieldNumber(event, 4)
    const downloadDelta = fieldNumber(event, 5)
    if (uploadDelta === 0 && downloadDelta === 0) return
    active.set(id, {
      ...current,
      upload: current.upload + uploadDelta,
      download: current.download + downloadDelta,
    })
  })
  const connections = [...active.values()]
  return {
    connections,
    downloadTotal: connections.reduce((total, item) => total + item.download, 0),
    uploadTotal: connections.reduce((total, item) => total + item.upload, 0),
  } satisfies ClashConnectionSnapshot
}

function decodeStatus(payload: Uint8Array) {
  const fields = decodeMessage(payload)
  return {
    traffic: { down: fieldNumber(fields, 7), up: fieldNumber(fields, 6), downTotal: fieldNumber(fields, 9), upTotal: fieldNumber(fields, 8) } satisfies TrafficSnapshot,
    memory: { inuse: fieldNumber(fields, 1) } satisfies MemorySnapshot,
    runtime: { memory: fieldNumber(fields, 1), goroutines: fieldNumber(fields, 2), connectionsIn: fieldNumber(fields, 3), connectionsOut: fieldNumber(fields, 4), trafficAvailable: Boolean(fieldNumber(fields, 5)) } satisfies NativeRuntimeStatus,
  }
}

function decodeLog(payload: Uint8Array) {
  const names = ['panic', 'fatal', 'error', 'warning', 'info', 'debug', 'trace']
  const fields = decodeMessage(payload)
  const messages = fieldMessages(fields, 1).map((message) => ({ type: names[fieldNumber(message, 1)] ?? 'info', payload: fieldString(message, 2) }))
  return fieldNumber(fields, 2) ? [{ type: 'reset', payload: '' }, ...messages] : messages
}

const emptyRequest = new Uint8Array()
const started = '/daemon.StartedService'

function sleep(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds))
}

async function waitForProxyDelay(instance: BackendInstance, name: string, timeout: number, previous?: { time: string; delay: number }) {
  const deadline = Date.now() + Math.max(0, timeout)
  do {
    const groups = await first(instance, `${started}/SubscribeGroups`, emptyRequest, decodeGroups)
    for (const group of Object.values(groups.proxies)) {
      if (!group.all?.includes(name)) continue
      const history = groups.proxies[name]?.history
      const latest = history?.length ? history[history.length - 1] : undefined
      if (latest && latest.delay > 0 && (!previous || latest.time !== previous.time || latest.delay !== previous.delay)) return latest.delay
    }
    if (Date.now() >= deadline) break
    await sleep(Math.min(150, Math.max(1, deadline - Date.now())))
  } while (Date.now() <= deadline)
  return 0
}

export function createSingBoxClient(instance: BackendInstance) {
  let connectionActive = new Map<string, ConnectionRecord>()
  const statusStream = (kind: 'traffic' | 'memory') => new GrpcWebStream(instance, `${started}/SubscribeStatus`, encodeMessage([{ field: 1, value: 1_000_000_000 }]), decodeStatus, (value) => {
    const status = value as ReturnType<typeof decodeStatus>
    return JSON.stringify({ ...(kind === 'traffic' ? status.traffic : status.memory), ...status.runtime })
  })

  return {
    instance,
    probe: () => unary(instance, `${started}/GetVersion`, emptyRequest, decodeVersion),
    serviceStatusSocket: () => new GrpcWebStream(instance, `${started}/SubscribeServiceStatus`, emptyRequest, decodeServiceStatus),
    defaultLogLevel: () => unary(instance, `${started}/GetDefaultLogLevel`, emptyRequest, decodeDefaultLogLevel),
    clearLogs: () => unary(instance, `${started}/ClearLogs`, emptyRequest, () => undefined, true),
    startedAt: () => unary(instance, `${started}/GetStartedAt`, emptyRequest, decodeStartedAt),
    deprecatedWarnings: () => unary(instance, `${started}/GetDeprecatedWarnings`, emptyRequest, decodeDeprecatedWarnings),
    config: () => unary(instance, `${started}/GetClashModeStatus`, emptyRequest, decodeMode),
    clashModeSocket: () => new GrpcWebStream(instance, `${started}/SubscribeClashMode`, emptyRequest, decodeClashMode),
    proxies: () => first(instance, `${started}/SubscribeGroups`, emptyRequest, decodeGroups),
    outbounds: () => first(instance, `${started}/SubscribeOutbounds`, emptyRequest, decodeOutbounds),
    providers: async () => ({ providers: {} }),
    rules: async () => ({ rules: [] }),
    ruleProviders: async () => ({ providers: [] }),
    trafficSocket: () => statusStream('traffic'),
    memorySocket: () => statusStream('memory'),
    connectionsSocket: () => {
      connectionActive = new Map()
      return new GrpcWebStream(instance, `${started}/SubscribeConnections`, encodeMessage([{ field: 1, value: 1_000_000_000 }]), (payload) => decodeConnections(payload, connectionActive))
    },
    logsSocket: () => new GrpcWebStream(instance, `${started}/SubscribeLog`, emptyRequest, decodeLog, (value) => JSON.stringify(value)),
    networkQualitySocket: (request: NativeNetworkQualityRequest = {}) => new GrpcWebStream(instance, `${started}/StartNetworkQualityTest`, encodeNetworkQualityRequest(request), decodeNetworkQuality),
    stunSocket: (request: NativeStunRequest = {}) => new GrpcWebStream(instance, `${started}/StartSTUNTest`, encodeStunRequest(request), decodeStun),
    tailscaleStatusSocket: () => new GrpcWebStream(instance, `${started}/SubscribeTailscaleStatus`, emptyRequest, decodeTailscaleUpdate, (value) => JSON.stringify(value)),
    tailscalePingSocket: (request: NativeTailscalePingRequest) => new GrpcWebStream(instance, `${started}/StartTailscalePing`, encodeMessage([{ field: 1, value: request.endpointTag }, { field: 2, value: request.peerIP }]), decodeTailscalePing),
    setTailscaleExitNode: (endpointTag: string, stableID: string) => unary(instance, `${started}/SetTailscaleExitNode`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: stableID }]), () => undefined, true),
    tailscaleLogout: (endpointTag: string) => unary(instance, `${started}/TailscaleLogout`, encodeMessage([{ field: 1, value: endpointTag }]), () => undefined, true),
    tailscaleCertificate: (endpointTag: string, domain: string, minValiditySeconds = 0) => unary(instance, `${started}/GetTailscaleCertificate`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: domain }, ...(minValiditySeconds ? [{ field: 3, value: minValiditySeconds }] : [])]), decodeCertificate),
    taildropSocket: (endpointTag: string) => new GrpcWebStream(instance, `${started}/SubscribeTaildropInbox`, encodeMessage([{ field: 1, value: endpointTag }]), decodeTaildrop),
    markTaildropRead: (endpointTag: string) => unary(instance, `${started}/MarkTaildropInboxRead`, encodeMessage([{ field: 1, value: endpointTag }]), () => undefined, true),
    downloadTaildropSocket: (endpointTag: string, name: string) => new GrpcWebStream(instance, `${started}/DownloadTaildropFile`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: name }]), (payload) => {
      const fields = decodeMessage(payload)
      const data = fieldValue(fields, 2)
      return { size: fieldNumber(fields, 1), data: data instanceof Uint8Array ? Array.from(data) : [] }
    }),
    deleteTaildropFile: (endpointTag: string, name: string) => unary(instance, `${started}/DeleteTaildropFile`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: name }]), () => undefined, true),
    cancelTaildropReceiving: (endpointTag: string, senderID: string, name: string) => unary(instance, `${started}/CancelTaildropReceiving`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: senderID }, { field: 3, value: name }]), () => undefined, true),
    usbipStatusSocket: () => new GrpcWebStream(instance, `${started}/SubscribeUSBIPServerStatus`, emptyRequest, (payload) => ({ servers: fieldMessages(decodeMessage(payload), 1).map((server) => ({ serverTag: fieldString(server, 1), devices: fieldMessages(server, 2).map((device) => ({ busId: fieldString(device, 2), stableId: fieldString(device, 3), state: fieldNumber(device, 5) })) })) })),
    openConnectStatusSocket: () => new GrpcWebStream(instance, `${started}/SubscribeOpenConnectStatus`, emptyRequest, decodeOpenConnect),
    openVPNStatusSocket: () => new GrpcWebStream(instance, `${started}/SubscribeOpenVPNStatus`, emptyRequest, decodeOpenVPN),
    cancelOpenConnectAuth: (endpointTag: string, challengeID: string) => unary(instance, `${started}/CancelOpenConnectAuthChallenge`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: challengeID }]), () => undefined, true),
    submitOpenConnectAuth: (endpointTag: string, challengeID: string, values: Record<string, string>) => unary(instance, `${started}/SubmitOpenConnectAuthResponse`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: challengeID }, { field: 3, value: encodeOpenConnectForm(values) }]), () => undefined, true),
    submitOpenConnectBrowser: (endpointTag: string, challengeID: string, result: { finalURL?: string; cookies?: { name: string; value: string }[]; headers?: { name: string; values: string[] }[] }) => unary(instance, `${started}/SubmitOpenConnectAuthResponse`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: challengeID }, { field: 4, value: encodeOpenConnectBrowser(result) }]), () => undefined, true),
    submitOpenVPNChallenge: (endpointTag: string, challengeID: string, username: string, password: string, secret: string) => unary(instance, `${started}/SubmitOpenVPNChallengeResponse`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: challengeID }, { field: 3, value: username }, { field: 4, value: password }, { field: 5, value: secret }]), () => undefined, true),
    cancelOpenVPNChallenge: (endpointTag: string, challengeID: string) => unary(instance, `${started}/CancelOpenVPNChallenge`, encodeMessage([{ field: 1, value: endpointTag }, { field: 2, value: challengeID }]), () => undefined, true),
    notificationsSocket: () => new GrpcWebStream(instance, `${started}/SubscribeNotifications`, emptyRequest, decodeNotifications, (value) => JSON.stringify(value)),
    tailscaleSSHSocket: (options: { endpointTag: string; peerAddress: string; username?: string; terminalType?: string; columns?: number; rows?: number; widthPixels?: number; heightPixels?: number; hostKeys?: string[]; forwardAgent?: boolean }) => new GrpcWebStream(instance, `${started}/StartTailscaleSSHSession`, encodeTailscaleSSHStart(options), decodeTailscaleSSH, (value) => JSON.stringify(value), { duplex: true }),
    encodeTailscaleSSHInput,
    taildropSendSocket: (endpointTag: string, peerStableID: string, files: { name: string; size: number }[]) => new GrpcWebStream(instance, `${started}/SendTaildropFiles`, encodeMessage([{ field: 1, value: encodeMessage([
      { field: 1, value: endpointTag },
      { field: 2, value: peerStableID },
      ...files.map((file) => ({ field: 3, value: encodeMessage([{ field: 1, value: file.name }, { field: 2, value: file.size }]) })),
    ]) }]), decodeTaildropSend, (value) => JSON.stringify(value), { duplex: true }),
    encodeTaildropChunk,
    encodeTaildropFileDone,
    usbipDevicesSocket: () => new GrpcWebStream(instance, `${started}/ProvideUSBDevices`, emptyRequest, (payload) => ({ type: 'message', fields: Array.from(decodeMessage(payload).entries()) }), (value) => JSON.stringify(value), { duplex: true }),
    connectionsSnapshot: async () => ({ connections: [...connectionActive.values()] }),
    selectProxy: (group: string, name: string) => unary(instance, `${started}/SelectOutbound`, encodeMessage([{ field: 1, value: group }, { field: 2, value: name }]), () => undefined, true),
    setGroupExpand: (group: string, expanded: boolean) => unary(instance, `${started}/SetGroupExpand`, encodeMessage([{ field: 1, value: group }, { field: 2, value: expanded ? 1 : 0 }]), () => undefined, true),
    deleteConnection: (id: string) => unary(instance, `${started}/CloseConnection`, encodeMessage([{ field: 1, value: id }]), () => undefined, true),
    deleteAllConnections: () => unary(instance, `${started}/CloseAllConnections`, emptyRequest, () => undefined, true),
    blockConnection: async () => undefined,
    proxyDelay: async (name: string, _url = '', timeout = 5000) => {
      const before = await first(instance, `${started}/SubscribeGroups`, emptyRequest, decodeGroups).catch(() => null)
      const previousHistory = before?.proxies[name]?.history
      const previous = previousHistory?.length ? previousHistory[previousHistory.length - 1] : undefined
      await unary(instance, `${started}/URLTest`, encodeMessage([{ field: 1, value: name }]), () => undefined, true)
      return { delay: await waitForProxyDelay(instance, name, timeout, previous) }
    },
    groupDelay: async () => ({}),
    providerDelay: async () => ({ delay: 0 }),
    providerHealthCheck: async (): Promise<Record<string, number>> => ({}),
    updateProxyProvider: async () => undefined,
    deleteFixedProxy: async () => undefined,
    toggleRuleDisabled: async () => undefined,
    toggleRuleDisabledRefind: async () => undefined,
    updateRuleProvider: async () => undefined,
    setConfig: (patch: Record<string, unknown>) => {
      const mode = typeof patch.mode === 'string' ? patch.mode : typeof patch['clash-mode'] === 'string' ? patch['clash-mode'] : typeof patch.clash_mode === 'string' ? patch.clash_mode : ''
      return mode ? unary(instance, `${started}/SetClashMode`, encodeMessage([{ field: 3, value: mode }]), () => undefined, true) : Promise.resolve(undefined)
    },
    flushFakeIP: async () => undefined,
    flushDNSCache: async () => undefined,
    queryDNS: async () => { throw new Error('DNS query is not exposed by the native sing-box API') },
    reloadConfigs: async () => undefined,
    updateConfigs: async () => undefined,
    updateGeoData: async () => undefined,
    upgradeCore: async () => undefined,
    restartCore: async () => undefined,
    upgradeUI: async () => undefined,
    getStorage: async () => ({}),
    setStorage: async () => undefined,
    deleteStorage: async () => undefined,
    smartWeights: async () => ({ message: '', weights: {} }),
    flushSmartGroupWeights: async () => undefined,
    honkStats: async () => ({ outbounds: [] }),
    rawRequest: async () => { throw new Error('Raw REST requests are unavailable on the native sing-box API') },
  }
}
