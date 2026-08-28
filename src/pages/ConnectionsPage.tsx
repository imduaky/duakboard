import { ArrowDown, ArrowUp, Copy, Network, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useMemo, useRef, useState } from 'react'
import { useEffect } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { EmptyState, IconButton, Input, Panel, ToolbarItem, TopbarPortal } from '../components/Ui'
import { useRuntime } from '../state/runtime'
import type { ConnectionRecord } from '../types'
import { formatRelativeTime, formatSpeed } from '../utils/format'

type ConnectionTab = 'active' | 'closed' | 'all'
type SortKey = 'host' | 'type' | 'rule' | 'chains' | 'download' | 'start'
type SortDirection = 'asc' | 'desc'

const jsonTokenPattern = /("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(\btrue\b|\bfalse\b)|(\bnull\b)/g

function highlightJson(value: unknown) {
  const source = JSON.stringify(value, null, 2) ?? 'null'
  const parts: ReactNode[] = []
  let cursor = 0
  let match: RegExpExecArray | null
  let index = 0
  jsonTokenPattern.lastIndex = 0

  while ((match = jsonTokenPattern.exec(source))) {
    if (match.index > cursor) parts.push(source.slice(cursor, match.index))
    const className = match[1] ? 'json-key' : match[2] ? 'json-string' : match[3] ? 'json-number' : match[4] ? 'json-boolean' : 'json-null'
    parts.push(<span className={className} key={`${match.index}-${index}`}>{match[0]}</span>)
    cursor = match.index + match[0].length
    index += 1
  }
  if (cursor < source.length) parts.push(source.slice(cursor))
  return parts
}

function getHost(connection: ConnectionRecord) {
  return connection.metadata.host || connection.metadata.sniffHost || connection.metadata.remoteDestination || connection.metadata.destinationIP || connection.id
}

function getProcess(connection: ConnectionRecord) {
  return connection.metadata.process || connection.metadata.processPath?.split(/[\\/]/).pop() || '-'
}

function getChains(connection: ConnectionRecord) {
  return connection.chains.join('  >  ') || 'Direct'
}

function getInbound(connection: ConnectionRecord) {
  const metadata = connection.metadata as Record<string, unknown>
  const values = [
    metadata.inboundName,
    metadata.inbound_name,
    metadata.inbound,
    metadata.inboundPort,
    metadata.inbound_port,
    metadata.inboundUser,
    metadata.inbound_user,
  ].filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
  return values.length ? values.map(String).join(' · ') : '-'
}

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  textarea.remove()
}

function ConnectionDetails({ connection, onClose, onCloseConnection }: { connection: ConnectionRecord; onClose: () => void; onCloseConnection?: () => Promise<void> }) {
  const [tab, setTab] = useState<'overview' | 'raw'>('overview')
  const [copied, setCopied] = useState(false)
  const [closing, setClosing] = useState(false)
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const values = [
    ['Host', getHost(connection)],
    ['Destination', connection.metadata.remoteDestination || connection.metadata.destinationIP || '-'],
    ['Source', connection.metadata.sourceIP ? `${connection.metadata.sourceIP}:${connection.metadata.sourcePort || ''}` : '-'],
    ['Inbound', getInbound(connection)],
    ['Process', getProcess(connection)],
    ['Network', `${connection.metadata.network || '-'}${connection.metadata.type ? ` · ${connection.metadata.type}` : ''}`],
    ['Rule', `${connection.rule || '-'}${connection.rulePayload ? `: ${connection.rulePayload}` : ''}`],
    ['Started', new Date(connection.start).toLocaleString()],
  ]

  const switchWithSwipe = (deltaX: number, deltaY: number) => {
    if (Math.abs(deltaX) < 36 || Math.abs(deltaX) <= Math.abs(deltaY)) return
    setTab((current) => deltaX < 0 ? 'raw' : 'overview')
  }

  const handleWheel = (event: React.WheelEvent<HTMLElement>) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || Math.abs(event.deltaX) < 36) return
    event.preventDefault()
    switchWithSwipe(event.deltaX, event.deltaY)
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!event.isPrimary) return
    swipeStart.current = { x: event.clientX, y: event.clientY }
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const start = swipeStart.current
    swipeStart.current = null
    if (!start || !event.isPrimary) return
    switchWithSwipe(event.clientX - start.x, event.clientY - start.y)
  }

  const copyRaw = async () => {
    try {
      await copyText(JSON.stringify(connection, null, 2))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopied(false)
    }
  }

  const closeConnection = async () => {
    if (!onCloseConnection || closing) return
    setClosing(true)
    await onCloseConnection()
    onClose()
  }

  return createPortal((
    <div className="detail-backdrop" role="presentation" onClick={onClose}>
      <section className="detail-modal" role="dialog" aria-modal="true" aria-label="Connection details" onClick={(event) => event.stopPropagation()} onWheel={handleWheel} onPointerDown={handlePointerDown} onPointerUp={handlePointerUp} onPointerCancel={() => { swipeStart.current = null }}>
        <header className="detail-modal__head">
          <div>
            <p className="eyebrow">Connection details</p>
            <h2>{getHost(connection)}</h2>
          </div>
          <IconButton label="Close details" icon={<X size={17} />} onClick={onClose} />
        </header>
        <div className="detail-modal__tabs" role="tablist" aria-label="Connection detail view">
          <button className={tab === 'overview' ? 'is-active' : ''} onClick={() => setTab('overview')} role="tab" aria-selected={tab === 'overview'}>Overview</button>
          <button className={tab === 'raw' ? 'is-active' : ''} onClick={() => setTab('raw')} role="tab" aria-selected={tab === 'raw'}>Raw</button>
          <div className="detail-modal__tab-actions">
            <IconButton label={copied ? 'Copied raw JSON' : 'Copy raw JSON'} icon={<Copy size={15} />} onClick={copyRaw} />
            {onCloseConnection ? <IconButton label="Close connection" icon={<X size={15} />} tone="danger" disabled={closing} onClick={() => { void closeConnection() }} /> : null}
          </div>
        </div>
        <div className="detail-modal__body">
          {tab === 'overview' ? <>
            <div className="detail-chain">
              <span>Proxy chain</span>
              <strong>{connection.chains.length ? connection.chains.join('  ›  ') : '-'}</strong>
            </div>
            <div className="detail-grid">
              {values.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
            </div>
          </> : <pre className="detail-raw">{highlightJson(connection)}</pre>}
        </div>
      </section>
    </div>
  ), document.body)
}

export function ConnectionsPage() {
  const runtime = useRuntime()
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<ConnectionTab>('active')
  const [sort, setSort] = useState<SortKey>('download')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [selected, setSelected] = useState<{ connection: ConnectionRecord; closed: boolean } | null>(null)
  const [columnWidths, setColumnWidths] = useState({ close: 38, host: 240, type: 120, rule: 230, chains: 250, download: 150 })

  const columnTemplate = `${columnWidths.close}px ${columnWidths.host}px ${columnWidths.type}px ${columnWidths.rule}px ${columnWidths.chains}px ${columnWidths.download}px`

  const changeSort = (next: SortKey) => {
    if (sort === next) {
      setSortDirection((current) => current === 'asc' ? 'desc' : 'asc')
      return
    }
    setSort(next)
    setSortDirection(next === 'download' || next === 'start' ? 'desc' : 'asc')
  }

  const startResize = (key: keyof typeof columnWidths, event: ReactPointerEvent<HTMLSpanElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const startWidth = columnWidths[key]
    const handleMove = (moveEvent: PointerEvent) => {
      const nextWidth = Math.max(72, startWidth + moveEvent.clientX - startX)
      setColumnWidths((current) => ({ ...current, [key]: nextWidth }))
    }
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleUp)
    }
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleUp, { once: true })
  }

  const rows = useMemo(() => {
    const text = query.trim().toLowerCase()
    const source = tab === 'active'
      ? runtime.activeConnections.map((connection) => ({ connection, closed: false }))
      : tab === 'closed'
        ? runtime.closedConnections.map((connection) => ({ connection, closed: true }))
        : [
            ...runtime.activeConnections.map((connection) => ({ connection, closed: false })),
            ...runtime.closedConnections.map((connection) => ({ connection, closed: true })),
          ]

    return source
      .filter(({ connection }) => {
        if (!text) return true
        const values = [
          connection.id,
          connection.rule,
          connection.rulePayload,
          connection.metadata.host,
          connection.metadata.sniffHost,
          connection.metadata.process,
          connection.metadata.processPath,
          connection.metadata.remoteDestination,
          connection.metadata.destinationIP,
          connection.chains.join(' '),
        ]
        return values.some((value) => String(value ?? '').toLowerCase().includes(text))
      })
      .sort((a, b) => {
        let result = 0
        if (sort === 'host') result = getHost(a.connection).localeCompare(getHost(b.connection))
        if (sort === 'type') result = `${a.connection.metadata.network || ''} ${a.connection.metadata.type || ''}`.localeCompare(`${b.connection.metadata.network || ''} ${b.connection.metadata.type || ''}`)
        if (sort === 'rule') result = `${a.connection.rule || ''} ${a.connection.rulePayload || ''}`.localeCompare(`${b.connection.rule || ''} ${b.connection.rulePayload || ''}`)
        if (sort === 'chains') result = getChains(a.connection).localeCompare(getChains(b.connection))
        if (sort === 'download') result = a.connection.download - b.connection.download
        if (sort === 'start') result = new Date(a.connection.start).getTime() - new Date(b.connection.start).getTime()
        if (sortDirection === 'desc') result *= -1
        if (result !== 0) return result
        return getChains(a.connection).localeCompare(getChains(b.connection)) || getHost(a.connection).localeCompare(getHost(b.connection))
      })
  }, [query, runtime.activeConnections, runtime.closedConnections, sort, sortDirection, tab])

  const closeAll = async () => {
    if (!runtime.client) return
    await runtime.client.deleteAllConnections().catch(() => {})
    runtime.refresh()
  }

  const openDetails = (connection: ConnectionRecord, closed = false) => {
    setSelected({ connection, closed })
  }

  const handleRowKeyDown = (connection: ConnectionRecord, event: ReactKeyboardEvent<HTMLDivElement>, closed = false) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openDetails(connection, closed)
    }
  }

  const tableStyle = { '--connection-columns': columnTemplate } as CSSProperties
  const header = (key: SortKey, label: string, resizeKey: keyof typeof columnWidths) => {
    const active = sort === key
    return <div className="connection-table-head__cell">
      <button className={active ? 'is-active' : ''} onClick={() => changeSort(key)} aria-sort={active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}>{label}{active ? (sortDirection === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />) : null}</button>
      <span className="connection-table-head__resizer" onPointerDown={(event) => startResize(resizeKey, event)} aria-hidden="true" />
    </div>
  }

  return (
    <>
      <TopbarPortal>
        <div className="topbar-tool topbar-tool--connections">
          <ToolbarItem id="connection-status">
            <div className="segmented-tabs" role="tablist" aria-label="Connection status">
              {([
                ['active', 'Active', runtime.activeConnections.length],
                ['closed', 'Closed', runtime.closedConnections.length],
                ['all', 'All', runtime.activeConnections.length + runtime.closedConnections.length],
              ] as const).map(([value, label, count]) => (
                <button key={value} className={tab === value ? 'is-active' : ''} onClick={() => setTab(value)} role="tab" aria-selected={tab === value}>
                  {label}<span>{count}</span>
                </button>
              ))}
            </div>
          </ToolbarItem>
          <ToolbarItem id="connection-search" grow><Input type="search" value={query} onChange={setQuery} placeholder="Search host, process, rule" /></ToolbarItem>
          <ToolbarItem id="connection-close-all"><IconButton label="Close all connections" icon={<X size={16} />} onClick={closeAll} /></ToolbarItem>
        </div>
      </TopbarPortal>

      <div className="stack">
        <Panel>
        {rows.length ? (
          <div className="connection-list">
            <div className="connection-table-head" style={tableStyle}>
              <span>Close</span>
              {header('host', 'Host', 'host')}
              {header('type', 'Type', 'type')}
              {header('rule', 'Rule', 'rule')}
              {header('chains', 'Chains', 'chains')}
              {header('download', 'Download', 'download')}
            </div>
            {rows.map(({ connection, closed }) => (
              <div
                className={`connection-row ${closed ? 'is-closed' : ''}`}
                style={tableStyle}
                key={`${closed ? 'closed' : 'active'}-${connection.id}`}
                role="button"
                tabIndex={0}
                onClick={() => openDetails(connection, closed)}
                onKeyDown={(event) => handleRowKeyDown(connection, event, closed)}
              >
                {!closed && runtime.client ? (
                  <button className="connection-close" title="Close connection" aria-label="Close connection" onClick={async (event) => {
                    event.stopPropagation()
                    await runtime.client?.deleteConnection(connection.id).catch(() => {})
                    runtime.refresh()
                  }}><X size={15} /></button>
                ) : <Network size={15} className="connection-row__closed-icon" />}
                <div className="connection-row__endpoint">
                  <span className={`connection-row__dot ${closed ? 'is-closed' : ''}`} />
                  <strong>{getHost(connection)}</strong>
                </div>
                <div className="connection-row__type" title={connection.metadata.sourceIP || undefined}>{connection.metadata.network || '-'}{connection.metadata.type ? ` / ${connection.metadata.type}` : ''}</div>
                <div className="connection-row__rule">
                  <strong>{connection.rule || '-'}</strong>
                  <span>{connection.rulePayload || 'matched'}</span>
                </div>
                <div className="connection-row__chains" title={getChains(connection)}>{getChains(connection)}</div>
                <div className="connection-row__traffic" title={formatRelativeTime(connection.start)}>
                  <span className="traffic-down"><ArrowDown size={13} />{formatSpeed(connection.downloadSpeed ?? 0)}</span>
                  <span className="traffic-up"><ArrowUp size={13} />{formatSpeed(connection.uploadSpeed ?? 0)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No connections" description={query ? 'No connection matches the current search.' : 'Active and recently closed connections will appear here.'} />
        )}
        </Panel>
      </div>

      {selected ? (
        <ConnectionDetails
          connection={selected.connection}
          onClose={() => setSelected(null)}
          onCloseConnection={!selected.closed && runtime.client ? async () => {
            await runtime.client?.deleteConnection(selected.connection.id).catch(() => {})
            runtime.refresh()
          } : undefined}
        />
      ) : null}
    </>
  )
}
