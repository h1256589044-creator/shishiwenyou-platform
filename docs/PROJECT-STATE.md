# 石室文游 - 项目状态快照
> 生成时间: 2026-05-04
> 生成方式: 自动考古扫描

## 一、项目架构总览

```mermaid
flowchart TB
    subgraph Frontend["前端 (public/)"]
        INDEX["index.html<br/>首页/游戏目录"]
        PLAY["play.html<br/>游戏播放页"]
        SETTINGS["settings.html<br/>玩家设置"]
        ADMIN["admin.html<br/>管理后台"]
        WORKSHOP["workshop.html<br/>创作者工坊"]
        CREATOR_LOGIN["creator-login.html<br/>创作者登录"]

        APP_JS["app.js<br/>公共逻辑/认证/钱包"]
        BRIDGE["bridge.js<br/>游戏SDK/Fetch拦截"]
        OVERLAY["overlay.js<br/>浮窗(API+Bug)"]
        ADMIN_JS["admin.js<br/>后台管理"]
        WS_JS["workshop.js<br/>文字游戏工坊"]
        WS_AVG_JS["workshop-avg.js<br/>AVG视觉小说工坊"]
    end

    subgraph Backend["后端"]
        SERVER["server.js<br/>Express 5 路由层<br/>1384行"]
        DB["db.js<br/>数据库CRUD层<br/>1149行"]
        BUILD["build-game.js<br/>文字游戏HTML生成器"]
        BUILD_AVG["build-avg-game.js<br/>AVG HTML导出器"]
    end

    subgraph Storage["存储"]
        SQLITE["data/platform.db<br/>SQLite (sql.js)"]
        COVERS["storage/covers/"]
        GAMES["storage/games/"]
        AVG_ASSETS["storage/avg/<br/>characters/ scenes/"]
    end

    SERVER --> DB
    DB --> SQLITE
    SERVER --> BUILD
    SERVER --> BUILD_AVG
    PLAY --> BRIDGE
    BRIDGE -->|"拦截LLM请求"| SERVER
    WS_JS --> SERVER
    WS_AVG_JS --> SERVER
    ADMIN_JS --> SERVER
    APP_JS --> SERVER
    OVERLAY --> SERVER
    SERVER --> GAMES
    SERVER --> COVERS
    SERVER --> AVG_ASSETS
```

### 模块调用关系

- `server.js` 导入 `db.js` 的所有 CRUD 函数 + `build-game.js` 的 `buildGameHtml()`
- `workshop.html` 同时加载 `workshop.js`（文字游戏）和 `workshop-avg.js`（视觉小说），通过 `Workshop` / `WorkshopAvg` 两个 IIFE 暴露接口
- `bridge.js` 被自动注入到 `/game-content/:slug/:file` 路由返回的游戏 HTML `<head>` 中，拦截对 LLM 域名的 fetch 重定向到平台代理

## 二、数据库 Schema

共 **17 张表**（含 sqlite_sequence）：

| 表名 | 主键 | 关键字段 | 用途 |
|------|------|----------|------|
| `wallets` | id (TEXT/UUID) | credits(50), secret, user_id | 匿名钱包 |
| `games` | id (AUTO) | slug(UNIQUE), title, status, tags(JSON), cover_path, entry_path | 游戏列表 |
| `api_providers` | id (AUTO) | name(UNIQUE), type(chat/image/tts/video), base_url, model, api_key_encrypted, cost_per_call | API供应商 |
| `wallet_api_keys` | id (AUTO) | wallet_id(FK), provider_type, api_key_encrypted, base_url, model | 玩家自接API |
| `api_logs` | id (AUTO) | wallet_id, provider_name, api_type, credits_used | 调用日志 |
| `bugs` | id (AUTO) | game_slug, bug_type, description, ai_analysis, status | Bug报告 |
| `recharge_keys` | id (AUTO) | key_code(UNIQUE), credits, used_by, used_at | 充值密钥 |
| `creators` | id (AUTO) | username(UNIQUE), password_hash, display_name | 创作者账号 |
| `creator_projects` | id (AUTO) | creator_id(FK), name, description, worldbook_data(JSON), rules_data(JSON), project_type, status | 创作者项目 |
| `avg_characters` | id (AUTO) | project_id(FK), name, personality, color, portrait_path, expressions(JSON), sort_order | AVG角色 |
| `avg_scenes` | id (AUTO) | project_id(FK), name, description, image_path, variants(JSON), sort_order | AVG场景 |
| `avg_chapters` | id (AUTO) | project_id(FK), name, sort_order | AVG章节 |
| `avg_beats` | id (AUTO) | chapter_id(FK), project_id(FK), beat_type, data(JSON), sort_order | AVG节拍 |
| `users` | id (AUTO) | email(UNIQUE), password_hash, wallet_id, invite_code_id, status | 注册用户 |
| `invite_codes` | id (AUTO) | code(UNIQUE), max_uses, used_count, expires_at, enabled | 邀请码 |
| `user_sessions` | id (AUTO) | user_id, session_token(UNIQUE), device_label, ip_address, last_active | 用户会话 |

### 表关系
- `wallets.user_id` → `users.id`
- `wallet_api_keys.wallet_id` → `wallets.id`
- `creator_projects.creator_id` → `creators.id`
- `avg_characters/scenes/chapters.project_id` → `creator_projects.id`
- `avg_beats.chapter_id` → `avg_chapters.id`
- `avg_beats.project_id` → `creator_projects.id`
- `user_sessions.user_id` → `users.id`
- `users.invite_code_id` → `invite_codes.id`

## 三、API 路由清单

### 页面路由
| 方法 | 路径 | 功能 |
|------|------|------|
| GET | `/` | 首页 |
| GET | `/play/:slug` | 游戏播放页 |
| GET | `/settings` | 玩家设置页 |
| GET | `/admin` | 管理后台 |
| GET | `/workshop` | 创作者工坊（需creatorPageAuth） |
| GET | `/creator-login` | 创作者登录页 |
| GET | `/game-content/:slug/:file` | 游戏内容（注入bridge.js） |
| GET | `/health` | 健康检查 |

### 公共 API
| 方法 | 路径 | 功能 |
|------|------|------|
| POST | `/api/wallet/create` | 创建钱包（限速） |
| GET | `/api/wallet/:id` | 查询钱包余额 |
| POST | `/api/wallet/redeem` | 兑换充值密钥 |
| GET | `/api/games` | 游戏列表 |
| GET | `/api/games/:slug` | 单游戏详情 |
| POST | `/api/proxy` | 文本LLM代理（限速） |
| POST | `/api/proxy/image` | 生图代理（限速） |
| POST | `/api/bugs` | 提交Bug |
| GET | `/api/providers` | 供应商列表（公开） |
| GET | `/api/wallet/:walletId/api-keys` | 查看自接API |
| POST | `/api/wallet/:walletId/api-keys` | 设置自接API |
| DELETE | `/api/wallet/:walletId/api-keys/:type` | 删除自接API |

### 用户认证 API
| 方法 | 路径 | 功能 |
|------|------|------|
| POST | `/api/auth/register` | 注册（需邀请码） |
| POST | `/api/auth/login` | 登录 |
| POST | `/api/auth/logout` | 注销 |
| GET | `/api/auth/me` | 当前用户信息（需userAuth） |
| GET | `/api/auth/sessions` | 列出会话（需userAuth） |
| DELETE | `/api/auth/sessions/:id` | 删除会话（需userAuth） |

### 管理员 API（Basic Auth）
| 方法 | 路径 | 功能 |
|------|------|------|
| GET | `/api/admin/stats` | 仪表盘统计 |
| GET | `/api/admin/games` | 游戏列表 |
| POST | `/api/admin/games` | 上传游戏（multipart） |
| PUT | `/api/admin/games/:slug` | 更新游戏 |
| DELETE | `/api/admin/games/:slug` | 删除游戏 |
| GET | `/api/admin/bugs` | Bug列表 |
| PUT | `/api/admin/bugs/:id/status` | 更新Bug状态 |
| GET | `/api/admin/providers` | 供应商列表 |
| POST | `/api/admin/providers` | 添加供应商 |
| PUT | `/api/admin/providers/:id` | 更新供应商 |
| DELETE | `/api/admin/providers/:id` | 删除供应商 |
| GET | `/api/admin/recharge-keys` | 充值密钥列表 |
| POST | `/api/admin/recharge-keys/generate` | 生成密钥 |
| GET | `/api/admin/invite-codes` | 邀请码列表 |
| POST | `/api/admin/invite-codes/generate` | 生成邀请码 |
| PUT | `/api/admin/invite-codes/:id` | 更新邀请码 |
| DELETE | `/api/admin/invite-codes/:id` | 删除邀请码 |
| GET | `/api/admin/users` | 用户列表 |
| PUT | `/api/admin/users/:id/status` | 更改用户状态 |
| GET | `/api/admin/creator-projects` | 创作者项目列表 |
| PUT | `/api/admin/creator-projects/:id/status` | 更改项目状态 |
| DELETE | `/api/admin/creator-projects/:id` | 删除创作者项目 |

### 创作者 API（JWT Bearer）
| 方法 | 路径 | 功能 |
|------|------|------|
| POST | `/api/creator/register` | 创作者注册 |
| POST | `/api/creator/login` | 创作者登录 |
| GET | `/api/creator/projects` | 项目列表 |
| POST | `/api/creator/projects` | 创建项目 |
| GET | `/api/creator/projects/:id` | 查询项目 |
| PUT | `/api/creator/projects/:id` | 更新项目 |
| DELETE | `/api/creator/projects/:id` | 删除项目 |
| POST | `/api/creator/projects/:id/upload` | 上传游戏文件 |
| POST | `/api/creator/projects/:id/publish` | 发布项目 |

### AVG 视觉小说 API（JWT Bearer）
| 方法 | 路径 | 功能 |
|------|------|------|
| GET | `/api/creator/projects/:id/avg/characters` | 角色列表 |
| POST | `/api/creator/projects/:id/avg/characters` | 创建角色 |
| PUT | `/api/creator/avg/characters/:charId` | 更新角色 |
| DELETE | `/api/creator/avg/characters/:charId` | 删除角色 |
| POST | `/api/creator/avg/characters/:charId/upload-portrait` | 上传立绘 |
| POST | `/api/creator/avg/characters/:charId/upload-expression` | 上传表情 |
| POST | `/api/creator/avg/characters/:charId/generate-portrait` | AI生成立绘 |
| GET | `/api/creator/projects/:id/avg/scenes` | 场景列表 |
| POST | `/api/creator/projects/:id/avg/scenes` | 创建场景 |
| PUT | `/api/creator/avg/scenes/:sceneId` | 更新场景 |
| DELETE | `/api/creator/avg/scenes/:sceneId` | 删除场景 |
| POST | `/api/creator/avg/scenes/:sceneId/upload-image` | 上传场景图 |
| POST | `/api/creator/avg/scenes/:sceneId/generate-image` | AI生成场景图 |
| GET | `/api/creator/projects/:id/avg/chapters` | 章节列表 |
| POST | `/api/creator/projects/:id/avg/chapters` | 创建章节 |
| PUT | `/api/creator/avg/chapters/:chapterId` | 更新章节 |
| DELETE | `/api/creator/avg/chapters/:chapterId` | 删除章节 |
| GET | `/api/creator/avg/chapters/:chapterId/beats` | 节拍列表 |
| POST | `/api/creator/avg/chapters/:chapterId/beats` | 创建节拍 |
| PUT | `/api/creator/avg/beats/:beatId` | 更新节拍 |
| DELETE | `/api/creator/avg/beats/:beatId` | 删除节拍 |
| PUT | `/api/creator/avg/chapters/:chapterId/beats/reorder` | 节拍排序 |
| POST | `/api/creator/projects/:id/avg/export` | 导出AVG为HTML |

## 四、已完成模块 ✅

### 1. 玩家系统
- **文件**: `db.js`(钱包CRUD), `server.js`(钱包路由), `public/js/app.js`(前端认证)
- **现状**: 匿名钱包（UUID+secret双重认证）、50积分初始、充值密钥兑换、自接API密钥、邮箱注册（邀请码制）、多设备登录（最多4台）、并发IP检测自动停用

### 2. 游戏系统
- **文件**: `data/seed-games.json`(7个游戏种子), `server.js`(游戏路由), `public/js/bridge.js`(SDK)
- **现状**: 7个游戏（灰鸦城、元老院之影、霍格沃茨、亵渎之窗、天命之人、霜中回响、星渊契约）、标签过滤、iframe加载 + bridge.js自动注入

### 3. API 代理
- **文件**: `server.js` 第277-445行
- **现状**: 文本对话代理(`/api/proxy`)、生图代理(`/api/proxy/image`)、积分扣费/退款、速率限制、多供应商支持

### 4. 管理后台
- **文件**: `public/pages/admin.html`, `public/js/admin.js`
- **现状**: 仪表盘统计、游戏上传/上下架、供应商管理（按类型分组）、Bug中心、充值密钥生成、邀请码管理、用户管理、**创作者项目审核**

### 5. 创作者工坊（文字游戏）
- **文件**: `public/pages/workshop.html`, `public/js/workshop.js`, `build-game.js`
- **现状**: 注册/登录(JWT)、项目CRUD、世界书编辑器（10种position）、数值养成体系编辑器、AI辅助生成世界书条目、预览试玩、导出HTML、文件上传、直接发布到平台

### 6. AVG 视觉小说工坊
- **文件**: `public/js/workshop-avg.js`(945行), `build-avg-game.js`(572行), `workshop.html`(AVG编辑区)
- **现状**: 角色管理（立绘/表情/AI生图）、场景管理（背景/变体/AI生图）、剧情编辑器（章节→节拍：旁白/对话/选择/转场）、AVG播放引擎（打字机/场景切换/角色进出/存读档/自动快进）、导出单HTML + 发布

### 7. 用户注册系统
- **文件**: `server.js`(auth路由), `db.js`(user/invite/session CRUD), `public/pages/settings.html`
- **现状**: 邮箱+密码注册、邀请码验证、JWT会话、4设备限制、并发IP检测

### 8. 前台UI
- **文件**: `public/pages/index.html`, `public/css/platform.css`, `public/js/app.js`
- **现状**: 首页游戏目录 + 新手引导弹窗、昼夜主题切换、粒子动画

### 9. 测试
- **文件**: `tests/platform.test.js` (533行)
- **现状**: 13个 describe 块、55+ 个测试用例，覆盖钱包/充值/游戏/供应商/Bug/创作者/用户/邀请码/会话/统计/AVG角色/AVG场景/AVG章节节拍

## 五、半成品 / WIP 🚧

| 文件 | 行号 | 标记 | 内容 |
|------|------|------|------|
| `build-avg-game.js` | 437 | TODO | `// 如果有 goto，跳转（TODO：需要实现 beat id -> index 映射）` — AVG导出器中选项跳转功能未完成 |

**总结**: 项目代码中仅有 **1 个 TODO**，位于 AVG 导出器的选项跳转逻辑。当前选项（choice beat）可以设置 goto 目标，但导出时的运行时跳转逻辑尚未实现 beat id 到 index 的映射。

## 六、最近改动摘要

项目仅有 **2 次提交**：
1. `030f51e` — 初始提交：石室文游平台 v1.0
2. `c944e6f` — v0.3.0: 用户注册系统 + 邀请码管理 + 用户管理

**工作树中存在大量未提交改动**（+1692行/-208行），内容为**阶段 B 完整实现**：AVG 视觉小说创作工坊 + 管理后台创作者项目审核 + 文件上传功能。

## 七、未提交的变更

### 已修改文件（8个）
| 文件 | 变更量 | 内容 |
|------|--------|------|
| `CLAUDE.md` | +30/-5 | 新增 AVG 相关文档、中文交流要求、更新已完成功能列表 |
| `db.js` | +325 | 新增 AVG 4张表建表 + project_type列 + listAllProjects + 全部 AVG CRUD 函数（248行新增） |
| `server.js` | +430 | 新增 AVG 所有 API 路由 + 管理员创作者项目审核路由 + 文件上传路由 |
| `public/js/admin.js` | +66 | 新增创作者项目审核面板逻辑（loadCreatorProjects, setProjectStatus, deleteCreatorProjectConfirm） |
| `public/js/workshop.js` | +136/-72 | 项目类型分支（文字游戏 vs 视觉小说）、文件上传功能、AVG 模式切换 |
| `public/pages/admin.html` | +17 | 新增"创作者项目"标签页 + 筛选/表格 HTML |
| `public/pages/workshop.html` | +235 | 新增 AVG 编辑器全部 HTML 结构 + CSS 样式 |
| `tests/platform.test.js` | +661/-172 | 完全重写：13模块55用例（含 AVG 角色/场景/章节/节拍测试） |

### 新增未跟踪文件（2个）
| 文件 | 行数 | 内容 |
|------|------|------|
| `build-avg-game.js` | 572行 | AVG 视觉小说 HTML 导出构建器（完整播放引擎：打字机、场景切换、角色进出、存读档、自动快进） |
| `public/js/workshop-avg.js` | 945行 | AVG 视觉小说工坊前端逻辑（角色/场景/剧情编辑器 + AI生图 + 预览 + 发布） |

### 变更状态判断
这些改动是**完整的阶段 B 实现**，功能代码已写完，CLAUDE.md 已更新标记为"已完成"。尚未 commit 可能是因为上个窗口异常退出。**可以安全提交**。

## 八、潜在风险

### 1. 大量代码未提交 ⚠️
+1692 行改动处于工作树中未暂存状态。若误执行 `git checkout .` 或 `git clean` 将丢失全部阶段 B 代码。**建议立即提交**。

### 2. 孤立脚本文件
- `scripts/fix-wallet-secret.js` — 一次性迁移脚本（为钱包添加 secret 字段），已执行完毕，可视为历史工具
- `scripts/fix-xss.js` — 一次性 XSS 修复脚本

这些脚本不在正常运行流程中，不影响功能，但也未被 gitignore。

### 3. AVG 导出器 goto 跳转未实现
`build-avg-game.js:437` 的 TODO 表明：当 AVG 游戏中使用"选择"节拍并设置 goto 跳转时，导出的 HTML 不会正确跳转到目标节拍。这是阶段 B 唯一的功能缺口。

### 4. package.json 版本号滞后
`package.json` 中 `version: "0.2.0"`，但最新提交已标记 v0.3.0，且工作树中是阶段 B（应为 v0.4.0+）。

### 5. 硬编码凭据（开发环境）
- `server.js:55` — `ADMIN_PASS = 'shishi2026'`（开发默认值，通过 .env 覆盖）
- `JWT_SECRET = 'shishiwenyou-dev-secret'`（同上）
- 这些是 fallback 值，.env 文件未被跟踪（正确），但部署时必须设置环境变量

### 6. CRLF 换行符混杂
git diff 显示多个文件有 `LF will be replaced by CRLF` 警告（workshop.js, admin.html, workshop.html, test.js）。Windows 开发环境正常现象，但可能导致 diff 噪音。

### 7. 数据库文件二进制
`data/platform.db` 是 git 未跟踪的二进制文件（正确）。修改表结构后需删除重建。当前数据库 schema 与代码中的 CREATE TABLE 一致。
