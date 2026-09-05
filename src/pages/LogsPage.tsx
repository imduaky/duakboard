import { Check, Copy, FileText, ListChecks, Minus, Pause, Play, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { Badge, EmptyState, IconButton, Input, Panel, Select, Toggle, ToolbarItem, TopbarPortal } from '../components/Ui'
import { useRuntime } from '../state/runtime'
import { useInstances } from '../state/instances'
import type { LogRecord } from '../types'
import { useTranslation } from '../i18n'
import { useSessionState } from '../utils/sessionState'
import { isSingBoxBackend } from '../utils/proxy'

function logText(log: LogRecord) {
  return `[${new Date(log.time).toISOString()}] [${log.type}] ${log.payload}`
}

const logLevelRank: Record<string, number> = { panic: 0, fatal: 1, error: 2, warning: 3, warn: 3, info: 4, debug: 5, trace: 6 }

type SelectionAction = 'add' | 'remove'
type SelectionSession = { action: SelectionAction } | null

export function LogsPage() {
  const { t, locale } = useTranslation()
  const runtime = useRuntime()
  const { activeInstance } = useInstances()
  const singBoxBackend = isSingBoxBackend(activeInstance?.kind, runtime.version, activeInstance?.api)
  const instanceId = activeInstance?.id ?? runtime.client?.instance.id ?? 'default'
  const [query, setQuery] = useSessionState(`logs:${instanceId}:query`, '')
  const [level, setLevel] = useSessionState(`logs:${instanceId}:level`, 'info')
  const [autoRefresh, setAutoRefresh] = useSessionState(`logs:${instanceId}:autoRefresh`, true)
  const [displayLogs, setDisplayLogs] = useSessionState<LogRecord[]>(`logs:${instanceId}:display`, runtime.logs)
  const [selectedSeqs, setSelectedSeqs] = useState<Set<number>>(() => new Set())
  const selectionSession = useRef<SelectionSession>(null)
  const [selecting, setSelecting] = useState(false)
  const levels = [
    { value: 'trace', label: t('Trace') },
    { value: 'debug', label: t('Debug') },
    { value: 'info', label: t('Info') },
    { value: 'warning', label: t('Warning') },
    { value: 'error', label: t('Error') },
    { value: 'fatal', label: t('Fatal') },
    { value: 'panic', label: t('Panic') },
  ]

  useEffect(() => {
    if (autoRefresh) setDisplayLogs(runtime.logs)
  }, [autoRefresh, runtime.logs])

  const logs = useMemo(() => {
    const text = query.trim().toLowerCase()
    return displayLogs.filter((log) => {
      // Log level controls are thresholds, matching both Clash REST and the
      // native sing-box stream. Info therefore includes warnings and errors.
      const levelMatch = (logLevelRank[log.type.toLowerCase()] ?? 4) <= (logLevelRank[level] ?? 4)
      const textMatch = !text || `${log.type} ${log.payload}`.toLowerCase().includes(text)
      return levelMatch && textMatch
    })
  }, [displayLogs, level, query])

  const selectedLogs = useMemo(() => logs.filter((log) => selectedSeqs.has(log.seq)), [logs, selectedSeqs])
  const allSelected = logs.length > 0 && selectedLogs.length === logs.length
  const partiallySelected = selectedLogs.length > 0 && !allSelected

  const relatedSeqs = (seq: number) => {
    const selectedLog = logs.find((log) => log.seq === seq)
    if (!singBoxBackend || !selectedLog?.connectionId) return [seq]
    return logs.filter((log) => log.connectionId === selectedLog.connectionId).map((log) => log.seq)
  }

  const applySelection = (seq: number, action: 'add' | 'remove') => {
    const seqs = relatedSeqs(seq)
    setSelectedSeqs((current) => {
      const next = new Set(current)
      seqs.forEach((item) => action === 'add' ? next.add(item) : next.delete(item))
      return next
    })
  }

  const startSelection = (log: LogRecord, event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const additive = event.metaKey || event.ctrlKey
    const action: SelectionAction = additive && selectedSeqs.has(log.seq) ? 'remove' : 'add'
    selectionSession.current = { action }
    setSelecting(true)
    if (additive) applySelection(log.seq, action)
    else setSelectedSeqs(new Set([log.seq]))
  }

  const extendSelection = (log: LogRecord) => {
    const session = selectionSession.current
    if (session) applySelection(log.seq, session.action)
  }

  useEffect(() => {
    const stopSelection = () => {
      selectionSession.current = null
      setSelecting(false)
    }
    window.addEventListener('pointerup', stopSelection)
    window.addEventListener('pointercancel', stopSelection)
    return () => {
      window.removeEventListener('pointerup', stopSelection)
      window.removeEventListener('pointercancel', stopSelection)
    }
  }, [])

  useEffect(() => {
    selectionSession.current = null
    setSelectedSeqs(new Set())
  }, [activeInstance?.id])

  useEffect(() => {
    const visible = new Set(logs.map((log) => log.seq))
    setSelectedSeqs((current) => {
      const next = new Set([...current].filter((seq) => visible.has(seq)))
      return next.size === current.size ? current : next
    })
  }, [logs])

  const copySelected = useCallback(async () => {
    if (!selectedLogs.length) return
    const value = selectedLogs.map(logText).join('\n')
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
        return
      }
      throw new Error('Clipboard API unavailable')
    } catch {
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
  }, [selectedLogs])

  useEffect(() => {
    const handleCopy = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'c' || !selectedLogs.length) return
      event.preventDefault()
      void copySelected()
    }
    window.addEventListener('keydown', handleCopy)
    return () => window.removeEventListener('keydown', handleCopy)
  }, [copySelected, selectedLogs.length])

  const toggleAll = () => {
    if (allSelected) {
      setSelectedSeqs((current) => {
        const next = new Set(current)
        logs.forEach((log) => next.delete(log.seq))
        return next
      })
      return
    }
    setSelectedSeqs((current) => new Set([...current, ...logs.map((log) => log.seq)]))
  }

  const clearLogs = () => {
    runtime.clearLogs()
    setDisplayLogs([])
    setSelectedSeqs(new Set())
    if (singBoxBackend) void runtime.client?.clearLogs().catch(() => {})
  }

  const refreshView = () => setDisplayLogs(runtime.logs)
  const selectionIcon = allSelected ? <Check size={15} /> : partiallySelected ? <Minus size={15} /> : <ListChecks size={15} />
  const selectionLabel = allSelected ? t('Clear visible log selection') : t('Select all visible logs')

  return (
    <>
      <TopbarPortal>
        <div className="topbar-tool topbar-tool--logs">
          <ToolbarItem id="log-level"><Select ariaLabel={t('Log level')} value={level} onChange={setLevel} options={levels} /></ToolbarItem>
          <ToolbarItem id="log-search" grow><Input type="search" ariaLabel={t('Search logs')} value={query} onChange={setQuery} placeholder={t('Search log messages')} /></ToolbarItem>
          <ToolbarItem id="log-count"><span className="topbar-tool__count">{logs.length}/{runtime.logs.length}</span></ToolbarItem>
          <ToolbarItem id="log-auto-refresh"><Toggle ariaLabel={t(autoRefresh ? 'Pause automatic log refresh' : 'Enable automatic log refresh')} checked={autoRefresh} onChange={setAutoRefresh} icon={autoRefresh ? <Play size={14} /> : <Pause size={14} />} /></ToolbarItem>
          <ToolbarItem id="log-refresh"><IconButton label={t('Refresh visible logs')} icon={<RefreshCw size={15} />} disabled={autoRefresh} onClick={refreshView} /></ToolbarItem>
          <ToolbarItem id="log-select-all"><IconButton label={selectionLabel} icon={selectionIcon} disabled={!logs.length} onClick={toggleAll} /></ToolbarItem>
          <ToolbarItem id="log-copy"><IconButton label={t('Copy selected logs')} icon={<Copy size={15} />} disabled={!selectedLogs.length} onClick={() => { void copySelected() }} /></ToolbarItem>
          <ToolbarItem id="log-clear"><IconButton label={t('Clear logs')} icon={<Trash2 size={16} />} onClick={clearLogs} /></ToolbarItem>
        </div>
      </TopbarPortal>

      <div className="stack">
        {logs.length ? (
          <Panel>
            <div className={`log-list ${selecting ? 'is-selecting' : ''}`}>
              {logs.map((log) => {
                const selected = selectedSeqs.has(log.seq)
                const tone = log.type.toLowerCase() === 'error' || log.type.toLowerCase() === 'fatal' ? 'bad' : log.type.toLowerCase() === 'warning' ? 'warn' : 'info'
                return (
                  <div
                    className={`log-row ${selected ? 'is-selected' : ''}`}
                    data-log-seq={log.seq}
                    key={log.seq}
                    onPointerDown={(event) => startSelection(log, event)}
                    onPointerEnter={() => extendSelection(log)}
                    aria-selected={selected}
                  >
                    <span className="log-row__seq">#{log.seq}</span>
                    <span className="log-row__time">{new Date(log.time).toLocaleTimeString(locale)}</span>
                    <Badge tone={tone}>{t(log.type.charAt(0).toUpperCase() + log.type.slice(1))}</Badge>
                    <code>{log.payload}</code>
                  </div>
                )
              })}
            </div>
          </Panel>
        ) : (
          <EmptyState title={t('No logs')} description={query || level !== 'info' ? t('No log message matches the current filters.') : t('Runtime logs will appear after the active backend is connected.')} action={<FileText size={20} />} />
        )}
      </div>
    </>
  )
}
