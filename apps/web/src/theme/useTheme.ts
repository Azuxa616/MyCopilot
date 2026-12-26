import { useCallback, useSyncExternalStore } from 'react'
import {
  getServerThemeSnapshot,
  getThemeSnapshot,
  setThemeMode,
  subscribeTheme,
  type ResolvedTheme,
  type ThemeMode,
} from './themeStore'

export interface UseThemeResult {
  mode: ThemeMode
  resolvedTheme: ResolvedTheme
  setMode: (mode: ThemeMode) => void
}

/**
 * 订阅并操作全局主题状态（light / dark / system）。
 * 多组件同时调用自动保持同步，无需额外 Provider 包裹。
 */
export function useTheme(): UseThemeResult {
  const { mode, resolvedTheme } = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  )

  const setMode = useCallback((nextMode: ThemeMode) => {
    setThemeMode(nextMode)
  }, [])

  return { mode, resolvedTheme, setMode }
}
