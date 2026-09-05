import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { readStorage, writeStorage } from '../utils/storage'
import { useInstances } from './instances'

export type ProxyGroupSettings = {
  testUrl?: string
  warningAt?: number
  errorAt?: number
  pinned?: boolean
  colorEnabled?: boolean
  color?: string
}

export type ProxyPreferences = {
  globalMode: string
  globalGroup: string
  breakConnectionsOnSwitch: boolean
  groupSettings: Record<string, ProxyGroupSettings>
}

type PreferencesByInstance = Record<string, ProxyPreferences>

type PreferencesContextValue = {
  preferences: ProxyPreferences
  setGlobalMode: (value: string) => void
  setGlobalGroup: (value: string) => void
  setBreakConnectionsOnSwitch: (value: boolean) => void
  setGroupSettings: (groupName: string, value: ProxyGroupSettings | null) => void
}

const STORAGE_KEY = 'duakboard.proxyPreferences'
const emptyPreferences: ProxyPreferences = { globalMode: '', globalGroup: '', breakConnectionsOnSwitch: false, groupSettings: {} }
const PreferencesContext = createContext<PreferencesContextValue | null>(null)

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { activeId } = useInstances()
  const [allPreferences, setAllPreferences] = useState<PreferencesByInstance>(() => readStorage(STORAGE_KEY, {}))
  const preferences = useMemo<ProxyPreferences>(() => {
    const stored = allPreferences[activeId]
    return {
      ...emptyPreferences,
      ...stored,
      groupSettings: stored?.groupSettings ?? {},
    }
  }, [activeId, allPreferences])

  useEffect(() => {
    writeStorage(STORAGE_KEY, allPreferences)
  }, [allPreferences])

  const value = useMemo<PreferencesContextValue>(() => ({
    preferences,
    setGlobalMode: (globalMode) => setAllPreferences((current) => ({
      ...current,
      [activeId]: { ...(current[activeId] ?? emptyPreferences), globalMode },
    })),
    setGlobalGroup: (globalGroup) => setAllPreferences((current) => ({
      ...current,
      [activeId]: { ...(current[activeId] ?? emptyPreferences), globalGroup },
    })),
    setBreakConnectionsOnSwitch: (breakConnectionsOnSwitch) => setAllPreferences((current) => ({
      ...current,
      [activeId]: { ...(current[activeId] ?? emptyPreferences), breakConnectionsOnSwitch },
    })),
    setGroupSettings: (groupName, value) => setAllPreferences((current) => {
      const previous = current[activeId] ?? emptyPreferences
      const groupSettings = { ...(previous.groupSettings ?? {}) }
      if (value === null) delete groupSettings[groupName]
      else groupSettings[groupName] = { ...(groupSettings[groupName] ?? {}), ...value }
      return { ...current, [activeId]: { ...previous, groupSettings } }
    }),
  }), [activeId, preferences])

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}

export function useProxyPreferences() {
  const context = useContext(PreferencesContext)
  if (!context) throw new Error('useProxyPreferences must be used inside PreferencesProvider')
  return context
}
