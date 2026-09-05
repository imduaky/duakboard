import { useCallback, useEffect, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'

const values = new Map<string, unknown>()

/** Keeps route-local controls alive while pages unmount during navigation. */
export function useSessionState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => values.has(key) ? values.get(key) as T : initial)

  useEffect(() => {
    setValue(values.has(key) ? values.get(key) as T : initial)
  }, [key])

  const setPersistentValue = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    setValue((current) => {
      const resolved = typeof next === 'function' ? (next as (previous: T) => T)(current) : next
      values.set(key, resolved)
      return resolved
    })
  }, [key])

  return [value, setPersistentValue]
}
