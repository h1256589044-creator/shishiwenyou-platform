# 石室文游平台 — 开发遵循文档

---

## 工作方式（重要！）

**遇到明确任务时：**直接执行，不要反复确认。

**修改代码前：**先 Read 完整了解上下文，理解后再修改。

**修改后：**每次修改后自动运行测试,自动运行测试验证改动。

请始终使用中文与我交流，包括：
- 所有提问使用中文
- 所有解释和说明使用中文
- 代码注释可以使用英文，但对话必须使用中文

---

## 项目概述

石室文游是一个 AI 图文互动游戏平台。玩家浏览并游玩单文件 HTML 文字游戏，游戏通过平台 API 代理调用 LLM。创作者通过工坊创建、编辑、发布游戏。管理员通过后台管理游戏、供应商、Bug、充值密钥。

## 技术栈

- **后端**: Node.js (ESM) + Express 5 + sql.js (纯 JS SQLite)
- **前端**: 原生 HTML/CSS/JS，无构建步骤，无框架
- **数据库**: SQLite，通过 sql.js 在内存中运行，手动 `save()` 写入 `data/platform.db`
- **认证**: 管理员用 Basic Auth，创作者用 JWT，玩家用匿名钱包（UUID）或邮箱注册（JWT+邀请码）

## 关键架构约束

### sql.js 参数绑定问题（最重要）

**sql.js 的 `db.exec(sql, [params])` 参数绑定在 ESM 模式下不可靠。** 这是本项目最大的坑。

解决方案：
1. **无参数的查询**（如 `SELECT * FROM games`）直接用 `db.exec(sql)` ——可靠
2. **带参数的查询**（如 `WHERE id = ?`）必须用 `query()` helper——它用 `db.prepare()` + `stmt.bind()` + `stmt.step()` 替代
3. **INSERT/UPDATE/DELETE** 用 `db.run(sql, [params])` ——可靠
4. **Seed 函数**中的 INSERT 必须用字符串拼接 + `db.exec(sql)` 而非参数绑定

**绝对不要**用 `db.exec(sql, [params])` 做 SELECT 查询。

### 文件结构

```
D:\projects\shishiwenyou-platform\
├── server.js          — Express 后端（所有路由）
├── db.js              — 数据库层（所有 CRUD 函数）
├── build-game.js      — 游戏 HTML 生成器（文字游戏发布用）
├── build-avg-game.js  — AVG 视觉小说 HTML 导出构建器
├── package.json       — ESM, v0.2.0
├── .env               — 环境变量
├── CLAUDE.md          — 本文档
├── data/
│   ├── seed-games.json — 游戏种子数据（7个游戏）
│   └── platform.db    — SQLite 数据库文件（自动生成）
├── docs/
│   └── API-GUIDE.md   — API 接入文档
├── public/
│   ├── css/platform.css — 全站样式（昼夜双主题）
│   ├── js/
│   │   ├── app.js       — 前台通用逻辑（钱包、主题、粒子）
│   │   ├── bridge.js    — 游戏SDK（自动拦截LLM API调用）
│   │   ├── overlay.js   — 游戏页浮窗（API选择+Bug提交）
│   │   ├── admin.js     — 后台管理逻辑
│   │   ├── workshop.js  — 创作者工坊逻辑（IIFE模块，暴露 Workshop 对象）
│   │   └── workshop-avg.js — AVG视觉小说工坊逻辑（IIFE模块，暴露 WorkshopAvg 对象）
│   └── pages/
│       ├── index.html        — 首页（游戏目录+新手引导）
│       ├── play.html         — 游戏播放页（iframe+浮窗）
│       ├── settings.html     — 玩家设置页
│       ├── admin.html        — 管理员后台
│       ├── workshop.html     — 创作者工坊
│       └── creator-login.html — 创作者登录/注册
└── storage/
    ├── covers/        — 游戏封面图片
    ├── games/         — 游戏文件（每游戏一个目录/index.html）
    ├── uploads/       — 上传临时文件
    └── avg/           — AVG素材（characters/{pid}/{cid}/, scenes/{pid}/{sid}/）
```

### 路由体系

| \ | 无/JWT Bearer | 用户注册登录 API |
| 前缀 | 认证 | 用途 |
|------|------|------|
| `GET /` `/play/:slug` `/settings` | 无 | 玩家页面 |
| `GET /admin` `/workshop` `/creator-login` | 无（页面本身做前端认证） | 管理/创作页面 |
| `/api/wallet/*` `/api/games` `/api/proxy` `/api/bugs` `/api/providers` | 无/钱包ID | 公共 API |
| `/api/admin/*` | Basic Auth (admin:shishi2026) | 管理员 API |
| `/api/creator/*` | JWT Bearer | 创作者 API |
| `/api/creator/*/avg/*` | JWT Bearer | AVG视觉小说 CRUD + 上传 + 导出 |

### 数据库表

| 表 | 用途 | 关键字段 |
|----|------|----------|
| wallets | 匿名钱包 | id(UUID), credits(默认50) |
| games | 游戏列表 | slug(UNIQUE), title, status, tags(JSON), cover_path, entry_path |
| api_providers | API供应商 | name(UNIQUE), type(chat/image/tts/video), base_url, model, api_key_encrypted, cost_per_call |
| wallet_api_keys | 玩家自接API | wallet_id, provider_type, api_key_encrypted, base_url, model |
| api_logs | 调用日志 | wallet_id, provider_name, credits_used |
| bugs | Bug报告 | game_slug, bug_type, description, status |
| recharge_keys | 充值密钥 | key_code(UNIQUE), credits, used_by |
| users | 注册用户 | email(UNIQUE), password_hash, wallet_id, invite_code_id, status |
| invite_codes | 邀请码 | code(UNIQUE), max_uses, used_count, expires_at, enabled |
| user_sessions | 用户会话 | user_id, session_token, device_label, ip_address, last_active |
| creators | 创作者账号 | username(UNIQUE), password_hash |
| creator_projects | 创作者项目 | creator_id, name, description, worldbook_data(JSON), rules_data(JSON), project_type, status |
| avg_characters | AVG角色 | project_id, name, description, personality, color, portrait_path, expressions(JSON), sort_order |
| avg_scenes | AVG场景 | project_id, name, description, image_path, variants(JSON), sort_order |
| avg_chapters | AVG章节 | project_id, name, sort_order |
| avg_beats | AVG节拍 | chapter_id, project_id, beat_type, data(JSON), sort_order |

### CSS 主题系统

用 `body[data-theme="day"]` 和 `body[data-theme="night"]` 切换。所有颜色用 CSS 变量：
- `--bg0` `--bg1` `--bg2` `--bg3`: 背景层级
- `--ac` `--ac2` `--ac3`: 强调色
- `--tx` `--txB` `--txD` `--txM`: 文字层级
- `--ok` `--wn` `--dn`: 状态色（成功/警告/危险）
- `--bd` `--bd0`: 边框色（两者相同，都映射到 `--bg3`）

### 游戏 SDK（bridge.js）

`bridge.js` 是平台核心价值。它被自动注入到每个游戏 HTML 的 `<head>` 中（通过 `/game-content/:slug/:file` 路由），拦截所有对已知 LLM API 域名的 fetch 请求，重定向到平台代理 `/api/proxy`（文本）或 `/api/proxy/image`（生图）。

已知 LLM 域名列表在 bridge.js 的 `LLM_HOSTS` 数组中。

## 已实现的功能

1. **玩家系统**: 匿名钱包（自动创建/50积分）、积分充值（密钥兑换）、自接API密钥、邮箱注册（邀请码制）、多设备登录（最多4台）、并发IP检测（自动停用）
2. **游戏系统**: 7个游戏（灰鸦城、元老院之影、霍格沃茨、亵渎之窗、天命之人、霜中回响、星渊契约）、标签过滤、iframe加载+bridge.js注入
3. **API代理**: 文本对话代理（/api/proxy）、生图代理（/api/proxy/image）、积分扣费/退款、速率限制
4. **后台管理**: 仪表盘统计、游戏上传/上下架、供应商管理（按类型分组）、Bug中心、充值密钥生成、邀请码管理（生成/启停/删除）、用户管理（查看/停用/启用）
5. **创作者工坊**: 注册/登录(JWT)、项目CRUD、世界书编辑器（本地+服务器同步）、数值养成体系编辑器、AI辅助生成世界书条目、预览试玩、导出HTML、直接发布到平台
6. **AVG视觉小说工坊**: 角色管理（立绘/表情/AI生图）、场景管理（背景/变体/AI生图）、剧情编辑器（章节→节拍：旁白/对话/选择/转场）、AVG播放引擎（打字机/场景切换/角色进出/存读档/自动快进）、导出单HTML + 发布
6. **前台**: 首页游戏目录+新手引导弹窗、昼夜主题切换、粒子动画
7. **浮窗**: 游戏页API设置面板+Bug提交面板

## 已知Bug / 未实现

1. **【已修复】seed 函数** — 原因是 db.exec(sql) 在 ESM 模式下不稳定，改用 db.run(sql) 后全部 7 个游戏和 3 个供应商正常插入。
2. **【已实现】创作者工坊文件上传** — 工坊基本信息面板支持上传 HTML 游戏文件，服务端存至 `storage/games/creator-project-{id}/index.html`
3. **WorldX 集成** — 计划引入 github.com/YGYOOO/WorldX 用于世界模型构建，留待后续
4. **游戏封面** — 只有 ashcrow 和 rome 有封面，其他5个需要手动上传
5. **【已实现】后台创作者项目审核** — 管理后台「创作者项目」标签页，可查看所有项目、按状态筛选、发布/下架/删除
6. **【已重写】测试文件** — `tests/platform.test.js` 覆盖 13 个模块、55 个测试用例，全部通过

## 开发准则

1. **最小改动原则**: 修改文件前必须先 Read 完整了解上下文，只改必要的部分
2. **sql.js 查询必须用 query() helper**: 永远不要用 `db.exec(sql, [params])` 做 SELECT
3. **单HTML维护**: 每个游戏是一个独立的 `index.html`，不要拆分
4. **CSS 变量命名**: 遵循现有 `--bg0/--ac/--tx` 命名体系
5. **无构建步骤**: 前端代码直接写原生 JS，不引入打包工具
6. **保持精简**: 用户是文科生，代码结构要简洁，注释要用中文说人话
7. **save() 必须调用**: 任何修改数据库的操作（INSERT/UPDATE/DELETE）之后必须调用 `save()` 持久化到文件
8. **删除数据库重建**: 修改表结构后，删除 `data/platform.db` 让服务器重建

## 参考文档

- 项目状态文档: docs/PROJECT-STATE.md（2026-05-04 考古恢复生成）
