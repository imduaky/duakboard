import {
  Activity,
  ArrowDown,
  ArrowUp,
  Cable,
  ChevronDown,
  Cpu,
  Gauge,
  FileText,
  Moon,
  Plus,
  Settings,
  Sun,
  Wrench,
} from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPanelClient } from '../api/client'
import { useInstances } from '../state/instances'
import { useRuntime } from '../state/runtime'
import { formatApiSurface, formatBackendKind, formatBytes, formatSpeed } from '../utils/format'
import type { BackendInstance } from '../types'
import { IconButton, Select } from './Ui'
import { InstanceModal } from './InstanceModal'
import { getCurrentMode, getModeField, getModeOptions } from '../utils/proxy'
import { instanceBaseUrl } from '../utils/url'
import { hasPanelCapability, resolveBackendProfile } from '../utils/capabilities'
import { localeOptions, useTranslation } from '../i18n'

const links = [
  { id: 'overview', to: '/', label: 'Overview', icon: Activity },
  { id: 'proxies', to: '/proxies', label: 'Proxies', icon: Gauge },
  { id: 'connections', to: '/connections', label: 'Connections', icon: Cable },
  { id: 'logs', to: '/logs', label: 'Logs', icon: FileText },
  { id: 'services', to: '/services', label: 'Services', icon: Wrench },
  { id: 'settings', to: '/settings', label: 'Settings', icon: Settings },
]

const navStorageKey = 'duakboard.navOrder.v2'
const defaultNavOrder = links.map((item) => item.id)
const routeScrollPositions = new Map<string, number>()

function readNavOrder() {
  if (typeof window === 'undefined') return defaultNavOrder
  try {
    const stored = JSON.parse(window.localStorage.getItem(navStorageKey) || 'null')
    if (!Array.isArray(stored)) return defaultNavOrder
    const valid = stored.filter((id): id is string => typeof id === 'string' && defaultNavOrder.includes(id))
    return [...valid, ...defaultNavOrder.filter((id) => !valid.includes(id))]
  } catch {
    return defaultNavOrder
  }
}

type InstanceHealth = {
  tone: 'good' | 'bad' | 'info'
  version?: string
  error?: string
}

function instanceEndpoint(instance: BackendInstance) {
  return instanceBaseUrl(instance)
}

function InstanceList({
  instances,
  activeId,
  activeStatus,
  activeVersion,
  health,
  onSelect,
  onEdit,
}: {
  instances: BackendInstance[]
  activeId: string
  activeStatus: 'good' | 'bad' | 'info'
  activeVersion: string
  health: Record<string, InstanceHealth>
  onSelect: (id: string) => void
  onEdit: (instance: BackendInstance) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="instance-list" aria-label={t('Instances')}>
      {instances.length ? instances.map((instance) => {
        const isActive = instance.id === activeId
        const instanceHealth = health[instance.id]
        const tone = isActive ? activeStatus : instanceHealth?.tone ?? 'info'
        const version = isActive ? activeVersion || instanceHealth?.version : instanceHealth?.version
        const detectedProfile = resolveBackendProfile(instance, version ?? '')
        const details = [
          t(formatBackendKind(detectedProfile.family)),
          t(formatApiSurface(detectedProfile.api)),
          instanceEndpoint(instance),
          version ? t('Version {version}', { version }) : undefined,
          instance.description,
        ].filter(Boolean).join('\n')

        return (
          <button
            key={instance.id}
            className={`instance-list__item ${isActive ? 'is-active' : ''}`}
            title={details}
            onClick={() => isActive ? onEdit(instance) : onSelect(instance.id)}
          >
            <span className={`status-dot status-dot--${tone}`} aria-label={t(tone === 'good' ? 'Available' : tone === 'bad' ? 'Unavailable' : 'Checking')} />
            <span className="instance-list__copy">
              <strong>{instance.label || instance.host || t('Unnamed instance')}</strong>
              <small>{t(formatBackendKind(detectedProfile.family))}</small>
            </span>
          </button>
        )
      }) : <span className="instance-list__empty">{t('No instances configured')}</span>}
    </div>
  )
}

function InstancePicker({
  instances,
  activeId,
  activeInstance,
  activeVersion,
  statusTone,
  compact = false,
  mobileOnly = false,
  onSelect,
  onAdd,
  onEdit,
}: {
  instances: ReturnType<typeof useInstances>['instances']
  activeId: string
  activeInstance: ReturnType<typeof useInstances>['activeInstance']
  activeVersion: string
  statusTone: 'good' | 'bad' | 'info'
  compact?: boolean
  mobileOnly?: boolean
  onSelect: (id: string) => void
  onAdd: () => void
  onEdit: (instance: ReturnType<typeof useInstances>['instances'][number]) => void
}) {
  const { t } = useTranslation()
  const menuRef = useRef<HTMLDetailsElement>(null)
  const activeInitial = activeInstance?.label?.slice(0, 1).toUpperCase() ?? 'D'
  const activeProfile = resolveBackendProfile(activeInstance ?? undefined, activeVersion)

  useEffect(() => {
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (menuRef.current?.open && !menuRef.current.contains(event.target as Node)) {
        menuRef.current.open = false
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [])

  const closeMenu = () => {
    if (menuRef.current) menuRef.current.open = false
  }

  return (
    <details ref={menuRef} className={`instance-menu ${compact ? 'instance-menu--compact' : ''} ${mobileOnly ? 'instance-menu--mobile' : ''}`}>
      <summary className="active-instance">
        <div className="active-instance__avatar">{activeInitial}</div>
        <div className="active-instance__copy">
          <strong>{activeInstance?.label || t('No instance selected')}</strong>
          <span>{activeInstance ? t(formatBackendKind(activeProfile.family)) : t('Add a backend to begin')}</span>
        </div>
        <ChevronDown size={15} className="active-instance__chevron" />
      </summary>
      <div className="instance-switcher">
        {instances.map((instance) => (
          <button
            key={instance.id}
            className={`instance-switcher__item ${instance.id === activeId ? 'is-active' : ''}`}
            onClick={() => {
              closeMenu()
              if (instance.id === activeId) onEdit(instance)
              else onSelect(instance.id)
            }}
          >
            <span className={`instance-switcher__dot ${instance.id === activeId ? `instance-switcher__dot--${statusTone}` : ''}`} />
            <span>{instance.label || instance.host}</span>
            <small>{t(formatApiSurface(instance.api))}</small>
          </button>
        ))}
        <button className="instance-switcher__add" onClick={() => { closeMenu(); onAdd() }}>
          <Plus size={15} />
          <span>{t('Add instance')}</span>
        </button>
      </div>
    </details>
  )
}

export function Layout() {
  const { t, locale, setLocale } = useTranslation()
  const { instances, activeId, setActiveId, activeInstance, upsertInstance } = useInstances()
  const runtime = useRuntime()
  const location = useLocation()
  const contentScrollRef = useRef<HTMLDivElement>(null)
  const scrollKey = `${activeId}:${location.pathname}${location.search}`

  useLayoutEffect(() => {
    const element = contentScrollRef.current
    if (!element) return
    element.scrollTop = routeScrollPositions.get(scrollKey) ?? 0
    const save = () => routeScrollPositions.set(scrollKey, element.scrollTop)
    element.addEventListener('scroll', save, { passive: true })
    return () => {
      save()
      element.removeEventListener('scroll', save)
    }
  }, [scrollKey])
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light'
    return window.localStorage.getItem('duakboard.theme') === 'dark' ? 'dark' : 'light'
  })
  const [navOrder, setNavOrder] = useState(readNavOrder)
  const [draggingNav, setDraggingNav] = useState<string | null>(null)
  const [dropTargetNav, setDropTargetNav] = useState<string | null>(null)
  const [editingInstance, setEditingInstance] = useState<ReturnType<typeof useInstances>['instances'][number] | null>(null)
  const [creatingInstance, setCreatingInstance] = useState(false)
  const [instanceHealth, setInstanceHealth] = useState<Record<string, InstanceHealth>>({})

  const navItems = useMemo(() => navOrder
    .map((id) => links.find((item) => item.id === id))
    .filter((item): item is (typeof links)[number] => Boolean(item))
    .filter((item) => {
      if (item.id === 'services') return Boolean(activeInstance) && hasPanelCapability(runtime.backendProfile, 'native-services', runtime.version)
      if (!activeInstance || item.id === 'settings') return true
      // Keep navigation available while a REST backend is still being
      // probed. Once its version is known, capability gates remove routes
      // that the backend cannot support.
      if (!runtime.version && runtime.backendProfile.api !== 'singbox') return true
      return hasPanelCapability(runtime.backendProfile, item.id === 'overview' ? 'runtime-status' : `${item.id}`, runtime.version)
    }), [activeInstance, navOrder, runtime.backendProfile, runtime.version])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('duakboard.theme', theme)
  }, [theme])

  useEffect(() => {
    window.localStorage.setItem(navStorageKey, JSON.stringify(navOrder))
  }, [navOrder])

  useEffect(() => {
    let cancelled = false
    if (!instances.length) {
      setInstanceHealth({})
      return () => { cancelled = true }
    }

    const checkInstances = async () => {
      const results = await Promise.all(instances.map(async (instance) => {
        try {
          const versionInfo = await createPanelClient(instance).probe()
          return [instance.id, { tone: 'good', version: versionInfo.version } satisfies InstanceHealth] as const
        } catch (error) {
          return [instance.id, { tone: 'bad', error: error instanceof Error ? error.message : String(error) } satisfies InstanceHealth] as const
        }
      }))
      if (!cancelled) setInstanceHealth(Object.fromEntries(results))
    }

    void checkInstances()
    return () => { cancelled = true }
  }, [instances])

  const handleNavDrop = (targetId: string) => {
    if (!draggingNav || draggingNav === targetId) return
    setNavOrder((current) => {
      const next = current.filter((id) => id !== draggingNav)
      const targetIndex = next.indexOf(targetId)
      next.splice(targetIndex < 0 ? next.length : targetIndex, 0, draggingNav)
      return next
    })
  }

  const statusTone = runtime.status === 'ready' ? 'good' : runtime.status === 'error' ? 'bad' : 'info'
  const modeOptions = getModeOptions(runtime.config)
  const openCreateInstance = () => {
    setEditingInstance(null)
    setCreatingInstance(true)
  }
  const openEditInstance = (instance: ReturnType<typeof useInstances>['instances'][number]) => {
    setCreatingInstance(false)
    setEditingInstance(instance)
  }
  const closeInstanceModal = () => {
    setCreatingInstance(false)
    setEditingInstance(null)
  }

  const changeMode = (mode: string) => {
    runtime.client?.setConfig({ [getModeField(runtime.config)]: mode }).then(runtime.refresh).catch(() => {})
  }

  return (
    <div className="shell">
      <aside className="side">
        <div className="side__top">
          <nav className="nav" aria-label={t('Primary navigation')}>
            {navItems.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  draggable
                  className={({ isActive }) => `${isActive ? 'active ' : ''}${draggingNav === item.id ? 'is-dragging ' : ''}${dropTargetNav === item.id ? 'is-drop-target' : ''}`}
                  onDragStart={() => setDraggingNav(item.id)}
                  onDragOver={(event) => { event.preventDefault(); setDropTargetNav(item.id) }}
                  onDragLeave={() => setDropTargetNav((current) => current === item.id ? null : current)}
                  onDrop={(event) => { event.preventDefault(); handleNavDrop(item.id); setDropTargetNav(null) }}
                  onDragEnd={() => { setDraggingNav(null); setDropTargetNav(null) }}
                >
                  <Icon size={16} />
                  <span>{t(item.label)}</span>
                </NavLink>
              )
            })}
          </nav>

        </div>

        <div className="side__telemetry">
          <div className="side__quick-settings">
            <div className="side__section-head">
              <div className="side__label">{t('Instances')}</div>
              <IconButton label={t('Add instance')} icon={<Plus size={15} />} onClick={openCreateInstance} />
            </div>
            <InstanceList
              instances={instances}
              activeId={activeId}
              activeStatus={statusTone}
              activeVersion={runtime.version}
              health={instanceHealth}
              onSelect={setActiveId}
              onEdit={openEditInstance}
            />
            <div className="side__section-head side__section-head--subsection">
              <div className="side__label">{t('Quick settings')}</div>
              <IconButton
                label={t(theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme')}
                icon={theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
                onClick={() => setTheme((current) => (current === 'light' ? 'dark' : 'light'))}
              />
            </div>
            {hasPanelCapability(runtime.backendProfile, 'configs', runtime.version) ? <div className="side__quick-controls">
              <Select
                label={t('Mode')}
                value={getCurrentMode(runtime.config) || modeOptions[0] || ''}
                onChange={changeMode}
                options={modeOptions.map((mode) => ({ value: mode, label: mode }))}
              />
            </div> : null}
            <div className="side__quick-controls">
              <Select
                label={t('Language')}
                value={locale}
                onChange={(value) => setLocale(value as typeof locale)}
                options={localeOptions.map((option) => ({ value: option.value, label: t(option.label) }))}
              />
            </div>
          </div>
          <div className="telemetry-grid">
            {runtime.backendProfile.api === 'clashapi' ? <div className="telemetry-item">
              <Cable size={14} />
              <strong>{runtime.activeConnections.length}</strong>
              <small>{t('{count} closed', { count: runtime.closedConnections.length })}</small>
            </div> : null}
            <div className="telemetry-item">
              <Cpu size={14} />
              <strong>{runtime.runtimeStatus?.memory != null ? formatBytes(runtime.runtimeStatus.memory) : runtime.memory == null ? '-' : formatBytes(runtime.memory)}</strong>
              <small>{t('in use')}</small>
            </div>
            <div className="telemetry-item">
              <ArrowDown size={14} className="telemetry-item__down" />
              <strong>{formatSpeed(runtime.traffic.down ?? runtime.downloadTotal)}</strong>
              <small>{formatBytes(runtime.downloadTotal)} {t('total')}</small>
            </div>
            <div className="telemetry-item">
              <ArrowUp size={14} className="telemetry-item__up" />
              <strong>{formatSpeed(runtime.traffic.up ?? runtime.uploadTotal)}</strong>
              <small>{formatBytes(runtime.uploadTotal)} {t('total')}</small>
            </div>
            {runtime.runtimeStatus ? <>
              <div className="telemetry-item telemetry-item--native"><Activity size={14} /><strong>{runtime.runtimeStatus.goroutines}</strong><small>{t('Goroutines')}</small></div>
              <div className="telemetry-item"><Cable size={14} /><strong>{runtime.runtimeStatus.connectionsIn}</strong><small>{t('Inbound')}</small></div>
              <div className="telemetry-item"><Cable size={14} /><strong>{runtime.runtimeStatus.connectionsOut}</strong><small>{t('Outbound')}</small></div>
            </> : null}
          </div>
          <div className="side__footer-meta">
            <span>{activeInstance ? instanceBaseUrl(activeInstance) : t('No backend configured')}</span>
            <span>{runtime.version ? `${t(formatBackendKind(runtime.backendProfile.family))} ${runtime.version}` : runtime.error || t('Waiting for backend')}</span>
          </div>
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div className="topbar__leading">
            <InstancePicker
                instances={instances}
                activeId={activeId}
                activeInstance={activeInstance}
                activeVersion={runtime.version}
                statusTone={statusTone}
                compact
                mobileOnly
                onSelect={setActiveId}
                onAdd={openCreateInstance}
                onEdit={openEditInstance}
              />
            <div id="topbar-slot" className="topbar__slot" />
          </div>
        </header>

        <nav className="mobile-nav">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={(event) => {
                  if (item.id === 'services' && location.pathname === '/services') {
                    event.preventDefault()
                    window.dispatchEvent(new Event('duakboard:services-home'))
                  }
                }}>
                <Icon size={16} />
                {t(item.label)}
              </NavLink>
            )
          })}
        </nav>

        <div className="content__scroll" ref={contentScrollRef}>
          <div className="content__inner" key={location.pathname}>
            <Outlet />
          </div>
        </div>
      </main>
      {creatingInstance || editingInstance ? (
        <InstanceModal
          initial={editingInstance}
          onClose={closeInstanceModal}
          onSave={(payload) => {
            upsertInstance(payload)
            closeInstanceModal()
          }}
        />
      ) : null}
    </div>
  )
}
