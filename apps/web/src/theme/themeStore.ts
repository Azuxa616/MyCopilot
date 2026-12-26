/**
 * 全站主题状态管理（Light / Dark / System）
 *
 * 采用模块级外部存储（适配 React useSyncExternalStore），
 * 无需外层 Provider 即可在任意组件之间实时同步主题状态，
 * 同时负责持久化到 localStorage、同步 documentElement.dataset.theme 与监听系统配色变化。
 */

export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export interface ThemeSnapshot {
  mode: ThemeMode
  resolvedTheme: ResolvedTheme
}

export const THEME_STORAGE_KEY = 'mycopilot-theme'
const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

type ThemeListener = () => void

function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function getStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'system'
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isValidThemeMode(raw) ? raw : 'system'
  } catch {
    return 'system'
  }
}

function saveThemeMode(mode: ThemeMode): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // 隐私模式或存储受限时静默降级，仅维持内存态
  }
}

export function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light'
  }
  try {
    return window.matchMedia(DARK_MEDIA_QUERY).matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function resolveTheme(
  mode: ThemeMode,
  systemTheme: ResolvedTheme = getSystemTheme(),
): ResolvedTheme {
  return mode === 'system' ? systemTheme : mode
}

export function applyThemeToDocument(resolvedTheme: ResolvedTheme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.dataset.theme = resolvedTheme
  root.style.colorScheme = resolvedTheme
}

let initialized = false
let snapshot: ThemeSnapshot = { mode: 'system', resolvedTheme: 'light' }
const listeners = new Set<ThemeListener>()
let mediaQueryList: MediaQueryList | null = null
let handleMediaChange: ((event: MediaQueryListEvent) => void) | null = null
let handleStorageChange: ((event: StorageEvent) => void) | null = null

function emitChange(): void {
  listeners.forEach((listener) => listener())
}

function updateSnapshot(nextMode: ThemeMode, nextResolved: ResolvedTheme): void {
  const changed =
    snapshot.mode !== nextMode || snapshot.resolvedTheme !== nextResolved
  if (changed) {
    snapshot = { mode: nextMode, resolvedTheme: nextResolved }
  }
  applyThemeToDocument(nextResolved)
  if (changed) {
    emitChange()
  }
}

function attachEnvironmentListeners(): void {
  if (typeof window === 'undefined') return

  if (!mediaQueryList && typeof window.matchMedia === 'function') {
    try {
      mediaQueryList = window.matchMedia(DARK_MEDIA_QUERY)
      handleMediaChange = (event: MediaQueryListEvent) => {
        if (snapshot.mode === 'system') {
          updateSnapshot('system', event.matches ? 'dark' : 'light')
        }
      }
      if (typeof mediaQueryList.addEventListener === 'function') {
        mediaQueryList.addEventListener('change', handleMediaChange)
      } else if (typeof mediaQueryList.addListener === 'function') {
        mediaQueryList.addListener(handleMediaChange)
      }
    } catch {
      mediaQueryList = null
      handleMediaChange = null
    }
  }

  if (!handleStorageChange) {
    handleStorageChange = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return
      const nextMode = isValidThemeMode(event.newValue) ? event.newValue : 'system'
      updateSnapshot(nextMode, resolveTheme(nextMode))
    }
    window.addEventListener('storage', handleStorageChange)
  }
}

function detachEnvironmentListeners(): void {
  if (mediaQueryList && handleMediaChange) {
    if (typeof mediaQueryList.removeEventListener === 'function') {
      mediaQueryList.removeEventListener('change', handleMediaChange)
    } else if (typeof mediaQueryList.removeListener === 'function') {
      mediaQueryList.removeListener(handleMediaChange)
    }
  }
  mediaQueryList = null
  handleMediaChange = null

  if (typeof window !== 'undefined' && handleStorageChange) {
    window.removeEventListener('storage', handleStorageChange)
  }
  handleStorageChange = null
}

/** 初始化主题状态并同步到 DOM（幂等） */
export function initTheme(): ThemeSnapshot {
  if (!initialized) {
    initialized = true
    const mode = getStoredThemeMode()
    const resolvedTheme = resolveTheme(mode)
    snapshot = { mode, resolvedTheme }
    applyThemeToDocument(resolvedTheme)
    attachEnvironmentListeners()
  }
  return snapshot
}

/** 获取当前不可变主题快照（供 useSyncExternalStore 使用） */
export function getThemeSnapshot(): ThemeSnapshot {
  return initTheme()
}

/** 服务端/静态渲染兜底快照 */
export function getServerThemeSnapshot(): ThemeSnapshot {
  return { mode: 'system', resolvedTheme: 'light' }
}

/** 订阅主题变更 */
export function subscribeTheme(listener: ThemeListener): () => void {
  initTheme()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 切换并持久化主题模式 */
export function setThemeMode(mode: ThemeMode): void {
  initTheme()
  saveThemeMode(mode)
  const resolvedTheme = resolveTheme(mode)
  updateSnapshot(mode, resolvedTheme)
}

/** 仅限单元测试使用：清理监听器并重新从环境初始化 */
export function resetThemeStoreForTests(): void {
  detachEnvironmentListeners()
  listeners.clear()
  initialized = false
  snapshot = { mode: 'system', resolvedTheme: 'light' }
}
