// SettingsShell - 设置中心壳：左侧设置导航（返回应用 + 分类）+ 右侧内容区。
//
// 路由级容器分流 + 多端响应式断点（对齐 docs/DESIGN-provider-workbench.md §2.1 & §2.3）：
// - Desktop (>= 1024px / lg): 完整侧栏 w-64 + 内容区；
// - Compact / Tablet (768px ~ 1023px / md): 侧栏收窄为 64px 图标态 (md:w-16)，释放宽度给双栏工作台；
// - Mobile (< 768px): 转为顶部紧凑横排导航条 (flex-col md:flex-row)，释放全宽给工作台单栏钻取；
// - /settings/providers* 放宽为宽幅主从双栏容器，其余 5 个设置页维持 max-w-4xl mx-auto p-6 零回归。

import { lazy, Suspense } from 'react'
import { Outlet, useLocation, useNavigate, Navigate } from 'react-router-dom'
import {
  Settings,
  ArrowLeft,
  SlidersHorizontal,
  Server,
  Wrench,
  ScrollText,
  Plug,
  Puzzle,
} from 'lucide-react'
import { useConfigStore } from '../../store/configStore'

const AlertContainer = lazy(() => import('../../components/common/Alert'))

/** 设置分类清单：新增分类在此追加一行（竖向导航天然可扩展）。 */
const SECTIONS = [
  { path: 'general', label: '通用', icon: SlidersHorizontal },
  { path: 'providers', label: '模型服务', icon: Server },
  { path: 'tools', label: '工具', icon: Wrench },
  { path: 'skills', label: '技能', icon: ScrollText },
  { path: 'mcps', label: 'MCP', icon: Plug },
  { path: 'plugins', label: '插件', icon: Puzzle },
] as const

export function SettingsShell() {
  const navigate = useNavigate()
  const location = useLocation()
  const role = useConfigStore((state) => state.role)

  if (role === 'demo') {
    return <Navigate to="/" replace />
  }

  // startsWith 使 providers/:id 子路由也高亮「模型服务」。
  const isActive = (path: string) => location.pathname.startsWith(`/settings/${path}`)
  const isProvidersWorkbench = location.pathname.startsWith('/settings/providers')

  // 手机分类下拉的当前值：取第一个匹配的分类，兜底 general
  const currentSectionPath = SECTIONS.find((item) => isActive(item.path))?.path ?? 'general'

  return (
    <div className="app-shell flex flex-col md:flex-row h-screen w-screen bg-bg-primary overflow-hidden">
      {/* 手机（<768px）：顶部一行——返回按钮 + 标题 + 分类下拉 */}
      <header className="md:hidden flex items-center gap-2 px-3 py-2 border-b border-border-base bg-bg-secondary shrink-0">
        <button
          onClick={() => navigate('/')}
          className="shrink-0 p-1.5 -ml-1 rounded-md text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
          aria-label="返回应用"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h2 className="text-base font-semibold text-text-primary shrink-0">设置</h2>
        <select
          value={currentSectionPath}
          onChange={(e) => navigate(`/settings/${e.target.value}`)}
          className="flex-1 min-w-0 px-3 py-1.5 text-sm text-text-primary bg-bg-primary border border-border-base rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent transition-all"
          aria-label="设置分类"
        >
          {SECTIONS.map((item) => (
            <option key={item.path} value={item.path}>
              {item.label}
            </option>
          ))}
        </select>
      </header>

      <aside className="hidden md:flex flex-col w-full md:w-16 lg:w-64 shrink-0 h-auto md:h-full border-r border-border-base bg-bg-secondary">
        {/* 顶部：返回应用（平板图标态；桌面完整侧栏） */}
        <header className="flex items-center justify-center lg:justify-start px-3 pt-3 pb-1 lg:pt-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            title="返回应用"
            className="flex items-center justify-center lg:justify-start gap-1.5 min-h-[40px] min-w-[40px] px-2 py-1.5 text-sm text-text-secondary hover:text-text-primary hover:bg-bg-hover rounded-lg transition-colors whitespace-nowrap"
            aria-label="返回应用"
          >
            <ArrowLeft className="w-5 h-5 shrink-0" />
            <span className="hidden lg:inline">返回应用</span>
          </button>
        </header>

        {/* 桌面端 / 平板端标题 */}
        <div className="hidden md:flex items-center justify-center lg:justify-start gap-2 px-2 lg:px-4 py-3 shrink-0">
          <Settings className="w-5 h-5 text-text-secondary shrink-0" />
          <h2 className="hidden lg:block text-lg font-semibold text-text-primary">设置</h2>
        </div>

        {/* 分类导航（平板图标态，桌面完整竖向） */}
        <nav
          className="flex flex-1 flex-col gap-1 px-2 overflow-y-auto"
          aria-label="设置分类"
        >
          {SECTIONS.map((item) => {
            const active = isActive(item.path)
            return (
              <button
                key={item.path}
                type="button"
                title={item.label}
                onClick={() => navigate(`/settings/${item.path}`)}
                className={`shrink-0 md:w-full min-h-[40px] flex items-center justify-center lg:justify-start gap-2.5 px-3 md:px-0 lg:px-3 py-2 text-sm rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'text-primary-500 bg-primary-50'
                    : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                <span className="hidden lg:inline">{item.label}</span>
              </button>
            )
          })}
        </nav>

        {/* 版本 footer（桌面端展示，避免移动端/窄图标栏挤压） */}
        <footer className="hidden lg:block shrink-0 border-t border-border-base">
          <div className="w-full text-center text-xs py-2 text-text-tertiary bg-bg-tertiary flex flex-col items-center">
            <span>MyCopilot Demo</span>
            <span>Author: @Azuxa616</span>
          </div>
        </footer>
      </aside>

      {isProvidersWorkbench ? (
        <main
          data-testid="settings-main-workbench"
          className="flex-1 min-w-0 min-h-0 overflow-hidden bg-bg-elevated text-text-primary flex flex-col"
        >
          <div className="w-full max-w-[1440px] h-full flex flex-col md:flex-row overflow-hidden">
            <Outlet />
          </div>
        </main>
      ) : (
        <main
          data-testid="settings-main-standard"
          className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-bg-elevated text-text-primary"
        >
          <div className="max-w-4xl mx-auto p-4 md:p-6">
            <Outlet />
          </div>
        </main>
      )}

      <Suspense fallback={null}>
        <AlertContainer />
      </Suspense>
    </div>
  )
}
