import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { readStorage, writeStorage } from '../utils/storage'
import { useInstances } from './instances'

export type ProxyPreferences = {
  globalMode: string
  globalGroup: string
  breakConnectionsOnSwitch: boolean
}

type PreferencesByInstance = Record<string, ProxyPreferences>

type PreferencesContextValue = {
  preferences: ProxyPreferences
  setGlobalMode: (value: string) => void
  setGlobalGroup: (value: string) => void
  setBreakConnectionsOnSwitch: (value: boolean) => void
}

const STORAGE_KEY = 'duakboard.proxyPreferences'
const emptyPreferences: ProxyPreferences = { globalMode: '', globalGroup: '', breakConnectionsOnSwitch: false }
const PreferencesContext = createContext<PreferencesContextValue | null>(null)

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { activeId } = useInstances()
  const [allPreferences, setAllPreferences] = useState<PreferencesByInstance>(() => readStorage(STORAGE_KEY, {}))
  const preferences = allPreferences[activeId] ?? emptyPreferences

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
  }), [activeId, preferences])

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}

export function useProxyPreferences() {
  const context = useContext(PreferencesContext)
  if (!context) throw new Error('useProxyPreferences must be used inside PreferencesProvider')
  return context
}
