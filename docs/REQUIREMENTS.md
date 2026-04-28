# 石室文游 — 完整需求文档

> 整理自项目启动以来所有对话中提出的需求

---

## 一、平台定位

**石室文游（Stone Chamber Text Adventures）** 是一个 AI 图文互动游戏平台。
- 以文字为舟，以想象为帆，在石室之中，遨游万千世界
- 核心体验：沉浸式 AI 文字冒险游戏
- 面向玩家、创作者两类用户

---

## 二、前端设计

### 2.1 整体风格
- 古典衬线字体美学（serif）
- 日/夜双主题切换
- 沉浸式设计（**不是**说明性首页）
- CSS 变量命名体系：`--bg0/--ac/--tx` 等
- `body[data-theme="day"]` 和 `body[data-theme="night"]`

### 2.2 首页
- 游戏卡片网格展示
- 标签筛选
- 统计信息条（游戏数、标签数、更新日期）
- 新手引导弹窗（首次访问，localStorage `shishi_guide_done` 控制）
- **不暴露**工坊和后台入口（只能通过直接 URL 访问）

### 2.3 游戏页面
- iframe 加载游戏 HTML
- 自动注入 bridge.js SDK
- 浮窗系统：API 设置面板、Bug 提交面板
- 全屏按钮

### 2.4 设置页面
- 钱包 ID 显示和余额
- 自定义 API Key 配置（文本/生图）
- 供应商列表展示
- 充值密钥兑换
- 钱包导出/导入

---

## 三、玩家系统

### 3.1 当前（已实现）
- 匿名浏览器钱包（无需注册）
- UUID 标识 + walletSecret 双重认证
- 50 免费初始积分
- 充值方式：管理员生成预付费密钥 → 玩家兑换
- 玩家可自行配置 API Key（使用自己的 Key 不扣积分）

### 3.2 规划中（第二阶段）
- **一人一链接**：每个付费玩家获得唯一访问 token/链接
- **设备限制**：一个人可以在 3-4 个设备上登录
- **并发检测**：不能两个人同时用同一链接，检测到异常并发就停用
- **不收集真实设备指纹**（用户明确要求），改用会话 token 控制并发
- 手机号注册登录（只允许中国境内手机号，不允许邮箱别名）
- 邀请码系统（注册必须填写有效邀请码）

---

## 四、管理后台

- 独立管理页面（`/admin`），通过 Basic Auth 认证
- 功能模块：
  - 仪表盘统计
  - 游戏管理（增删改查、上传）
  - API 供应商管理（按类型分组：chat/image/tts/video）
  - Bug 管理（查看、更新状态）
  - 充值密钥管理（批量生成、查看使用情况）
  - 创作者项目审核（**未实现**）
  - 邀请码管理（**规划中**）

---

## 五、创作者工坊

### 5.1 基础功能（已实现）
- 创作者注册/登录（JWT 认证）
- 多项目管理（创建、编辑、删除）
- 世界书编辑器（SillyTavern 风格 lorebook）
  - 条目有 position（system_top/bottom、before/after_chat、author_note）
  - scan_depth、keys、constant 标志
- 数值体系/规则编辑器
- AI 辅助世界书生成
- 预览试玩（聊天式）
- 发布到平台
- 导出单文件 HTML 游戏

### 5.2 存储方式
- 双存储：世界书/规则数据存本地（localStorage），手动同步到服务器
- creator_projects 表有 worldbook_data 和 rules_data 列

### 5.3 深度功能（规划中）
- 上传封面/图片
- 导入长 prompt
- 数值型修仙系统
- 简单战斗规则
- 渲染设置
- Bug 辅助修复

---

## 六、游戏类型

支持的游戏类型标签：
1. 视觉小说 (Visual Novel)
2. 互动故事书 (Interactive Storybook)
3. 文字冒险 (Text Adventure)
4. 轻度 RPG/修仙 (Light RPG/Cultivation)
5. 经营模拟 (Management Sim)
6. 图文解谜 (Graphic Puzzle)
7. 全景伪 3D RPG (Panoramic Pseudo-3D RPG)

---

## 七、API 系统

### 7.1 统一代理
- bridge.js SDK 自动拦截游戏中的 LLM API 调用
- 重定向到平台代理 `/api/proxy` 和 `/api/proxy/image`
- 玩家配置一次，所有游戏通用
- 支持 15+ 已知 LLM API 域名

### 7.2 支持的 API
- 官方 API：智谱（BigModel）、DeepSeek、通义（Dashscope）等
- 第三方代理：OpenRouter、SiliconFlow 等
- 生图 API：GPT Image 2、Stability AI 等

### 7.3 计费
- 使用平台密钥 → 按 provider.cost_per_call 扣积分
- 使用自己的密钥 → 不扣积分、不记日志
- 先扣分再调 API，失败则退款

### 7.4 生图功能
- 内置到支持的游戏中
- "可生图"作为独立标签
- 走 `/api/proxy/image` 代理

---

## 八、安全需求

### 8.1 防逆向（来自网安朋友的建议）
- 前端代码混淆（让前端难逆向）
- 后端请求校验（检查请求有没有被篡改，有则直接拒绝）
- 参考项目：https://github.com/QuantumNous/new-api

### 8.2 登录安全
- 不允许邮箱别名
- 只允许中国境内手机号
- 邀请码注册制

### 8.3 并发控制
- 一人一链接
- 最多 3-4 个设备
- 异常并发检测 → 自动停用
- **不收集真实设备指纹**，用会话 token + 简单标识控制

### 8.4 已修复的安全漏洞（第一阶段）
- [x] SSRF 修复（不再透传 originalUrl）
- [x] 页面路由守卫（/admin 加 Basic Auth，/workshop 加 JWT cookie）
- [x] iframe sandbox 修复（移除 allow-same-origin，改用 postMessage）
- [x] walletId + walletSecret 双重认证
- [x] 钱包创建速率限制
- [x] XSS 防护 + helmet 安全响应头
- [x] 硬编码凭证修复（环境变量警告）

---

## 九、支付系统（规划中）

来自朋友的建议：
- **支付宝**：`open.alipay.com` → 电脑网页支付 → 直接调用（手续费 0.38%）
- **微信**：需公众号 → JSAPI 微信官方支付 V3
- 建议直接调用，不走第三方易支付（手续费高达 5%）
- 需要注册**公司**（有限责任）+ 对公账户
- 做好账务

---

## 十、部署和运维

### 10.1 技术栈
- Node.js (ESM) + Express 5 + sql.js（纯 JS SQLite，内存+文件持久化）
- 无构建步骤，前端原生 JS
- Git 版本控制（已初始化）

### 10.2 部署方式
- 服务器（阿里云或其他）
- 宝塔面板管理
- HTTPS（Let's Encrypt）
- nginx 反向代理
- PM2 进程守护
- 数据库定时备份

### 10.3 容灾
- 做好容灾（朋友建议）
- 数据库文件备份
- 日志管理

---

## 十一、未来规划

### 11.1 WorldX 集成
- 引入 github.com/YGYOOO/WorldX 用于世界模型构建
- 留待后续批次

### 11.2 待完成项目
- [ ] 游戏封面：5/7 游戏无封面（用户将手动上传）
- [ ] 后台创作者项目审核界面
- [ ] 测试文件更新（tests/platform.test.js 引用旧架构）
- [ ] 创作者工坊新手引导
- [ ] 创作者工坊文件上传功能
- [ ] 用户系统改造（手机号 + 邀请码 + 并发控制）
- [ ] 前端代码混淆构建
- [ ] 请求签名和完整性校验
- [ ] 支付系统接入
- [ ] WorldX 集成

---

## 十二、开发原则

1. **最小改动原则**：修改前先完整了解上下文，只改必要部分
2. **sql.js 查询必须用 query() helper**：永远不要用 `db.exec(sql, [params])` 做 SELECT
3. **单 HTML 维护**：每个游戏是独立的 `index.html`
4. **CSS 变量命名**：遵循现有 `--bg0/--ac/--tx` 体系
5. **无构建步骤**：前端代码直接写原生 JS
6. **保持精简**：用户是文科生，代码结构简洁，注释用中文
7. **save() 必须调用**：任何修改数据库的操作后必须 `save()`
8. **删除数据库重建**：修改表结构后删除 `data/platform.db` 让服务器重建
