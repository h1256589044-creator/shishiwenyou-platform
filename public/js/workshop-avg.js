/**
 * workshop-avg.js — AVG 视觉小说创作工坊
 * 角色管理 + 场景管理 + 剧情编辑器 + 预览 + 发布
 */

const WorkshopAvg = (() => {
  'use strict';

  let _token = '';
  let _projectId = null;
  let _project = null;
  let _characters = [];
  let _scenes = [];
  let _chapters = [];
  let _beats = {};           // { chapterId: [beat, ...] }
  let _editingCharId = null;
  let _editingSceneId = null;
  let _activeChapterId = null;

  // ===== 工具函数 =====

  function esc(s) {
    return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg, type) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type || 'info'}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 2500);
    setTimeout(() => el.remove(), 3000);
  }

  async function api(path, opts = {}) {
    const headers = { 'Authorization': `Bearer ${_token}`, ...opts.headers };
    if (opts.body && typeof opts.body === 'object' && !(opts.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }
    const res = await fetch(path, { ...opts, headers });
    if (res.status === 401) { location.reload(); throw new Error('未授权'); }
    return res;
  }

  // ===== 初始化 =====

  function init(token) { _token = token; if (typeof WorkshopAvgAi !== 'undefined') WorkshopAvgAi.init(token); }

  async function enterProject(project) {
    _project = project;
    _projectId = project.id;

    // 填充基本信息
    document.getElementById('avgProjName').value = project.name || '';
    document.getElementById('avgProjDesc').value = project.description || '';
    document.getElementById('avgProjMeta').textContent =
      `项目 ID: ${project.id} · 类型: 视觉小说 · 创建于 ${new Date(project.created_at).toLocaleDateString('zh-CN')}`;

    // 并行加载所有数据
    await Promise.all([loadCharacters(), loadScenes(), loadChapters()]);
    showSection('avg-info');
  }

  // ===== 面板切换 =====

  function showSection(name) {
    document.querySelectorAll('#avgEditView .editor-panel').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(name);
    if (target) target.classList.add('active');

    document.querySelectorAll('#sidebarAvgMode .workshop-nav-item').forEach(b => b.classList.remove('active'));
    const navBtn = document.querySelector(`#sidebarAvgMode .workshop-nav-item[data-avg-section="${name}"]`);
    if (navBtn) navBtn.classList.add('active');
  }

  // ===== 基本信息 =====

  async function saveInfo() {
    const name = document.getElementById('avgProjName').value.trim();
    const description = document.getElementById('avgProjDesc').value.trim();
    if (!name) return toast('项目名称不能为空', 'dn');
    try {
      await api(`/api/creator/projects/${_projectId}`, { method: 'PUT', body: { name, description } });
      _project.name = name;
      _project.description = description;
      document.getElementById('avgProjectTitle').textContent = name;
      toast('信息已保存', 'ok');
    } catch (e) { toast('保存失败: ' + e.message, 'dn'); }
  }

  // ===== 角色管理 (B.4) =====

  async function loadCharacters() {
    try {
      const res = await api(`/api/creator/projects/${_projectId}/avg/characters`);
      _characters = await res.json();
      renderCharacterList();
    } catch (e) { console.error('加载角色失败:', e); }
  }

  function renderCharacterList() {
    const el = document.getElementById('avg-char-list');
    const countEl = document.getElementById('avg-char-count');
    if (countEl) countEl.textContent = `(${_characters.length})`;

    if (_characters.length === 0) {
      el.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--txM);">
        <div style="font-size:40px;margin-bottom:12px;">&#128100;</div>
        <p>还没有角色，点击上方"+ 新建角色"开始创建</p>
      </div>`;
      return;
    }

    el.innerHTML = _characters.map(c => {
      const img = c.portrait_path
        ? `<img src="${esc(c.portrait_path)}" alt="${esc(c.name)}">`
        : `<div class="avg-card-placeholder">&#128100;</div>`;
      return `<div class="avg-card" onclick="WorkshopAvg.editCharacter(${c.id})">
        ${img}
        <div class="avg-card-name" style="color:${esc(c.color)}">${esc(c.name)}</div>
      </div>`;
    }).join('');
  }

  async function addCharacter() {
    const name = prompt('角色名称:');
    if (!name || !name.trim()) return;
    try {
      const res = await api(`/api/creator/projects/${_projectId}/avg/characters`, {
        method: 'POST', body: { name: name.trim() }
      });
      const data = await res.json();
      if (data.ok) {
        toast('角色已创建', 'ok');
        await loadCharacters();
        editCharacter(data.id);
      } else { toast(data.error || '创建失败', 'dn'); }
    } catch (e) { toast('创建失败: ' + e.message, 'dn'); }
  }

  async function editCharacter(id) {
    _editingCharId = id;
    const char = _characters.find(c => c.id === id);
    if (!char) return;

    const editEl = document.getElementById('avg-char-edit');
    editEl.style.display = 'block';

    const exprKeys = ['neutral', 'smile', 'angry', 'sad', 'surprised'];
    const expressions = char.expressions || {};

    editEl.innerHTML = `
      <div class="avg-edit-form">
        <h3 style="margin-bottom:12px;">编辑角色 — ${esc(char.name)}</h3>
        <div style="display:flex;gap:8px;margin-bottom:16px;border-bottom:2px solid var(--bg3);padding-bottom:8px;">
          <button class="char-tab-btn active" style="padding:6px 16px;border-radius:6px;border:1px solid var(--bg3);background:var(--ac);color:#fff;cursor:pointer;font-size:13px;" onclick="WorkshopAvg.showCharTab(\'basic\')" data-char-tab="basic">基本信息</button>
          <button class="char-tab-btn" style="padding:6px 16px;border-radius:6px;border:1px solid var(--bg3);background:transparent;color:var(--tx);cursor:pointer;font-size:13px;" onclick="WorkshopAvg.showCharTab(\'live2d\')" data-char-tab="live2d">Live2D 预览</button>
        </div>
        <div id="charTabBasic">
          <div style="display:flex;gap:20px;flex-wrap:wrap;">
          <div style="width:200px;flex-shrink:0;text-align:center;">
            <div style="width:200px;height:267px;border-radius:8px;overflow:hidden;background:var(--bg2);margin-bottom:8px;">
              ${char.portrait_path
                ? `<img src="${esc(char.portrait_path)}" style="width:100%;height:100%;object-fit:cover;">`
                : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:60px;color:var(--txD);">&#128100;</div>`}
            </div>
            <input type="file" id="charPortraitFile" accept="image/*" style="display:none;" onchange="WorkshopAvg.uploadPortrait()">
            <div style="display:flex;gap:6px;justify-content:center;">
              <button class="btn btn-sm" onclick="document.getElementById('charPortraitFile').click()">上传立绘</button>
              <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.generatePortrait(${id})">AI 生图</button>
            </div>
          </div>
          <div style="flex:1;min-width:250px;">
            <div class="form-group">
              <label>名称</label>
              <input class="form-input" id="charEditName" value="${esc(char.name)}" maxlength="30">
            </div>
            <div class="form-group">
              <label>描述（外貌特征，生图时使用）</label>
              <textarea class="form-textarea" id="charEditDesc" rows="2">${esc(char.description)}</textarea>
            </div>
            <div class="form-group">
              <label>性格</label>
              <textarea class="form-textarea" id="charEditPersonality" rows="2">${esc(char.personality)}</textarea>
            </div>
            <div class="form-group">
              <label>台词颜色</label>
              <input type="color" id="charEditColor" value="${char.color || '#c8b888'}" style="width:60px;height:32px;border:1px solid var(--bg3);border-radius:4px;">
            </div>
          </div>
        </div>
        <div style="margin-top:16px;">
          <h4 style="margin-bottom:8px;">表情</h4>
          <div class="avg-expr-grid">
            ${exprKeys.map(k => {
              const path = expressions[k];
              return `<div class="avg-expr-item">
                ${path
                  ? `<img src="${esc(path)}" onclick="WorkshopAvg.uploadExpression('${k}')">`
                  : `<div class="avg-expr-placeholder" onclick="WorkshopAvg.uploadExpression('${k}')">+</div>`}
                <div class="avg-expr-label">${k}</div>
              </div>`;
            }).join('')}
          </div>
          <input type="file" id="charExprFile" accept="image/*" style="display:none;">
        </div>
        <div style="display:flex;gap:8px;margin-top:16px;">
          <button class="btn" onclick="WorkshopAvg.saveCharacter()">保存角色</button>
          <button class="btn btn-outline" onclick="WorkshopAvg.closeCharacterEdit()">关闭</button>
          <button class="btn btn-outline" style="color:var(--dn);margin-left:auto;" onclick="WorkshopAvg.deleteCharacter(${id})">删除角色</button>
        </div>
        </div><!-- end charTabBasic -->
        <div id="charTabLive2d" style="display:none;">
          <div style="text-align:center;padding:40px;color:var(--txM);">
            <div style="font-size:48px;margin-bottom:12px;">&#127917;</div>
            <p style="margin-bottom:16px;">Live2D 动态角色预览</p>
            <button class="btn btn-sm" onclick="WorkshopAvg.initLive2dPreview()">加载预览</button>
            <p style="font-size:11px;margin-top:8px;color:var(--txD);">需要先设置 live2d_data 图层配置</p>
          </div>
        </div>
      </div>`;
  }

  async function saveCharacter() {
    if (!_editingCharId) return;
    const fields = {
      name: document.getElementById('charEditName').value.trim(),
      description: document.getElementById('charEditDesc').value.trim(),
      personality: document.getElementById('charEditPersonality').value.trim(),
      color: document.getElementById('charEditColor').value
    };
    if (!fields.name) return toast('角色名称不能为空', 'dn');
    try {
      await api(`/api/creator/avg/characters/${_editingCharId}`, { method: 'PUT', body: fields });
      toast('角色已保存', 'ok');
      await loadCharacters();
      editCharacter(_editingCharId);
    } catch (e) { toast('保存失败', 'dn'); }
  }

  async function deleteCharacter(id) {
    if (!confirm('确定删除该角色？')) return;
    try {
      await api(`/api/creator/avg/characters/${id}`, { method: 'DELETE' });
      toast('角色已删除', 'ok');
      _editingCharId = null;
      document.getElementById('avg-char-edit').style.display = 'none';
      await loadCharacters();
    } catch (e) { toast('删除失败', 'dn'); }
  }

  function closeCharacterEdit() {
    _editingCharId = null;
    document.getElementById('avg-char-edit').style.display = 'none';
  }

  async function uploadPortrait() {
    if (!_editingCharId) return;
    const file = document.getElementById('charPortraitFile').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('portrait', file);
    try {
      const res = await api(`/api/creator/avg/characters/${_editingCharId}/upload-portrait`, {
        method: 'POST', body: fd
      });
      const data = await res.json();
      if (data.ok) {
        toast('立绘已上传', 'ok');
        await loadCharacters();
        editCharacter(_editingCharId);
      } else { toast(data.error || '上传失败', 'dn'); }
    } catch (e) { toast('上传失败', 'dn'); }
  }

  let _pendingExprName = '';
  function uploadExpression(exprName) {
    _pendingExprName = exprName;
    const input = document.getElementById('charExprFile');
    input.onchange = async () => {
      const file = input.files[0];
      if (!file || !_editingCharId) return;
      const fd = new FormData();
      fd.append('expression', file);
      fd.append('expressionName', _pendingExprName);
      try {
        const res = await api(`/api/creator/avg/characters/${_editingCharId}/upload-expression`, {
          method: 'POST', body: fd
        });
        const data = await res.json();
        if (data.ok) {
          toast(`表情 ${_pendingExprName} 已上传`, 'ok');
          await loadCharacters();
          editCharacter(_editingCharId);
        } else { toast(data.error || '上传失败', 'dn'); }
      } catch (e) { toast('上传失败', 'dn'); }
    };
    input.click();
  }

  async function generatePortrait(charId) {
    const char = _characters.find(c => c.id === charId);
    if (!char) return;
    const desc = char.description || char.name;
    const userPrompt = prompt('生图提示词（可修改）:', `anime character portrait, ${desc}, high quality, clean background`);
    if (!userPrompt) return;

    const walletId = localStorage.getItem('shishi_wallet_id');
    const walletSecret = localStorage.getItem('shishi_wallet_secret');
    if (!walletId || !walletSecret) return toast('请先在设置页配置钱包', 'wn');

    toast('正在生成立绘...', 'info');
    try {
      const res = await api(`/api/creator/avg/characters/${charId}/generate-portrait`, {
        method: 'POST', body: { prompt: userPrompt, walletId, walletSecret }
      });
      const data = await res.json();
      if (data.ok || data.path) {
        toast('立绘生成成功', 'ok');
        await loadCharacters();
        editCharacter(charId);
      } else { toast(data.error || '生图失败', 'dn'); }
    } catch (e) { toast('生图失败: ' + e.message, 'dn'); }
  }

  // ===== 场景管理 (B.5) =====

  async function loadScenes() {
    try {
      const res = await api(`/api/creator/projects/${_projectId}/avg/scenes`);
      _scenes = await res.json();
      renderSceneList();
    } catch (e) { console.error('加载场景失败:', e); }
  }

  function renderSceneList() {
    const el = document.getElementById('avg-scene-list');
    const countEl = document.getElementById('avg-scene-count');
    if (countEl) countEl.textContent = `(${_scenes.length})`;

    if (_scenes.length === 0) {
      el.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--txM);">
        <div style="font-size:40px;margin-bottom:12px;">&#127748;</div>
        <p>还没有场景，点击上方"+ 新建场景"开始创建</p>
      </div>`;
      return;
    }

    el.innerHTML = _scenes.map(s => {
      const img = s.image_path
        ? `<img src="${esc(s.image_path)}" alt="${esc(s.name)}" style="aspect-ratio:16/9;">`
        : `<div class="avg-card-placeholder" style="aspect-ratio:16/9;">&#127748;</div>`;
      return `<div class="avg-card avg-scene-card" onclick="WorkshopAvg.editScene(${s.id})">
        ${img}
        <div class="avg-card-name">${esc(s.name)}</div>
      </div>`;
    }).join('');
  }

  async function addScene() {
    const name = prompt('场景名称:');
    if (!name || !name.trim()) return;
    try {
      const res = await api(`/api/creator/projects/${_projectId}/avg/scenes`, {
        method: 'POST', body: { name: name.trim() }
      });
      const data = await res.json();
      if (data.ok) {
        toast('场景已创建', 'ok');
        await loadScenes();
        editScene(data.id);
      } else { toast(data.error || '创建失败', 'dn'); }
    } catch (e) { toast('创建失败', 'dn'); }
  }

  async function editScene(id) {
    _editingSceneId = id;
    const scene = _scenes.find(s => s.id === id);
    if (!scene) return;

    const editEl = document.getElementById('avg-scene-edit');
    editEl.style.display = 'block';

    const variants = scene.variants || {};
    const variantKeys = Object.keys(variants);

    editEl.innerHTML = `
      <div class="avg-edit-form">
        <h3 style="margin-bottom:16px;">编辑场景 — ${esc(scene.name)}</h3>
        <div style="margin-bottom:16px;">
          <div style="width:100%;max-width:640px;aspect-ratio:16/9;border-radius:8px;overflow:hidden;background:var(--bg2);margin-bottom:8px;">
            ${scene.image_path
              ? `<img src="${esc(scene.image_path)}" style="width:100%;height:100%;object-fit:cover;">`
              : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:60px;color:var(--txD);">&#127748;</div>`}
          </div>
          <input type="file" id="sceneImageFile" accept="image/*" style="display:none;" onchange="WorkshopAvg.uploadSceneImage()">
          <div style="display:flex;gap:6px;">
            <button class="btn btn-sm" onclick="document.getElementById('sceneImageFile').click()">上传背景</button>
            <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.generateSceneImage(${id})">AI 生图</button>
          </div>
        </div>
        <div class="form-group">
          <label>名称</label>
          <input class="form-input" id="sceneEditName" value="${esc(scene.name)}" maxlength="30">
        </div>
        <div class="form-group">
          <label>描述（生图时使用）</label>
          <textarea class="form-textarea" id="sceneEditDesc" rows="2">${esc(scene.description)}</textarea>
        </div>
        <div style="margin-top:16px;">
          <h4 style="margin-bottom:8px;">变体 (${variantKeys.length})</h4>
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:8px;">
            ${variantKeys.map(k => `
              <div style="width:160px;text-align:center;">
                <img src="${esc(variants[k])}" style="width:160px;aspect-ratio:16/9;object-fit:cover;border-radius:6px;border:1px solid var(--bg3);">
                <div style="font-size:11px;color:var(--txM);margin-top:4px;">${esc(k)}</div>
              </div>`).join('')}
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <input class="form-input" id="sceneVariantName" placeholder="变体名称（如 night, rain）" style="width:200px;">
            <input type="file" id="sceneVariantFile" accept="image/*" style="display:none;" onchange="WorkshopAvg.uploadSceneVariant()">
            <button class="btn btn-sm btn-outline" onclick="document.getElementById('sceneVariantFile').click()">上传变体</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:16px;">
          <button class="btn" onclick="WorkshopAvg.saveScene()">保存场景</button>
          <button class="btn btn-outline" onclick="WorkshopAvg.closeSceneEdit()">关闭</button>
          <button class="btn btn-outline" style="color:var(--dn);margin-left:auto;" onclick="WorkshopAvg.deleteScene(${id})">删除场景</button>
        </div>
      </div>`;
  }

  async function saveScene() {
    if (!_editingSceneId) return;
    const fields = {
      name: document.getElementById('sceneEditName').value.trim(),
      description: document.getElementById('sceneEditDesc').value.trim()
    };
    if (!fields.name) return toast('场景名称不能为空', 'dn');
    try {
      await api(`/api/creator/avg/scenes/${_editingSceneId}`, { method: 'PUT', body: fields });
      toast('场景已保存', 'ok');
      await loadScenes();
      editScene(_editingSceneId);
    } catch (e) { toast('保存失败', 'dn'); }
  }

  async function deleteScene(id) {
    if (!confirm('确定删除该场景？')) return;
    try {
      await api(`/api/creator/avg/scenes/${id}`, { method: 'DELETE' });
      toast('场景已删除', 'ok');
      _editingSceneId = null;
      document.getElementById('avg-scene-edit').style.display = 'none';
      await loadScenes();
    } catch (e) { toast('删除失败', 'dn'); }
  }

  function closeSceneEdit() {
    _editingSceneId = null;
    document.getElementById('avg-scene-edit').style.display = 'none';
  }

  async function uploadSceneImage() {
    if (!_editingSceneId) return;
    const file = document.getElementById('sceneImageFile').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('sceneImage', file);
    try {
      const res = await api(`/api/creator/avg/scenes/${_editingSceneId}/upload-image`, {
        method: 'POST', body: fd
      });
      const data = await res.json();
      if (data.ok) {
        toast('背景已上传', 'ok');
        await loadScenes();
        editScene(_editingSceneId);
      } else { toast(data.error || '上传失败', 'dn'); }
    } catch (e) { toast('上传失败', 'dn'); }
  }

  async function uploadSceneVariant() {
    if (!_editingSceneId) return;
    const file = document.getElementById('sceneVariantFile').files[0];
    const variant = document.getElementById('sceneVariantName').value.trim();
    if (!file) return;
    if (!variant) return toast('请先填写变体名称', 'wn');
    const fd = new FormData();
    fd.append('sceneImage', file);
    fd.append('variant', variant);
    try {
      const res = await api(`/api/creator/avg/scenes/${_editingSceneId}/upload-image`, {
        method: 'POST', body: fd
      });
      const data = await res.json();
      if (data.ok) {
        toast(`变体 ${variant} 已上传`, 'ok');
        await loadScenes();
        editScene(_editingSceneId);
      } else { toast(data.error || '上传失败', 'dn'); }
    } catch (e) { toast('上传失败', 'dn'); }
  }

  async function generateSceneImage(sceneId) {
    const scene = _scenes.find(s => s.id === sceneId);
    if (!scene) return;
    const desc = scene.description || scene.name;
    const userPrompt = prompt('生图提示词:', `anime background, ${desc}, wide shot, high quality, no characters`);
    if (!userPrompt) return;

    const walletId = localStorage.getItem('shishi_wallet_id');
    const walletSecret = localStorage.getItem('shishi_wallet_secret');
    if (!walletId || !walletSecret) return toast('请先在设置页配置钱包', 'wn');

    toast('正在生成场景...', 'info');
    try {
      const res = await api(`/api/creator/avg/scenes/${sceneId}/generate-image`, {
        method: 'POST', body: { prompt: userPrompt, walletId, walletSecret }
      });
      const data = await res.json();
      if (data.ok || data.path) {
        toast('场景生成成功', 'ok');
        await loadScenes();
        editScene(sceneId);
      } else { toast(data.error || '生图失败', 'dn'); }
    } catch (e) { toast('生图失败: ' + e.message, 'dn'); }
  }

  // ===== 剧情编辑 (B.6) =====

  async function loadChapters() {
    try {
      const res = await api(`/api/creator/projects/${_projectId}/avg/chapters`);
      _chapters = await res.json();
      _beats = {};
      renderChapterList();
      if (_chapters.length > 0) {
        selectChapter(_activeChapterId || _chapters[0].id);
      } else {
        _activeChapterId = null;
        document.getElementById('avg-beat-list').innerHTML =
          '<div style="text-align:center;padding:40px;color:var(--txM);">先创建一个章节</div>';
      }
    } catch (e) { console.error('加载章节失败:', e); }
  }

  function renderChapterList() {
    const el = document.getElementById('avg-chapter-list');
    if (!el) return;

    let html = '<h4 style="margin-bottom:12px;">章节</h4>';
    html += _chapters.map(ch => {
      const active = ch.id === _activeChapterId ? ' active' : '';
      const beatCount = _beats[ch.id] ? _beats[ch.id].length : '...';
      return `<div class="avg-chapter-item${active}" onclick="WorkshopAvg.selectChapter(${ch.id})">
        <span class="ch-name">${esc(ch.name)}</span>
        <span class="ch-count">${beatCount}</span>
      </div>`;
    }).join('');

    html += `<div style="margin-top:12px;display:flex;gap:4px;">
      <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.addChapter()" style="flex:1;">+ 章节</button>
    </div>`;
    el.innerHTML = html;
  }

  async function addChapter() {
    const name = prompt('章节名称:');
    if (!name || !name.trim()) return;
    try {
      const res = await api(`/api/creator/projects/${_projectId}/avg/chapters`, {
        method: 'POST', body: { name: name.trim() }
      });
      const data = await res.json();
      if (data.ok) {
        toast('章节已创建', 'ok');
        _activeChapterId = data.id;
        await loadChapters();
      } else { toast(data.error || '创建失败', 'dn'); }
    } catch (e) { toast('创建失败', 'dn'); }
  }

  async function selectChapter(chapterId) {
    _activeChapterId = chapterId;
    renderChapterList();

    if (!_beats[chapterId]) {
      try {
        const res = await api(`/api/creator/avg/chapters/${chapterId}/beats`);
        _beats[chapterId] = await res.json();
      } catch (e) {
        _beats[chapterId] = [];
        console.error('加载节拍失败:', e);
      }
    }
    renderBeatList();
  }

  function renderBeatList() {
    const el = document.getElementById('avg-beat-list');
    if (!el || !_activeChapterId) return;

    const beats = _beats[_activeChapterId] || [];
    const ch = _chapters.find(c => c.id === _activeChapterId);

    let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <h4>${esc(ch?.name || '章节')}</h4>
      <div style="display:flex;gap:4px;">
        <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.renameChapter(${_activeChapterId})">重命名</button>
        <button class="btn btn-sm btn-outline" style="color:var(--dn);" onclick="WorkshopAvg.deleteChapter(${_activeChapterId})">删除</button>
      </div>
    </div>`;

    if (beats.length === 0) {
      html += `<div style="text-align:center;padding:30px;color:var(--txM);">
        <p>这个章节还没有内容</p>
      </div>`;
    } else {
      html += beats.map((b, idx) => {
        const typeLabels = { narration: '旁白', dialogue: '对话', choice: '选择', transition: '转场' };
        const preview = getBeatPreview(b);
        return `<div class="avg-beat-card" id="beat-${b.id}">
          <div class="avg-beat-header" onclick="WorkshopAvg.toggleBeat(${b.id})">
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="avg-beat-type ${b.beat_type}">${typeLabels[b.beat_type] || b.beat_type}</span>
              <span class="avg-beat-preview">${esc(preview)}</span>
            </div>
            <div class="avg-beat-actions" onclick="event.stopPropagation()">
              ${idx > 0 ? `<button onclick="WorkshopAvg.moveBeat(${b.id},-1)" title="上移">&#9650;</button>` : ''}
              ${idx < beats.length - 1 ? `<button onclick="WorkshopAvg.moveBeat(${b.id},1)" title="下移">&#9660;</button>` : ''}
              <button onclick="WorkshopAvg.deleteBeat(${b.id})" title="删除" style="color:var(--dn);">&#10005;</button>
            </div>
          </div>
          <div class="avg-beat-body" id="beat-body-${b.id}">
            ${renderBeatEditor(b)}
          </div>
        </div>`;
      }).join('');
    }

    html += `<div style="display:flex;gap:6px;margin-top:12px;">
      <button class="btn btn-sm" onclick="WorkshopAvg.addBeat('narration')">+ 旁白</button>
      <button class="btn btn-sm" onclick="WorkshopAvg.addBeat('dialogue')">+ 对话</button>
      <button class="btn btn-sm" onclick="WorkshopAvg.addBeat('choice')">+ 选择</button>
      <button class="btn btn-sm" onclick="WorkshopAvg.addBeat('transition')">+ 转场</button>
    </div>`;

    el.innerHTML = html;
  }

  function getBeatPreview(beat) {
    const d = beat.data || {};
    switch (beat.beat_type) {
      case 'narration': return d.text ? d.text.substring(0, 40) : '(空旁白)';
      case 'dialogue': {
        const speaker = _characters.find(c => c.id === d.speaker_id);
        const name = speaker ? speaker.name : '???';
        return `${name}: ${(d.text || '').substring(0, 30)}`;
      }
      case 'choice': return d.prompt || `${(d.options || []).length} 个选项`;
      case 'transition': return d.text || '转场';
      default: return beat.beat_type;
    }
  }

  function renderBeatEditor(beat) {
    const d = beat.data || {};
    const bid = beat.id;

    // 场景和角色选择器选项
    const sceneOpts = _scenes.map(s => `<option value="${s.id}" ${d.scene_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    const charOpts = _characters.map(c => `<option value="${c.id}" ${d.speaker_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

    switch (beat.beat_type) {
      case 'narration':
        return `<div class="form-group">
          <label>旁白文本</label>
          <textarea class="form-textarea" id="beat-text-${bid}" rows="3" onchange="WorkshopAvg.saveBeat(${bid})">${esc(d.text || '')}</textarea>
        </div>
        <div style="display:flex;gap:12px;">
          <div class="form-group" style="flex:1;">
            <label>场景</label>
            <select class="form-select" id="beat-scene-${bid}" onchange="WorkshopAvg.saveBeat(${bid})">
              <option value="">不变</option>${sceneOpts}
            </select>
          </div>
        </div>`;

      case 'dialogue': {
        const speaker = _characters.find(c => c.id === d.speaker_id);
        const exprKeys = speaker && speaker.expressions ? Object.keys(speaker.expressions) : [];
        const exprOpts = exprKeys.map(k => `<option value="${k}" ${d.expression === k ? 'selected' : ''}>${k}</option>`).join('');
        return `<div style="display:flex;gap:12px;">
          <div class="form-group" style="flex:1;">
            <label>说话人</label>
            <select class="form-select" id="beat-speaker-${bid}" onchange="WorkshopAvg.saveBeat(${bid})">
              <option value="">选择角色</option>${charOpts}
            </select>
          </div>
          <div class="form-group" style="width:120px;">
            <label>表情</label>
            <select class="form-select" id="beat-expr-${bid}" onchange="WorkshopAvg.saveBeat(${bid})">
              <option value="">默认</option>${exprOpts}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label>台词</label>
          <textarea class="form-textarea" id="beat-text-${bid}" rows="2" onchange="WorkshopAvg.saveBeat(${bid})">${esc(d.text || '')}</textarea>
        </div>
        <div class="form-group" style="flex:1;">
          <label>场景</label>
          <select class="form-select" id="beat-scene-${bid}" onchange="WorkshopAvg.saveBeat(${bid})">
            <option value="">不变</option>${sceneOpts}
          </select>
        </div>`;
      }

      case 'choice': {
        const options = d.options || [{ text: '', goto_beat_id: null }];
        return `<div class="form-group">
          <label>提示文本</label>
          <input class="form-input" id="beat-prompt-${bid}" value="${esc(d.prompt || '')}" onchange="WorkshopAvg.saveBeat(${bid})">
        </div>
        <div id="beat-options-${bid}">
          ${options.map((opt, i) => `<div style="display:flex;gap:8px;margin-bottom:6px;align-items:center;">
            <span style="font-size:12px;color:var(--txD);width:20px;">${i + 1}.</span>
            <input class="form-input" value="${esc(opt.text)}" placeholder="选项文本" style="flex:1;"
              onchange="WorkshopAvg.saveBeat(${bid})" data-choice-idx="${i}">
          </div>`).join('')}
        </div>
        <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.addChoiceOption(${bid})" style="margin-top:4px;">+ 添加选项</button>`;
      }

      case 'transition': {
        const transTypes = ['fade', 'slide', 'cut'].map(t =>
          `<option value="${t}" ${d.transition_type === t ? 'selected' : ''}>${t}</option>`).join('');
        return `<div style="display:flex;gap:12px;">
          <div class="form-group" style="flex:1;">
            <label>目标场景</label>
            <select class="form-select" id="beat-toscene-${bid}" onchange="WorkshopAvg.saveBeat(${bid})">
              <option value="">选择场景</option>${sceneOpts}
            </select>
          </div>
          <div class="form-group" style="width:120px;">
            <label>转场类型</label>
            <select class="form-select" id="beat-transtype-${bid}" onchange="WorkshopAvg.saveBeat(${bid})">
              ${transTypes}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label>转场文本（可选）</label>
          <input class="form-input" id="beat-text-${bid}" value="${esc(d.text || '')}" onchange="WorkshopAvg.saveBeat(${bid})">
        </div>`;
      }

      default:
        return `<p>未知类型: ${beat.beat_type}</p>`;
    }
  }

  function toggleBeat(beatId) {
    const body = document.getElementById(`beat-body-${beatId}`);
    if (body) body.classList.toggle('open');
  }

  async function addBeat(beatType) {
    if (!_activeChapterId) return;
    const defaultData = {};
    if (beatType === 'choice') defaultData.options = [{ text: '选项 1', goto_beat_id: null }];
    if (beatType === 'transition') defaultData.transition_type = 'fade';

    try {
      const res = await api(`/api/creator/avg/chapters/${_activeChapterId}/beats`, {
        method: 'POST', body: { beatType, data: defaultData }
      });
      const data = await res.json();
      if (data.ok) {
        _beats[_activeChapterId] = null; // 强制重新加载
        await selectChapter(_activeChapterId);
        toast('节拍已添加', 'ok');
      }
    } catch (e) { toast('添加失败', 'dn'); }
  }

  async function saveBeat(beatId) {
    const beat = (_beats[_activeChapterId] || []).find(b => b.id === beatId);
    if (!beat) return;

    const data = {};
    const textEl = document.getElementById(`beat-text-${beatId}`);
    if (textEl) data.text = textEl.value;

    const sceneEl = document.getElementById(`beat-scene-${beatId}`);
    if (sceneEl) data.scene_id = sceneEl.value ? +sceneEl.value : null;

    if (beat.beat_type === 'dialogue') {
      const speakerEl = document.getElementById(`beat-speaker-${beatId}`);
      if (speakerEl) data.speaker_id = speakerEl.value ? +speakerEl.value : null;
      const exprEl = document.getElementById(`beat-expr-${beatId}`);
      if (exprEl) data.expression = exprEl.value || null;
    }

    if (beat.beat_type === 'choice') {
      const promptEl = document.getElementById(`beat-prompt-${beatId}`);
      if (promptEl) data.prompt = promptEl.value;
      const optContainer = document.getElementById(`beat-options-${beatId}`);
      if (optContainer) {
        const inputs = optContainer.querySelectorAll('input[data-choice-idx]');
        data.options = Array.from(inputs).map(inp => ({
          text: inp.value,
          goto_beat_id: null
        }));
      }
    }

    if (beat.beat_type === 'transition') {
      const toSceneEl = document.getElementById(`beat-toscene-${beatId}`);
      if (toSceneEl) data.to_scene_id = toSceneEl.value ? +toSceneEl.value : null;
      const transEl = document.getElementById(`beat-transtype-${beatId}`);
      if (transEl) data.transition_type = transEl.value;
    }

    try {
      await api(`/api/creator/avg/beats/${beatId}`, { method: 'PUT', body: { data } });
      // 更新本地缓存
      beat.data = data;
    } catch (e) { console.error('保存节拍失败:', e); }
  }

  async function deleteBeat(beatId) {
    if (!confirm('确定删除该节拍？')) return;
    try {
      await api(`/api/creator/avg/beats/${beatId}`, { method: 'DELETE' });
      _beats[_activeChapterId] = null;
      await selectChapter(_activeChapterId);
      toast('节拍已删除', 'ok');
    } catch (e) { toast('删除失败', 'dn'); }
  }

  async function moveBeat(beatId, direction) {
    const beats = _beats[_activeChapterId] || [];
    const idx = beats.findIndex(b => b.id === beatId);
    if (idx < 0) return;
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= beats.length) return;

    // 交换
    [beats[idx], beats[newIdx]] = [beats[newIdx], beats[idx]];
    const order = beats.map(b => b.id);

    try {
      await api(`/api/creator/avg/chapters/${_activeChapterId}/beats/reorder`, {
        method: 'PUT', body: { order }
      });
      renderBeatList();
    } catch (e) { toast('排序失败', 'dn'); }
  }

  function addChoiceOption(beatId) {
    const optContainer = document.getElementById(`beat-options-${beatId}`);
    if (!optContainer) return;
    const idx = optContainer.querySelectorAll('input[data-choice-idx]').length;
    const div = document.createElement('div');
    div.style.cssText = 'display:flex;gap:8px;margin-bottom:6px;align-items:center;';
    div.innerHTML = `<span style="font-size:12px;color:var(--txD);width:20px;">${idx + 1}.</span>
      <input class="form-input" placeholder="选项文本" style="flex:1;"
        onchange="WorkshopAvg.saveBeat(${beatId})" data-choice-idx="${idx}">`;
    optContainer.appendChild(div);
  }

  async function renameChapter(chapterId) {
    const ch = _chapters.find(c => c.id === chapterId);
    if (!ch) return;
    const name = prompt('章节名称:', ch.name);
    if (!name || !name.trim()) return;
    try {
      await api(`/api/creator/avg/chapters/${chapterId}`, { method: 'PUT', body: { name: name.trim() } });
      ch.name = name.trim();
      renderChapterList();
      renderBeatList();
      toast('章节已重命名', 'ok');
    } catch (e) { toast('重命名失败', 'dn'); }
  }

  async function deleteChapter(chapterId) {
    if (!confirm('确定删除该章节及其所有节拍？')) return;
    try {
      await api(`/api/creator/avg/chapters/${chapterId}`, { method: 'DELETE' });
      toast('章节已删除', 'ok');
      if (_activeChapterId === chapterId) _activeChapterId = null;
      delete _beats[chapterId];
      await loadChapters();
    } catch (e) { toast('删除失败', 'dn'); }
  }

  // ===== 预览 (B.7) =====

  async function startPreview() {
    toast('正在导出预览...', 'info');
    try {
      const res = await api(`/api/creator/projects/${_projectId}/avg/export`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json();
        return toast(err.error || '导出失败', 'dn');
      }
      const html = await res.text();
      const iframe = document.getElementById('avgPreviewIframe');
      iframe.srcdoc = html;
      toast('预览已加载', 'ok');
    } catch (e) { toast('预览失败: ' + e.message, 'dn'); }
  }

  // ===== 发布 (B.7) =====

  async function publish() {
    if (!confirm('确定发布该视觉小说到平台？')) return;
    const statusEl = document.getElementById('avgPublishStatus');
    statusEl.innerHTML = '<span style="color:var(--ac);">发布中...</span>';
    try {
      const res = await api(`/api/creator/projects/${_projectId}/publish`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        statusEl.innerHTML = `<span style="color:var(--ok);">发布成功！游戏标识: ${esc(data.slug)}</span>`;
        toast('发布成功', 'ok');
      } else {
        statusEl.innerHTML = `<span style="color:var(--dn);">${esc(data.error || '发布失败')}</span>`;
      }
    } catch (e) {
      statusEl.innerHTML = `<span style="color:var(--dn);">发布失败: ${esc(e.message)}</span>`;
    }
  }

  function openAiImport() {
    if (_projectId && typeof WorkshopAvgAi !== 'undefined') {
      WorkshopAvgAi.showImportPanel(_projectId);
    }
  }

  // ===== Live2D 预览 (Phase C1) =====

  function showCharTab(name) {
    document.getElementById('charTabBasic').style.display = name === 'basic' ? '' : 'none';
    document.getElementById('charTabLive2d').style.display = name === 'live2d' ? '' : 'none';
    document.querySelectorAll('.char-tab-btn').forEach(b => {
      b.style.background = b.dataset.charTab === name ? 'var(--ac)' : 'transparent';
      b.style.color = b.dataset.charTab === name ? '#fff' : 'var(--tx)';
    });
    if (name === 'live2d') {
      renderLive2dPanel();
    }
  }

  function renderLive2dPanel() {
    const char = _characters.find(c => c.id === _editingCharId);
    if (!char) return;

    const live2dData = char.live2d_data || '';
    const hasConfig = live2dData && typeof live2dData === 'object' && live2dData.layers;

    const panel = document.getElementById('charTabLive2d');
    if (!panel) return;

    const exprNames = live2dData && live2dData.expressions ? Object.keys(live2dData.expressions) : [];
    const motionNames = live2dData && live2dData.motionMap ? Object.keys(live2dData.motionMap) : [];

    panel.innerHTML = `
      <div style="display:flex;gap:20px;flex-wrap:wrap;">
        <!-- 预览区 -->
        <div style="width:300px;flex-shrink:0;text-align:center;">
          <canvas id="live2dCanvas" style="width:300px;height:450px;background:var(--bg0);border:1px solid var(--bg3);border-radius:8px;"></canvas>
          <div style="margin-top:8px;display:flex;gap:6px;justify-content:center;flex-wrap:wrap;">
            <button class="btn btn-sm" onclick="WorkshopAvg.initLive2dPreview()">刷新预览</button>
            <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.saveLive2dData()">保存配置</button>
            <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.resetLive2dConfig()" style="font-size:11px;">重置为默认</button>
          </div>
          <div id="live2dStatus" style="font-size:11px;color:var(--txD);margin-top:6px;">
            ${hasConfig ? `已配置 ${live2dData.layers.length} 个图层` : '尚未配置图层'}
          </div>
        </div>
        <!-- 控制区 -->
        <div style="flex:1;min-width:200px;">
          ${hasConfig ? `
            ${exprNames.length > 0 ? `
            <div style="margin-bottom:16px;">
              <h4 style="margin-bottom:8px;font-size:13px;">表情切换</h4>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${exprNames.map(e => `<button class="btn btn-sm btn-outline" onclick="WorkshopAvg.setLive2dExpression('${e}')" style="font-size:12px;">${esc(e)}</button>`).join('')}
              </div>
            </div>
            ` : ''}
            ${motionNames.length > 0 ? `
            <div style="margin-bottom:16px;">
              <h4 style="margin-bottom:8px;font-size:13px;">动作播放</h4>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${motionNames.filter(m => m !== 'idle').map(m => `<button class="btn btn-sm btn-outline" onclick="WorkshopAvg.playLive2dMotion('${m}')" style="font-size:12px;">${esc(m)}</button>`).join('')}
              </div>
            </div>
            ` : ''}
            <div style="margin-bottom:16px;">
              <h4 style="margin-bottom:8px;font-size:13px;">参数调节</h4>
              <div style="font-size:12px;color:var(--txM);">
                <label style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>呼吸强度</span><span id="ambientVal">${live2dData.ambientStrength || 0.6}</span></label>
                <input type="range" min="0" max="1" step="0.1" value="${live2dData.ambientStrength || 0.6}" oninput="document.getElementById('ambientVal').textContent=this.value;Live2dEngine.setParam('ParamBreath',parseFloat(this.value))" style="width:100%;">
              </div>
            </div>
          ` : `
            <div style="text-align:center;padding:20px;color:var(--txM);">
              <p style="margin-bottom:12px;">此角色尚未配置 Live2D 图层数据</p>
              <p style="font-size:11px;margin-bottom:16px;">点击"重置为默认"可使用立绘生成简单配置<br>或手动编辑下方 JSON</p>
              <button class="btn btn-sm" onclick="WorkshopAvg.resetLive2dConfig()">生成默认配置</button>
            </div>
          `}
          <div style="margin-top:16px;">
            <h4 style="margin-bottom:8px;font-size:13px;display:flex;justify-content:space-between;">
              <span>图层配置 JSON</span>
              <button class="btn btn-sm btn-outline" onclick="WorkshopAvg.toggleLive2dJson()" style="font-size:10px;padding:2px 8px;">展开/收起</button>
            </h4>
            <textarea id="live2dJsonEditor" spellcheck="false" style="width:100%;height:120px;font-family:'SF Mono',Consolas,monospace;font-size:11px;background:var(--bg0);color:var(--tx);border:1px solid var(--bg3);border-radius:4px;padding:8px;resize:vertical;display:none;">${hasConfig ? esc(JSON.stringify(live2dData, null, 2)) : esc(JSON.stringify(Live2dPresets.generateSimpleConfig(char.portrait_path || '', char.expressions || {}), null, 2))}</textarea>
          </div>
        </div>
      </div>`;

    // 如果有配置，自动初始化预览
    if (hasConfig) {
      setTimeout(() => initLive2dPreview(), 100);
    }
  }

  async function initLive2dPreview() {
    const char = _characters.find(c => c.id === _editingCharId);
    if (!char) return;

    const canvas = document.getElementById('live2dCanvas');
    if (!canvas) return;

    const statusEl = document.getElementById('live2dStatus');

    // 尝试用 live2d_data，没有则用默认配置
    let config = char.live2d_data;
    if (!config || typeof config !== 'object' || !config.layers) {
      config = Live2dPresets.generateSimpleConfig(char.portrait_path || '', char.expressions || {});
    }

    // 确保 JSON 编辑器有内容
    const editor = document.getElementById('live2dJsonEditor');
    if (editor && !editor.value) {
      editor.value = JSON.stringify(config, null, 2);
    }

    try {
      await Live2dEngine.init(canvas, config);
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--ok);">预览运行中 — ${config.layers.length} 个图层</span>`;
    } catch (e) {
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--dn);">预览启动失败: ${esc(e.message)}</span>`;
      console.error('Live2D init error:', e);
    }
  }

  async function saveLive2dData() {
    if (!_editingCharId) return;

    const editor = document.getElementById('live2dJsonEditor');
    let live2dData;
    try {
      live2dData = JSON.parse(editor.value);
    } catch {
      return toast('JSON 格式错误，请检查', 'dn');
    }

    try {
      const res = await api(`/api/creator/avg/characters/${_editingCharId}/live2d-data`, {
        method: 'PUT', body: { live2d_data: live2dData }
      });
      const data = await res.json();
      if (data.ok) {
        toast('Live2D 配置已保存', 'ok');
        await loadCharacters();
        // 刷新面板
        renderLive2dPanel();
      } else {
        toast(data.error || '保存失败', 'dn');
      }
    } catch (e) {
      toast('保存失败: ' + e.message, 'dn');
    }
  }

  function resetLive2dConfig() {
    const char = _characters.find(c => c.id === _editingCharId);
    if (!char) return;

    const config = Live2dPresets.generateSimpleConfig(char.portrait_path || '', char.expressions || {});
    const editor = document.getElementById('live2dJsonEditor');
    if (editor) {
      editor.value = JSON.stringify(config, null, 2);
      editor.style.display = '';
    }
    toast('已生成默认配置，可修改后点击"保存配置"', 'ok');
  }

  function toggleLive2dJson() {
    const editor = document.getElementById('live2dJsonEditor');
    if (editor) editor.style.display = editor.style.display === 'none' ? '' : 'none';
  }

  function playLive2dMotion(motionName) {
    Live2dEngine.playMotion(motionName);
    const statusEl = document.getElementById('live2dStatus');
    if (statusEl) statusEl.innerHTML = `<span style="color:var(--ac);">播放动作: ${esc(motionName)}</span>`;
  }

  function setLive2dExpression(exprName) {
    Live2dEngine.setExpression(exprName);
    const statusEl = document.getElementById('live2dStatus');
    if (statusEl) statusEl.innerHTML = `<span style="color:var(--ok);">表情: ${esc(exprName)}</span>`;
  }

  // ===== 导出 =====

  return {
    init,
    enterProject,
    showSection,
    saveInfo,
    openAiImport,
    // 角色
    addCharacter, editCharacter, saveCharacter, deleteCharacter, closeCharacterEdit,
    uploadPortrait, uploadExpression, generatePortrait,
    showCharTab, initLive2dPreview, saveLive2dData, resetLive2dConfig,
    toggleLive2dJson, playLive2dMotion, setLive2dExpression,
    // 场景
    addScene, editScene, saveScene, deleteScene, closeSceneEdit,
    uploadSceneImage, uploadSceneVariant, generateSceneImage,
    // 章节
    addChapter, selectChapter, renameChapter, deleteChapter,
    // 节拍
    toggleBeat, addBeat, saveBeat, deleteBeat, moveBeat, addChoiceOption,
    // 预览/发布
    startPreview, publish
  };
})();
