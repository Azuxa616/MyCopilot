# MyCopilot 全站现代 UI 设计体系规范（`DESIGN.md`）

> **状态**：**L2 正式冻结（FROZEN · 老板已于 2026-12-26 在 Orca Item #61 `e807` 拍板定稿：方案 A 暖纸温润工作台风）**
> **关联工单**：父 Issue `#38` · 存量 UI 关联 `#19` / `#27` / `#29` / `#31` / `#35`
> **集成来源**：统一收编既有 `docs/DESIGN-provider-workbench.md`（PR `#24` 冻结规范），消除全站新旧两套规范割裂
> **设计负责人**：`Prism (Designer)` · **日期**：2026-12-26

---

## 1. 视觉风格定位与核心原则

### 1.1 已拍板审美基调与对比留档

> **正式拍板（2026-12-26 · Item #61 `e807`）**：**采用方案 A「暖纸温润工作台风」**作为全站唯一冻结视觉基调。方案 B 仅作历史评审对比留档。

| 维度 | **方案 A：暖纸温润工作台风（推荐）** | **方案 B：极简冷灰 Linear/Notion 风** |
| --- | --- | --- |
| **背景色阶** | 温润米纸白 `#FAF9F6` → `#F5F5F0` → `#FFFFFF`（Dark 为深蓝石板 `#0F141B`） | 纯净中性冷灰 `#F7F8FA` → `#F1F3F5` → `#FFFFFF`（Dark 为纯炭灰 `#0D0F12`） |
| **品牌主色** | 温和钢蓝 `#2F6FB3`（Light AA+） / `#5B9BD5`（Dark） | 克制钴蓝 `#2563EB`（Light） / `#60A5FA`（Dark） |
| **气质与延续性** | 延续 PR `#24` 已有暖纸品牌基因，长时间阅读长对话与 Markdown 眼睛更舒适，人文感强 | 更锐利冷静的开发者 IDE/Linear 气质，高信息密度，视觉对比更 crisp |
| **改造成本** | **低**（直接在既有 `index.css` 语义变量上精炼升阶，Provider 工作台无缝融合） | 中（需同步微调全站底色与 `WidgetSandboxHost` 注入色） |

> **Prism 推荐**：**方案 A（暖纸温润工作台风）**——既保留 MyCopilot 已被老板拍板的独特辨识度与护眼阅读体验，又通过移除粗边框/呼吸灯/刺眼阴影、建立严谨排版阶梯与成套 Dark Mode 实现质的飞跃。原型顶栏支持一键切换两套基调实时对比。

### 1.2 五条反 AI 味与减法红线
1. **克制平面层级，拒绝花哨装饰**：以 `1px` 低对比度边框 + 柔和三阶表面色区分区域；严禁无意义渐变背景、严禁 `shadow-primary-500` 彩色投影、严禁 `border-l-5 border-b-5` 卡通粗边框。
2. **禁止噪音动效**：彻底移除已完成消息顶部的 `animate-pulse` 常驻绿条；所有过渡遵循 `150–200ms ease-out` 并严格尊重 `prefers-reduced-motion: reduce`。
3. **单一语义 Token 源**：组件内**严禁**写死 Hex 或任意 Tailwind 调色板（`bg-purple-100`、`bg-emerald-100` 等）；修复并补全 `error/success/warning/info` 全套 50–700 语义阶梯。
4. **中英一致，不泄露内部术语**：统一界面语言（中文主语言，技术专有名词如 `MCP`、`API Key`、`OpenAI` 保持原样）；拦截 `No auth token` 等内部英文异常，转为友好中文 + 可点击引导。
5. **全局零原生弹窗**：严禁 `alert()` / `confirm()` / `prompt()`，删除与高危权限确认统一走受控 `ConfirmDialog`。

---

## 2. 语义 Color Tokens（Light / Dark 成套 + WCAG AA 核验）

通过 `:root` 与 `[data-theme="dark"]`（配合 `@custom-variant dark`）驱动，**组件代码零 `dark:` 冗余分支**。

### 2.1 方案 A（暖纸温润 · 默认推荐）

| Token 名称 | Light 值 | Dark 值 | 用途说明 |
| --- | --- | --- | --- |
| `--color-bg-canvas` | `#FFFFFF` | `#161B22` | 主画布、右侧详情区、对话框/浮层表面 |
| `--color-bg-primary` | `#FAF9F6` | `#0F141B` | 主页面底、Provider 列表左栏、卡片表面 |
| `--color-bg-secondary` | `#F4F3EE` | `#121820` | 一级导航栏、设置侧栏、卡片头尾条 |
| `--color-bg-tertiary` | `#ECEAE3` | `#1E2631` | 代码内凹底、URL 透视条、计数胶囊 |
| `--color-bg-hover` | `#E6E4DC` | `#26303E` | 列表/按钮悬停态 |
| `--color-text-primary` | `#1F2D3D`（对比度 >13:1） | `#E6EDF3`（>13:1） | 标题、正文、模型名 |
| `--color-text-secondary` | `#4E6070`（>6.1:1） | `#9FB0C2`（>7.1:1） | 副标题、描述、标签 |
| `--color-text-tertiary` | `#6B7C8D`（≥4.5:1） | `#76879A`（≥4.6:1） | 占位符、辅助路径、时间戳 |
| `--color-border-light` | `#E8E6DF` | `#212A36` | 列表分割线、卡片内分隔 |
| `--color-border-base` | `#D7D4CB` | `#2D3746` | 卡片外框、输入框边框 |
| `--color-border-strong` | `#BFBBB0` | `#415064` | 悬停边框、虚线空态框 |
| `--color-primary-50` | `#EAF2FA` | `rgba(91,155,213,0.14)` | 选中底、信息徽章底 |
| `--color-primary-500` | `#2F6FB3`（白字 5.2:1 ✓） | `#5B9BD5` | 主按钮、开关激活、链接 |
| `--color-primary-600` | `#265D99` | `#72ABE0` | 主按钮悬停 |
| `--color-success-50/500/700` | `#EFF9EC` / `#3F9F2F` / `#286F1B` | `rgba(63,159,47,0.16)` / `#56C245` / `#8CE07C` | 连通成功、启用圆点 |
| `--color-warning-50/500/700` | `#FFF8E6` / `#C78A00` / `#8A5E00` | `rgba(217,155,24,0.16)` / `#E6B33E` / `#F5D27B` | 默认星标、未配置、级联警告 |
| `--color-error-50/500/700` | `#FEF0F0` / `#D63939` / `#9E2222` | `rgba(214,57,57,0.16)` / `#EF6B6B` / `#F6A5A5` | 必填红星、报错、危险操作 |
| `--color-info-50/500/700` | `#EEF6FC` / `#2F6FB3` / `#1E4F85` | `rgba(91,155,213,0.16)` / `#6EA8DE` / `#A7CDF2` | 视觉能力标签、提示 |

> **方案 B（冷灰极简备选）** 仅替换中性底色与主色为 `#FFFFFF` / `#F7F8FA` / `#F1F3F5` / `#111827` / `#2563EB`（Dark 为 `#0D0F12` / `#14171D` / `#1B1F27` / `#60A5FA`），语义阶梯结构 100% 同构。

---

## 3. 排版、间距、圆角、阴影与动效阶梯

### 3.1 字体族与字号阶梯
- **Sans**：`Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif`
- **Mono**：`"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`

| 层级 | 字号 / 行高 | 字重 | 典型场景 |
| --- | --- | --- | --- |
| Page Title (`h1`) | `20px / 28px` | `600` | 设置页标题（通用设置、模型服务等） |
| Section Title (`h2`) | `16px / 24px` | `600` | 弹窗标题、卡片主标题 |
| Card / Group Title (`h3`) | `14px / 20px` | `600` | 列表主名称、设置分组头 |
| Body / Chat Message | `14px / 1.65` | `400` | 对话正文、表单描述（修复现 13px 倒挂） |
| UI Control / Compact | `13px / 18px` | `500` | 按钮、菜单项、导航项、输入框 |
| Caption / Meta / Badge | `12px / 16px` | `400–500` | 辅助说明、状态徽章、路径 |
| Micro / Shortcut | `11px / 14px` | `500` | 键位提示、时间戳、分组头 |

### 3.2 间距、圆角、阴影与 `z-index`
- **间距基准**：4px 网格（`4 / 8 / 12 / 16 / 20 / 24 / 32`）；卡片内边距桌面 `20px` / 移动 `16px`；表单项间距 `16px`。
- **圆角系统**：
  - `rounded-sm (6px)`：标签、键位徽章、行内代码
  - `rounded-md (8px)`：按钮、输入框、列表导航项
  - `rounded-lg (12px)`：卡片、Popover、Toast
  - `rounded-xl (16px)`：Modal 对话框、Sender 输入框、聊天主气泡
  - `rounded-full`：Switch、Avatar、状态圆点、Pill 徽章
- **阴影层级**：
  - `shadow-none`：常规卡片（靠 `1px` 边框区分）
  - `shadow-sm`：Sender 输入框、聚焦悬浮卡片
  - `shadow-md`：Popover、下拉菜单
  - `shadow-lg`：Modal、抽屉、Toast
- **统一 `z-index`**：`base: 0` → `sticky: 10` → `header: 20` → `drawer: 30` → `popover: 40` → `modal: 50` → `toast: 60`
- **动效与 Reduced Motion**：统一 `150ms cubic-bezier(0.2, 0, 0, 1)`；全局注入 `@media (prefers-reduced-motion: reduce)` 将动画与过渡降至 `0.01ms`。

---

## 4. 通用原语组件规范（14 项）

| 原语组件 | 关键规范与状态要求 |
| --- | --- |
| **Button** | 四种变体：`primary` / `secondary`（白底描边）/ `ghost`（透明悬停）/ `danger`（红底或红边）；三尺寸：`sm (28px)` / `md (34px)` / `lg (40px)`；移动端触控热区 ≥ `40px`；必带 `focus-visible:ring-2` 与 `loading` 禁用态。 |
| **Input / Textarea** | 统一高度 `36px`（Textarea 自适应 1–8 行）；清晰 `placeholder`（`text-tertiary`）；聚焦 `border-primary-500 + ring-2 primary-50`；错误 `border-error-500` + 下方 `12px text-error-700` 报错文案。 |
| **Select** | 与 Input 同高同框，统一自定义下拉箭头与深色背景适配。 |
| **Switch** | 全站唯一实现 `common/Switch.tsx`（废除 `ToolsPage` 重复 `EnabledToggle`）；禁止在 Switch 旁再叠放「启用/禁用」文字徽章。 |
| **Badge** | 统一语义色变体：`neutral` / `primary` / `success` / `warning` / `error` / `info`；严格禁止业务页传入硬编码色板类名。 |
| **Card** | `bg-bg-primary` 或 `bg-bg-canvas` + `border border-border-base rounded-lg` + `shadow-none`；可交互卡片悬停 `border-border-strong`。 |
| **Dialog / Modal** | 强制 `role="dialog" aria-modal="true" aria-labelledby`、Focus Trap、Esc 关闭、关闭后焦点归还触发器；宽屏 `440–640px`，移动 `w-[calc(100vw-24px)]`。 |
| **ConfirmDialog** | 由 `providers/ConfirmModal.tsx` 提升为全局原语；支持 `title`、`description`、可选 `detail`（权限列表/影响范围插槽）、`danger` 变体与 `loading`；彻底替代 `#27` 原生 `confirm()`。 |
| **Popover** | 内建视口边缘碰撞翻转/钳制；移动端（`< 640px`）`ModelSelectorPopover` 自动切换为居中限宽 `fixed inset-x-3` 或底部 Sheet，且仅 `pointer: fine` 设备自动聚焦搜索框（彻底修复 `#35`）。 |
| **Toast / Alert** | 不透明高对比表面 + 左侧 3px 语义色条 + 图标 + 文案 + 手动关闭按钮 `✕` + `aria-live="polite"`；置顶居中，`z-60`。 |
| **EmptyState** | 统一包含：40px 浅色圆形图标座 + 标题（14px/600）+ 一行说明（13px `secondary`）+ 可选主操作按钮；禁止裸纯文字空态。 |
| **Skeleton** | 替代全站粗糙的 `加载中...` 纯文本，使用中性 `bg-bg-tertiary` 轻柔脉冲骨架条。 |
| **Toolbar** | 统一设置管理页头部模板：左侧（标题 + 简短说明 + 计数胶囊），右侧（筛选输入框 + 次动作 + 主动作按钮），移动端自动换行不溢出。 |
| **Focus Ring** | 全局移除脆弱的 `button:not([class*="bg-"])` 兜底规则，统一使用 `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40`。 |

---

## 5. 多端布局网格与统一页面模板

### 5.1 断点规则
- **Wide Desktop (`≥ 1280px`)**：主侧栏 `256px`（可折叠至 `64px`）+ 主画布；聊天内容区 `.chat-surface` `max-w-[780px]` 居中；`/settings/providers*` 展开三栏（设置栏 `220px` + 服务商左栏 `300px` + 右侧详情画布 `flex-1`），其余设置页保持 `max-w-4xl`。
- **Compact / Tablet (`768–1279px`)**：侧栏/设置栏自动收敛为 `64px` 图标态，释放横向空间给聊天区与工作台。
- **Mobile (`< 768px`)**：移除 `h-screen` 统一 `.app-shell (100dvh)`；主应用使用滑出抽屉侧栏；设置页顶部固定返回栏 + 分类下拉；`ProviderWorkbench` 自动切换为「列表 ↔ 详情」单栏推拉钻取；所有管理卡片改为**纵向栈式布局**（首行标题+Badge+Switch，次行描述/路径，末行操作按钮左对齐）。

### 5.2 统一融入 PR `#24`（Provider 工作台）及 `#29` 窄宽折叠规范
- 完全继承 `DESIGN-provider-workbench.md` 的容器分流、11 项预设弹窗、实时 URL 拼接透视条、API Key 四态胶囊、草稿测通、去重批量拉取模型、全局默认星标与对话测试结果条。
- **新增 `#29` 窄宽模型行折叠规则**：每条模型行只常驻 **`Switch` + `对话测试` 主按钮 + `⋯` 更多菜单**（收拢 `设为默认 / 编辑 / 删除`）；宽屏（`≥ 1280px`）可按需内联展开 `编辑`，窄屏与移动端绝不挤出横向滚动条。

---

## 6. 建议工程落地 Wave 拆解（供 `Cap (Lead)` 拆子 Issue）

| Wave | 范围与子任务 | 涵盖存量 Issue | 验收门槛 |
| --- | --- | --- | --- |
| **Wave 1：设计底座与通用原语** | ① 重构 `index.css`（补全 50–700 语义色阶、修复 23 处失效 `error-*` 类、加入 `[data-theme="dark"]` 与 `prefers-reduced-motion`、清理旧 `button:not` 规则）<br>② 抽离/升级通用原语：`Button`、`Badge`、`Card`、`Switch`、`Modal`（补 ARIA/Focus Trap）、`ConfirmDialog`（从 `providers/ConfirmModal` 提升）、`Alert`、`EmptyState`、`Skeleton`、`Popover`（边界防裁切）<br>③ 主题切换器（Light / Dark / System）持久化与 `errorHandler` 对 `No auth token` 中文化 | `#27`（底座就绪）<br>`#31`（错误映射） | 零未定义色阶 Token；Light/Dark 对比度 ≥ AA；原语单测全绿 |
| **Wave 2：App Shell 与聊天工作台焕新** | ① `Layout` / `SettingsShell` 去 `h-screen` 统一 `100dvh`<br>② `Asider` 与 `ConversationNavItem` 重构（去嵌套 button、去彩色阴影、统一中英文案、轻量选中条）<br>③ `ModelSelectorPopover` 移动端防越界 Sheet 与按指针类型自动聚焦<br>④ `MessageCard`（去粗边框与常驻脉冲绿条、14px 阅读排版）、`AgentTimeline`（Emoji → Lucide 图标）、`Sender`（修复停止按钮可见性、统一中英文案）、`EmptyChatView`（引导卡 + 未配置 Token 直达设置条） | `#19`（彻底闭环）<br>`#31`（UI 引导）<br>`#35`（彻底闭环） | 1440px 与 375px 双端截图验收；无横向滚动；Keyboard Tab/Esc 通畅 |
| **Wave 3：设置页体系与存量治理收敛** | ① `GeneralSettingsPage` 融入主题切换 + 统一卡片排版<br>② `ProviderWorkbench` 适配语义 Dark 变量 + `#29` 模型行 `⋯` 折叠动作栏<br>③ `McpsPage` / `PluginsPage` / `SkillsPage` / `ToolsPage` 全面切换统一 `Toolbar + Card + Switch + Badge + EmptyState + Skeleton + ConfirmDialog`（替换全部 4 处原生 `confirm()`，去除 `ToolsPage` 重复开关与 45 处硬编码色板，适配 375px 纵向卡片） | `#27`（彻底闭环）<br>`#29`（彻底闭环） | 全局零 `confirm()` / `window.confirm()`；4 个管理页视觉与 375px 行为完全一致 |
