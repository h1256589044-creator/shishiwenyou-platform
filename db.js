/**
 * db.js — 数据库层（sql.js，纯 JS SQLite）
 * 所有数据库操作都在这一个文件里
 */
import initSqlJs from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, 'data', 'platform.db');

let db = null;

// sql.js exec() 参数绑定不稳定，用 prepare+bind 替代
function query(sql, params) {
  if (!params || params.length === 0) return db.exec(sql);
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const cols = stmt.getColumnNames();
  const rows = [];
  while (stmt.step()) rows.push(stmt.get());
  stmt.free();
  if (rows.length === 0) return [];
  return [{ columns: cols, values: rows }];
}


/** 初始化数据库，建表 + seed */
export async function initDB() {
  const SQL = await initSqlJs();

  // 如果数据库文件已存在，读取它；否则创建新的
  if (fs.existsSync(DB_PATH)) {
    const buf = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buf);
  } else {
    db = new SQL.Database();
  }

  // 建表
  db.run(`
    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      credits INTEGER DEFAULT 50,
      created_at TEXT DEFAULT (datetime('now')),
      last_seen TEXT DEFAULT (datetime('now')),
      secret TEXT DEFAULT ''
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      summary TEXT DEFAULT '',
      cover_path TEXT DEFAULT '',
      entry_path TEXT DEFAULT '',
      tags TEXT DEFAULT '[]',
      status TEXT DEFAULT 'published',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS api_providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      type TEXT DEFAULT 'chat',
      base_url TEXT NOT NULL,
      model TEXT DEFAULT '',
      api_key_encrypted TEXT DEFAULT '',
      cost_per_call INTEGER DEFAULT 1,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS wallet_api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_id TEXT NOT NULL,
      provider_type TEXT NOT NULL,
      api_key_encrypted TEXT NOT NULL,
      base_url TEXT DEFAULT '',
      model TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (wallet_id) REFERENCES wallets(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS api_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_id TEXT,
      provider_name TEXT,
      api_type TEXT,
      credits_used INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS bugs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_slug TEXT,
      bug_type TEXT DEFAULT 'other',
      description TEXT DEFAULT '',
      wallet_id TEXT,
      ai_analysis TEXT DEFAULT '',
      status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS recharge_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_code TEXT UNIQUE NOT NULL,
      credits INTEGER DEFAULT 100,
      used_by TEXT DEFAULT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS creators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS creator_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      creator_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      cover_path TEXT DEFAULT '',
      game_path TEXT DEFAULT '',
      status TEXT DEFAULT 'draft',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (creator_id) REFERENCES creators(id)
    )
  `);

  // 为 creator_projects 添加新列（兼容已有数据库）
  try { db.run(`ALTER TABLE creator_projects ADD COLUMN worldbook_data TEXT DEFAULT '[]'`); } catch {}
  try { db.run(`ALTER TABLE creator_projects ADD COLUMN rules_data TEXT DEFAULT '{}'`); } catch {}
  try { db.run(`ALTER TABLE creator_projects ADD COLUMN project_type TEXT DEFAULT 'text_game'`); } catch {}
  try { db.run(`ALTER TABLE creator_projects ADD COLUMN ai_enabled INTEGER DEFAULT 0`); } catch {}
  try { db.run(`ALTER TABLE creator_projects ADD COLUMN ai_config TEXT DEFAULT '{}'`); } catch {}
  try { db.run(`ALTER TABLE creator_projects ADD COLUMN ai_chat_history TEXT DEFAULT '[]'`); } catch {}

  // ===== AVG 视觉小说相关表 =====
  db.run(`
    CREATE TABLE IF NOT EXISTS avg_characters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      personality TEXT DEFAULT '',
      color TEXT DEFAULT '#c8b888',
      portrait_path TEXT DEFAULT '',
      expressions TEXT DEFAULT '{}',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES creator_projects(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS avg_scenes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      image_path TEXT DEFAULT '',
      variants TEXT DEFAULT '{}',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES creator_projects(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS avg_chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES creator_projects(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS avg_beats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chapter_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL,
      beat_type TEXT NOT NULL,
      data TEXT DEFAULT '{}',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (chapter_id) REFERENCES avg_chapters(id),
      FOREIGN KEY (project_id) REFERENCES creator_projects(id)
    )
  `);

  // Phase C1: Live2D 列（兼容已有数据库）
  try { db.run(`ALTER TABLE avg_characters ADD COLUMN live2d_data TEXT DEFAULT ''`); } catch {}
  try { db.run(`ALTER TABLE avg_characters ADD COLUMN extra_portraits TEXT DEFAULT '[]'`); } catch {}

  // ===== 用户注册系统新增表 =====
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      wallet_id TEXT DEFAULT '',
      invite_code_id INTEGER DEFAULT NULL,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now')),
      last_login TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS invite_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      max_uses INTEGER DEFAULT 1,
      used_count INTEGER DEFAULT 0,
      created_by TEXT DEFAULT 'admin',
      expires_at TEXT DEFAULT NULL,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      session_token TEXT UNIQUE NOT NULL,
      device_label TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      last_active TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  // wallets 表加 user_id 列（兼容已有数据库）
  try { db.run(`ALTER TABLE wallets ADD COLUMN user_id INTEGER DEFAULT NULL`); } catch {}

  // Seed 游戏数据
  seedGames();
  // Seed 默认 API providers
  seedProviders();

  save();
  return db;
}

/** 从 seed-games.json 导入游戏 */
function seedGames() {
  const seedPath = path.join(__dirname, 'data', 'seed-games.json');
  if (!fs.existsSync(seedPath)) return;
  const games = JSON.parse(fs.readFileSync(seedPath, 'utf-8'));
  for (const g of games) {
    const esc = (v) => (v || '').replace(/'/g, "''");
    const sql = "INSERT OR IGNORE INTO games (slug, title, summary, cover_path, entry_path) VALUES ('" + esc(g.slug) + "','" + esc(g.title) + "','" + esc(g.summary || '') + "','" + esc(g.coverPath || '') + "','/storage/games/" + esc(g.slug) + "/index.html')";
    try { db.run(sql); } catch(e) { console.error('[seed] game error:', g.slug, e.message); }
  }
}

/** Seed 默认 API 供应商 */
function seedProviders() {
  // [名称, 类型, Base URL, 模型名, API Key(空=用.env里的), 积分/次]
  // 积分定价参考: DeepSeek≈0.01元/次=1积分, Claude≈0.2-0.4元/次=5-8积分
  const rows = [
    // --- DeepSeek 官方 ---
    ["DeepSeek V3", "chat", "https://api.deepseek.com/v1", "deepseek-chat", "", 1],
    ["DeepSeek V4 Flash", "chat", "https://api.deepseek.com/v1", "deepseek-v4-flash", "", 1],
    ["DeepSeek V4 Pro", "chat", "https://api.deepseek.com/v1", "deepseek-v4-pro", "", 2],
    ["DeepSeek R1", "chat", "https://api.deepseek.com/v1", "deepseek-reasoner", "", 3],
    // --- Claude 中转 (kxaug) ---
    ["Claude Opus 4.6 (A)", "chat", "https://pay.kxaug.xyz/v1", "claude-opus-4-6", "", 8],
    // --- Claude 中转 (naapi) ---
    ["Claude Opus 4.6 Thinking (B)", "chat", "https://naapi.cc/v1", "ac-claude-opus-4-6-thinking", "", 5],
    // --- Claude 中转 (keeps - SAIKOU) ---
    ["Claude Opus 4.5 Thinking (S)", "chat", "https://api.keeps.cc/v1", "[SAIKOU]claude-opus-4-5-thinking", "", 6],
    // --- Claude 中转 (keeps - lm) ---
    ["Claude Opus 4.6 Thinking (L)", "chat", "https://api.keeps.cc/v1", "［lm］claude-opus-4-6-thinking", "", 5],
    // --- Gemini 中转 (naapi) ---
    ["Gemini 3.1 Pro", "chat", "https://naapi.cc/v1", "gemini-3.1-pro-preview", "", 3],
    ["Gemini 2.5 Flash Lite", "chat", "https://naapi.cc/v1", "gemini-2.5-flash-lite", "", 2],
    ["Gemini 3 Pro", "chat", "https://naapi.cc/v1", "gemini-3-pro-preview", "", 3],
    // --- 生图 ---
    ["GPT Image 2", "image", "https://naapi.cc/v1", "gpt-image-2", "", 3],
  ];
  for (const r of rows) {
    const esc = (v) => String(v).replace(/'/g, "''");
    const sql = "INSERT OR IGNORE INTO api_providers (name, type, base_url, model, api_key_encrypted, cost_per_call) VALUES ('" + esc(r[0]) + "','" + esc(r[1]) + "','" + esc(r[2]) + "','" + esc(r[3]) + "','" + esc(r[4]) + "'," + r[5] + ")";
    try { db.run(sql); } catch(e) { console.error('[seed] provider error:', r[0], e.message); }
  }
}

/** 持久化数据库到文件 */
export function save() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, buffer);
}

// ===== 钱包操作 =====

export function createWallet() {
  const id = crypto.randomUUID();
  const secret = crypto.randomBytes(32).toString('hex');
  db.run(`INSERT INTO wallets (id, secret) VALUES (?, ?)`, [id, secret]);
  save();
  return { id, credits: 50, secret };
}

export function getWallet(id) {
  const result = query(`SELECT id, credits, created_at FROM wallets WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const [wid, credits, created_at] = result[0].values[0];
  return { id: wid, credits, created_at };
}


export function verifyWallet(id, secret) {
  const result = query(`SELECT secret FROM wallets WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return false;
  return result[0].values[0][0] === secret;
}

export function deductCredits(walletId, amount) {
  const wallet = getWallet(walletId);
  if (!wallet || wallet.credits < amount) return false;
  db.run(`UPDATE wallets SET credits = credits - ? WHERE id = ?`, [amount, walletId]);
  save();
  return true;
}

export function addCredits(walletId, amount) {
  db.run(`UPDATE wallets SET credits = credits + ? WHERE id = ?`, [amount, walletId]);
  save();
}

// ===== 充值密钥 =====

export function generateRechargeKeys(count, creditsPerKey) {
  const keys = [];
  for (let i = 0; i < count; i++) {
    const code = 'SK-' + crypto.randomBytes(8).toString('hex').toUpperCase();
    db.run(`INSERT INTO recharge_keys (key_code, credits) VALUES (?, ?)`, [code, creditsPerKey]);
    keys.push({ code, credits: creditsPerKey });
  }
  save();
  return keys;
}

export function redeemKey(walletId, keyCode) {
  const result = query(`SELECT id, credits, used_by FROM recharge_keys WHERE key_code = ?`, [keyCode]);
  if (result.length === 0 || result[0].values.length === 0) return { ok: false, error: '密钥不存在' };
  const [id, credits, usedBy] = result[0].values[0];
  if (usedBy) return { ok: false, error: '密钥已被使用' };

  db.run(`UPDATE recharge_keys SET used_by = ?, used_at = datetime('now') WHERE id = ?`, [walletId, id]);
  addCredits(walletId, credits);
  return { ok: true, credits };
}

export function listRechargeKeys() {
  const result = db.exec(`SELECT key_code, credits, used_by, used_at, created_at FROM recharge_keys ORDER BY created_at DESC`);
  if (result.length === 0) return [];
  return result[0].values.map(([code, credits, usedBy, usedAt, createdAt]) => ({
    code, credits, usedBy, usedAt, createdAt
  }));
}

// ===== 游戏操作 =====

export function listGames(status = null) {
  let sql;
  if (status) {
    sql = "SELECT * FROM games WHERE status = '" + String(status).replace(/'/g, "''") + "' ORDER BY sort_order, created_at DESC";
  } else {
    sql = 'SELECT * FROM games ORDER BY sort_order, created_at DESC';
  }
  const result = db.exec(sql);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    if (obj.tags) try { obj.tags = JSON.parse(obj.tags); } catch { obj.tags = []; }
    return obj;
  });
}

export function getGame(slug) {
  const result = query(`SELECT * FROM games WHERE slug = ?`, [slug]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  if (obj.tags) try { obj.tags = JSON.parse(obj.tags); } catch { obj.tags = []; }
  return obj;
}

export function addGame({ slug, title, summary, coverPath, entryPath, tags }) {
  db.run(
    `INSERT INTO games (slug, title, summary, cover_path, entry_path, tags) VALUES (?, ?, ?, ?, ?, ?)`,
    [slug, title, summary || '', coverPath || '', entryPath || '', JSON.stringify(tags || [])]
  );
  save();
}

export function updateGame(slug, fields) {
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    const col = k.replace(/([A-Z])/g, '_$1').toLowerCase();
    sets.push(`${col} = ?`);
    params.push(k === 'tags' ? JSON.stringify(v) : v);
  }
  params.push(slug);
  db.run(`UPDATE games SET ${sets.join(', ')} WHERE slug = ?`, params);
  save();
}

export function deleteGame(slug) {
  db.run(`UPDATE games SET status = 'removed' WHERE slug = ?`, [slug]);
  save();
}

// ===== API 供应商 =====

export function listProviders() {
  const result = db.exec('SELECT * FROM api_providers ORDER BY type, cost_per_call');
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

export function getProvider(id) {
  const result = query(`SELECT * FROM api_providers WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function addProvider({ name, type, baseUrl, model, apiKey, costPerCall }) {
  db.run(
    `INSERT INTO api_providers (name, type, base_url, model, api_key_encrypted, cost_per_call) VALUES (?, ?, ?, ?, ?, ?)`,
    [name, type || 'chat', baseUrl, model || '', apiKey || '', costPerCall || 1]
  );
  save();
}

export function updateProvider(id, fields) {
  const allowed = ['name', 'type', 'base_url', 'model', 'api_key_encrypted', 'cost_per_call', 'enabled'];
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    params.push(v);
  }
  if (sets.length === 0) return;
  params.push(id);
  db.run(`UPDATE api_providers SET ${sets.join(', ')} WHERE id = ?`, params);
  save();
}

export function deleteProvider(id) {
  db.run(`DELETE FROM api_providers WHERE id = ?`, [id]);
  save();
}

// ===== Bug 操作 =====

export function submitBug({ gameSlug, bugType, description, walletId }) {
  db.run(
    `INSERT INTO bugs (game_slug, bug_type, description, wallet_id) VALUES (?, ?, ?, ?)`,
    [gameSlug, bugType || 'other', description, walletId || '']
  );
  save();
}

export function listBugs(gameSlug = null) {
  let sql;
  if (gameSlug) {
    sql = "SELECT * FROM bugs WHERE game_slug = '" + String(gameSlug).replace(/'/g, "''") + "' ORDER BY created_at DESC";
  } else {
    sql = 'SELECT * FROM bugs ORDER BY created_at DESC';
  }
  const result = db.exec(sql);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

export function updateBugStatus(id, status) {
  db.run(`UPDATE bugs SET status = ? WHERE id = ?`, [status, id]);
  save();
}

// ===== API 日志 =====

export function logApiCall(walletId, providerName, apiType, creditsUsed) {
  db.run(
    `INSERT INTO api_logs (wallet_id, provider_name, api_type, credits_used) VALUES (?, ?, ?, ?)`,
    [walletId, providerName, apiType, creditsUsed]
  );
  save();
}

// ===== 创作者 =====

export function getCreatorByUsername(username) {
  const result = query(`SELECT * FROM creators WHERE username = ?`, [username]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function createCreator(username, passwordHash, displayName) {
  db.run(
    `INSERT INTO creators (username, password_hash, display_name) VALUES (?, ?, ?)`,
    [username, passwordHash, displayName || username]
  );
  save();
}

export function listCreatorProjects(creatorId) {
  const result = query(`SELECT * FROM creator_projects WHERE creator_id = ? ORDER BY created_at DESC`, [creatorId]);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

// 管理员查看所有创作者项目（含创作者用户名）
export function listAllProjects() {
  const result = query(
    `SELECT p.*, c.username AS creator_username FROM creator_projects p LEFT JOIN creators c ON p.creator_id = c.id ORDER BY p.created_at DESC`,
    []
  );
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

export function createProject(creatorId, name, description, projectType) {
  db.run(
    `INSERT INTO creator_projects (creator_id, name, description, project_type) VALUES (?, ?, ?, ?)`,
    [creatorId, name, description || '', projectType || 'text_game']
  );
  save();
}

// ===== 统计 =====

export function getStats() {
  const walletCount = db.exec(`SELECT COUNT(*) FROM wallets`)[0]?.values[0][0] || 0;
  const gameCount = db.exec(`SELECT COUNT(*) FROM games WHERE status = 'published'`)[0]?.values[0][0] || 0;
  const bugCount = db.exec(`SELECT COUNT(*) FROM bugs`)[0]?.values[0][0] || 0;
  const apiCallCount = db.exec(`SELECT COUNT(*) FROM api_logs`)[0]?.values[0][0] || 0;
  const totalCreditsUsed = db.exec(`SELECT COALESCE(SUM(credits_used), 0) FROM api_logs`)[0]?.values[0][0] || 0;
  const keyCount = db.exec(`SELECT COUNT(*) FROM recharge_keys`)[0]?.values[0][0] || 0;
  const usedKeyCount = db.exec(`SELECT COUNT(*) FROM recharge_keys WHERE used_by IS NOT NULL`)[0]?.values[0][0] || 0;

  const userCount = db.exec(`SELECT COUNT(*) FROM users`)[0]?.values[0][0] || 0;
  const inviteCodeCount = db.exec(`SELECT COUNT(*) FROM invite_codes`)[0]?.values[0][0] || 0;

  return { walletCount, gameCount, bugCount, apiCallCount, totalCreditsUsed, keyCount, usedKeyCount, userCount, inviteCodeCount };
}

// ===== 玩家自定义 API Key =====

export function getWalletApiKeys(walletId) {
  const result = query(
    `SELECT id, provider_type, base_url, model, created_at FROM wallet_api_keys WHERE wallet_id = ?`,
    [walletId]
  );
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

export function setWalletApiKey(walletId, providerType, apiKey, baseUrl, model) {
  // 先删除已有的同类型 key
  db.run(`DELETE FROM wallet_api_keys WHERE wallet_id = ? AND provider_type = ?`, [walletId, providerType]);
  db.run(
    `INSERT INTO wallet_api_keys (wallet_id, provider_type, api_key_encrypted, base_url, model) VALUES (?, ?, ?, ?, ?)`,
    [walletId, providerType, apiKey, baseUrl || '', model || '']
  );
  save();
}

export function getWalletApiKey(walletId, providerType) {
  const result = query(
    `SELECT api_key_encrypted, base_url, model FROM wallet_api_keys WHERE wallet_id = ? AND provider_type = ?`,
    [walletId, providerType]
  );
  if (result.length === 0 || result[0].values.length === 0) return null;
  const [apiKey, baseUrl, model] = result[0].values[0];
  return { apiKey, baseUrl, model };
}

export function removeWalletApiKey(walletId, providerType) {
  db.run(`DELETE FROM wallet_api_keys WHERE wallet_id = ? AND provider_type = ?`, [walletId, providerType]);
  save();
}

// ===== 创作者项目扩展 =====

export function getProject(id) {
  const result = query(`SELECT * FROM creator_projects WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function updateProject(id, fields) {
  const allowed = ['name', 'description', 'cover_path', 'game_path', 'status', 'worldbook_data', 'rules_data', 'project_type', 'ai_enabled', 'ai_config', 'ai_chat_history'];
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    params.push(v);
  }
  if (sets.length === 0) return;
  params.push(id);
  db.run(`UPDATE creator_projects SET ${sets.join(', ')} WHERE id = ?`, params);
  save();
}

export function deleteProject(id) {
  db.run(`DELETE FROM creator_projects WHERE id = ?`, [id]);
  save();
}

export function publishProjectAsGame(project, slug) {
  const gameDir = path.join(__dirname, 'storage', 'games', slug);
  fs.mkdirSync(gameDir, { recursive: true });
  // 返回路径信息供 server.js 使用
  return { gameDir, entryPath: `/storage/games/${slug}/index.html` };
}

// ===== 用户注册系统 =====

export function createUser(email, passwordHash, displayName, walletId, inviteCodeId) {
  db.run(
    `INSERT INTO users (email, password_hash, display_name, wallet_id, invite_code_id) VALUES (?, ?, ?, ?, ?)`,
    [email, passwordHash, displayName || '', walletId || '', inviteCodeId || null]
  );
  save();
  const result = query(`SELECT * FROM users WHERE email = ?`, [email]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function getUserByEmail(email) {
  const result = query(`SELECT * FROM users WHERE email = ?`, [email]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function getUserById(id) {
  const result = query(`SELECT * FROM users WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function updateUserStatus(userId, status) {
  db.run(`UPDATE users SET status = ? WHERE id = ?`, [status, userId]);
  save();
}

export function updateUserLastLogin(userId) {
  db.run(`UPDATE users SET last_login = datetime('now') WHERE id = ?`, [userId]);
  save();
}

export function bindWalletToUser(walletId, userId) {
  db.run(`UPDATE wallets SET user_id = ? WHERE id = ?`, [userId, walletId]);
  save();
}

export function getWalletByUserId(userId) {
  const result = query(`SELECT id, credits, secret FROM wallets WHERE user_id = ?`, [userId]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const [id, credits, secret] = result[0].values[0];
  return { id, credits, secret };
}

// ===== 邀请码 =====

export function createInviteCode(code, maxUses, expiresAt, createdBy) {
  db.run(
    `INSERT INTO invite_codes (code, max_uses, expires_at, created_by) VALUES (?, ?, ?, ?)`,
    [code, maxUses || 1, expiresAt || null, createdBy || 'admin']
  );
  save();
}

export function generateInviteCodes(count, maxUses, expiresAt) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const code = 'INV-' + crypto.randomBytes(6).toString('hex').toUpperCase();
    createInviteCode(code, maxUses, expiresAt, 'admin');
    codes.push({ code, maxUses: maxUses || 1, expiresAt: expiresAt || null });
  }
  return codes;
}

export function getInviteCode(code) {
  const result = query(`SELECT * FROM invite_codes WHERE code = ?`, [code]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function getInviteCodeById(id) {
  const result = query(`SELECT * FROM invite_codes WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function incrementInviteCodeUsage(codeId) {
  db.run(`UPDATE invite_codes SET used_count = used_count + 1 WHERE id = ?`, [codeId]);
  save();
}

export function listInviteCodes() {
  const result = db.exec(`SELECT * FROM invite_codes ORDER BY created_at DESC`);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

export function updateInviteCode(id, fields) {
  const allowed = ['max_uses', 'expires_at', 'enabled'];
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    params.push(v);
  }
  if (sets.length === 0) return;
  params.push(id);
  db.run(`UPDATE invite_codes SET ${sets.join(', ')} WHERE id = ?`, params);
  save();
}

export function deleteInviteCode(id) {
  db.run(`DELETE FROM invite_codes WHERE id = ?`, [id]);
  save();
}

// ===== 用户会话 =====

export function createUserSession(userId, sessionToken, deviceLabel, ipAddress) {
  db.run(
    `INSERT INTO user_sessions (user_id, session_token, device_label, ip_address) VALUES (?, ?, ?, ?)`,
    [userId, sessionToken, deviceLabel || '', ipAddress || '']
  );
  save();
}

export function getUserSessionByToken(token) {
  const result = query(`SELECT * FROM user_sessions WHERE session_token = ?`, [token]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function listUserSessions(userId) {
  const result = query(`SELECT * FROM user_sessions WHERE user_id = ? ORDER BY last_active DESC`, [userId]);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

export function updateSessionActivity(sessionId, ipAddress) {
  db.run(`UPDATE user_sessions SET last_active = datetime('now'), ip_address = ? WHERE id = ?`, [ipAddress, sessionId]);
  save();
}

export function deleteUserSession(sessionId) {
  db.run(`DELETE FROM user_sessions WHERE id = ?`, [sessionId]);
  save();
}

export function deleteUserSessionByToken(token) {
  db.run(`DELETE FROM user_sessions WHERE session_token = ?`, [token]);
  save();
}

export function cleanExpiredSessions(userId) {
  db.run(`DELETE FROM user_sessions WHERE user_id = ? AND last_active < datetime('now', '-7 days')`, [userId]);
  save();
}

export function countRecentIPs(userId, minutes) {
  const sql = "SELECT COUNT(DISTINCT ip_address) FROM user_sessions WHERE user_id = ? AND last_active > datetime('now', '-" + String(parseInt(minutes)) + " minutes')";
  const result = query(sql, [userId]);
  if (result.length === 0 || result[0].values.length === 0) return 0;
  return result[0].values[0][0] || 0;
}

export function countActiveSessions(userId) {
  const result = query(
    `SELECT COUNT(*) FROM user_sessions WHERE user_id = ? AND last_active > datetime('now', '-7 days')`,
    [userId]
  );
  if (result.length === 0 || result[0].values.length === 0) return 0;
  return result[0].values[0][0] || 0;
}

// ===== 统计扩展 =====

export function getUserCount() {
  const result = db.exec(`SELECT COUNT(*) FROM users`);
  return result[0]?.values[0][0] || 0;
}

export function getInviteCodeCount() {
  const result = db.exec(`SELECT COUNT(*) FROM invite_codes`);
  return result[0]?.values[0][0] || 0;
}

export function listUsers() {
  const result = db.exec(`SELECT id, email, display_name, wallet_id, status, created_at, last_login FROM users ORDER BY created_at DESC`);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

// ===== AVG 角色 =====

export function listAvgCharacters(projectId) {
  const result = query(`SELECT * FROM avg_characters WHERE project_id = ? ORDER BY sort_order, id`, [projectId]);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    try { obj.expressions = JSON.parse(obj.expressions || '{}'); } catch { obj.expressions = {}; }
    try { obj.live2d_data = JSON.parse(obj.live2d_data || ''); } catch { obj.live2d_data = ''; }
    try { obj.extra_portraits = JSON.parse(obj.extra_portraits || '[]'); } catch { obj.extra_portraits = []; }
    return obj;
  });
}

export function getAvgCharacter(id) {
  const result = query(`SELECT * FROM avg_characters WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  try { obj.expressions = JSON.parse(obj.expressions || '{}'); } catch { obj.expressions = {}; }
  try { obj.live2d_data = JSON.parse(obj.live2d_data || ''); } catch { obj.live2d_data = ''; }
  try { obj.extra_portraits = JSON.parse(obj.extra_portraits || '[]'); } catch { obj.extra_portraits = []; }
  return obj;
}

export function createAvgCharacter(projectId, name, description, personality) {
  const maxOrder = query(`SELECT MAX(sort_order) FROM avg_characters WHERE project_id = ?`, [projectId]);
  const nextOrder = (maxOrder.length > 0 && maxOrder[0].values[0][0] !== null) ? maxOrder[0].values[0][0] + 1 : 0;
  db.run(
    `INSERT INTO avg_characters (project_id, name, description, personality, sort_order) VALUES (?, ?, ?, ?, ?)`,
    [projectId, name, description || '', personality || '', nextOrder]
  );
  const result = db.exec(`SELECT last_insert_rowid()`);
  const id = result.length > 0 ? result[0].values[0][0] : null;
  save();
  return id;
}

export function updateAvgCharacter(id, fields) {
  const allowed = ['name', 'description', 'personality', 'color', 'portrait_path', 'expressions', 'sort_order', 'live2d_data', 'extra_portraits'];
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    params.push((k === 'expressions' || k === 'live2d_data' || k === 'extra_portraits') && typeof v === 'object' ? JSON.stringify(v) : v);
  }
  if (sets.length === 0) return;
  params.push(id);
  db.run(`UPDATE avg_characters SET ${sets.join(', ')} WHERE id = ?`, params);
  save();
}

export function deleteAvgCharacter(id) {
  db.run(`DELETE FROM avg_characters WHERE id = ?`, [id]);
  save();
}

// ===== AVG 场景 =====

export function listAvgScenes(projectId) {
  const result = query(`SELECT * FROM avg_scenes WHERE project_id = ? ORDER BY sort_order, id`, [projectId]);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    try { obj.variants = JSON.parse(obj.variants || '{}'); } catch { obj.variants = {}; }
    return obj;
  });
}

export function getAvgScene(id) {
  const result = query(`SELECT * FROM avg_scenes WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  try { obj.variants = JSON.parse(obj.variants || '{}'); } catch { obj.variants = {}; }
  return obj;
}

export function createAvgScene(projectId, name, description) {
  const maxOrder = query(`SELECT MAX(sort_order) FROM avg_scenes WHERE project_id = ?`, [projectId]);
  const nextOrder = (maxOrder.length > 0 && maxOrder[0].values[0][0] !== null) ? maxOrder[0].values[0][0] + 1 : 0;
  db.run(
    `INSERT INTO avg_scenes (project_id, name, description, sort_order) VALUES (?, ?, ?, ?)`,
    [projectId, name, description || '', nextOrder]
  );
  const result = db.exec(`SELECT last_insert_rowid()`);
  const id = result.length > 0 ? result[0].values[0][0] : null;
  save();
  return id;
}

export function updateAvgScene(id, fields) {
  const allowed = ['name', 'description', 'image_path', 'variants', 'sort_order'];
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    params.push(k === 'variants' && typeof v === 'object' ? JSON.stringify(v) : v);
  }
  if (sets.length === 0) return;
  params.push(id);
  db.run(`UPDATE avg_scenes SET ${sets.join(', ')} WHERE id = ?`, params);
  save();
}

export function deleteAvgScene(id) {
  db.run(`DELETE FROM avg_scenes WHERE id = ?`, [id]);
  save();
}

// ===== AVG 章节 =====

export function listAvgChapters(projectId) {
  const result = query(`SELECT * FROM avg_chapters WHERE project_id = ? ORDER BY sort_order, id`, [projectId]);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    return obj;
  });
}

export function getAvgChapter(id) {
  const result = query(`SELECT * FROM avg_chapters WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  return obj;
}

export function createAvgChapter(projectId, name) {
  const maxOrder = query(`SELECT MAX(sort_order) FROM avg_chapters WHERE project_id = ?`, [projectId]);
  const nextOrder = (maxOrder.length > 0 && maxOrder[0].values[0][0] !== null) ? maxOrder[0].values[0][0] + 1 : 0;
  db.run(
    `INSERT INTO avg_chapters (project_id, name, sort_order) VALUES (?, ?, ?)`,
    [projectId, name, nextOrder]
  );
  const result = db.exec(`SELECT last_insert_rowid()`);
  const id = result.length > 0 ? result[0].values[0][0] : null;
  save();
  return id;
}

export function updateAvgChapter(id, fields) {
  const allowed = ['name', 'sort_order'];
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    params.push(v);
  }
  if (sets.length === 0) return;
  params.push(id);
  db.run(`UPDATE avg_chapters SET ${sets.join(', ')} WHERE id = ?`, params);
  save();
}

export function deleteAvgChapter(id) {
  db.run(`DELETE FROM avg_beats WHERE chapter_id = ?`, [id]);
  db.run(`DELETE FROM avg_chapters WHERE id = ?`, [id]);
  save();
}

// ===== AVG 节拍 =====

export function listAvgBeats(chapterId) {
  const result = query(`SELECT * FROM avg_beats WHERE chapter_id = ? ORDER BY sort_order, id`, [chapterId]);
  if (result.length === 0) return [];
  const cols = result[0].columns;
  return result[0].values.map(row => {
    const obj = {};
    cols.forEach((c, i) => obj[c] = row[i]);
    try { obj.data = JSON.parse(obj.data || '{}'); } catch { obj.data = {}; }
    return obj;
  });
}

export function getAvgBeat(id) {
  const result = query(`SELECT * FROM avg_beats WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const cols = result[0].columns;
  const obj = {};
  cols.forEach((c, i) => obj[c] = result[0].values[0][i]);
  try { obj.data = JSON.parse(obj.data || '{}'); } catch { obj.data = {}; }
  return obj;
}

export function createAvgBeat(chapterId, projectId, beatType, data) {
  const maxOrder = query(`SELECT MAX(sort_order) FROM avg_beats WHERE chapter_id = ?`, [chapterId]);
  const nextOrder = (maxOrder.length > 0 && maxOrder[0].values[0][0] !== null) ? maxOrder[0].values[0][0] + 1 : 0;
  db.run(
    `INSERT INTO avg_beats (chapter_id, project_id, beat_type, data, sort_order) VALUES (?, ?, ?, ?, ?)`,
    [chapterId, projectId, beatType, typeof data === 'object' ? JSON.stringify(data) : (data || '{}'), nextOrder]
  );
  const result = db.exec(`SELECT last_insert_rowid()`);
  const id = result.length > 0 ? result[0].values[0][0] : null;
  save();
  return id;
}

export function updateAvgBeat(id, fields) {
  const allowed = ['beat_type', 'data', 'sort_order'];
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    if (!allowed.includes(k)) continue;
    sets.push(`${k} = ?`);
    params.push(k === 'data' && typeof v === 'object' ? JSON.stringify(v) : v);
  }
  if (sets.length === 0) return;
  params.push(id);
  db.run(`UPDATE avg_beats SET ${sets.join(', ')} WHERE id = ?`, params);
  save();
}

export function deleteAvgBeat(id) {
  db.run(`DELETE FROM avg_beats WHERE id = ?`, [id]);
  save();
}

export function deleteAvgBeatsByChapter(chapterId) {
  db.run(`DELETE FROM avg_beats WHERE chapter_id = ?`, [chapterId]);
  save();
}

// ===== AVG 批量导出 =====

export function getAvgProjectData(projectId) {
  const characters = listAvgCharacters(projectId);
  const scenes = listAvgScenes(projectId);
  const chapters = listAvgChapters(projectId);
  const beats = {};
  for (const ch of chapters) {
    beats[ch.id] = listAvgBeats(ch.id);
  }
  return { characters, scenes, chapters, beats };
}
