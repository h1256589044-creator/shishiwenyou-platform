/**
 * 为钱包系统添加 secret 双重认证
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

// === 1. 修改 db.js ===
let db = fs.readFileSync(path.join(root, 'db.js'), 'utf-8');

// 1a. wallets 表添加 secret 字段
db = db.replace(
  "last_seen TEXT DEFAULT (datetime('now'))",
  "last_seen TEXT DEFAULT (datetime('now')),\n      secret TEXT DEFAULT ''"
);

// 1b. createWallet 生成 secret — 按行查找替换
const dbLines = db.split('\n');
for (let i = 0; i < dbLines.length; i++) {
  if (dbLines[i].includes('export function createWallet()')) {
    // 找到函数体结束
    for (let j = i; j < i + 10; j++) {
      if (dbLines[j].includes('return { id, credits: 50 }')) {
        // 替换整个函数
        const newFn = [
          'export function createWallet() {',
          "  const id = crypto.randomUUID();",
          "  const secret = crypto.randomBytes(32).toString('hex');",
          "  db.run(`INSERT INTO wallets (id, secret) VALUES (?, ?)`, [id, secret]);",
          '  save();',
          '  return { id, credits: 50, secret };',
          '}'
        ];
        // 找到函数结束的 }
        let endLine = j + 1;
        dbLines.splice(i, endLine - i + 1, ...newFn);
        console.log('db.js: 修改 createWallet() 添加 secret 生成');
        break;
      }
    }
    break;
  }
}

// 1c. 添加 verifyWallet 函数
const verifyFn = [
  '',
  'export function verifyWallet(id, secret) {',
  '  const result = query(`SELECT secret FROM wallets WHERE id = ?`, [id]);',
  '  if (result.length === 0 || result[0].values.length === 0) return false;',
  '  return result[0].values[0][0] === secret;',
  '}',
  ''
];

// 在 deductCredits 之前插入
for (let i = 0; i < dbLines.length; i++) {
  if (dbLines[i].includes('export function deductCredits')) {
    dbLines.splice(i, 0, ...verifyFn);
    console.log('db.js: 添加 verifyWallet() 函数');
    break;
  }
}

fs.writeFileSync(path.join(root, 'db.js'), dbLines.join('\n'));

// === 2. 修改 server.js ===
let serverLines = fs.readFileSync(path.join(root, 'server.js'), 'utf-8').split('\n');

// 2a. import 中添加 verifyWallet
for (let i = 0; i < serverLines.length; i++) {
  if (serverLines[i].includes('getWalletApiKeys') && serverLines[i].includes('removeWalletApiKey')) {
    serverLines[i] = serverLines[i].replace(
      'removeWalletApiKey',
      'removeWalletApiKey,\n  verifyWallet'
    );
    console.log('server.js: 添加 verifyWallet import');
    break;
  }
}

// 2b. 添加 walletAuth 中间件（在 Admin 认证中间件之前）
const walletAuthLines = [
  '// ===== 钱包认证中间件 =====',
  'function walletAuth(req, res, next) {',
  "  const walletId = req.body?.walletId || req.params?.walletId || req.query?.walletId;",
  "  const walletSecret = req.body?.walletSecret || req.headers['x-wallet-secret'] || req.query?.walletSecret;",
  "  if (!walletId) return res.status(401).json({ error: '缺少钱包 ID' });",
  "  if (!walletSecret) return res.status(401).json({ error: '缺少钱包凭证' });",
  "  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });",
  '  req.walletId = walletId;',
  '  next();',
  '}',
  ''
];

for (let i = 0; i < serverLines.length; i++) {
  if (serverLines[i].includes('Admin 认证中间件')) {
    serverLines.splice(i, 0, ...walletAuthLines);
    console.log('server.js: 添加 walletAuth 中间件');
    break;
  }
}

// 2c. 给 /api/proxy 端点添加 walletSecret 解构和认证
for (let i = 0; i < serverLines.length; i++) {
  if (serverLines[i].includes("const { walletId, providerId, messages, originalBody, stream }")) {
    serverLines[i] = "  const { walletId, walletSecret, providerId, messages, originalBody, stream } = req.body;";
    // 在下一行插入认证检查
    serverLines.splice(i + 1, 0,
      "  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });",
      "  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });"
    );
    console.log('server.js: 给 /api/proxy 添加钱包认证');
    break;
  }
}

// 2d. 给 /api/proxy/image 也加
for (let i = 0; i < serverLines.length; i++) {
  if (serverLines[i].includes("const { walletId, providerId, prompt, negativePrompt, width, height, model, originalBody }")) {
    serverLines[i] = "  const { walletId, walletSecret, providerId, prompt, negativePrompt, width, height, model, originalBody } = req.body;";
    serverLines.splice(i + 1, 0,
      "  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });",
      "  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });"
    );
    console.log('server.js: 给 /api/proxy/image 添加钱包认证');
    break;
  }
}

fs.writeFileSync(path.join(root, 'server.js'), serverLines.join('\n'));

// === 3. 修改 app.js ===
let appLines = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf-8').split('\n');
for (let i = 0; i < appLines.length; i++) {
  if (appLines[i].includes("localStorage.setItem('shishi_wallet_id', walletId)")) {
    appLines.splice(i + 1, 0,
      "    if (wallet.secret) localStorage.setItem('shishi_wallet_secret', wallet.secret);"
    );
    console.log('app.js: 添加 walletSecret 保存');
    break;
  }
}
fs.writeFileSync(path.join(root, 'public/js/app.js'), appLines.join('\n'));

// === 4. 修改 bridge.js ===
let bridgeLines = fs.readFileSync(path.join(root, 'public/js/bridge.js'), 'utf-8').split('\n');

// 4a. 读取 walletSecret
for (let i = 0; i < bridgeLines.length; i++) {
  if (bridgeLines[i].includes("localStorage.getItem('shishi_wallet_id')")) {
    bridgeLines.splice(i + 1, 0,
      "    const walletSecret = localStorage.getItem('shishi_wallet_secret') || '';"
    );
    console.log('bridge.js: 添加 walletSecret 读取');
    break;
  }
}

// 4b. 将 walletSecret 加入请求体
for (let i = 0; i < bridgeLines.length; i++) {
  if (bridgeLines[i].includes('const proxyBody = {')) {
    // 在 walletId 后面加 walletSecret
    for (let j = i; j < i + 5; j++) {
      if (bridgeLines[j].trim().startsWith('walletId,') || bridgeLines[j].trim() === 'walletId,') {
        bridgeLines.splice(j + 1, 0, '      walletSecret,');
        console.log('bridge.js: 添加 walletSecret 到请求体');
        break;
      }
    }
    break;
  }
}

fs.writeFileSync(path.join(root, 'public/js/bridge.js'), bridgeLines.join('\n'));

// === 验证 ===
console.log('\n=== 验证 ===');
const dbCheck = fs.readFileSync(path.join(root, 'db.js'), 'utf-8');
const serverCheck = fs.readFileSync(path.join(root, 'server.js'), 'utf-8');
const appCheck = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf-8');
const bridgeCheck = fs.readFileSync(path.join(root, 'public/js/bridge.js'), 'utf-8');

console.log('db.js 包含 verifyWallet:', dbCheck.includes('export function verifyWallet'));
console.log('db.js 包含 secret 字段:', dbCheck.includes('secret TEXT'));
console.log('db.js 包含 randomBytes:', dbCheck.includes('randomBytes'));
console.log('server.js 包含 walletAuth:', serverCheck.includes('function walletAuth'));
console.log('server.js 包含 verifyWallet import:', serverCheck.includes('verifyWallet'));
console.log('app.js 包含 wallet_secret:', appCheck.includes('shishi_wallet_secret'));
console.log('bridge.js 包含 walletSecret:', bridgeCheck.includes('walletSecret'));
