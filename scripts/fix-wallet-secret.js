/**
 * 为钱包系统添加 secret 双重认证
 * 修改：db.js, server.js, public/js/app.js, public/js/bridge.js
 */
import fs from 'node:fs';⁠
import { fileURLToPath } from 'node:url';⁠
import path from 'node:path';⁠

const __filename = fileURLToPath(import.meta.url);⁠
const __dirname = path.dirname(__filename);⁠
const root = path.join(__dirname, '..');⁠

// === 1. 修改 db.js ===
let db = fs.readFileSync(path.join(root, 'db.js'), 'utf-8');⁠

// 1a. wallets 表添加 secret 字段
db = db.replace(
  "last_seen TEXT DEFAULT (datetime('now'))",
  "last_seen TEXT DEFAULT (datetime('now')),\n      secret TEXT DEFAULT ''"
);⁠

// 1b. createWallet 生成 secret
db = db.replace(
  'export function createWallet() {\n  const id = crypto.randomUUID();⁠\n  db.run(`INSERT INTO wallets (id) VALUES (?)`, [id]);⁠\n  save();⁠\n  return { id, credits: 50 };⁠\n}',
  `export function createWallet() {
  const id = crypto.randomUUID();⁠
  const secret = crypto.randomBytes(32).toString('hex');⁠
  db.run(\`INSERT INTO wallets (id, secret) VALUES (?, ?)\`, [id, secret]);⁠
  save();⁠
  return { id, credits: 50, secret };⁠
}`
);⁠

// 1c. 添加 verifyWallet 函数（在 getWallet 之后）
const verifyWalletFn = `
export function verifyWallet(id, secret) {
  const result = query(\`SELECT secret FROM wallets WHERE id = ?\`, [id]);⁠
  if (result.length === 0 || result[0].values.length === 0) return false;⁠
  return result[0].values[0][0] === secret;⁠
}
`;⁠

// 在 getWallet 函数结束后插入
const getWalletEnd = db.indexOf('export function deductCredits');⁠
if (getWalletEnd >= 0) {
  db = db.slice(0, getWalletEnd) + verifyWalletFn + '\n' + db.slice(getWalletEnd);⁠
}

fs.writeFileSync(path.join(root, 'db.js'), db);⁠
console.log('db.js: 已添加 secret 字段、生成逻辑和 verifyWallet 函数');⁠

// === 2. 修改 server.js ===
let server = fs.readFileSync(path.join(root, 'server.js'), 'utf-8');⁠

// 2a. 在 import 列表中添加 verifyWallet
server = server.replace(
  'getWalletApiKeys, setWalletApiKey, getWalletApiKey, removeWalletApiKey',
  'getWalletApiKeys, setWalletApiKey, getWalletApiKey, removeWalletApiKey,\n  verifyWallet'
);⁠

// 2b. 添加 walletAuth 中间件（在 adminAuth 之前）
const walletAuthMiddleware = `
// ===== 钱包认证中间件 =====
function walletAuth(req, res, next) {
  const walletId = req.body?.walletId || req.params?.walletId || req.query?.walletId;⁠
  const walletSecret = req.body?.walletSecret || req.headers['x-wallet-secret'] || req.query?.walletSecret;⁠
  if (!walletId) return res.status(401).json({ error: '缺少钱包 ID' });⁠
  if (!walletSecret) return res.status(401).json({ error: '缺少钱包凭证' });⁠
  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });⁠
  req.walletId = walletId;⁠
  next();⁠
}

`;⁠

const adminAuthPos = server.indexOf('// ===== Admin 认证中间件 =====');⁠
if (adminAuthPos >= 0) {
  server = server.slice(0, adminAuthPos) + walletAuthMiddleware + server.slice(adminAuthPos);⁠
}

// 2c. 给 /api/proxy 端点添加 walletId 必填检查
// 找到 proxy 端点中 "if (walletId)" 的扣分逻辑前，添加 walletId 必填检查
// 注意：不直接加中间件，因为 proxy 需要从 body 读取 walletId
// 只需在现有逻辑中将 "if (walletId)" 条件改为必填
server = server.replace(
  "const { walletId, providerId, messages, originalBody, stream } = req.body;⁠",
  "const { walletId, walletSecret, providerId, messages, originalBody, stream } = req.body;⁠\n  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });⁠\n  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });⁠"
);⁠

// 2d. 给生图代理也加同样的检查
server = server.replace(
  "const { walletId, providerId, prompt, negativePrompt, width, height, model, originalBody } = req.body;⁠",
  "const { walletId, walletSecret, providerId, prompt, negativePrompt, width, height, model, originalBody } = req.body;⁠\n  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });⁠\n  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });⁠"
);⁠

fs.writeFileSync(path.join(root, 'server.js'), server);⁠
console.log('server.js: 已添加 walletAuth 中间件和代理认证');⁠

// === 3. 修改 app.js ===
let app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf-8');⁠

// 3a. initWallet 保存 walletSecret
app = app.replace(
  "localStorage.setItem('shishi_wallet_id', walletId);⁠",
  "localStorage.setItem('shishi_wallet_id', walletId);⁠\n    if (wallet.secret) localStorage.setItem('shishi_wallet_secret', wallet.secret);⁠"
);⁠

fs.writeFileSync(path.join(root, 'public/js/app.js'), app);⁠
console.log('app.js: 已添加 walletSecret 保存');⁠

// === 4. 修改 bridge.js ===
let bridge = fs.readFileSync(path.join(root, 'public/js/bridge.js'), 'utf-8');⁠

// 4a. 读取 walletSecret
bridge = bridge.replace(
  "const walletId = localStorage.getItem('shishi_wallet_id') || '';⁠",
  "const walletId = localStorage.getItem('shishi_wallet_id') || '';⁠\n    const walletSecret = localStorage.getItem('shishi_wallet_secret') || '';⁠"
);⁠

// 4b. 将 walletSecret 添加到代理请求体
bridge = bridge.replace(
  "const proxyBody = {\n      walletId,",
  "const proxyBody = {\n      walletId,\n      walletSecret,"
);⁠

fs.writeFileSync(path.join(root, 'public/js/bridge.js'), bridge);⁠
console.log('bridge.js: 已添加 walletSecret 传递');⁠

// === 验证 ===
const dbCheck = fs.readFileSync(path.join(root, 'db.js'), 'utf-8');⁠
const serverCheck = fs.readFileSync(path.join(root, 'server.js'), 'utf-8');⁠
const appCheck = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf-8');⁠
const bridgeCheck = fs.readFileSync(path.join(root, 'public/js/bridge.js'), 'utf-8');⁠

console.log('\n=== 验证 ===');⁠
console.log('db.js 包含 verifyWallet:', dbCheck.includes('export function verifyWallet'));⁠
console.log('db.js 包含 secret 字段:', dbCheck.includes('secret TEXT'));⁠
console.log('server.js 包含 walletAuth:', serverCheck.includes('function walletAuth'));⁠
console.log('server.js 包含 verifyWallet import:', serverCheck.includes('verifyWallet'));⁠
console.log('app.js 包含 wallet_secret:', appCheck.includes('shishi_wallet_secret'));⁠
console.log('bridge.js 包含 walletSecret:', bridgeCheck.includes('walletSecret'));⁠
