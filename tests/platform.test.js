/**
 * 石室文游平台 — 数据库层单元测试
 * 使用 Node.js 内置 test runner
 * 运行：node --test tests/platform.test.js
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  initDB, save,
  createWallet, getWallet, verifyWallet, deductCredits, addCredits,
  generateRechargeKeys, redeemKey, listRechargeKeys,
  listGames, getGame, addGame, updateGame, deleteGame,
  listProviders, getProvider, addProvider, updateProvider, deleteProvider,
  submitBug, listBugs, updateBugStatus,
  logApiCall,
  getCreatorByUsername, createCreator, listCreatorProjects, listAllProjects, createProject,
  getProject, updateProject, deleteProject,
  getStats,
  createUser, getUserByEmail, getUserById, updateUserStatus,
  generateInviteCodes, getInviteCode, listInviteCodes, updateInviteCode, deleteInviteCode,
  createUserSession, getUserSessionByToken, listUserSessions, deleteUserSession, countActiveSessions,
  listUsers,
  // AVG 视觉小说
  listAvgCharacters, getAvgCharacter, createAvgCharacter, updateAvgCharacter, deleteAvgCharacter,
  listAvgScenes, getAvgScene, createAvgScene, updateAvgScene, deleteAvgScene,
  listAvgChapters, getAvgChapter, createAvgChapter, updateAvgChapter, deleteAvgChapter,
  listAvgBeats, getAvgBeat, createAvgBeat, updateAvgBeat, deleteAvgBeat, deleteAvgBeatsByChapter,
  getAvgProjectData
} from '../db.js';

// 初始化数据库（内存模式 + seed）
before(async () => {
  await initDB();
});

describe('钱包系统', () => {
  it('创建钱包应返回 id、credits=50、secret', () => {
    const w = createWallet();
    assert.ok(w.id);
    assert.equal(w.credits, 50);
    assert.ok(w.secret);
  });

  it('查询钱包应返回正确数据', () => {
    const w = createWallet();
    const found = getWallet(w.id);
    assert.ok(found);
    assert.equal(found.id, w.id);
    assert.equal(found.credits, 50);
  });

  it('验证钱包 secret 正确', () => {
    const w = createWallet();
    assert.equal(verifyWallet(w.id, w.secret), true);
    assert.equal(verifyWallet(w.id, 'wrong-secret'), false);
  });

  it('扣除积分', () => {
    const w = createWallet();
    assert.equal(deductCredits(w.id, 10), true);
    const updated = getWallet(w.id);
    assert.equal(updated.credits, 40);
  });

  it('积分不足时扣除失败', () => {
    const w = createWallet();
    assert.equal(deductCredits(w.id, 100), false);
  });

  it('添加积分', () => {
    const w = createWallet();
    addCredits(w.id, 20);
    const updated = getWallet(w.id);
    assert.equal(updated.credits, 70);
  });
});

describe('充值密钥', () => {
  it('生成密钥', () => {
    const keys = generateRechargeKeys(3, 100);
    assert.equal(keys.length, 3);
    assert.ok(keys[0].code.startsWith('SK-'));
    assert.equal(keys[0].credits, 100);
  });

  it('兑换密钥', () => {
    const keys = generateRechargeKeys(1, 50);
    const w = createWallet();
    const result = redeemKey(w.id, keys[0].code);
    assert.equal(result.ok, true);
    assert.equal(result.credits, 50);
    const updated = getWallet(w.id);
    assert.equal(updated.credits, 100); // 50 + 50
  });

  it('重复兑换密钥失败', () => {
    const keys = generateRechargeKeys(1, 50);
    const w = createWallet();
    redeemKey(w.id, keys[0].code);
    const result = redeemKey(w.id, keys[0].code);
    assert.equal(result.ok, false);
  });

  it('不存在的密钥兑换失败', () => {
    const w = createWallet();
    const result = redeemKey(w.id, 'FAKE-KEY');
    assert.equal(result.ok, false);
  });
});

describe('游戏系统', () => {
  it('seed 后应有游戏数据', () => {
    const games = listGames('published');
    assert.ok(games.length > 0);
  });

  it('按 slug 查询游戏', () => {
    const games = listGames('published');
    if (games.length > 0) {
      const game = getGame(games[0].slug);
      assert.ok(game);
      assert.equal(game.slug, games[0].slug);
    }
  });

  it('添加游戏', () => {
    const slug = 'test-game-' + Date.now();
    addGame({ slug, title: '测试游戏', summary: '测试', coverPath: '', entryPath: '', tags: ['test'] });
    const game = getGame(slug);
    assert.ok(game);
    assert.equal(game.title, '测试游戏');
    assert.deepEqual(game.tags, ['test']);
  });

  it('更新游戏', () => {
    const slug = 'test-update-' + Date.now();
    addGame({ slug, title: '原标题', summary: '', coverPath: '', entryPath: '', tags: [] });
    updateGame(slug, { title: '新标题' });
    const game = getGame(slug);
    assert.equal(game.title, '新标题');
  });

  it('删除游戏（软删除）', () => {
    const slug = 'test-delete-' + Date.now();
    addGame({ slug, title: '待删除', summary: '', coverPath: '', entryPath: '', tags: [] });
    deleteGame(slug);
    const game = getGame(slug);
    assert.equal(game.status, 'removed');
  });
});

describe('API 供应商', () => {
  it('seed 后应有供应商', () => {
    const providers = listProviders();
    assert.ok(providers.length > 0);
  });

  it('添加供应商', () => {
    addProvider({ name: 'Test Provider ' + Date.now(), type: 'chat', baseUrl: 'https://test.com/v1', model: 'test-model', apiKey: '', costPerCall: 2 });
    const providers = listProviders();
    assert.ok(providers.some(p => p.model === 'test-model'));
  });

  it('更新供应商', () => {
    const providers = listProviders();
    const p = providers[providers.length - 1];
    updateProvider(p.id, { cost_per_call: 5 });
    const updated = getProvider(p.id);
    assert.equal(updated.cost_per_call, 5);
  });
});

describe('Bug 系统', () => {
  it('提交 Bug', () => {
    submitBug({ gameSlug: 'test', bugType: 'crash', description: '测试Bug', walletId: '' });
    const bugs = listBugs();
    assert.ok(bugs.some(b => b.description === '测试Bug'));
  });

  it('更新 Bug 状态', () => {
    const bugs = listBugs();
    const bug = bugs[0];
    updateBugStatus(bug.id, 'resolved');
    const updated = listBugs();
    assert.ok(updated.some(b => b.id === bug.id && b.status === 'resolved'));
  });
});

describe('创作者系统', () => {
  it('创建创作者', () => {
    const username = 'testcreator' + Date.now();
    createCreator(username, 'hash123', '测试创作者');
    const creator = getCreatorByUsername(username);
    assert.ok(creator);
    assert.equal(creator.username, username);
    assert.equal(creator.display_name, '测试创作者');
  });

  it('创建和查询项目', () => {
    const username = 'projcreator' + Date.now();
    createCreator(username, 'hash', 'PC');
    const creator = getCreatorByUsername(username);
    createProject(creator.id, '测试项目', '这是描述');
    const projects = listCreatorProjects(creator.id);
    assert.ok(projects.length > 0);
    assert.equal(projects[0].name, '测试项目');
  });

  it('更新项目', () => {
    const username = 'updatecreator' + Date.now();
    createCreator(username, 'hash', 'UC');
    const creator = getCreatorByUsername(username);
    createProject(creator.id, '旧名', '旧描述');
    const projects = listCreatorProjects(creator.id);
    updateProject(projects[0].id, { name: '新名' });
    const updated = getProject(projects[0].id);
    assert.equal(updated.name, '新名');
  });

  it('删除项目', () => {
    const username = 'delcreator' + Date.now();
    createCreator(username, 'hash', 'DC');
    const creator = getCreatorByUsername(username);
    createProject(creator.id, '待删项目', '');
    const projects = listCreatorProjects(creator.id);
    deleteProject(projects[0].id);
    const deleted = getProject(projects[0].id);
    assert.equal(deleted, null);
  });

  it('列出所有项目（含创作者用户名）', () => {
    const all = listAllProjects();
    assert.ok(Array.isArray(all));
    // 之前的测试创建了多个项目，至少有 1 个还存在
    if (all.length > 0) {
      assert.ok('creator_username' in all[0]);
      assert.ok('name' in all[0]);
    }
  });
});

describe('用户注册系统', () => {
  it('创建用户', () => {
    const email = `test${Date.now()}@example.com`;
    const w = createWallet();
    const codes = generateInviteCodes(1, 1, null);
    const invite = getInviteCode(codes[0].code);
    const user = createUser(email, 'hash123', '测试用户', w.id, invite.id);
    assert.ok(user);
    assert.equal(user.email, email);
    assert.equal(user.status, 'active');
  });

  it('按邮箱查询用户', () => {
    const email = `find${Date.now()}@example.com`;
    const w = createWallet();
    createUser(email, 'hash', '查询测试', w.id, null);
    const user = getUserByEmail(email);
    assert.ok(user);
    assert.equal(user.email, email);
  });

  it('更新用户状态', () => {
    const email = `status${Date.now()}@example.com`;
    const w = createWallet();
    const user = createUser(email, 'hash', '状态测试', w.id, null);
    updateUserStatus(user.id, 'suspended');
    const updated = getUserById(user.id);
    assert.equal(updated.status, 'suspended');
  });

  it('列出用户', () => {
    const users = listUsers();
    assert.ok(Array.isArray(users));
  });
});

describe('邀请码系统', () => {
  it('生成邀请码', () => {
    const codes = generateInviteCodes(3, 5, null);
    assert.equal(codes.length, 3);
    assert.ok(codes[0].code.startsWith('INV-'));
  });

  it('查询邀请码', () => {
    const codes = generateInviteCodes(1, 1, null);
    const found = getInviteCode(codes[0].code);
    assert.ok(found);
    assert.equal(found.max_uses, 1);
  });

  it('更新邀请码', () => {
    const codes = generateInviteCodes(1, 1, null);
    const found = getInviteCode(codes[0].code);
    updateInviteCode(found.id, { max_uses: 10 });
    const all = listInviteCodes();
    const updated = all.find(c => c.id === found.id);
    assert.equal(updated.max_uses, 10);
  });

  it('删除邀请码', () => {
    const codes = generateInviteCodes(1, 1, null);
    const found = getInviteCode(codes[0].code);
    deleteInviteCode(found.id);
    const deleted = getInviteCode(codes[0].code);
    assert.equal(deleted, null);
  });
});

describe('会话系统', () => {
  it('创建和查询会话', () => {
    const email = `sess${Date.now()}@example.com`;
    const w = createWallet();
    const user = createUser(email, 'hash', '会话测试', w.id, null);
    createUserSession(user.id, 'token-123-' + Date.now(), 'Chrome', '127.0.0.1');
    const sessions = listUserSessions(user.id);
    assert.ok(sessions.length > 0);
  });

  it('通过 token 查询会话', () => {
    const email = `tokensess${Date.now()}@example.com`;
    const w = createWallet();
    const user = createUser(email, 'hash', '会话查询', w.id, null);
    const token = 'unique-token-' + Date.now();
    createUserSession(user.id, token, 'Firefox', '127.0.0.1');
    const session = getUserSessionByToken(token);
    assert.ok(session);
    assert.equal(session.user_id, user.id);
  });

  it('计数活跃会话', () => {
    const email = `countsess${Date.now()}@example.com`;
    const w = createWallet();
    const user = createUser(email, 'hash', '计数测试', w.id, null);
    createUserSession(user.id, 'cnt1-' + Date.now(), 'A', '1.1.1.1');
    createUserSession(user.id, 'cnt2-' + Date.now(), 'B', '2.2.2.2');
    const count = countActiveSessions(user.id);
    assert.ok(count >= 2);
  });

  it('删除会话', () => {
    const email = `delsess${Date.now()}@example.com`;
    const w = createWallet();
    const user = createUser(email, 'hash', '删除会话', w.id, null);
    const token = 'del-token-' + Date.now();
    createUserSession(user.id, token, 'Safari', '127.0.0.1');
    const session = getUserSessionByToken(token);
    deleteUserSession(session.id);
    const deleted = getUserSessionByToken(token);
    assert.equal(deleted, null);
  });
});

describe('统计', () => {
  it('getStats 返回所有统计字段', () => {
    const stats = getStats();
    assert.ok('walletCount' in stats);
    assert.ok('gameCount' in stats);
    assert.ok('bugCount' in stats);
    assert.ok('apiCallCount' in stats);
    assert.ok('totalCreditsUsed' in stats);
    assert.ok('keyCount' in stats);
    assert.ok('usedKeyCount' in stats);
    assert.ok('userCount' in stats);
    assert.ok('inviteCodeCount' in stats);
  });
});

describe('AVG 角色管理', () => {
  let _creatorId, _projectId;

  before(() => {
    const username = 'avgcreator' + Date.now();
    createCreator(username, 'hash', 'AVG Creator');
    const creator = getCreatorByUsername(username);
    _creatorId = creator.id;
    createProject(_creatorId, 'AVG测试项目', '视觉小说测试', 'visual_novel');
    const projects = listCreatorProjects(_creatorId);
    _projectId = projects[0].id;
  });

  it('创建项目类型为 visual_novel', () => {
    const project = getProject(_projectId);
    assert.equal(project.project_type, 'visual_novel');
  });

  it('创建角色', () => {
    const charId = createAvgCharacter(_projectId, '艾丽丝', '银色长发', '温柔坚强');
    assert.ok(charId);
    const char = getAvgCharacter(charId);
    assert.equal(char.name, '艾丽丝');
    assert.equal(char.description, '银色长发');
    assert.equal(char.personality, '温柔坚强');
  });

  it('列出角色', () => {
    const chars = listAvgCharacters(_projectId);
    assert.ok(chars.length > 0);
    assert.equal(chars[0].project_id, _projectId);
  });

  it('更新角色', () => {
    const chars = listAvgCharacters(_projectId);
    const id = chars[0].id;
    updateAvgCharacter(id, { name: '新艾丽丝', color: '#6ba3c8' });
    const updated = getAvgCharacter(id);
    assert.equal(updated.name, '新艾丽丝');
    assert.equal(updated.color, '#6ba3c8');
  });

  it('更新角色表情（JSON）', () => {
    const chars = listAvgCharacters(_projectId);
    const id = chars[0].id;
    updateAvgCharacter(id, { expressions: { smile: '/path/smile.webp', angry: '/path/angry.webp' } });
    const updated = getAvgCharacter(id);
    assert.equal(typeof updated.expressions, 'object');
    assert.equal(updated.expressions.smile, '/path/smile.webp');
  });

  it('删除角色', () => {
    const charId = createAvgCharacter(_projectId, '待删角色', '', '');
    deleteAvgCharacter(charId);
    const deleted = getAvgCharacter(charId);
    assert.equal(deleted, null);
  });
});

describe('AVG 场景管理', () => {
  let _projectId;

  before(() => {
    const username = 'scenecreator' + Date.now();
    createCreator(username, 'hash', 'Scene Creator');
    const creator = getCreatorByUsername(username);
    createProject(creator.id, '场景测试', '', 'visual_novel');
    const projects = listCreatorProjects(creator.id);
    _projectId = projects[0].id;
  });

  it('创建场景', () => {
    const sceneId = createAvgScene(_projectId, '学校天台', '高中天台，铁丝围栏');
    assert.ok(sceneId);
    const scene = getAvgScene(sceneId);
    assert.equal(scene.name, '学校天台');
  });

  it('更新场景变体（JSON）', () => {
    const scenes = listAvgScenes(_projectId);
    const id = scenes[0].id;
    updateAvgScene(id, { variants: { night: '/path/night.webp' } });
    const updated = getAvgScene(id);
    assert.equal(updated.variants.night, '/path/night.webp');
  });

  it('删除场景', () => {
    const sceneId = createAvgScene(_projectId, '待删场景', '');
    deleteAvgScene(sceneId);
    assert.equal(getAvgScene(sceneId), null);
  });
});

describe('AVG 章节和节拍', () => {
  let _projectId, _chapterId;

  before(() => {
    const username = 'storycreator' + Date.now();
    createCreator(username, 'hash', 'Story Creator');
    const creator = getCreatorByUsername(username);
    createProject(creator.id, '剧情测试', '', 'visual_novel');
    const projects = listCreatorProjects(creator.id);
    _projectId = projects[0].id;
  });

  it('创建章节', () => {
    _chapterId = createAvgChapter(_projectId, '序章');
    assert.ok(_chapterId);
    const chapter = getAvgChapter(_chapterId);
    assert.equal(chapter.name, '序章');
    assert.equal(chapter.project_id, _projectId);
  });

  it('列出章节', () => {
    const chapters = listAvgChapters(_projectId);
    assert.ok(chapters.length > 0);
  });

  it('创建节拍', () => {
    const beatId = createAvgBeat(_chapterId, _projectId, 'dialogue', { speaker_id: 1, text: '你好' });
    assert.ok(beatId);
    const beat = getAvgBeat(beatId);
    assert.equal(beat.beat_type, 'dialogue');
    assert.equal(beat.data.text, '你好');
  });

  it('列出节拍', () => {
    createAvgBeat(_chapterId, _projectId, 'narration', { text: '旁白' });
    const beats = listAvgBeats(_chapterId);
    assert.ok(beats.length >= 2);
  });

  it('更新节拍', () => {
    const beats = listAvgBeats(_chapterId);
    const id = beats[0].id;
    updateAvgBeat(id, { data: { speaker_id: 2, text: '更新后的台词' } });
    const updated = getAvgBeat(id);
    assert.equal(updated.data.text, '更新后的台词');
  });

  it('删除节拍', () => {
    const beatId = createAvgBeat(_chapterId, _projectId, 'transition', { text: '转场' });
    deleteAvgBeat(beatId);
    assert.equal(getAvgBeat(beatId), null);
  });

  it('删除章节级联删除节拍', () => {
    const ch2 = createAvgChapter(_projectId, '待删章节');
    createAvgBeat(ch2, _projectId, 'narration', { text: '将被删除' });
    const beatsBefore = listAvgBeats(ch2);
    assert.ok(beatsBefore.length > 0);
    deleteAvgChapter(ch2);
    assert.equal(getAvgChapter(ch2), null);
    const beatsAfter = listAvgBeats(ch2);
    assert.equal(beatsAfter.length, 0);
  });

  it('批量导出项目数据', () => {
    const data = getAvgProjectData(_projectId);
    assert.ok(Array.isArray(data.characters));
    assert.ok(Array.isArray(data.scenes));
    assert.ok(Array.isArray(data.chapters));
    assert.equal(typeof data.beats, 'object');
  });
});
