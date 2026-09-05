import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { BackendInstance } from '../types'
import { makeId, readStorage, writeStorage } from '../utils/storage'
import { parseBootstrapInstance } from '../utils/url'

type InstancesContextValue = {
  instances: BackendInstance[]
  activeId: string
  activeInstance: BackendInstance | null
  setActiveId: (id: string) => void
  upsertInstance: (instance: Omit<BackendInstance, 'id'> & { id?: string }) => string
  removeInstance: (id: string) => void
}

const STORAGE_KEY = 'duakboard.instances'
const ACTIVE_KEY = 'duakboard.activeInstance'

const InstancesContext = createContext<InstancesContextValue | null>(null)

function dedupeByLabel(instances: BackendInstance[]) {
  const seen = new Set<string>()
  return instances.filter((item) => {
    const key = `${item.api ?? 'clashapi'}:${item.protocol}:${item.host}:${item.port}:${item.basePath}:${item.token}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function InstancesProvider({ children }: { children: ReactNode }) {
  const [instances, setInstances] = useState<BackendInstance[]>(() => {
    const saved = readStorage<BackendInstance[]>(STORAGE_KEY, [])
    if (saved.length > 0) return dedupeByLabel(saved)

    const bootstrap = parseBootstrapInstance(window.location.search)
    if (!bootstrap) return []

    const created: BackendInstance = {
      id: makeId(),
      label: bootstrap.label || 'New instance',
      kind: bootstrap.kind ?? 'clash',
      api: bootstrap.api ?? 'clashapi',
      protocol: bootstrap.protocol ?? 'http',
      host: bootstrap.host ?? '',
      port: bootstrap.port ?? '',
      basePath: bootstrap.basePath ?? '',
      token: bootstrap.token ?? '',
    }
    return [created]
  })
  const [activeId, setActiveId] = useState(() => {
    const saved = localStorage.getItem(ACTIVE_KEY)
    if (saved) return saved
    const savedInstances = readStorage<BackendInstance[]>(STORAGE_KEY, [])
    return savedInstances[0]?.id ?? ''
  })

  useEffect(() => {
    writeStorage(STORAGE_KEY, instances)
  }, [instances])

  useEffect(() => {
    if (activeId) {
      localStorage.setItem(ACTIVE_KEY, activeId)
    } else {
      localStorage.removeItem(ACTIVE_KEY)
    }
  }, [activeId])

  useEffect(() => {
    if (!instances.length) {
      setActiveId('')
      return
    }
    if (!instances.some((item) => item.id === activeId)) {
      setActiveId(instances[0].id)
    }
  }, [instances, activeId])

  const value = useMemo<InstancesContextValue>(() => {
    const activeInstance = instances.find((item) => item.id === activeId) ?? null
    return {
      instances,
      activeId,
      activeInstance,
      setActiveId,
      upsertInstance: (payload) => {
        const id = payload.id ?? makeId()
        setInstances((current) => {
          const next = current.filter((item) => item.id !== id)
          next.push({
            id,
            label: payload.label.trim() || 'Instance',
            kind: payload.kind,
            api: payload.api ?? 'clashapi',
            protocol: payload.protocol,
            host: payload.host.trim(),
            port: payload.port.trim(),
            basePath: payload.basePath.trim(),
            token: payload.token.trim(),
            description: payload.description?.trim(),
          })
          return dedupeByLabel(next)
        })
        setActiveId(id)
        return id
      },
      removeInstance: (id) => {
        setInstances((current) => current.filter((item) => item.id !== id))
      },
    }
  }, [instances, activeId])

  return <InstancesContext.Provider value={value}>{children}</InstancesContext.Provider>
}

export function useInstances() {
  const context = useContext(InstancesContext)
  if (!context) {
    throw new Error('useInstances must be used inside InstancesProvider')
  }
  return context
}
