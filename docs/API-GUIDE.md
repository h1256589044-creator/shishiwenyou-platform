# 石室文游平台 — API 接入指南

## 一、平台 API 系统概述

石室文游平台提供统一的 API 代理系统。玩家只需在平台设置中配置一次 API，即可游玩所有游戏。

**三种 API 使用模式：**

| 模式 | 说明 | 是否消耗积分 |
|------|------|------------|
| 平台点数 | 使用平台预充的 API 密钥，每次调用扣积分 | 是 |
| 玩家自接 | 玩家在设置页填入自己的 API Key | 否 |
| 混合模式 | 部分类型用自己的 Key，其他用平台的 | 部分消耗 |

---

## 二、游戏开发者接入指南

### 方式 A：自动拦截（推荐，零改动）

平台会自动在游戏 HTML 的 `<head>` 中注入 `bridge.js`。该脚本会拦截所有对已知 LLM API 的 `fetch` 请求，自动重定向到平台代理 `/api/proxy`。

**支持的 API 域名（自动拦截）：**
- `api.deepseek.com`
- `api.openai.com`
- `api.siliconflow.cn`
- `api.together.xyz`
- `api.groq.com`
- `generativelanguage.googleapis.com`
- `open.bigmodel.cn`（智谱）
- `api.anthropic.com`
- `api.moonshot.cn`（月之暗面）
- `api.minimax.chat`
- `api.lingyiwanwu.com`（零一万物）
- `dashscope.aliyuncs.com`（通义千问）
- `aip.baidubce.com`（百度文心）
- `openrouter.ai`

如果你的游戏调用以上任何一个 API 域名，**无需任何改动**，平台会自动代理。

### 方式 B：直接调用平台代理

如果你希望显式调用平台 API，可以直接调用：

```javascript
// 文本对话
const res = await fetch('/api/proxy', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    walletId: localStorage.getItem('shishi_wallet_id'),
    messages: [
      { role: 'system', content: '你是一个游戏叙事AI...' },
      { role: 'user', content: '我选择进入城堡' }
    ],
    stream: true  // 支持流式输出
  })
});

// 流式读取
const reader = res.body.getReader();
const decoder = new TextDecoder();
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  const chunk = decoder.decode(value, { stream: true });
  // 解析 SSE 格式的 chunk
  for (const line of chunk.split('\n')) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') continue;
    try {
      const token = JSON.parse(data).choices?.[0]?.delta?.content || '';
      // 逐字显示 token
    } catch {}
  }
}
```

### 方式 C：指定供应商

```javascript
const res = await fetch('/api/proxy', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    walletId: localStorage.getItem('shishi_wallet_id'),
    providerId: 1,  // 供应商 ID，从 /api/providers 获取
    messages: [...],
    stream: false
  })
});
const data = await res.json();
console.log(data.choices[0].message.content);
```

---

## 三、可用 API 端点

### 公开端点（无需认证）

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/wallet/create` | 创建匿名钱包，返回 `{ id, credits: 50 }` |
| GET | `/api/wallet/:id` | 查询钱包余额 |
| POST | `/api/wallet/redeem` | 充值密钥兑换积分 |
| GET | `/api/games` | 获取已上架游戏列表 |
| GET | `/api/games/:slug` | 获取单个游戏信息 |
| POST | `/api/proxy` | **核心：文本 API 代理** |
| POST | `/api/proxy/image` | **生图 API 代理** |
| GET | `/api/providers` | 获取可用 API 供应商列表（不含密钥） |
| POST | `/api/bugs` | 提交 Bug 报告 |
| GET | `/api/wallet/:id/api-keys` | 查看玩家自定义 API Key |
| POST | `/api/wallet/:id/api-keys` | 设置玩家自定义 API Key |
| DELETE | `/api/wallet/:id/api-keys/:type` | 删除玩家自定义 API Key |

### 管理端点（需 Basic Auth）

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/admin/stats` | 仪表盘统计 |
| GET/POST | `/api/admin/games` | 游戏管理 |
| PUT/DELETE | `/api/admin/games/:slug` | 更新/删除游戏 |
| GET/POST | `/api/admin/providers` | API 供应商管理 |
| GET | `/api/admin/bugs` | Bug 列表 |
| PUT | `/api/admin/bugs/:id/status` | 更新 Bug 状态 |
| POST | `/api/admin/recharge-keys/generate` | 生成充值密钥 |

---

## 四、游戏模板快速开始

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>我的游戏</title>
<!-- bridge.js 会被平台自动注入，无需手动添加 -->
<style>
  /* 你的游戏样式 */
</style>
</head>
<body>
<script>
// 游戏中正常调用 API 即可
// bridge.js 会自动拦截并通过平台代理
async function callAI(messages) {
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer placeholder'  // 会被平台代理替换
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages,
      stream: true
    })
  });
  // 正常处理流式响应...
}
</script>
</body>
</html>
```

---

## 五、玩家端 API 配置

玩家在 `/settings` 页面可以：
1. 查看/导出/导入匿名钱包
2. 使用充值密钥兑换积分
3. 配置自己的 API Key（支持任意 OpenAI 兼容端点）

配置自己的 Key 后，该类型的 API 调用不消耗平台积分。

支持的 API 供应商包括但不限于：
- DeepSeek（默认，最便宜）
- 智谱 GLM
- 硅基流动
- OpenRouter
- 任意 OpenAI 兼容端点（第三方中转站）
