// Layout - Root layout with sidebar and main content area
// Contains Asider (shared sidebar) + Outlet for route content
// Also handles app initialization and global overlays (AlertContainer, TokenModal)

import { useState, useEffect, Suspense, lazy } from 'react'
import { Outlet } from 'react-router-dom'

// Store
import { useSessionStore } from '../store/sessionStore'
import { useConfigStore } from '../store/configStore'
// Layout
import { MobileDrawerContext } from './mobileDrawerContext'

// Lazy load components to keep bundle lean
const Asider = lazy(() => import('../components/Asider/index'))
const AlertContainer = lazy(() => import('../components/common/Alert'))
const TokenModal = lazy(() => import('../components/TokenModal'))

// Debug overlay — the lazy import itself is gated on DEV so the dynamic
// import is dead code in prod and rollup never emits a chunk for it.
// (Gating layer 2; layer 1 is the early-return inside each component.)
// In prod, `import.meta.env.DEV` is literally replaced with `false`, making
// the lazy() call unreachable and fully tree-shakeable.
const DebugBadge = import.meta.env.DEV
  ? lazy(() => import('../components/debug/DebugBadge'))
  : null
const DebugModal = import.meta.env.DEV
  ? lazy(() => import('../components/debug/DebugModal'))
  : null

/** 监听 CSS 媒体查询，随视口变化同步返回布尔值 */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  )

  useEffect(() => {
    const mediaQueryList = window.matchMedia(query)
    const handleChange = () => setMatches(mediaQueryList.matches)
    handleChange()
    mediaQueryList.addEventListener('change', handleChange)
    return () => mediaQueryList.removeEventListener('change', handleChange)
  }, [query])

  return matches
}

export function Layout() {
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false)
  // ≥1280px 视为宽屏桌面：侧栏可展开为 256px，折叠按钮可用
  const isDesktopWide = useMediaQuery('(min-width: 1280px)')
  // ≥768px 桌面布局：抽屉不应存在。用派生值而非 effect 同步 state，
  // 视口拉宽时抽屉自然消失、滚动锁 effect 的 cleanup 自然复原 body.overflow
  const isDesktopLayout = useMediaQuery('(min-width: 768px)')
  const isDrawerVisible = isMobileDrawerOpen && !isDesktopLayout

  // Token modal state
  const authToken = useConfigStore((state) => state.authToken)
  const isTokenModalOpen = useConfigStore((state) => state.isTokenModalOpen)
  const submitAuthToken = useConfigStore((state) => state.submitAuthToken)
  const showTokenModal = !authToken || isTokenModalOpen

  // App initialization (moved from App.tsx)
  const loadSessionSummaries = useSessionStore((state) => state.loadSessionSummaries)
  const setSelectedSessionId = useSessionStore((state) => state.setSelectedSessionId)

  // Load sessions whenever authToken becomes available.
  // Re-runs when authToken transitions (null → valid), fixing the
  // "first login doesn't auto-load sessions until manual refresh" bug.
  useEffect(() => {
    if (!authToken) return

    let cancelled = false

    const initApp = async () => {
      try {
        await loadSessionSummaries()
        if (cancelled) return

        const store = useSessionStore.getState()
        if (store.sessionSummaries.length > 0 && !store.selectedSessionId) {
          // sessionStore is not persisted, so selectedSessionId is always '' on load — select first.
          setSelectedSessionId(store.sessionSummaries[0].id)
        }
        // If no sessions, stay in "empty" state — user clicks New Session to start
      } catch (error) {
        console.error('App initialization failed:', error)
      }
    }

    initApp()
    return () => { cancelled = true }
  }, [authToken, loadSessionSummaries, setSelectedSessionId])

  // 手机抽屉打开时锁定 body 滚动，避免背景页面跟随滚动
  useEffect(() => {
    if (!isDrawerVisible) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // Escape 键关闭抽屉
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileDrawerOpen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isDrawerVisible])

  const openMobileDrawer = () => setIsMobileDrawerOpen(true)
  const closeMobileDrawer = () => setIsMobileDrawerOpen(false)

  return (
    <MobileDrawerContext.Provider value={{ openMobileDrawer, closeMobileDrawer }}>
    <div className="app-shell flex w-full bg-bg-primary">
      {/* 桌面侧栏：768–1279px 固定窄条，≥1280px 恢复 256px（折叠按钮行为不变） */}
      <aside className={`hidden md:flex h-full shrink-0 border-r border-border-base transition-all duration-300 ${isCollapsed || !isDesktopWide ? 'w-16' : 'w-64'}`}>
        <Suspense fallback={<div className="flex items-center justify-center h-full w-full">加载中...</div>}>
          <Asider
            isCollapsed={isCollapsed || !isDesktopWide}
            onToggleCollapse={isDesktopWide ? () => setIsCollapsed(!isCollapsed) : undefined}
          />
        </Suspense>
      </aside>
      <main className="flex-1 min-w-0 h-full flex flex-col bg-bg-elevated text-text-primary overflow-hidden">
        <Outlet />
      </main>

      {/* 手机抽屉侧栏（<768px）：遮罩 + 左侧滑入面板 */}
      {isDrawerVisible && (
        <div
          className="fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="会话侧栏"
          onClick={closeMobileDrawer}
        >
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div
            className="absolute inset-y-0 left-0 w-[min(80vw,20rem)] bg-bg-secondary shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Suspense fallback={null}>
              <Asider isCollapsed={false} hideCollapseToggle onNavigate={closeMobileDrawer} />
            </Suspense>
          </div>
        </div>
      )}

      {/* Global alert container */}
      <Suspense fallback={null}>
        <AlertContainer />
      </Suspense>

      {/* Token modal - shown when no auth token or explicitly opened */}
      <Suspense fallback={null}>
        {showTokenModal && (
          <TokenModal
            open={showTokenModal}
            onSubmit={submitAuthToken}
          />
        )}
      </Suspense>

      {/* Debug overlay — dev only, double-gated (conditional import + early return) */}
      {import.meta.env.DEV && DebugBadge && DebugModal && (
        <Suspense fallback={null}>
          <DebugBadge />
          <DebugModal />
        </Suspense>
      )}
    </div>
    </MobileDrawerContext.Provider>
  )
}
