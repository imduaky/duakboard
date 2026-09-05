import { Check, ChevronDown, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { createPortal } from 'react-dom'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { CSSProperties, MouseEventHandler, ReactNode } from 'react'

export function Panel({ title, actions, children, className = '', style }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <section className={`panel ${className}`.trim()} style={style}>
      {(title || actions) && (
        <header className="panel__head">
          {title ? <h2>{title}</h2> : <span />}
          {actions}
        </header>
      )}
      <div className="panel__body">{children}</div>
    </section>
  )
}

export function Button({
  children,
  tone = 'neutral',
  icon,
  onClick,
  type = 'button',
  disabled,
}: {
  children: ReactNode
  tone?: 'neutral' | 'primary' | 'danger'
  icon?: ReactNode
  onClick?: MouseEventHandler<HTMLButtonElement>
  type?: 'button' | 'submit'
  disabled?: boolean
}) {
  return (
    <button className={`btn btn--${tone}`} type={type} onClick={onClick} disabled={disabled}>
      {icon}
      <span>{children}</span>
    </button>
  )
}

export function IconButton({
  label,
  icon,
  onClick,
  tone = 'neutral',
  disabled,
  active = false,
  className = '',
}: {
  label: string
  icon: ReactNode
  onClick?: MouseEventHandler<HTMLButtonElement>
  tone?: 'neutral' | 'primary' | 'danger'
  disabled?: boolean
  active?: boolean
  className?: string
}) {
  return (
    <button className={`icon-btn icon-btn--${tone} ${active ? 'is-active' : ''} ${className}`.trim()} title={label} aria-label={label} onClick={onClick} disabled={disabled} aria-pressed={active || undefined}>
      {icon}
    </button>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'info' }) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

export function Input({
  label,
  ariaLabel,
  value,
  onChange,
  placeholder,
  type = 'text',
  list,
}: {
  label?: string
  ariaLabel?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  type?: string
  list?: string
}) {
  return (
    <label className="field">
      {label ? <span className="field__label">{label}</span> : null}
      <input className={`field__control ${type === 'search' ? 'field__control--search' : ''}`} aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type={type} list={list} />
    </label>
  )
}

export function Select({
  label,
  ariaLabel,
  value,
  onChange,
  options,
}: {
  label?: string
  ariaLabel?: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <label className="field">
      {label ? <span className="field__label">{label}</span> : null}
      <div className="select-wrap">
        <select className="field__control" aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </div>
    </label>
  )
}

export function Toggle({
  ariaLabel,
  checked,
  onChange,
  icon,
}: {
  ariaLabel: string
  checked: boolean
  onChange: (checked: boolean) => void
  icon?: ReactNode
}) {
  return (
    <label className="toggle" title={ariaLabel}>
      {icon}
      <input aria-label={ariaLabel} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="toggle__track" aria-hidden="true" />
    </label>
  )
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  )
}

type ToolbarContextValue = {
  order: string[]
  register: (id: string) => void
  reorder: (source: string, target: string) => void
  setDragging: (id: string | null) => void
  dragging: string | null
}

const ToolbarContext = createContext<ToolbarContextValue | null>(null)

export function TopbarPortal({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const [order, setOrder] = useState<string[]>([])
  const [dragging, setDragging] = useState<string | null>(null)
  const storageKey = typeof window === 'undefined' ? 'duakboard.topbarOrder' : `duakboard.topbarOrder:${window.location.pathname}`

  useEffect(() => {
    setTarget(document.getElementById('topbar-slot'))
    try {
      const stored = JSON.parse(window.localStorage.getItem(storageKey) || 'null')
      if (Array.isArray(stored)) setOrder(stored.filter((item): item is string => typeof item === 'string'))
    } catch {
      setOrder([])
    }
  }, [storageKey])

  useEffect(() => {
    window.localStorage.setItem(storageKey, JSON.stringify(order))
  }, [order, storageKey])

  const register = useCallback((id: string) => {
    setOrder((current) => current.includes(id) ? current : [...current, id])
  }, [])

  const reorder = useCallback((source: string, targetId: string) => {
    if (source === targetId) return
    setOrder((current) => {
      const next = current.length ? [...current] : [source, targetId]
      const sourceIndex = next.indexOf(source)
      const targetIndex = next.indexOf(targetId)
      if (sourceIndex < 0 || targetIndex < 0) return current
      next.splice(sourceIndex, 1)
      next.splice(next.indexOf(targetId), 0, source)
      return next
    })
  }, [])

  const value = useMemo(() => ({ order, register, reorder, setDragging, dragging }), [dragging, order, register, reorder])

  return target ? createPortal(
    <ToolbarContext.Provider value={value}>
      <div className="topbar-tool-shell">{children}</div>
    </ToolbarContext.Provider>,
    target,
  ) : null
}

export function ToolbarItem({ id, children, grow = false }: { id: string; children: ReactNode; grow?: boolean }) {
  const context = useContext(ToolbarContext)
  const order = context?.order.indexOf(id) ?? -1
  const [dragOver, setDragOver] = useState(false)

  useEffect(() => {
    context?.register(id)
  }, [context, id])

  if (!context) return <>{children}</>

  return (
    <div
      className={`toolbar-item ${grow ? 'toolbar-item--grow' : ''} ${context.dragging === id ? 'is-dragging' : ''} ${dragOver ? 'is-drop-target' : ''}`}
      draggable
      style={{ order: order < 0 ? 999 : order }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', id)
        context.setDragging(id)
      }}
      onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        context.reorder(event.dataTransfer.getData('text/plain') || context.dragging || '', id)
        context.setDragging(null)
        setDragOver(false)
      }}
      onDragEnd={() => { context.setDragging(null); setDragOver(false) }}
    >
      {children}
    </div>
  )
}

export { Plus, RefreshCw, Trash2, Check }
