/**
 * server.js — 石室文游平台后端
 * Express 5 + sql.js
 */
import 'dotenv/config';
import express from 'express';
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
  listProviders, getProvider, addProvider,
  submitBug, listBugs, updateBugStatus,
  logApiCall,
  generateRechargeKeys, redeemKey, listRechargeKeys,
  getCreatorByUsername, createCreator, listCreatorProjects, createProject,
  getProject, updateProject, deleteProject, publishProjectAsGame,
  getStats,
  getWalletApiKeys, setWalletApiKey, getWalletApiKey, removeWalletApiKey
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

// 速率限制：API 代理
const proxyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: '请求过于频繁，请稍后再试' }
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
app.get('/workshop', (req, res) => res.sendFile(path.join(__dirname, 'public/pages/workshop.html')));
app.get('/creator-login', (req, res) => res.sendFile(path.join(__dirname, 'public/pages/creator-login.html')));

// 游戏 HTML 自动注入 bridge.js
app.get('/game-content/:slug/:file', (req, res) => {
  const slug = req.params.slug;
  const rest = req.params.file || 'index.html';
  const filePath = path.join(__dirname, 'storage', 'games', slug, rest);

  if (!fs.existsSync(filePath)) return res.status(404).send('游戏文件未找到');

  if (rest.endsWith('.html') || rest.endsWith('.htm')) {
    let html = fs.readFileSync(filePath, 'utf-8');
    const bridgeScript = `<script src="/public/js/bridge.js"></script>`;
    if (!html.includes('bridge.js')) {
      html = html.replace(/<head>/i, `<head>\n${bridgeScript}`);
    }
    res.type('html').send(html);
  } else {
    res.sendFile(filePath);
  }
});

// ===== 钱包 API =====
app.post('/api/wallet/create', (req, res) => {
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
  const { walletId, providerId, messages, originalUrl, originalBody, stream } = req.body;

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
    apiKey = process.env.PLATFORM_LLM_API_KEY || provider.api_key_encrypted;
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

  let targetUrl = originalUrl || `${baseUrl}/chat/completions`;
  if (!targetUrl.startsWith('http')) {
    targetUrl = `${baseUrl}${targetUrl.startsWith('/') ? '' : '/'}${targetUrl}`;
  }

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
  const { walletId, providerId, prompt, negativePrompt, width, height, model, originalUrl, originalBody } = req.body;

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
    apiKey = process.env.PLATFORM_IMAGE_API_KEY || provider.api_key_encrypted;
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

  let targetUrl = originalUrl || `${baseUrl}/images/generations`;
  if (!targetUrl.startsWith('http')) {
    targetUrl = `${baseUrl}${targetUrl.startsWith('/') ? '' : '/'}${targetUrl}`;
  }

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

// ===== Admin 认证中间件 =====
function adminAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: '需要管理员认证' });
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

app.get('/api/admin/recharge-keys', adminAuth, (req, res) => res.json(listRechargeKeys()));

app.post('/api/admin/recharge-keys/generate', adminAuth, (req, res) => {
  const { count, credits } = req.body;
  const keys = generateRechargeKeys(count || 5, credits || 100);
  res.json(keys);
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
  res.json({ ok: true, token, creator: { id: creator.id, username, displayName: creator.display_name } });
});

app.post('/api/creator/login', async (req, res) => {
  const { username, password } = req.body;
  const creator = getCreatorByUsername(username);
  if (!creator) return res.status(401).json({ error: '用户名或密码错误' });
  const valid = await bcrypt.compare(password, creator.password_hash);
  if (!valid) return res.status(401).json({ error: '用户名或密码错误' });
  const token = jwt.sign({ creatorId: creator.id, username }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ ok: true, token, creator: { id: creator.id, username, displayName: creator.display_name } });
});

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
  const { name, description } = req.body;
  if (!name) return res.status(400).json({ error: '缺少项目名称' });
  createProject(req.creator.creatorId, name, description);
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

// 发布项目为平台游戏
app.post('/api/creator/projects/:id/publish', creatorAuth, (req, res) => {
  const project = getProject(+req.params.id);
  if (!project) return res.status(404).json({ error: '项目不存在' });
  if (project.creator_id !== req.creator.creatorId) return res.status(403).json({ error: '无权操作' });
  const slug = 'creator-' + project.id + '-' + Date.now();
  const { gameDir, entryPath } = publishProjectAsGame(project, slug);
  let worldbook = [], rules = {};
  try { worldbook = JSON.parse(project.worldbook_data || '[]'); } catch {}
  try { rules = JSON.parse(project.rules_data || '{}'); } catch {}
  const gameHtml = buildGameHtml(project.name, worldbook, rules);
  fs.writeFileSync(path.join(gameDir, 'index.html'), gameHtml);
  try {
    addGame({ slug, title: project.name, summary: project.description || '', coverPath: project.cover_path || '', entryPath, tags: ['创作者'] });
    updateProject(project.id, { status: 'published', game_path: entryPath });
    res.json({ ok: true, slug });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ===== 健康检查 =====
app.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// ===== 启动 =====
async function main() {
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
