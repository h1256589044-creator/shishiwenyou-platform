# 石室文游平台

基于 Express 5 + sql.js 的轻量文字游戏平台。

## 功能

- 游戏大厅与在线游玩
- 创作者工坊（注册、登录、项目管理）
- 匿名钱包与充值密钥
- 管理员后台（游戏管理、数据统计、Bug 追踪）
- 玩家自带 API Key 调用 LLM

## 启动

```bash
npm install
npm run dev        # http://localhost:3000
```

需要 `.env` 配置，参考 `.env.example`。

## 目录结构

```
server.js          主服务
db.js              数据库层（sql.js）
data/              种子数据
public/            前端页面、JS、CSS
storage/           游戏资源与封面
docs/              API 文档
```
