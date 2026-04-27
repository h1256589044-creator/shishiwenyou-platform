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
      last_seen TEXT DEFAULT (datetime('now'))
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
  const rows = [
    ["DeepSeek V3", "chat", "https://api.deepseek.com/v1", "deepseek-chat", "", 1],
    ["DeepSeek R1", "chat", "https://api.deepseek.com/v1", "deepseek-reasoner", "", 3],
    ["GPT Image 2", "image", "https://llm.pylindex.top/v1", "gpt-image-2", "sk-M51aqohVCR9C5VDJsteU829YimJW6TLUT7yTs78XX11Q5yb0", 3],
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
  db.run(`INSERT INTO wallets (id) VALUES (?)`, [id]);
  save();
  return { id, credits: 50 };
}

export function getWallet(id) {
  const result = query(`SELECT id, credits, created_at FROM wallets WHERE id = ?`, [id]);
  if (result.length === 0 || result[0].values.length === 0) return null;
  const [wid, credits, created_at] = result[0].values[0];
  return { id: wid, credits, created_at };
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

export function createProject(creatorId, name, description) {
  db.run(
    `INSERT INTO creator_projects (creator_id, name, description) VALUES (?, ?, ?)`,
    [creatorId, name, description || '']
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

  return { walletCount, gameCount, bugCount, apiCallCount, totalCreditsUsed, keyCount, usedKeyCount };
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
  const allowed = ['name', 'description', 'cover_path', 'game_path', 'status', 'worldbook_data', 'rules_data'];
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
