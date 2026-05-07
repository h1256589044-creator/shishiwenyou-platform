/**
 * server.js — 石室文游平台后端
 * Express 5 + sql.js
 */
import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  initDB, save,
  createWallet, getWallet, deductCredits, addCredits,
  listGames, getGame, addGame, updateGame, deleteGame,
  listProviders, getProvider, addProvider, updateProvider, deleteProvider,
  submitBug, listBugs, updateBugStatus,
  logApiCall,
  generateRechargeKeys, redeemKey, listRechargeKeys,
  getCreatorByUsername, createCreator, listCreatorProjects, listAllProjects, createProject,
  getProject, updateProject, deleteProject, publishProjectAsGame,
  getStats,
  getWalletApiKeys, setWalletApiKey, getWalletApiKey, removeWalletApiKey,
  verifyWallet,
  // 用户注册系统
  createUser, getUserByEmail, getUserById, updateUserStatus, updateUserLastLogin,
  bindWalletToUser, getWalletByUserId,
  generateInviteCodes, getInviteCode, getInviteCodeById, incrementInviteCodeUsage,
  listInviteCodes, updateInviteCode, deleteInviteCode,
  createUserSession, getUserSessionByToken, listUserSessions,
  updateSessionActivity, deleteUserSession, deleteUserSessionByToken,
  cleanExpiredSessions, countRecentIPs, countActiveSessions,
  getUserCount, getInviteCodeCount, listUsers,
  // AVG 视觉小说
  listAvgCharacters, getAvgCharacter, createAvgCharacter, updateAvgCharacter, deleteAvgCharacter,
  listAvgScenes, getAvgScene, createAvgScene, updateAvgScene, deleteAvgScene,
  listAvgChapters, getAvgChapter, createAvgChapter, updateAvgChapter, deleteAvgChapter,
  listAvgBeats, getAvgBeat, createAvgBeat, updateAvgBeat, deleteAvgBeat, deleteAvgBeatsByChapter,
  getAvgProjectData
} from './db.js';
import { buildGameHtml } from './build-game.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'shishiwenyou-dev-secret';
const ADMIN_USER = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'shishi2026';

// ===== 中间件 =====
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// 安全响应头
app.use(helmet({ contentSecurityPolicy: false }));

// 速率限制：API 代理
const proxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: '请求过于频繁，请稍后再试' }
});

// 速率限制：钱包创建（每 IP 每小时最多 5 次）
const walletCreateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: { error: "钱包创建过于频繁，请稍后再试" }
});

// ===== 静态文件 =====
app.use('/public', express.static(path.join(__dirname, 'public')));
app.use('/storage', express.static(path.join(__dirname, 'storage')));

// ===== 文件上传配置 =====
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(__dirname, 'storage', 'uploads');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname);
      cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
    }
  }),
  limits: { fileSize: 50 * 1024 * 1024 }
});

// ===== 页面路由 =====
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public/pages/index.html')));
app.get('/play/:slug', (req, res) => res.sendFile(path.join(__dirname, 'public/pages/play.html')));
app.get('/settings', (req, res) => res.sendFile(path.join(__dirname, 'public/pages/settings.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public/pages/admin.html')));
app.get('/workshop', creatorPageAuth, (req, res) => res.sendFile(path.join(__dirname, 'public/pages/workshop.html')));
app.get('/creator-login', (req, res) => res.sendFile(path.join(__dirname, 'public/pages/creator-login.html')));

// 游戏 HTML 自动注入 bridge.js + 平台适配补丁
app.get('/game-content/:slug/:file', (req, res) => {
  const slug = req.params.slug;
  const rest = req.params.file || 'index.html';
  const filePath = path.join(__dirname, 'storage', 'games', slug, rest);

  if (!fs.existsSync(filePath)) return res.status(404).send('游戏文件未找到');

  if (rest.endsWith('.html') || rest.endsWith('.htm')) {
    let html = fs.readFileSync(filePath, 'utf-8');

    // 1. 注入 bridge.js SDK
    const bridgeScript = `<script src="/public/js/bridge.js"></script>`;
    if (!html.includes('bridge.js')) {
      html = html.replace(/<head>/i, `<head>\n${bridgeScript}`);
    }

    // 2. 注入平台适配补丁 — 自动填充 API 配置
    //
    // 核心原理：
    // - bridge.js 已注入，会拦截对已知 LLM 域名（如 api.deepseek.com）的 fetch
    // - 但游戏有空值检查：如果 API 配置为空就不发 fetch
    // - 解决：在游戏脚本加载前，预填 localStorage + input 字段
    //   使用已知 LLM 域名 → 游戏正常发 fetch → bridge.js 拦截 → 平台代理
    // - 只在用户没有自行配置时才填充（不覆盖已有配置）
    //
    // 每个游戏的 localStorage key 和 input ID 不同，需逐个适配：
    //   ashcrow:    ac_api     → {base, key, model}    → #aBase #aKey #aModel
    //   blasphemy:  wb_a       → {url, key, model}     → #iUrl #iKey #iMod
    //   fated:      ft_a       → {url, key, mod, str}  → #au #ak #am
    //   hogwarts:   api_key etc → 独立 key              → #apiKey #modelName #apiProvider
    //   frost-echo: eif_api_config → {apiKey,apiBase,model} → #api-key-input #api-base-input #model-input
    //   rome:       umbra_api  → {base, key, model}    → #apiBaseInput #apiKeyInput #modelInput
    //   star-abyss: starAbyssGame.v1 → state.config     → #apiBase #apiKey #apiModel
    const PROXY_BASE = process.env.PLATFORM_LLM_BASE_URL || 'https://api.deepseek.com/v1';
    const PROXY_KEY = 'platform-proxy';  // 占位符，实际密钥在服务端代理时替换
    const PROXY_MODEL = process.env.PLATFORM_LLM_MODEL || 'deepseek-chat';

    const platformPatch = `
<script>
(function(){
  // === 检测是否由 bridge.js 加载（= 平台环境） ===
  var inPlatform = window.__SHISHI_BRIDGE_LOADED__;
  window.__SHISHI_PLATFORM__ = !!inPlatform;
  if(!inPlatform) return; // 非平台环境不干预

  console.log('[石室文游] 平台代理模式激活');

  // --- 默认配置（使用已知 LLM 域名，bridge.js 会自动拦截） ---
  var B = '${PROXY_BASE}';
  var K = '${PROXY_KEY}';
  var M = '${PROXY_MODEL}';

  // --- 辅助：仅在 key 不存在时写入 localStorage ---
  function setIfEmpty(key, val) {
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, typeof val === 'string' ? val : JSON.stringify(val));
      console.log('[石室文游] 自动填充 localStorage:', key);
    }
  }

  // --- 辅助：DOM 加载后填充 input（仅当值为空时） ---
  function fillInput(id, val) {
    var el = document.getElementById(id);
    if (el && !el.value.trim()) { el.value = val; }
  }

  // ======= 各游戏 localStorage 预填 =======

  // ashcrow: ac_api
  setIfEmpty('ac_api', {base:B, key:K, model:M, temp:0.85, max:8192});

  // blasphemy: wb_a
  setIfEmpty('wb_a', {url:B, key:K, model:M, stream:true});

  // fated: ft_a
  setIfEmpty('ft_a', {url:B, key:K, mod:M, str:true});

  // hogwarts: 独立 key
  setIfEmpty('api_provider', 'deepseek');
  setIfEmpty('api_key', K);
  setIfEmpty('api_model', M);

  // frost-echo: eif_api_config
  setIfEmpty('eif_api_config', {apiKey:K, apiBase:B, model:M});

  // rome: umbra_api
  setIfEmpty('umbra_api', {base:B, key:K, model:M});

  // star-abyss: 嵌套在 state 对象中，单独处理
  try {
    var saKey = 'starAbyssGame.v1';
    var saRaw = localStorage.getItem(saKey);
    if (saRaw) {
      var sa = JSON.parse(saRaw);
      if (sa.config && sa.config.text && !sa.config.text.key) {
        sa.config.text.base = B;
        sa.config.text.key = K;
        sa.config.text.model = M;
        localStorage.setItem(saKey, JSON.stringify(sa));
        console.log('[石室文游] 自动填充 star-abyss 配置');
      }
    }
  } catch(e) {}

  // ======= DOM 加载后填充 input 字段 =======
  document.addEventListener('DOMContentLoaded', function() {
    // ashcrow
    fillInput('aBase', B); fillInput('aKey', K); fillInput('aModel', M);
    // blasphemy
    fillInput('iUrl', B); fillInput('iKey', K); fillInput('iMod', M);
    // fated
    fillInput('au', B); fillInput('ak', K); fillInput('am', M);
    // hogwarts
    fillInput('apiKey', K); fillInput('modelName', M);
    // frost-echo
    fillInput('api-base-input', B); fillInput('api-key-input', K); fillInput('model-input', M);
    // rome
    fillInput('apiBaseInput', B); fillInput('apiKeyInput', K); fillInput('modelInput', M);
    // star-abyss
    fillInput('apiBase', B); fillInput('apiKey', K); fillInput('apiModel', M);

    console.log('[石室文游] ✓ API 配置已自动填充');
    console.log('[石室文游] ✓ 所有 LLM 请求将被 bridge.js 拦截并代理');
    console.log('[石室文游] ✓ 如需使用自己的 API Key，请在游戏内 API 设置中修改');
  });
})();
</script>`;

    // 在</head>之前注入补丁（bridge.js 已在 <head> 开头注入，此时 __SHISHI_BRIDGE_LOADED__ 已为 true）
    html = html.replace('</head>', platformPatch + '</head>');

    res.type('html').send(html);
  } else {
    res.sendFile(filePath);
  }
});

// ===== 钱包 API =====
app.post('/api/wallet/create', walletCreateLimiter, (req, res) => {
  const wallet = createWallet();
  res.json(wallet);
});

app.get('/api/wallet/:id', (req, res) => {
  const wallet = getWallet(req.params.id);
  if (!wallet) return res.status(404).json({ error: '钱包不存在' });
  res.json(wallet);
});

app.post('/api/wallet/redeem', (req, res) => {
  const { walletId, keyCode } = req.body;
  if (!walletId || !keyCode) return res.status(400).json({ error: '缺少参数' });
  const result = redeemKey(walletId, keyCode);
  res.json(result);
});

// ===== 游戏 API =====
app.get('/api/games', (req, res) => {
  const games = listGames('published');
  res.json(games);
});

app.get('/api/games/:slug', (req, res) => {
  const game = getGame(req.params.slug);
  if (!game) return res.status(404).json({ error: '游戏不存在' });
  res.json(game);
});

// ===== API 代理（核心） =====
app.post('/api/proxy', proxyLimiter, async (req, res) => {
  const { walletId, walletSecret, providerId, messages, originalBody, stream } = req.body;
  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });
  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });

  let provider = null;
  if (providerId) {
    provider = getProvider(providerId);
  } else {
    const providers = listProviders();
    provider = providers.find(p => p.type === 'chat' && p.enabled);
  }
  if (!provider) return res.status(400).json({ error: '没有可用的 API 供应商' });

  let apiKey = '';
  let baseUrl = provider.base_url;
  let model = provider.model;
  let useOwnKey = false;

  if (walletId) {
    const ownKey = getWalletApiKey(walletId, provider.type);
    if (ownKey && ownKey.apiKey) {
      apiKey = ownKey.apiKey;
      if (ownKey.baseUrl) baseUrl = ownKey.baseUrl;
      if (ownKey.model) model = ownKey.model;
      useOwnKey = true;
    }
  }

  if (!useOwnKey) {
    apiKey = provider.api_key_encrypted || process.env.PLATFORM_LLM_API_KEY;
    if (!apiKey) return res.status(500).json({ error: '平台 API 密钥未配置' });

    if (walletId) {
      const ok = deductCredits(walletId, provider.cost_per_call);
      if (!ok) return res.status(402).json({ error: '积分不足', required: provider.cost_per_call });
    }
  }

  let proxyBody;
  if (originalBody) {
    try { proxyBody = typeof originalBody === 'string' ? originalBody : JSON.stringify(originalBody); }
    catch { proxyBody = originalBody; }
  } else {
    proxyBody = JSON.stringify({ model, messages, stream: stream || false });
  }

  const targetUrl = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;

  try {
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: proxyBody
    });

    if (walletId && !useOwnKey) {
      logApiCall(walletId, provider.name, provider.type, provider.cost_per_call);
    }

    const isStream = stream || (originalBody && typeof originalBody === 'object' && originalBody.stream);
    if (isStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      for await (const chunk of resp.body) {
        res.write(chunk);
      }
      res.end();
    } else {
      const data = await resp.json();
      res.json(data);
    }
  } catch (err) {
    if (walletId && !useOwnKey) addCredits(walletId, provider.cost_per_call);
    res.status(500).json({ error: `API 调用失败: ${err.message}` });
  }
});

// ===== 生图 API 代理 =====
app.post('/api/proxy/image', proxyLimiter, async (req, res) => {
  const { walletId, walletSecret, providerId, prompt, negativePrompt, width, height, model, originalBody } = req.body;
  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });
  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });

  // 1. 获取 image 类型 provider
  let provider = null;
  if (providerId) {
    provider = getProvider(providerId);
    if (provider && provider.type !== 'image') provider = null;
  } else {
    const providers = listProviders();
    provider = providers.find(p => p.type === 'image' && p.enabled);
  }
  if (!provider) return res.status(400).json({ error: '没有可用的生图 API 供应商' });

  // 2. 检查玩家是否有自己的 image API key
  let apiKey = '';
  let baseUrl = provider.base_url;
  let selectedModel = model || provider.model;
  let useOwnKey = false;

  if (walletId) {
    const ownKey = getWalletApiKey(walletId, 'image');
    if (ownKey && ownKey.apiKey) {
      apiKey = ownKey.apiKey;
      if (ownKey.baseUrl) baseUrl = ownKey.baseUrl;
      if (ownKey.model) selectedModel = ownKey.model;
      useOwnKey = true;
    }
  }

  // 3. 用平台 key 则扣分
  if (!useOwnKey) {
    apiKey = provider.api_key_encrypted || process.env.PLATFORM_IMAGE_API_KEY;
    if (!apiKey) return res.status(500).json({ error: '平台生图 API 密钥未配置' });

    if (walletId) {
      const ok = deductCredits(walletId, provider.cost_per_call);
      if (!ok) return res.status(402).json({ error: '积分不足', required: provider.cost_per_call });
    }
  }

  // 4. 构造请求体
  let proxyBody;
  if (originalBody) {
    try { proxyBody = typeof originalBody === 'string' ? originalBody : JSON.stringify(originalBody); }
    catch { proxyBody = originalBody; }
  } else {
    const body = { model: selectedModel, prompt };
    if (negativePrompt) body.negative_prompt = negativePrompt;
    if (width) body.width = width;
    if (height) body.height = height;
    proxyBody = JSON.stringify(body);
  }

  const targetUrl = baseUrl.endsWith("/images/generations") ? baseUrl : `${baseUrl}/images/generations`;

  // 5. 转发请求
  try {
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: proxyBody
    });

    if (walletId && !useOwnKey) {
      logApiCall(walletId, provider.name, provider.type, provider.cost_per_call);
    }

    const data = await resp.json();
    if (!resp.ok) {
      if (walletId && !useOwnKey) addCredits(walletId, provider.cost_per_call);
      return res.status(resp.status).json(data);
    }
    res.json(data);
  } catch (err) {
    if (walletId && !useOwnKey) addCredits(walletId, provider.cost_per_call);
    res.status(500).json({ error: `生图 API 调用失败: ${err.message}` });
  }
});

// ===== Bug API =====
app.post('/api/bugs', (req, res) => {
  const { gameSlug, bugType, description, walletId } = req.body;
  if (!description) return res.status(400).json({ error: '请填写 Bug 描述' });
  submitBug({ gameSlug, bugType, description, walletId });
  res.json({ ok: true });
});

// ===== API Providers（公开列表，不含密钥）=====
app.get('/api/providers', (req, res) => {
  const providers = listProviders().map(p => ({
    id: p.id, name: p.name, type: p.type, model: p.model,
    cost_per_call: p.cost_per_call, enabled: p.enabled
  }));
  res.json(providers);
});

// ===== 玩家自定义 API Key =====
app.get('/api/wallet/:walletId/api-keys', (req, res) => {
  const keys = getWalletApiKeys(req.params.walletId);
  res.json(keys);
});

app.post('/api/wallet/:walletId/api-keys', (req, res) => {
  const { providerType, apiKey, baseUrl, model } = req.body;
  if (!providerType || !apiKey) return res.status(400).json({ error: '缺少参数' });
  setWalletApiKey(req.params.walletId, providerType, apiKey, baseUrl, model);
  res.json({ ok: true });
});

app.delete('/api/wallet/:walletId/api-keys/:type', (req, res) => {
  removeWalletApiKey(req.params.walletId, req.params.type);
  res.json({ ok: true });
});

// ===== 钱包认证中间件 =====
function walletAuth(req, res, next) {
  const walletId = req.body?.walletId || req.params?.walletId || req.query?.walletId;
  const walletSecret = req.body?.walletSecret || req.headers['x-wallet-secret'] || req.query?.walletSecret;
  if (!walletId) return res.status(401).json({ error: '缺少钱包 ID' });
  if (!walletSecret) return res.status(401).json({ error: '缺少钱包凭证' });
  if (!verifyWallet(walletId, walletSecret)) return res.status(403).json({ error: '钱包认证失败' });
  req.walletId = walletId;
  next();
}

// ===== Admin 认证中间件 =====
function adminAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) { res.setHeader("WWW-Authenticate", "Basic realm=\"shishiwenyou\""); return res.status(401).json({ error: "需要管理员认证" }); }
  const [user, pass] = Buffer.from(authHeader.split(' ')[1] || '', 'base64').toString().split(':');
  if (user === ADMIN_USER && pass === ADMIN_PASS) return next();
  res.status(403).json({ error: '认证失败' });
}

// ===== Admin API =====
app.get('/api/admin/stats', adminAuth, (req, res) => res.json(getStats()));

app.get('/api/admin/games', adminAuth, (req, res) => res.json(listGames()));

app.post('/api/admin/games', adminAuth, upload.fields([
  { name: 'gameFile', maxCount: 1 },
  { name: 'coverFile', maxCount: 1 }
]), (req, res) => {
  const { title, slug, summary, tags } = req.body;
  if (!title || !slug) return res.status(400).json({ error: '缺少游戏标题或标识' });

  const gameDir = path.join(__dirname, 'storage', 'games', slug);
  fs.mkdirSync(gameDir, { recursive: true });

  let entryPath = `/storage/games/${slug}/index.html`;
  let coverPath = '';

  if (req.files?.gameFile) {
    const src = req.files.gameFile[0].path;
    const dest = path.join(gameDir, 'index.html');
    fs.copyFileSync(src, dest);
    fs.unlinkSync(src);
  }

  if (req.files?.coverFile) {
    const src = req.files.coverFile[0].path;
    const ext = path.extname(req.files.coverFile[0].originalname);
    const dest = path.join(__dirname, 'storage', 'covers', `${slug}${ext}`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    fs.unlinkSync(src);
    coverPath = `/storage/covers/${slug}${ext}`;
  }

  try {
    addGame({ slug, title, summary, coverPath, entryPath, tags: tags ? JSON.parse(tags) : [] });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/admin/games/:slug', adminAuth, (req, res) => {
  updateGame(req.params.slug, req.body);
  res.json({ ok: true });
});

app.delete('/api/admin/games/:slug', adminAuth, (req, res) => {
  deleteGame(req.params.slug);
  res.json({ ok: true });
});

app.get('/api/admin/bugs', adminAuth, (req, res) => {
  res.json(listBugs(req.query.game || null));
});

app.put('/api/admin/bugs/:id/status', adminAuth, (req, res) => {
  updateBugStatus(req.params.id, req.body.status);
  res.json({ ok: true });
});

app.get('/api/admin/providers', adminAuth, (req, res) => res.json(listProviders()));

app.post('/api/admin/providers', adminAuth, (req, res) => {
  addProvider(req.body);
  res.json({ ok: true });
});

app.put('/api/admin/providers/:id', adminAuth, (req, res) => {
  const fields = {};
  if (req.body.name !== undefined) fields.name = req.body.name;
  if (req.body.type !== undefined) fields.type = req.body.type;
  if (req.body.baseUrl !== undefined) fields.base_url = req.body.baseUrl;
  if (req.body.model !== undefined) fields.model = req.body.model;
  if (req.body.apiKey !== undefined) fields.api_key_encrypted = req.body.apiKey;
  if (req.body.costPerCall !== undefined) fields.cost_per_call = req.body.costPerCall;
  if (req.body.enabled !== undefined) fields.enabled = req.body.enabled;
  updateProvider(+req.params.id, fields);
  res.json({ ok: true });
});

app.delete('/api/admin/providers/:id', adminAuth, (req, res) => {
  deleteProvider(+req.params.id);
  res.json({ ok: true });
});

// 抓取模型列表 — 从供应商 API 端点获取可用模型
app.post('/api/admin/providers/fetch-models', adminAuth, async (req, res) => {
  const { baseUrl, apiKey } = req.body;
  if (!baseUrl) return res.status(400).json({ error: '请提供 Base URL' });

  // 规范化 URL：去除尾部斜杠和 /chat/completions 等路径
  let cleanUrl = baseUrl.replace(/\/+$/, '');
  cleanUrl = cleanUrl.replace(/\/chat\/completions$/, '').replace(/\/completions$/, '');

  // 尝试多个可能的 models 端点
  const candidates = [];
  if (cleanUrl.endsWith('/v1')) {
    candidates.push(`${cleanUrl}/models`);
  } else {
    candidates.push(`${cleanUrl}/v1/models`);
    candidates.push(`${cleanUrl}/models`);
  }

  let lastError = null;
  for (const url of candidates) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      const resp = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(10000) });
      if (!resp.ok) { lastError = `HTTP ${resp.status}`; continue; }

      const data = await resp.json();
      let models = [];

      // 解析多种可能的响应格式
      if (data.data && Array.isArray(data.data)) {
        // OpenAI 格式: { data: [{ id: "model-name" }, ...] }
        models = data.data.map(m => typeof m === 'string' ? m : (m.id || m.name || m.model || JSON.stringify(m))).filter(Boolean);
      } else if (Array.isArray(data)) {
        models = data.map(m => typeof m === 'string' ? m : (m.id || m.name || m.model || JSON.stringify(m))).filter(Boolean);
      } else if (data.models && Array.isArray(data.models)) {
        models = data.models.map(m => typeof m === 'string' ? m : (m.id || m.name || JSON.stringify(m))).filter(Boolean);
      } else {
        // 尝试在对象中找任何可能是模型列表的数组
        for (const val of Object.values(data)) {
          if (Array.isArray(val) && val.length > 0) {
            models = val.map(m => typeof m === 'string' ? m : (m.id || m.name || m.model || '')).filter(Boolean);
            if (models.length > 0) break;
          }
        }
      }

      if (models.length > 0) {
        return res.json({ ok: true, models, endpoint: url });
      }
    } catch (e) {
      lastError = e.message;
    }
  }

  res.json({ ok: false, error: `无法获取模型列表 (${lastError || '未知错误'})，请手动输入模型名` });
});

app.get('/api/admin/recharge-keys', adminAuth, (req, res) => res.json(listRechargeKeys()));

app.post('/api/admin/recharge-keys/generate', adminAuth, (req, res) => {
  const { count, credits } = req.body;
  const keys = generateRechargeKeys(count || 5, credits || 100);
  res.json(keys);
});

// ===== 管理员 - 邀请码 =====
app.get('/api/admin/invite-codes', adminAuth, (req, res) => {
  res.json(listInviteCodes());
});

app.post('/api/admin/invite-codes/generate', adminAuth, (req, res) => {
  const { count, maxUses, expiresAt } = req.body;
  const codes = generateInviteCodes(count || 5, maxUses || 1, expiresAt || null);
  res.json(codes);
});

app.put('/api/admin/invite-codes/:id', adminAuth, (req, res) => {
  const fields = {};
  if (req.body.maxUses !== undefined) fields.max_uses = req.body.maxUses;
  if (req.body.expiresAt !== undefined) fields.expires_at = req.body.expiresAt;
  if (req.body.enabled !== undefined) fields.enabled = req.body.enabled;
  updateInviteCode(+req.params.id, fields);
  res.json({ ok: true });
});

app.delete('/api/admin/invite-codes/:id', adminAuth, (req, res) => {
  deleteInviteCode(+req.params.id);
  res.json({ ok: true });
});

// ===== 管理员 - 用户管理 =====
app.get('/api/admin/users', adminAuth, (req, res) => {
  res.json(listUsers());
});

app.put('/api/admin/users/:id/status', adminAuth, (req, res) => {
  const { status } = req.body;
  if (!['active', 'suspended'].includes(status)) return res.status(400).json({ error: '无效状态' });
  updateUserStatus(+req.params.id, status);
  res.json({ ok: true });
});

// ===== 创作者项目审核 =====
app.get('/api/admin/creator-projects', adminAuth, (req, res) => {
  res.json(listAllProjects());
});

app.put('/api/admin/creator-projects/:id/status', adminAuth, (req, res) => {
  const { status } = req.body;
  if (!['draft', 'published', 'removed'].includes(status)) return res.status(400).json({ error: '无效状态' });
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  updateProject(+req.params.id, { status });
  res.json({ ok: true });
});

app.delete('/api/admin/creator-projects/:id', adminAuth, (req, res) => {
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  deleteProject(+req.params.id);
  res.json({ ok: true });
});

// ===== 用户认证 API =====
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: '操作过于频繁，请稍后再试' }
});

app.post('/api/auth/register', authLimiter, async (req, res) => {
  const { email, password, inviteCode, displayName, existingWalletId } = req.body;

  // 校验邮箱格式
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: '邮箱格式不正确' });
  }
  // 校验密码长度
  if (!password || password.length < 6) {
    return res.status(400).json({ error: '密码至少 6 位' });
  }
  // 校验邀请码
  if (!inviteCode) {
    return res.status(400).json({ error: '需要邀请码' });
  }
  const invite = getInviteCode(inviteCode);
  if (!invite) return res.status(400).json({ error: '邀请码不存在' });
  if (!invite.enabled) return res.status(400).json({ error: '邀请码已停用' });
  if (invite.used_count >= invite.max_uses) return res.status(400).json({ error: '邀请码已用完' });
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    return res.status(400).json({ error: '邀请码已过期' });
  }

  // 检查邮箱是否已注册
  if (getUserByEmail(email)) {
    return res.status(400).json({ error: '该邮箱已注册' });
  }

  // 哈希密码
  const hash = await bcrypt.hash(password, 10);

  // 绑定或创建钱包
  let walletId, walletSecret;
  if (existingWalletId) {
    const w = getWallet(existingWalletId);
    if (w) {
      walletId = w.id;
      walletSecret = null; // 已有钱包不返回 secret
    } else {
      const w2 = createWallet();
      walletId = w2.id;
      walletSecret = w2.secret;
    }
  } else {
    const w = createWallet();
    walletId = w.id;
    walletSecret = w.secret;
  }

  // 创建用户
  const user = createUser(email, hash, displayName || email.split('@')[0], walletId, invite.id);
  if (!user) return res.status(500).json({ error: '注册失败' });

  // 绑定钱包
  bindWalletToUser(walletId, user.id);

  // 邀请码用量 +1
  incrementInviteCodeUsage(invite.id);

  // 创建会话
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const ip = req.ip || req.socket?.remoteAddress || '';
  const deviceLabel = req.headers['user-agent'] || '';
  createUserSession(user.id, sessionToken, deviceLabel, ip);

  // 签发 JWT
  const token = jwt.sign({ userId: user.id, email, sessionToken }, JWT_SECRET, { expiresIn: '30d' });

  res.json({
    ok: true,
    token,
    user: { id: user.id, email, displayName: user.display_name, status: user.status },
    walletId,
    walletSecret
  });
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: '请填写邮箱和密码' });

  const user = getUserByEmail(email);
  if (!user) return res.status(401).json({ error: '邮箱或密码错误' });

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(401).json({ error: '邮箱或密码错误' });

  if (user.status === 'suspended') {
    return res.status(403).json({ error: '账号已被停用，请联系管理员' });
  }

  // 清理过期会话
  cleanExpiredSessions(user.id);

  // 检查设备数量
  const activeSessions = countActiveSessions(user.id);
  if (activeSessions >= 4) {
    return res.status(403).json({ error: '已达到最大设备数（4个），请先在其他设备登出' });
  }

  // 更新最后登录时间
  updateUserLastLogin(user.id);

  // 创建会话
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const ip = req.ip || req.socket?.remoteAddress || '';
  const deviceLabel = req.headers['user-agent'] || '';
  createUserSession(user.id, sessionToken, deviceLabel, ip);

  // 获取关联钱包
  const wallet = getWalletByUserId(user.id);

  // 签发 JWT
  const token = jwt.sign({ userId: user.id, email, sessionToken }, JWT_SECRET, { expiresIn: '30d' });

  res.json({
    ok: true,
    token,
    user: { id: user.id, email, displayName: user.display_name, status: user.status },
    walletId: wallet?.id || user.wallet_id,
    walletSecret: wallet?.secret || null
  });
});

app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.json({ ok: true });
  try {
    const token = authHeader.replace('Bearer ', '');
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.sessionToken) {
      deleteUserSessionByToken(decoded.sessionToken);
    }
  } catch {}
  res.json({ ok: true });
});

// 用户认证中间件
function userAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: '需要登录' });
  try {
    const token = authHeader.replace('Bearer ', '');
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = getUserById(decoded.userId);
    if (!user) return res.status(401).json({ error: '用户不存在' });
    if (user.status === 'suspended') return res.status(403).json({ error: '账号已被停用' });

    // 更新会话活跃时间
    if (decoded.sessionToken) {
      const session = getUserSessionByToken(decoded.sessionToken);
      if (session) {
        const ip = req.ip || req.socket?.remoteAddress || '';
        updateSessionActivity(session.id, ip);

        // 并发检测：5分钟内超过4个不同IP → 自动停用
        const recentIPs = countRecentIPs(user.id, 5);
        if (recentIPs > 4) {
          updateUserStatus(user.id, 'suspended');
          return res.status(403).json({ error: '检测到异常登录，账号已被自动停用' });
        }
      }
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: '登录已过期' });
  }
}

app.get('/api/auth/me', userAuth, (req, res) => {
  const wallet = getWalletByUserId(req.user.id);
  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      displayName: req.user.display_name,
      status: req.user.status,
      createdAt: req.user.created_at
    },
    walletId: wallet?.id || req.user.wallet_id,
    credits: wallet?.credits || 0
  });
});

app.get('/api/auth/sessions', userAuth, (req, res) => {
  const sessions = listUserSessions(req.user.id);
  res.json(sessions.map(s => ({
    id: s.id,
    deviceLabel: s.device_label,
    ipAddress: s.ip_address,
    lastActive: s.last_active,
    createdAt: s.created_at
  })));
});

app.delete('/api/auth/sessions/:id', userAuth, (req, res) => {
  const sessions = listUserSessions(req.user.id);
  const target = sessions.find(s => s.id === +req.params.id);
  if (!target) return res.status(404).json({ error: '会话不存在' });
  deleteUserSession(+req.params.id);
  res.json({ ok: true });
});

// ===== 创作者认证 =====
app.post('/api/creator/register', async (req, res) => {
  const { username, password, displayName } = req.body;
  if (!username || !password) return res.status(400).json({ error: '缺少用户名或密码' });
  if (getCreatorByUsername(username)) return res.status(400).json({ error: '用户名已存在' });
  const hash = await bcrypt.hash(password, 10);
  createCreator(username, hash, displayName);
  const creator = getCreatorByUsername(username);
  const token = jwt.sign({ creatorId: creator.id, username }, JWT_SECRET, { expiresIn: '7d' });
  res.cookie("shishi_creator_token", token, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000, sameSite: "strict" });
  res.json({ ok: true, token, creator: { id: creator.id, username, displayName: creator.display_name } });
});

app.post('/api/creator/login', async (req, res) => {
  const { username, password } = req.body;
  const creator = getCreatorByUsername(username);
  if (!creator) return res.status(401).json({ error: '用户名或密码错误' });
  const valid = await bcrypt.compare(password, creator.password_hash);
  if (!valid) return res.status(401).json({ error: '用户名或密码错误' });
  const token = jwt.sign({ creatorId: creator.id, username }, JWT_SECRET, { expiresIn: '7d' });
  res.cookie("shishi_creator_token", token, { httpOnly: true, maxAge: 7 * 24 * 60 * 60 * 1000, sameSite: "strict" });
  res.json({ ok: true, token, creator: { id: creator.id, username, displayName: creator.display_name } });
});

// 创作者页面认证中间件（检查 cookie）
function creatorPageAuth(req, res, next) {
  const token = req.cookies?.shishi_creator_token;
  if (!token) return res.redirect("/creator-login");
  try {
    jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.clearCookie("shishi_creator_token");
    res.redirect("/creator-login");
  }
}

function creatorAuth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: '需要登录' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.creator = decoded;
    next();
  } catch {
    res.status(401).json({ error: '登录已过期' });
  }
}

app.get('/api/creator/projects', creatorAuth, (req, res) => {
  res.json(listCreatorProjects(req.creator.creatorId));
});

app.post('/api/creator/projects', creatorAuth, (req, res) => {
  const { name, description, projectType } = req.body;
  if (!name) return res.status(400).json({ error: '缺少项目名称' });
  createProject(req.creator.creatorId, name, description, projectType);
  const projects = listCreatorProjects(req.creator.creatorId);
  const newest = projects[0];
  res.json({ ok: true, projectId: newest?.id });
});

// 获取单个项目
app.get('/api/creator/projects/:id', creatorAuth, (req, res) => {
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  if (project.creator_id !== req.creator.creatorId) return res.status(403).json({ error: '无权访问' });
  res.json(project);
});

// 更新项目
app.put('/api/creator/projects/:id', creatorAuth, (req, res) => {
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  if (project.creator_id !== req.creator.creatorId) return res.status(403).json({ error: '无权操作' });
  updateProject(+req.params.id, req.body);
  res.json({ ok: true });
});

// 删除项目
app.delete('/api/creator/projects/:id', creatorAuth, (req, res) => {
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  if (project.creator_id !== req.creator.creatorId) return res.status(403).json({ error: '无权操作' });
  deleteProject(+req.params.id);
  res.json({ ok: true });
});

// 上传 HTML 游戏文件到项目
app.post('/api/creator/projects/:id/upload', creatorAuth, upload.single('gameFile'), (req, res) => {
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  if (project.creator_id !== req.creator.creatorId) return res.status(403).json({ error: '无权操作' });

  if (!req.file) return res.status(400).json({ error: '请选择文件' });

  // 只允许 HTML 文件
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (ext !== '.html' && ext !== '.htm') {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: '只支持 .html 或 .htm 文件' });
  }

  // 创建项目游戏目录
  const projectSlug = `creator-project-${project.id}`;
  const gameDir = path.join(__dirname, 'storage', 'games', projectSlug);
  fs.mkdirSync(gameDir, { recursive: true });

  // 复制文件
  const dest = path.join(gameDir, 'index.html');
  fs.copyFileSync(req.file.path, dest);
  fs.unlinkSync(req.file.path);

  // 更新项目 game_path
  const gamePath = `/storage/games/${projectSlug}/index.html`;
  updateProject(+req.params.id, { game_path: gamePath });

  res.json({ ok: true, gamePath });
});

// 发布项目为平台游戏
app.post('/api/creator/projects/:id/publish', creatorAuth, async (req, res) => {
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  if (project.creator_id !== req.creator.creatorId) return res.status(403).json({ error: '无权操作' });
  const slug = 'creator-' + project.id + '-' + Date.now();
  const { gameDir, entryPath } = publishProjectAsGame(project, slug);

  // 根据项目类型选择不同的构建方式
  if (project.project_type === 'visual_novel') {
    // AVG 视觉小说：使用 AVG 构建器
    const { buildAvgGameHtml } = await import('./build-avg-game.js');
    const avgData = getAvgProjectData(project.id);
    const gameHtml = buildAvgGameHtml(project.name, avgData.characters, avgData.scenes, avgData.chapters, avgData.beats);
    fs.writeFileSync(path.join(gameDir, 'index.html'), gameHtml);
  } else {
    // 文字游戏：使用原有构建器
    let worldbook = [], rules = {};
    try { worldbook = JSON.parse(project.worldbook_data || '[]'); } catch {}
    try { rules = JSON.parse(project.rules_data || '{}'); } catch {}
    const gameHtml = buildGameHtml(project.name, worldbook, rules);
    fs.writeFileSync(path.join(gameDir, 'index.html'), gameHtml);
  }

  try {
    const tags = project.project_type === 'visual_novel' ? ['创作者', '视觉小说'] : ['创作者'];
    addGame({ slug, title: project.name, summary: project.description || '', coverPath: project.cover_path || '', entryPath, tags });
    updateProject(project.id, { status: 'published', game_path: entryPath });
    res.json({ ok: true, slug });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ===== AVG 视觉小说路由 =====

// 辅助函数：检查项目所有权
function checkAvgOwnership(req, res, projectId) {
  const project = getProject(projectId);
  if (!project) { res.status(404).json({ error: '项目不存在' }); return null; }
  if (project.creator_id !== req.creator.creatorId) { res.status(403).json({ error: '无权操作' }); return null; }
  return project;
}

// --- 角色 ---
app.get('/api/creator/projects/:id/avg/characters', creatorAuth, (req, res) => {
  if (!checkAvgOwnership(req, res, +req.params.id)) return;
  res.json(listAvgCharacters(+req.params.id));
});

app.post('/api/creator/projects/:id/avg/characters', creatorAuth, (req, res) => {
  if (!checkAvgOwnership(req, res, +req.params.id)) return;
  const { name, description, personality } = req.body;
  if (!name) return res.status(400).json({ error: '缺少角色名称' });
  const charId = createAvgCharacter(+req.params.id, name, description, personality);
  res.json({ ok: true, id: charId });
});

app.put('/api/creator/avg/characters/:charId', creatorAuth, (req, res) => {
  const char = getAvgCharacter(+req.params.charId);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  if (!checkAvgOwnership(req, res, char.project_id)) return;
  updateAvgCharacter(+req.params.charId, req.body);
  res.json({ ok: true });
});

app.delete('/api/creator/avg/characters/:charId', creatorAuth, (req, res) => {
  const char = getAvgCharacter(+req.params.charId);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  if (!checkAvgOwnership(req, res, char.project_id)) return;
  deleteAvgCharacter(+req.params.charId);
  res.json({ ok: true });
});

app.post('/api/creator/avg/characters/:charId/upload-portrait', creatorAuth, upload.single('portrait'), (req, res) => {
  const char = getAvgCharacter(+req.params.charId);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  if (!checkAvgOwnership(req, res, char.project_id)) return;
  if (!req.file) return res.status(400).json({ error: '请选择文件' });

  const dir = path.join(__dirname, 'storage', 'avg', 'characters', String(char.project_id), String(char.id));
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(req.file.originalname).toLowerCase() || '.webp';
  const dest = path.join(dir, `portrait${ext}`);
  fs.copyFileSync(req.file.path, dest);
  fs.unlinkSync(req.file.path);

  const portraitPath = `/storage/avg/characters/${char.project_id}/${char.id}/portrait${ext}`;
  updateAvgCharacter(char.id, { portrait_path: portraitPath });
  res.json({ ok: true, path: portraitPath });
});

app.post('/api/creator/avg/characters/:charId/upload-expression', creatorAuth, upload.single('expression'), (req, res) => {
  const char = getAvgCharacter(+req.params.charId);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  if (!checkAvgOwnership(req, res, char.project_id)) return;
  if (!req.file) return res.status(400).json({ error: '请选择文件' });
  const exprName = req.body.expressionName || 'neutral';

  const dir = path.join(__dirname, 'storage', 'avg', 'characters', String(char.project_id), String(char.id));
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(req.file.originalname).toLowerCase() || '.webp';
  const dest = path.join(dir, `${exprName}${ext}`);
  fs.copyFileSync(req.file.path, dest);
  fs.unlinkSync(req.file.path);

  const exprPath = `/storage/avg/characters/${char.project_id}/${char.id}/${exprName}${ext}`;
  const expressions = typeof char.expressions === 'object' ? char.expressions : {};
  expressions[exprName] = exprPath;
  updateAvgCharacter(char.id, { expressions });
  res.json({ ok: true, path: exprPath, expressions });
});

// --- Live2D 数据 ---
app.put('/api/creator/avg/characters/:charId/live2d-data', creatorAuth, (req, res) => {
  const char = getAvgCharacter(+req.params.charId);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  if (!checkAvgOwnership(req, res, char.project_id)) return;

  const fields = {};
  if (req.body.live2d_data !== undefined) fields.live2d_data = req.body.live2d_data;
  if (req.body.extra_portraits !== undefined) fields.extra_portraits = req.body.extra_portraits;

  if (Object.keys(fields).length === 0) {
    return res.status(400).json({ error: '请提供 live2d_data 或 extra_portraits' });
  }

  updateAvgCharacter(char.id, fields);
  res.json({ ok: true });
});

// --- 场景 ---
app.get('/api/creator/projects/:id/avg/scenes', creatorAuth, (req, res) => {
  if (!checkAvgOwnership(req, res, +req.params.id)) return;
  res.json(listAvgScenes(+req.params.id));
});

app.post('/api/creator/projects/:id/avg/scenes', creatorAuth, (req, res) => {
  if (!checkAvgOwnership(req, res, +req.params.id)) return;
  const { name, description } = req.body;
  if (!name) return res.status(400).json({ error: '缺少场景名称' });
  const sceneId = createAvgScene(+req.params.id, name, description);
  res.json({ ok: true, id: sceneId });
});

app.put('/api/creator/avg/scenes/:sceneId', creatorAuth, (req, res) => {
  const scene = getAvgScene(+req.params.sceneId);
  if (!scene) return res.status(404).json({ error: '场景不存在' });
  if (!checkAvgOwnership(req, res, scene.project_id)) return;
  updateAvgScene(+req.params.sceneId, req.body);
  res.json({ ok: true });
});

app.delete('/api/creator/avg/scenes/:sceneId', creatorAuth, (req, res) => {
  const scene = getAvgScene(+req.params.sceneId);
  if (!scene) return res.status(404).json({ error: '场景不存在' });
  if (!checkAvgOwnership(req, res, scene.project_id)) return;
  deleteAvgScene(+req.params.sceneId);
  res.json({ ok: true });
});

app.post('/api/creator/avg/scenes/:sceneId/upload-image', creatorAuth, upload.single('sceneImage'), (req, res) => {
  const scene = getAvgScene(+req.params.sceneId);
  if (!scene) return res.status(404).json({ error: '场景不存在' });
  if (!checkAvgOwnership(req, res, scene.project_id)) return;
  if (!req.file) return res.status(400).json({ error: '请选择文件' });

  const variant = req.body.variant || null;
  const dir = path.join(__dirname, 'storage', 'avg', 'scenes', String(scene.project_id), String(scene.id));
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(req.file.originalname).toLowerCase() || '.webp';
  const fileName = variant ? `${variant}${ext}` : `base${ext}`;
  const dest = path.join(dir, fileName);
  fs.copyFileSync(req.file.path, dest);
  fs.unlinkSync(req.file.path);

  const imgPath = `/storage/avg/scenes/${scene.project_id}/${scene.id}/${fileName}`;
  if (variant) {
    const variants = typeof scene.variants === 'object' ? scene.variants : {};
    variants[variant] = imgPath;
    updateAvgScene(scene.id, { variants });
  } else {
    updateAvgScene(scene.id, { image_path: imgPath });
  }
  res.json({ ok: true, path: imgPath });
});

// --- 章节 ---
app.get('/api/creator/projects/:id/avg/chapters', creatorAuth, (req, res) => {
  if (!checkAvgOwnership(req, res, +req.params.id)) return;
  res.json(listAvgChapters(+req.params.id));
});

app.post('/api/creator/projects/:id/avg/chapters', creatorAuth, (req, res) => {
  if (!checkAvgOwnership(req, res, +req.params.id)) return;
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: '缺少章节名称' });
  const chapterId = createAvgChapter(+req.params.id, name);
  res.json({ ok: true, id: chapterId });
});

app.put('/api/creator/avg/chapters/:chapterId', creatorAuth, (req, res) => {
  const chapter = getAvgChapter(+req.params.chapterId);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!checkAvgOwnership(req, res, chapter.project_id)) return;
  updateAvgChapter(+req.params.chapterId, req.body);
  res.json({ ok: true });
});

app.delete('/api/creator/avg/chapters/:chapterId', creatorAuth, (req, res) => {
  const chapter = getAvgChapter(+req.params.chapterId);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!checkAvgOwnership(req, res, chapter.project_id)) return;
  deleteAvgChapter(+req.params.chapterId);
  res.json({ ok: true });
});

// --- 节拍 ---
app.get('/api/creator/avg/chapters/:chapterId/beats', creatorAuth, (req, res) => {
  const chapter = getAvgChapter(+req.params.chapterId);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!checkAvgOwnership(req, res, chapter.project_id)) return;
  res.json(listAvgBeats(+req.params.chapterId));
});

app.post('/api/creator/avg/chapters/:chapterId/beats', creatorAuth, (req, res) => {
  const chapter = getAvgChapter(+req.params.chapterId);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!checkAvgOwnership(req, res, chapter.project_id)) return;
  const { beatType, data } = req.body;
  if (!beatType) return res.status(400).json({ error: '缺少节拍类型' });
  const beatId = createAvgBeat(+req.params.chapterId, chapter.project_id, beatType, data);
  res.json({ ok: true, id: beatId });
});

app.put('/api/creator/avg/beats/:beatId', creatorAuth, (req, res) => {
  const beat = getAvgBeat(+req.params.beatId);
  if (!beat) return res.status(404).json({ error: '节拍不存在' });
  if (!checkAvgOwnership(req, res, beat.project_id)) return;
  updateAvgBeat(+req.params.beatId, req.body);
  res.json({ ok: true });
});

app.delete('/api/creator/avg/beats/:beatId', creatorAuth, (req, res) => {
  const beat = getAvgBeat(+req.params.beatId);
  if (!beat) return res.status(404).json({ error: '节拍不存在' });
  if (!checkAvgOwnership(req, res, beat.project_id)) return;
  deleteAvgBeat(+req.params.beatId);
  res.json({ ok: true });
});

app.put('/api/creator/avg/chapters/:chapterId/beats/reorder', creatorAuth, (req, res) => {
  const chapter = getAvgChapter(+req.params.chapterId);
  if (!chapter) return res.status(404).json({ error: '章节不存在' });
  if (!checkAvgOwnership(req, res, chapter.project_id)) return;
  const { order } = req.body;
  if (!Array.isArray(order)) return res.status(400).json({ error: '缺少排序数组' });
  order.forEach((beatId, idx) => {
    updateAvgBeat(beatId, { sort_order: idx });
  });
  res.json({ ok: true });
});

// --- AVG 导出/发布 ---
app.post('/api/creator/projects/:id/avg/export', creatorAuth, async (req, res) => {
  const project = checkAvgOwnership(req, res, +req.params.id);
  if (!project) return;
  try {
    const { buildAvgGameHtml } = await import('./build-avg-game.js');
    const avgData = getAvgProjectData(project.id);
    const html = buildAvgGameHtml(project.name, avgData.characters, avgData.scenes, avgData.chapters, avgData.beats);
    res.type('html').send(html);
  } catch (e) {
    res.status(500).json({ error: '导出失败: ' + e.message });
  }
});

// --- AI 辅助生图 ---
app.post('/api/creator/avg/characters/:charId/generate-portrait', creatorAuth, async (req, res) => {
  const char = getAvgCharacter(+req.params.charId);
  if (!char) return res.status(404).json({ error: '角色不存在' });
  if (!checkAvgOwnership(req, res, char.project_id)) return;

  const { prompt, walletId, walletSecret } = req.body;
  if (!prompt) return res.status(400).json({ error: '缺少生图提示词' });
  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });

  // 复用 /api/proxy/image 逻辑
  const providers = listProviders();
  const provider = providers.find(p => p.type === 'image' && p.enabled);
  if (!provider) return res.status(400).json({ error: '没有可用的生图 API 供应商' });

  const apiKey = provider.api_key_encrypted || process.env.PLATFORM_IMAGE_API_KEY;
  if (!apiKey) return res.status(500).json({ error: '平台生图 API 密钥未配置' });

  const ok = deductCredits(walletId, provider.cost_per_call);
  if (!ok) return res.status(402).json({ error: '积分不足' });

  const targetUrl = provider.base_url.endsWith('/images/generations') ? provider.base_url : `${provider.base_url}/images/generations`;
  try {
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({ model: provider.model, prompt, size: '768x1024' })
    });
    const data = await resp.json();
    if (!resp.ok) { addCredits(walletId, provider.cost_per_call); return res.status(resp.status).json(data); }
    logApiCall(walletId, provider.name, 'image', provider.cost_per_call);

    // 如果返回了 base64 图片，保存到 storage
    if (data.data && data.data[0]) {
      const imgData = data.data[0];
      if (imgData.b64_json) {
        const dir = path.join(__dirname, 'storage', 'avg', 'characters', String(char.project_id), String(char.id));
        fs.mkdirSync(dir, { recursive: true });
        const buf = Buffer.from(imgData.b64_json, 'base64');
        fs.writeFileSync(path.join(dir, 'portrait.webp'), buf);
        const portraitPath = `/storage/avg/characters/${char.project_id}/${char.id}/portrait.webp`;
        updateAvgCharacter(char.id, { portrait_path: portraitPath });
        return res.json({ ok: true, path: portraitPath });
      }
      // 如果返回的是 URL，直接返回
      if (imgData.url) return res.json({ ok: true, url: imgData.url });
    }
    res.json(data);
  } catch (e) {
    addCredits(walletId, provider.cost_per_call);
    res.status(500).json({ error: '生图失败: ' + e.message });
  }
});

app.post('/api/creator/avg/scenes/:sceneId/generate-image', creatorAuth, async (req, res) => {
  const scene = getAvgScene(+req.params.sceneId);
  if (!scene) return res.status(404).json({ error: '场景不存在' });
  if (!checkAvgOwnership(req, res, scene.project_id)) return;

  const { prompt, walletId, walletSecret, variant } = req.body;
  if (!prompt) return res.status(400).json({ error: '缺少生图提示词' });
  if (!walletId || !walletSecret) return res.status(401).json({ error: '需要钱包认证' });

  const providers = listProviders();
  const provider = providers.find(p => p.type === 'image' && p.enabled);
  if (!provider) return res.status(400).json({ error: '没有可用的生图 API 供应商' });

  const apiKey = provider.api_key_encrypted || process.env.PLATFORM_IMAGE_API_KEY;
  if (!apiKey) return res.status(500).json({ error: '平台生图 API 密钥未配置' });

  const ok = deductCredits(walletId, provider.cost_per_call);
  if (!ok) return res.status(402).json({ error: '积分不足' });

  const targetUrl = provider.base_url.endsWith('/images/generations') ? provider.base_url : `${provider.base_url}/images/generations`;
  try {
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({ model: provider.model, prompt, size: '1920x1080' })
    });
    const data = await resp.json();
    if (!resp.ok) { addCredits(walletId, provider.cost_per_call); return res.status(resp.status).json(data); }
    logApiCall(walletId, provider.name, 'image', provider.cost_per_call);

    if (data.data && data.data[0]) {
      const imgData = data.data[0];
      if (imgData.b64_json) {
        const dir = path.join(__dirname, 'storage', 'avg', 'scenes', String(scene.project_id), String(scene.id));
        fs.mkdirSync(dir, { recursive: true });
        const fileName = variant ? `${variant}.webp` : 'base.webp';
        const buf = Buffer.from(imgData.b64_json, 'base64');
        fs.writeFileSync(path.join(dir, fileName), buf);
        const imgPath = `/storage/avg/scenes/${scene.project_id}/${scene.id}/${fileName}`;
        if (variant) {
          const variants = typeof scene.variants === 'object' ? scene.variants : {};
          variants[variant] = imgPath;
          updateAvgScene(scene.id, { variants });
        } else {
          updateAvgScene(scene.id, { image_path: imgPath });
        }
        return res.json({ ok: true, path: imgPath });
      }
      if (imgData.url) return res.json({ ok: true, url: imgData.url });
    }
    res.json(data);
  } catch (e) {
    addCredits(walletId, provider.cost_per_call);
    res.status(500).json({ error: '生图失败: ' + e.message });
  }
});

// --- AI 剧本解析 ---
app.post('/api/creator/projects/:id/avg/parse-script', creatorAuth, async (req, res) => {
  const project = checkAvgOwnership(req, res, +req.params.id);
  if (!project) return;

  const { script, providerId, customConfig } = req.body;
  if (!script || typeof script !== 'string' || script.trim().length < 10) {
    return res.status(400).json({ error: '剧本内容太短，请至少提供 10 个字' });
  }

  // 确定 LLM 配置
  let llmConfig = null;

  if (customConfig && customConfig.apiKey) {
    // 使用创作者自定义 API
    llmConfig = {
      baseUrl: customConfig.baseUrl || 'https://api.deepseek.com/v1',
      apiKey: customConfig.apiKey,
      model: customConfig.model || 'deepseek-chat'
    };
  } else {
    // 使用平台内置供应商
    const providers = listProviders();
    const chatProvider = providerId
      ? providers.find(p => p.id === providerId && p.type === 'chat' && p.enabled !== 0)
      : providers.find(p => p.type === 'chat' && p.enabled !== 0);

    if (!chatProvider) {
      return res.status(400).json({ error: '没有可用的平台 AI 供应商，请先配置或使用自定义 API' });
    }

    llmConfig = {
      baseUrl: chatProvider.base_url,
      apiKey: chatProvider.api_key_encrypted || process.env.PLATFORM_LLM_API_KEY,
      model: chatProvider.model
    };

    if (!llmConfig.apiKey) {
      return res.status(500).json({ error: '平台 API 密钥未配置' });
    }
  }

  try {
    const { parseScript } = await import('./scripts/avg-ai-parser.js');
    const result = await parseScript(script.trim(), llmConfig);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: '解析失败: ' + e.message });
  }
});

// ===== 健康检查 =====
app.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// ===== 启动 =====
// ===== 环境变量检查 =====
function checkEnv() {
  const warnings = [];
  if (!process.env.JWT_SECRET) warnings.push("JWT_SECRET not set, using default (insecure)");
  if (!process.env.ADMIN_USERNAME) warnings.push("ADMIN_USERNAME not set, using default");
  if (!process.env.ADMIN_PASSWORD) warnings.push("ADMIN_PASSWORD not set, using default");
  if (warnings.length > 0) {
    console.warn("\n  Security warnings:");
    warnings.forEach(w => console.warn("    - " + w));
    console.warn("    Please configure these in .env file\n");
  }
}

async function main() {
  checkEnv();
  await initDB();
  app.listen(PORT, () => {
    console.log(`\n  石室文游平台已启动`);
    console.log(`  地址: http://localhost:${PORT}`);
    console.log(`  后台: http://localhost:${PORT}/admin`);
    console.log(`  工坊: http://localhost:${PORT}/workshop\n`);
  });
}

main().catch(err => {
  console.error('启动失败:', err);
  process.exit(1);
});
