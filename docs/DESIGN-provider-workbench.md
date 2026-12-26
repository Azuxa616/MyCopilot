> **收编说明**：本文档已由全站统一现代 UI 设计体系规范 [`docs/DESIGN.md`](./DESIGN.md)（Issue `#38` / `#42`）正式收编。涉及全站色彩 Token、Dark Mode、排版、通用原语及窄宽模型行折叠规则，请一律以 `docs/DESIGN.md` 为唯一事实源；本文档作为 Provider 配置工作台（PR `#24`）历史专项细则留档参考。

# MyCopilot Provider 配置工作台升级 — L2 UI/UX 设计与交互规范（`DESIGN-provider-workbench.md`）

> **状态**：**L2 正式冻结（FROZEN · 负责人已于 2026-12-17 在 Orca Item #37 `e378` 拍板定稿）**
> **关联工单**：父 Epic `#21` · Wave 1 `#22`（目标仓库 `Azuxa616/MyCopilot` · 集成基线 `origin/dev` · 验证等级 `Tier 3`）
> **对齐契约**：`mycopilot-provider-l1-contract.md`（L1 冻结架构与 API 契约）
> **设计负责人**：`Prism (Designer)`

---

## 1. 原型与关键状态截图清单（交付件 1/5）

### 1.1 单文件可点击高保真 HTML 原型
- **绝对路径**：`C:/Users/22261/AppData/Local/Temp/mycopilot-provider-l2-design/mycopilot-provider-workbench-prototype.html`
- **内置能力**：零外部 CDN 依赖；顶栏一键切换三大目标界面（`模型服务工作台` / `通用设置` / `聊天页模型选择器`）、`☀️ Light / 🌙 Dark` 双主题、`中文 / EN` 双语，以及跨视图实时联动的状态存储（在工作台停用 Provider、修改全局默认模型或批量导入模型后，切到聊天页选择器即时生效）。

### 1.2 关键状态实机渲染截图
所有截图均由 Orca 内置浏览器在标准视口下实机采集，存放于 `C:/Users/22261/AppData/Local/Temp/mycopilot-provider-l2-design/screenshots/`：
1. `01-workbench-light.png`（`1440×900` Light）：主从双栏工作台全貌（左栏 5 种状态项 + 右上内联连接配置、API Key 掩码与一键清空、实时最终端点拼接透视条、草稿测通诊断 + 右下模型管理、全局默认星标、视觉 Tag 与对话测试冒烟结果气泡）。
2. `02-preset-picker-modal-light.png`（`1440×900` Light）：「+ 添加」触发的 **11 项主流云端与本地服务预设卡片弹窗**（含免强制 Key 标记与 Anthropic Wave 2 原生预告）。
3. `03-fetch-models-modal-dark.png`（`1440×900` Dark）：夜幕主题下的 **「从服务商拉取模型」批量导入弹窗**（展示实际请求 `GET .../models` 地址、搜索过滤、全选/反选、`已在列表中` 唯一索引去重禁用态、`建议：视觉` 自动匹配标签）。
4. `04-ollama-local-and-model-modal-dark.png`（`1440×900` Dark）：本机 `Ollama` 免 Key 状态（`未配置（本地/免鉴权服务可留空）` + `ECONNREFUSED` 本地端口诊断）及 **升级版 `ModelFormModal`**（新增 `contextWindow` / `maxOutputTokens` + 视觉三态手动锁 + `32×32` 纯色小图探测）。
5. `05-general-settings-light.png`（`1440×900` Light）：`/settings/general` 通用设置页（维持 `max-w-4xl` 容器，承接迁入的 `Auth Token` 凭证卡片并与 `问答卡片等待超时` 卡片统一排版）。
6. `06-chatshell-grouped-picker-light.png`（`1440×900` Light）：聊天页顶部自定义 **可搜索分组模型选择器 Popover**（按已启用 Provider 分组、展示 `视觉` 与 `默认` 标记、自动级联过滤已停用服务商/模型、底部直达配置入口）。

---

## 2. 信息层级、容器边界与减法红线（交付件 2/5）

### 2.1 `SettingsShell.tsx` 路由级容器分流规范
为同时满足主从双栏工作台的横向空间需求与存量设置页零回归，对 `SettingsShell.tsx` 的 `<main>` 容器做精确路由分流：

| 路由匹配 | `<main>` 样式 | 内部包裹层样式 | 说明 |
| --- | --- | --- | --- |
| `/settings/providers` 及 `/settings/providers/:id` | `flex-1 overflow-hidden bg-bg-elevated text-text-primary flex flex-col` | `w-full max-w-[1440px] h-full flex flex-col md:flex-row overflow-hidden` | 释放 `max-w-4xl` 与外层统一 `p-6`，让左栏列表与右栏详情各自独立纵向滚动 |
| `/settings/general`、`tools`、`skills`、`mcps`、`plugins` | `flex-1 overflow-y-auto bg-bg-elevated text-text-primary` | `max-w-4xl mx-auto p-6` | **100% 维持现状零改动** |

### 2.2 三级暖纸深度与主从双栏尺寸规范（`1440×900` 基准）
不依赖厚重阴影或渐变，直接复用 `MyCopilot` 暖纸色阶构建清晰的三栏视觉层级：
1. **设置一级导航栏（`SettingsShell aside`）**：宽 `240px`~`256px`（沿用现有 `w-64`），背景 `bg-bg-secondary`（`#F5F5F0`），右边框 `border-border-base`。
2. **工作台左栏（Provider Master List）**：宽 `312px`（`w-[300px] xl:w-[320px] shrink-0`），背景 `bg-bg-primary`（`#FAF9F6`），右边框 `border-border-base`。顶部固定搜索与「+ 添加」按钮，下方列表独立滚动。
3. **工作台右栏（Provider Detail Workbench）**：`flex-1 min-w-0 h-full overflow-y-auto p-6`，背景 `bg-bg-elevated`（`#FFFFFF`）。
   - **上半区（连接配置内联卡片）**：`rounded-xl border border-border-base bg-bg-primary`（`flex-shrink-0`，严禁被 Flex 容器纵向压缩裁切），默认收折低频高级项，确保在 `1440×900` 首屏同时完整露出「连接配置操作底栏（测试连通/保存）」与「下半区前 3~4 行模型列表」。
   - **下半区（模型管理同屏区）**：紧随连接卡片下方 `gap-5`，无需跳转二级页面即可完成拉取、手动添加、设默认、冒烟测试与行内启停。
4. **路由兼容规则**：
   - 访问 `/settings/providers` 时，默认自动选中列表第一项已启用（或第一项存量）Provider，并在右侧渲染详情（无任何 Provider 时右侧展示引导空状态卡片）；
   - 直访 `/settings/providers/:id`（例如从外部链接或历史书签进入）时，复用同一双栏工作台组件并自动定位高亮 `:id` 对应项；切换左栏项时同步 `navigate('/settings/providers/' + id, { replace: true })`。

### 2.3 多端响应式断点
- **Desktop (`>= 1024px`)**：完整展开 `设置分类栏 + Provider 列表左栏 + 右侧配置与模型详情`。
- **Compact / Tablet (`768px ~ 1023px`)**：设置导航栏窄化或折叠图标态，保留 `Provider 列表 (260px) + 右侧详情 (flex-1)`。
- **Mobile (`< 768px`)**：主从双栏转为单栏推拉钻取（默认显示 Provider 列表，点击任一项或新建预设后滑入详情视图，详情顶部显示 `← 返回服务商列表` 按钮；所有按钮与开关触控点击热区不小于 `40×40px`）。

### 2.4 五条减法与反心智负担红线
1. **砍掉二级详情页跳转与常规编辑弹窗**：原 `ProvidersPage` → `ProviderFormModal` + 跳转 `ProviderDetailPage` 三处割裂路径统一合并进主从双栏；选择预设后直接在右栏生成内联草稿并聚焦首个待填项（有默认 URL 时聚焦 `API Key`，自定义预设聚焦 `Base URL`）。
2. **砍掉与开关重复的文字状态徽章**：左栏 Provider 行与右栏 Model 行均提供**行内直接启停 `Switch`**，严禁在 `Switch` 旁再叠放一枚 `启用 / 禁用` 文字胶囊；停用项统一通过 `opacity-65` 与状态点置灰表达。
3. **坚持正向能力标签（只标「有什么」）**：模型行与聊天选择器内仅当 `vision === 'yes'` 时渲染 `视觉` 标签；`unknown` 与 `no` 不在行内刷屏展示负面徽章，三态仲裁与探测全部收口于 `ModelFormModal`。
4. **低频高级参数默认收折但外露非默认摘要**：`apiPathMode` 与 `extraHeaders` 收折于「高级连接设置」折叠面板内；一旦用户修改为 `exact` 或配置了非空 Header，折叠标题旁必须渲染摘要胶囊（如 `精确路径 · 2 个请求头`），防止隐式配置排障困难。
5. **全面禁用浏览器原生 `window.confirm()`**：删除 Provider 与删除 Model 必须走统一受控确认 Modal，明确告知级联影响（下属模型数、已绑定历史会话自动解绑但保留消息记录）。

---

## 3. 完整交互状态矩阵（交付件 3/5）

### 3.1 左栏（Provider Master List）
| 状态 | 视觉与交互表现 |
| --- | --- |
| **Default（未选中启用项）** | 透明底 + 品牌双字母缩略徽标 + 右下角连通健康圆点（绿 `ok` / 红 `error` / 灰 `idle`）+ 名称 + 协议 Badge（`openai` 蓝 / `ollama` 绿）+ `启用模型数/总模型数` + 右侧行内 `Switch`（点击 Switch 须 `stopPropagation`，仅切换启停不触发多余跳动）。 |
| **Selected（当前选中）** | `bg-bg-elevated` + `border-primary-400` + 左侧 `3px` 主色竖条指示；若当前右栏表单存在未保存改动，名称旁显示琥珀色圆点 `●`。 |
| **New Draft（新建未保存草稿）** | 从 11 项预设弹窗点选后插入列表顶部并自动选中，带虚线框 `新建草稿` 胶囊；未保存前切走或点「放弃草稿」自动移除该临时项。 |
| **Disabled（已停用）** | 整行 `opacity-65`，健康点置灰；右栏模型区顶部同步出现琥珀色级联提示条「当前服务商处于停用状态，其下属模型不会出现在聊天页顶部选择器中（附『立即启用』快捷按钮）」。 |
| **Empty（零服务商 / 搜索无结果）** | 搜索无结果展示轻量清除过滤提示；库内零服务商时左栏留白提示，右栏居中展示虚线引导卡与主按钮 `+ 添加服务商`（点击直开 11 项预设弹窗）。 |

### 3.2 右栏上半区（内联连接配置 & 实时 URL 预览 & 草稿测通）
| 模块 / 状态 | 视觉与交互规则 |
| --- | --- |
| **API Key 四态明确反馈** | 标题行右侧固定展示状态胶囊：<br>1. **已配置**：绿色胶囊 `已配置 (sk-p****9f2a)`（输入框留空代表保持原密钥，右侧提供 `清空 Key` 按钮）；<br>2. **未配置（需 Key 预设）**：琥珀色胶囊 `未配置`（修复旧版 `maskApiKey('') === '****'` 假阳性）；<br>3. **未配置（本地/免鉴权）**：当 `type === 'ollama'`、`requiresApiKey === false` 或 `localhost/127.0.0.1` 时显示中性灰胶囊 `未配置（本地/免鉴权服务可留空）`，保存与测通**绝不报错拦截**；<br>4. **待清空**：点击 `清空 Key` 后切换为 `待清空（保存后移除已有密钥）`（提交 `clearApiKey: true`，支持一键「撤销清空」）。 |
| **实时最终请求地址预览（Signature Element）** | 紧贴 `Base URL` 输入框下方，实时调用共享纯函数 `resolveProviderEndpoints(type, baseUrl, apiPathMode)` 渲染 `POST Chat` 与 `GET Models` 两行等宽地址：用户输入的基准前缀使用 `text-secondary`，自动补全/拼接的尾缀（如 `/chat/completions`、`/v1/models`、`/api/tags`）使用 `text-primary-600 font-semibold` 高亮区分，并在右上角回显命中规则（如 `已识别版本路径尾缀，直接拼接端点（免重复 /v1）`）。 |
| **自定义请求头 (`extraHeaders`)** | 最多 20 行 KV；实时校验 Header 名 `/^[A-Za-z0-9-]+$/` 并拦截 `Host` / `Connection` / `Content-Length` / `Transfer-Encoding` 等 hop-by-hop 头（红框 + 行内错误文案）；名称匹配 `/authorization|api[-_]?key|token|secret|cookie/i` 时自动切为密码掩码输入并提示 `🔒 敏感头（保存后自动脱敏回显）`。 |
| **保存前草稿测通 (`test-draft`)** | 无论新建草稿还是已存项修改了 URL/Key/Header，无需先点保存即可点击 `测试连通`（调用 `POST /api/providers/test-draft`，未改动脱敏字段时传 `providerId` 复用库内密钥）：<br>• **Loading**：按钮禁用显示 `探测中...`；<br>• **Success**：绿色诊断条 `✓ 138 ms · 连通正常` 并点亮左栏绿色健康点；<br>• **Error**：红色可读诊断条（区分 `401 鉴权失败`、`404 路径不存在—引导检查 apiPathMode`、`ECONNREFUSED 本地端口未启动`、`SSRF 策略拦截`）。 |
| **Dirty 保存守卫** | 无改动时 `重置修改` 与 `保存配置` 均置灰禁用；一旦表单变脏，顶栏出现 `● 未保存修改` 胶囊且底部操作按钮激活。 |

### 3.3 右栏下半区（模型管理同屏区 & 拉取导入 & 冒烟测试）
| 模块 / 状态 | 视觉与交互规则 |
| --- | --- |
| **批量拉取导入弹窗 (`FetchModelsModal`)** | 点击主按钮 `从服务商拉取模型` 打开（已保存项调 `/fetch-models`，未保存新建草稿调 `/fetch-models-draft`）：<br>• 副标题展示实际请求的 `GET .../models` 或 `/api/tags`；<br>• 支持关键词实时搜索、`隐藏已添加模型` 复选框、`全选可选` / `反选`；<br>• `alreadyAdded: true` 行置灰禁用勾选并标 `已在列表中`（配合后端 `(provider_id, name)` 唯一索引杜绝重复）；<br>• `suggestedVision === 'yes'` 行自动附带蓝色 `建议：视觉` 标签，导入后自动写入初始能力。 |
| **全局默认模型 (`default_model_id`)** | 当前全局默认模型行展示金色星标胶囊 `★ 全局默认`；其余已启用模型（且所属 Provider 已启用）在操作区提供 `设为默认` 按钮（调用 `PUT /api/settings/default-model`）。 |
| **行内对话冒烟测试 (`test-chat`)** | 点击模型行 `对话测试` 调用 `POST /api/models/:id/test-chat`（15s 超时，`maxTokens: 16`）：测试中按钮显示 `测试中...`，返回后在当前模型行内下方展开紧凑结果条（成功绿底 `✓ 214 ms · 回复预览："..."`，失败红底明确错误原因，右侧附 `✕` 关闭按钮）。 |
| **升级版 `ModelFormModal`** | 宽度 `500px`：包含 `模型标识 (name)`*、`显示名称 (displayName)`、双列并排 `上下文窗口 (contextWindow)` 与 `最大输出 (maxOutputTokens)` 数字输入，以及底部 `图片输入能力` 三态选择（`自动判定` / `支持（手动锁定）` / `不支持（手动锁定）`）+ `测试图片输入 (32×32 小图)` 探测按钮。 |

### 3.4 通用设置页（`/settings/general`）与聊天页选择器（`ChatShell`）
- **`GeneralSettingsPage.tsx`**：移除原 `ProvidersPage.tsx` 顶部的 `Auth Token` 区块，迁入 `/settings/general` 作为第一张标准卡片（含凭证状态胶囊 `已配置管理凭证 / 未配置凭证`、密码显隐眼睛按钮、`保存凭证` 与 `清除凭证`），下方并列现有的 `问答卡片等待超时` 卡片，两张卡片共享一致的圆角、内边距（`p-5`）与边框规范。
- **`ChatShell` 顶部自定义模型选择器 Popover**：
  - **Trigger**：展示 `Provider 名 / 模型显示名` + `视觉` 标签（若支持）+ `★`（若为全局默认）+ 下拉箭头；
  - **Popover (`w-[390px]`)**：顶部固定搜索框（支持搜模型名、模型 ID、Provider 名）→ 中部按**已启用 Provider** 分组渲染已启用模型（严格遵循 `p.enabled && m.enabled` 级联过滤）→ 底部固定状态栏展示可用总数与 `管理模型与服务商 →` 快捷跳转按钮；
  - **键盘无障碍**：支持 `↑` / `↓` 移动焦点项、`Enter` 选中切换、`Escape` 关闭浮层并归还焦点；
  - **新建会话默认策略**：新建会话（`NEW_SESSION_SENTINEL`）初始化时，优先自动选中 `GET /api/settings/default-model` 返回的 `modelId`，若为空则回退至列表首个可用模型；
  - **Empty 空状态**：当无任何启用模型时，Trigger 高亮琥珀色警示态 `⚠ 暂无可用模型 — 点击前往配置`，展开浮层与聊天区顶栏均提供一键跳转 `/settings/providers` 的主按钮。

---

## 4. 语义设计 Token 与核心中英文文案表（交付件 4/5）

### 4.1 语义颜色 Token 映射（严禁在组件内写死 Hex 色值）
所有组件一律使用 `apps/web/src/index.css` 中定义的 Tailwind v4 语义类（未来接入全局 Dark 主题时仅需切换 CSS 变量映射）：

| 语义角色 | Tailwind 语义类名 | Light 基准值 (`index.css`) | Dark 扩展参考值 | 典型适用位置 |
| --- | --- | --- | --- | --- |
| 一级导航与次级面板底 | `bg-bg-secondary` | `#F5F5F0` | `#1A2029` | `SettingsShell` 左栏、`Chat` 侧栏、卡片头尾栏 |
| 工作台主列表与内嵌卡底 | `bg-bg-primary` | `#FAF9F6` | `#14181F` | Provider 左栏列表底、连接配置卡、设置卡片底 |
| 代码/端点透视内凹底 | `bg-bg-tertiary` | `#EFEFEA` | `#222A36` | 实时 URL 拼接透视框、能力探测子面板、数量胶囊 |
| 主画布与浮层表面 | `bg-bg-elevated` | `#FFFFFF` | `#1D242F` | 工作台右栏画布、输入框、Modal、模型选择 Popover |
| 悬停反馈底 | `bg-bg-hover` | `#E5E5DE` | `#283241` | 导航项、按钮、下拉选项悬停 |
| 品牌主色 / 激活态 | `bg-primary-500` / `bg-primary-50` | `#4A90E2` / `#E8F2F8` | `#5B9BD5` / `rgba(91,155,213,0.15)` | 主按钮、Switch 开启态、`视觉` Tag、选中高亮底 |
| 文本三级阶梯 | `text-text-primary` / `secondary` / `tertiary` | `#2C3E50` / `#5A6C7D` / `#8B9AAB` | `#E6ECF2` / `#9FB0C2` / `#6E8094` | 标题与模型名 / 说明与附属名 / 占位符与辅助路径 |
| 边框三级阶梯 | `border-border-light` / `base` / `dark` | `#E5E5E5` / `#D5D5D0` / `#C5C5C0` | `#26303F` / `#303C4E` / `#415168` | 列表分割线 / 卡片与输入框外框 / 空态虚线框 |
| 连通成功 / 警告 / 错误 | `success` / `warning` / `error` | `#52C41A` / `#FAAD14` / `#FF4D4F` | 同色系高对比低饱和底 | 健康圆点、测通与冒烟结果条、默认模型星标、删除警示 |

### 4.2 核心交互与诊断文案对照表（拒绝暴露内部堆栈术语）
| 场景键 | 标准中文文案 (`zh-CN`) | 标准英文文案 (`en-US`) |
| --- | --- | --- |
| 新增预设入口 | `+ 添加` / `选择服务商预设` | `+ Add` / `Choose a Provider Preset` |
| API Key 空态（需鉴权） | `未配置` | `Not configured` |
| API Key 空态（本地免填） | `未配置（本地/免鉴权服务可留空）` | `Not configured (optional for local services)` |
| API Key 待清空 | `待清空（保存后移除已有密钥）` | `Pending clear (will remove on save)` |
| URL 预览规则（带版本号） | `已识别版本路径尾缀，直接拼接端点（免重复 /v1）` | `Version suffix detected — appending endpoints without extra /v1` |
| URL 预览规则（无版本号） | `未含版本路径，自动补全 /v1 标准前缀` | `No version suffix — auto-appending /v1 prefix` |
| 测通诊断：`auth` (401/403) | `鉴权失败 (401)：API Key 无效或已过期，请核对密钥` | `Auth failed (401): Invalid or expired API Key` |
| 测通诊断：`notfound` (404) | `路径不存在 (404)：请检查 Base URL，或在高级设置中切换路径模式` | `Endpoint not found (404): Check Base URL or switch API Path Mode` |
| 测通诊断：`network` (本地未启动) | `连接失败：本地服务端口未响应，请确认对应服务已启动` | `Connection refused: Local port unreachable — verify service is running` |
| 服务商停用级联提示 | `当前服务商处于停用状态，其下属模型不会出现在聊天页顶部选择器中。` | `This provider is disabled. Its models are hidden from the chat model selector.` |
| 拉取模型去重态 | `已在列表中` | `Already added` |
| 聊天页无模型引导 | `暂无可用模型 — 点击前往配置` | `No active models — Click to configure` |

---

## 5. 供 `Lens (Reviewer)` 与 `Stamp (Acceptance)` 复用的验收检查点（交付件 5/5）

1. **布局容器分流与首屏完整性（Visual & Layout Gate）**：
   - 在 `1440×900` 视口下访问 `/settings/providers` 及 `/settings/providers/:id` 时，呈现左列列表 + 右列「上连接配置、下模型列表」同屏双栏布局，连接配置卡底部操作栏绝不被 Flex 容器裁切；访问 `/settings/general`、`tools`、`skills`、`mcps`、`plugins` 时严格保持 `max-w-4xl mx-auto p-6` 单栏容器无回退；`Auth Token` 卡片已彻底从模型服务页迁入 `/settings/general`。
2. **11 项预设预填与实时最终端点预览一致性（URL Resolver Gate）**：
   - 点击「+ 添加」打开 11 项预设卡片弹窗；分别选择 `OpenAI` (`/v1`)、`智谱 GLM` (`/api/paas/v4`)、`Gemini 兼容` (`/v1beta/openai`)、`通义千问` (`/compatible-mode/v1`)、`Ollama` (`http://localhost:11434`) 及输入无版本后缀域名 `https://api.example.com`，界面下方的「实时最终请求地址预览」必须零延迟准确展示 `Chat` 与 `Models` 完整地址，且绝不出现 `/v1/v1` 或 `/v4/v1` 双重拼接；切换 `auto` / `exact` 模式实时同步。
3. **密钥真实状态、免 Key 本地放行与保存前草稿测通（Credential & Draft Test Gate）**：
   - 空密钥服务商必须显示 `未配置`（而非 `****` 或 `已配置`）；已有密钥支持点击 `清空 Key` 并在保存后真正清空；选择 `Ollama` / `LM Studio` / `自定义 OpenAI 兼容` 不填 API Key 即可直接保存并点击 `测试连通`（通过 `POST /api/providers/test-draft` 在未保存草稿态下返回延迟 ms 或明确可读的错误诊断）。
4. **远端模型去重导入、冒烟测试与无原生 `confirm()`（Model Ops Gate）**：
   - 点击「从服务商拉取模型」弹窗可搜索、全选/反选，已存在模型必须标为 `已在列表中` 且不可重复勾选，匹配目录的多模态模型自动带 `建议：视觉` 标签；模型行点击「对话测试」在行内展示延迟与回复预览气泡；删除服务商或模型全部弹出受控确认 Modal（全局零 `window.confirm()` 调用）。
5. **启停级联门控与聊天页分组可搜索选择器（Cascade & ChatShell Gate）**：
   - 在工作台关闭任一 Provider 或单个 Model 的行内 `Switch` 后，切回聊天页顶部模型选择器 Popover，被停用服务商整组及被停用模型必须立即消失；选择器支持关键词搜索、显示 `视觉` 与 `默认` 标签；点击「新建对话」自动优先选中 `★ 全局默认` 模型；当全部模型停用或清空时，聊天页选择器展示无可用模型引导并可一键跳回 `/settings/providers`。
