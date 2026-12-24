// 手机抽屉侧栏的 Context：由 Layout 提供，供嵌套较深的组件（如 ChatShell 的菜单按钮）触发

import { createContext, useContext } from 'react'

export interface MobileDrawerContextValue {
  openMobileDrawer: () => void
  closeMobileDrawer: () => void
}

/** 未在 Layout 内使用时的兜底实现（如测试直接渲染 ChatShell） */
export const MobileDrawerContext = createContext<MobileDrawerContextValue>({
  openMobileDrawer: () => {},
  closeMobileDrawer: () => {},
})

/** 读取手机抽屉侧栏的开关方法 */
export function useMobileDrawer(): MobileDrawerContextValue {
  return useContext(MobileDrawerContext)
}
