# 前端代码审计报告

> 生成时间：2026-05-04
> 扫描范围：`public/js/*.js`（6 个文件）+ `public/pages/*.html`（6 个文件）
> 总计：5310 行代码

---

## 1. JS 文件清单

| 文件名 | 暴露的全局对象/函数 | 主要功能 | 行数 |
|--------|---------------------|----------|------|
| `app.js` | `getUserToken()`, `isLoggedIn()`, `getCurrentUser()`, `initUser()`, `userLogin()`, `userRegister()`, `userLogout()`, `updateTopbarAuth()`, `initWallet()`, `getWalletId()`, `initTheme()`, `updateThemeBtn()`, `initParticles()` | 前台公共基础层：用户认证（JWT）、匿名钱包管理、昼夜主题切换、Canvas 粒子动画 | 238 |
| `bridge.js` | `window.fetch`（覆写）、`window.__SHISHI_BRIDGE_LOADED__` | 游戏 SDK / Fetch 拦截器：劫持对已知 LLM 域名的 fetch 请求，重定向到平台代理 `/api/proxy` 或 `/api/proxy/image` | 145 |
| `overlay.js` | `initOverlay(gameSlug)` | 游戏页浮窗系统：API 模型选择面板 + Bug 提交面板 | 111 |
| `admin.js` | `adminCredentials`(let), `adminFetch()`, `loadStats()`, `loadAllData()`, `loadGames()`, `toggleGame()`, `loadProviders()`, `editProvider()`, `toggleProvider()`, `deleteProviderConfirm()`, `loadBugs()`, `updateBug()`, `loadKeys()`, `loadInvites()`, `toggleInvite()`, `deleteInviteConfirm()`, `loadUsers()`, `toggleUserStatus()`, `loadCreatorProjects()`, `setProjectStatus()`, `deleteCreatorProjectConfirm()`, 及常量 `PROVIDER_TYPE_MAP`, `PROVIDER_TYPE_ORDER`, `PROVIDER_TYPE_COLORS` | 管理后台全部逻辑：仪表盘统计、游戏上架/下架/上传、API 供应商 CRUD（按类型分组）、Bug 中心、充值密钥生成、邀请码管理、用户管理、创作者项目审核 | 548 |
| `workshop.js` | `Workshop`（IIFE 模块，暴露约 30+ 方法） | 创作者工坊（文字游戏）：项目 CRUD、世界书编辑器（分组/展开/条目 CRUD/导入导出/服务器同步/AI 辅助生成）、数值养成体系编辑器（属性/触发器/战斗公式/面板格式）、预览试玩（含流式 AI 对话）、导出 HTML、发布到平台、游戏文件上传 | 1397 |
| `workshop-avg.js` | `WorkshopAvg`（IIFE 模块，暴露约 25+ 方法） | AVG 视觉小说工坊：角色管理（立绘/表情上传/AI 生图）、场景管理（背景/变体/AI 生图）、剧情编辑器（章节→节拍：旁白/对话/选择/转场）、AVG 预览（iframe）、导出单 HTML、发布到平台 | 945 |

---

## 2. HTML 页面清单

| 文件名 | 引用的 JS 文件 | 引用的 CSS 文件 | 页面功能 | 行数 |
|--------|---------------|----------------|----------|------|
| `index.html` | `app.js` + 内联脚本 | `platform.css` | 首页：Hero 区、统计条、游戏目录（卡片网格 + 标签过滤）、新手引导弹窗 | 229 |
| `play.html` | `app.js`, `overlay.js` + 内联脚本 | `platform.css` | 游戏播放页：iframe 加载游戏、顶部工具栏、全屏按钮、浮窗面板（API 选择 + Bug 提交） | 124 |
| `settings.html` | `app.js` + 内联脚本（~330 行） | `platform.css` | 玩家设置页：账号登录/注册、钱包管理（余额/导出/导入）、充值密钥兑换、文本 API 配置（含预设 + 测试）、生图 API 配置、已保存密钥列表、平台供应商列表 | 550 |
| `admin.html` | `app.js`, `admin.js` | `platform.css` | 管理后台：Basic Auth 登录遮罩 + 8 个标签页（仪表盘/游戏/API/Bug/密钥/邀请码/用户/创作者项目） | 190 |
| `workshop.html` | `app.js`, `workshop.js`, `workshop-avg.js` + 内联脚本 | `platform.css` + 内联 `<style>`（约 200 行工坊专用样式） | 创作者工坊：项目列表视图 + 文字游戏编辑视图（世界书/数值/预览/发布/上传）+ AVG 编辑视图（角色/场景/剧情/预览/发布） | 692 |
| `creator-login.html` | `app.js` + 内联脚本 | `platform.css` | 创作者登录/注册页：用户名+密码认证，登录后跳转工坊 | 141 |

---

## 3. 页面间引用关系

```
首页 (index.html)
  ├── → 游戏卡片点击 → /play/{slug}  (play.html)
  ├── → 顶栏「设置」→ /settings  (settings.html)
  └── → 顶栏「登录/注册」→ /settings#auth

设置页 (settings.html)
  ├── → 顶栏「游戏」→ /  (index.html)
  └── → 新手引导中引用 → /settings

游戏页 (play.html)
  ├── → ← 返回按钮 → /  (index.html)
  ├── → 浮窗「管理 API 密钥」→ /settings
  └── → iframe → /game-content/{slug}/index.html（bridge.js 自动注入）

管理后台 (admin.html)
  ├── → 顶栏「前台」→ /  (index.html)
  └── （独立页面，无跳转到工坊）

创作者登录 (creator-login.html)
  ├── → 顶栏「首页」→ /  (index.html)
  ├── → 登录/注册成功 → /workshop  (workshop.html)
  └── → 已登录自动跳转 → /workshop

创作者工坊 (workshop.html)
  ├── → 未登录提示 → /creator-login  (creator-login.html)
  └── → 退出登录 → location.reload()（回到未登录状态）
```

**导航关系总结**：
- 首页是入口，向下分发到游戏页和设置页
- 管理后台和创作者工坊是两个独立的后台入口，互不关联
- 创作者体系有独立的认证流（JWT），与玩家体系的用户认证（也是 JWT）分离
- 游戏页通过 iframe 隔离游戏内容，bridge.js 由服务端注入（非前端加载）

---

## 4. CDN 依赖清单

**当前项目没有引用任何 CDN 外部库。**

所有页面仅引用本地资源：
- CSS：`/public/css/platform.css`
- JS：`/public/js/app.js`、`/public/js/admin.js`、`/public/js/overlay.js`、`/public/js/workshop.js`、`/public/js/workshop-avg.js`

无 jQuery、无 Bootstrap、无 React/Vue、无字体 CDN、无图标库。完全零外部依赖的原生实现。

---

## 5. 前端架构模式

### 5.1 模块化方式

采用两种模式并存：

| 模式 | 使用文件 | 说明 |
|------|----------|------|
| **全局函数直接暴露** | `app.js`, `admin.js`, `overlay.js` | 函数直接定义在全局作用域，HTML 内联脚本和 `onclick` 属性直接调用 |
| **IIFE 模块模式** | `workshop.js`→`Workshop`, `workshop-avg.js`→`WorkshopAvg` | 用立即执行函数封装私有状态，返回公开 API 对象。HTML 中通过 `Workshop.xxx()` / `WorkshopAvg.xxx()` 调用 |
| **自执行 IIFE（无导出）** | `bridge.js` | 纯副作用模块，覆写 `window.fetch`，仅设置 `window.__SHISHI_BRIDGE_LOADED__` 标记 |

### 5.2 状态管理

- **无集中式状态管理**，各模块自行维护内部状态
- `app.js`：用户/钱包状态存于 `localStorage`，每次页面加载时通过 API 验证
- `workshop.js`：项目/世界书/规则数据保存在 IIFE 闭包变量中（`_currentProject`, `_worldbookEntries`, `_rulesData` 等），通过 `_wbDirty`/`_rulesDirty` 标记脏数据
- `workshop-avg.js`：角色/场景/章节/节拍数据同样保存在闭包变量中
- `admin.js`：状态极少，`adminCredentials` 是唯一持久状态

### 5.3 通信机制

| 通信方式 | 使用场景 |
|----------|----------|
| `localStorage` | 跨页面共享钱包 ID/密钥、用户 token、创作者 token、主题偏好、新手引导状态、选中供应商 |
| `postMessage` | 父页面 (play.html) → 游戏 iframe：传递钱包凭证和供应商 ID |
| `fetch` API | 所有服务端通信，无 WebSocket/SSE（预览试玩中的流式响应也是通过 fetch + ReadableStream） |
| DOM 事件 | 内联 `onclick` 属性 + `element.onclick` 赋值 + `addEventListener`，三种方式混用 |

### 5.4 认证体系

三套并行的认证系统：

| 身份 | 认证方式 | 存储 | Token Key |
|------|----------|------|-----------|
| 玩家（匿名） | UUID 钱包 ID | `localStorage` | `shishi_wallet_id`, `shishi_wallet_secret` |
| 玩家（注册） | JWT Bearer | `localStorage` | `shishi_user_token`, `shishi_user` |
| 创作者 | JWT Bearer | `localStorage` | `shishi_creator_token`, `shishi_creator` |
| 管理员 | Basic Auth | 内存变量 `adminCredentials` | 仅会话内有效 |

### 5.5 渲染模式

- 纯命令式 DOM 操作，大量使用 `innerHTML` 拼接 HTML 字符串
- 部分位置有 `esc()` HTML 转义函数防 XSS（`settings.html`, `workshop-avg.js`）
- `admin.js` 的表格渲染直接拼接用户输入到 HTML，存在潜在 XSS 风险点（如供应商名称、Bug 描述）

---

## 6. 关键发现（Live2D 集成参考）

### 6.1 Canvas 使用情况

当前 Canvas 仅用于**粒子动画**（`app.js` 的 `initParticles()`）：

- 使用 `2d` 上下文（非 WebGL）
- 画布 ID 固定为 `#particles`，占满整个视口
- 40 个粒子，`requestAnimationFrame` 循环绘制
- 每帧 `clearRect` 全清 + 重绘所有粒子
- 颜色取自 CSS 变量 `--ac` 和 `--particleAlpha`
- 出现在 3 个页面：`index.html`、`settings.html`、`creator-login.html`
- `admin.html`、`workshop.html`、`play.html` 无粒子 Canvas

**关键结论**：粒子 Canvas 和 Live2D Canvas 不会冲突，因为它们可以用不同的 Canvas 元素。但需注意：
- 如果 Live2D 使用 WebGL 上下文，同一 Canvas 无法同时有 2d 和 WebGL 上下文
- 粒子 Canvas 是全屏背景层，Live2D Canvas 应作为独立层叠加

### 6.2 iframe 隔离模型

游戏内容通过 `<iframe sandbox="allow-scripts allow-popups allow-forms">` 加载：

- bridge.js 由服务端在 `/game-content/:slug/:file` 路由中注入到游戏 HTML 的 `<head>`
- iframe 通过 `postMessage` 接收钱包凭证
- sandbox 属性**不包含** `allow-same-origin`（play.html 中），但 workshop.html 的 AVG 预览 iframe **包含** `allow-same-origin`
- 如果 Live2D 需要在游戏 iframe 内运行，需要考虑 sandbox 限制（特别是 WebGL 和资源加载）

### 6.3 资源加载模式

- **图片**：封面通过 `/storage/covers/xxx` 路径、游戏文件通过 `/storage/games/xxx/index.html`
- **AVG 素材**：角色立绘和场景背景通过 `/storage/avg/characters/{pid}/{cid}/` 和 `/storage/avg/scenes/{pid}/{sid}/` 路径
- **文件上传**：使用 `FormData` + `fetch`，服务端保存到 `storage/` 目录
- **无预加载机制**、无 Service Worker、无资源缓存策略
- Live2D 模型文件（.moc3、纹理等）可复用现有的 `/storage/` 目录结构和 FormData 上传模式

### 6.4 动画系统

当前仅有两种动画：

1. **粒子动画**：`requestAnimationFrame` 循环（`app.js`）
2. **CSS 动画**：`fadeUp`（弹窗淡入）、`sealIn`（印章旋入），定义在 `platform.css`

无 Web Animations API、无 GSAP、无第三方动画库。Live2D 的动画循环可以独立运行自己的 `requestAnimationFrame`。

### 6.5 Blob / FileReader 使用

`workshop.js` 中大量使用 Blob 和 FileReader：
- 世界书/规则的 JSON 导入导出（`new Blob` + `URL.createObjectURL`）
- 游戏 HTML 导出（Blob 下载）
- 文件导入（FileReader 读取 JSON）

这些模式可以直接复用于 Live2D 模型文件的导入导出。

### 6.6 内联样式 vs CSS 文件

- `workshop.html` 包含约 200 行内联 `<style>` 工坊专用样式
- `settings.html` 大量使用行内 `style` 属性
- 如果 Live2D 编辑器需要大量专用样式，建议参考 workshop.html 的做法：在 HTML 中用 `<style>` 块而非新建 CSS 文件，保持零构建步骤的架构

### 6.7 localStorage 键名汇总

| 键名 | 用途 | 使用位置 |
|------|------|----------|
| `shishi_wallet_id` | 钱包 UUID | app.js, play.html, overlay.js |
| `shishi_wallet_secret` | 钱包密钥 | app.js, play.html |
| `shishi_user_token` | 用户 JWT | app.js |
| `shishi_user` | 用户信息 JSON | app.js |
| `shishi_creator_token` | 创作者 JWT | creator-login.html, workshop.html |
| `shishi_creator` | 创作者信息 JSON | creator-login.html, workshop.html |
| `shishi_theme` | 主题偏好 (day/night) | app.js |
| `shishi_guide_done` | 新手引导完成标记 | index.html |
| `shishi_selected_provider` | 选中的供应商 ID | overlay.js, play.html |

Live2D 相关状态（如角色模型偏好、动画设置等）可在此命名空间下扩展，如 `shishi_live2d_*`。
