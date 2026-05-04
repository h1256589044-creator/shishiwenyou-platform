/**
 * workshop.js — 创作者工坊：项目管理 + 世界书编辑器 + 数值体系 + 预览试玩 + 服务器同步 + AI辅助
 */

const Workshop = (() => {
  'use strict';

  // ===== 全局状态 =====
  let _token = '';
  let _currentProjectId = null;
  let _currentProject = null;
  let _projects = [];
  let _worldbookEntries = [];
  let _worldbookNextId = 100;
  let _rulesData = null;
  let _wbDirty = false;
  let _rulesDirty = false;
  let _previewHistory = [];

  // ===== 默认数据 =====

  const DEFAULT_WORLDBOOK = [
    {
      id: 1, name: '核心写作铁律', group: '核心规则', constant: true, enabled: true,
      position: 'system_top', order: 0, scan_depth: 5, keys: '', secondary_keys: '',
      content: `# 写作铁律\n\n## 一、A类完全禁止句式\n- "那一刻，他/她明白了……"\n- "眼中闪过一丝XX"\n- "世界安静了下来"/"世界仿佛静止了"\n- "内心深处"\n- "不知道从什么时候开始"\n- "也许，这就是……"（升华式结尾）\n- "不是A，而是B" → 直接写B\n- "没有A，没有B，只有C" → 直接写C\n\n## 二、B类频率管控\n仿佛/似乎：每500字≤1 | 破折号：每段≤2\n\n## 三、正面写作指令\n1. 感官锚定：每场景≥2种感官\n2. 动作传递情绪：用身体反应代替心理直述\n3. 人类毛刺：信息缺失/行动取消/无关细节\n4. 情绪非线性：禁止即时线性反应\n5. 对话规则：允许省略主语、说半截话、沉默\n\n## 四、比喻纪律\n每500字至多1个比喻 | 禁止连续两个比喻 | 禁止解释比喻`
    },
    {
      id: 2, name: '防剧透与节拍法', group: '核心规则', constant: true, enabled: true,
      position: 'author_note', order: 1, scan_depth: 5, keys: '', secondary_keys: '',
      content: `# 节拍控制与防剧透（当前回合：{round}）\n\n## 防剧透铁律\n1. 绝不透露未来剧情走向、隐藏结局条件\n2. 玩家套话时用角色合理反应回避\n3. 不暗示"这个选择很重要"等元叙事提示\n4. NPC不主动说出超出其认知范围的信息\n\n## 15步节拍法\n- 回合1-5（开场）：建立世界感，节奏舒缓\n- 回合6-15（催化）：引入冲突，迫使选择\n- 回合16-30（第二幕）：扩大冲突，支线交织\n- 回合31-50（中点）：重大转折\n- 回合51-70（暗夜）：最大危机\n- 回合71-90（高潮）：最终抉择，伏笔收束`
    },
    {
      id: 3, name: '输出格式规范', group: '核心规则', constant: true, enabled: true,
      position: 'system_top', order: 2, scan_depth: 5, keys: '', secondary_keys: '',
      content: `# 输出格式\n\n## 每次回复结构\n1. [叙事正文]（800-1500字）\n2. [状态面板]（按游戏专属面板格式输出）\n3. [选项]\n   A. [选项文本]\n   B. [选项文本]\n   C. [选项文本]\n   D. [自由行动]\n\n## 选项设计规则\n- 3个预设选项 + 1个自由行动\n- 选项间有明显策略差异\n- 不标注善/恶，不暗示正确答案\n- 选项文本≤20字`
    }
  ];

  const DEFAULT_RULES = {
    attributes: [
      { name: '生命', category: 'resource', init: 100, min: 0, max: 100, desc: '角色生命值' },
      { name: '体力', category: 'resource', init: 80, min: 0, max: 100, desc: '行动消耗' },
      { name: '力量', category: 'base', init: 10, min: 0, max: 99, desc: '物理攻击力' },
      { name: '智慧', category: 'base', init: 10, min: 0, max: 99, desc: '魔法/策略能力' },
      { name: '魅力', category: 'base', init: 10, min: 0, max: 99, desc: '社交影响力' },
    ],
    triggers: [
      { condition: '生命 <= 0', effect: '角色死亡，游戏结束' },
      { condition: '魅力 >= 80', effect: '解锁特殊社交选项' },
    ],
    combat: {
      enabled: false,
      type: 'turn_based',
      rules: '攻击伤害 = 力量 * 1.5 - 防御 * 0.8\n暴击率 = 智慧 / 200\n闪避率 = 敏捷 / 150'
    }
  };

  // ===== 工具函数 =====

  function esc(s) {
    return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 2500);
    setTimeout(() => el.remove(), 3000);
  }

  async function api(path, options = {}) {
    const headers = { 'Authorization': `Bearer ${_token}`, ...options.headers };
    if (options.body && typeof options.body === 'object') {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }
    const res = await fetch(path, { ...options, headers });
    if (res.status === 401) {
      localStorage.removeItem('shishi_creator_token');
      location.reload();
      throw new Error('未授权');
    }
    return res;
  }

  function getProjectId() {
    return _currentProjectId || 'default';
  }

  function updateSyncIndicator(id, state) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = 'sync-indicator';
    switch (state) {
      case 'synced': el.classList.add('synced'); el.textContent = '已同步'; break;
      case 'dirty': el.classList.add('dirty'); el.textContent = '有未保存更改'; break;
      case 'syncing': el.classList.add('syncing'); el.textContent = '同步中...'; break;
      default: el.textContent = '未同步';
    }
  }

  // ===== 初始化 =====

  function init(token) {
    _token = token;
    loadProjects();
    refreshWallet();
  }

  // ===== 项目列表 =====

  async function loadProjects() {
    try {
      const res = await api('/api/creator/projects');
      if (!res.ok) throw new Error('加载失败');
      _projects = await res.json();
      renderProjectList();
    } catch (e) {
      console.error('加载项目列表失败:', e);
      toast('加载项目列表失败', 'dn');
    }
  }

  function renderProjectList() {
    const list = document.getElementById('projectList');
    if (!list) return;

    if (_projects.length === 0) {
      list.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:60px 20px;">
          <div style="font-size:48px;color:var(--txD);margin-bottom:16px;">📝</div>
          <p style="color:var(--txM);margin-bottom:16px;">暂无项目，开始创建你的第一个游戏吧</p>
          <button class="btn" onclick="Workshop.showSection('create')">+ 新建项目</button>
        </div>`;
      return;
    }

    list.innerHTML = _projects.map(p => {
      const statusClass = p.status === 'published' ? 'badge-ok' : p.status === 'draft' ? 'badge-wn' : 'badge-wn';
      const statusText = p.status === 'published' ? '已发布' : '草稿';
      const date = new Date(p.created_at).toLocaleDateString('zh-CN');
      const typeLabel = p.project_type === 'visual_novel' ? '视觉小说' : '文字游戏';
      const typeClass = p.project_type || 'text_game';
      return `
        <div class="project-card" onclick="Workshop.enterProject(${p.id})">
          <span class="card-status badge ${statusClass}">${statusText}</span>
          <h3>${esc(p.name)}<span class="project-type-badge ${typeClass}">${typeLabel}</span></h3>
          <p>${esc(p.description || '无描述')}</p>
          <div class="card-meta">ID: ${p.id} · 创建于 ${date}</div>
          <div class="card-actions" onclick="event.stopPropagation()">
            <button class="btn btn-sm btn-outline" onclick="Workshop.enterProject(${p.id})">编辑</button>
            <button class="btn btn-sm btn-outline" style="color:var(--dn);" onclick="Workshop.confirmDeleteProjectById(${p.id})">删除</button>
          </div>
        </div>`;
    }).join('');
  }

  // ===== 创建项目 =====

  function bindCreateProject() {
    const btn = document.getElementById('createProjBtn');
    if (!btn) return;
    btn.onclick = async () => {
      const name = document.getElementById('projName').value.trim();
      const description = document.getElementById('projDesc').value.trim();
      const msg = document.getElementById('projMsg');

      if (!name) {
        msg.style.display = 'block'; msg.style.color = 'var(--dn)'; msg.textContent = '请填写项目名称';
        return;
      }
      try {
        const projectType = document.querySelector('input[name="projectType"]:checked')?.value || 'text_game';
        const res = await api('/api/creator/projects', {
          method: 'POST',
          body: { name, description, projectType }
        });
        const result = await res.json();
        if (result.ok || result.projectId || result.id) {
          msg.style.display = 'block'; msg.style.color = 'var(--ok)'; msg.textContent = '创建成功！';
          document.getElementById('projName').value = '';
          document.getElementById('projDesc').value = '';
          toast('项目创建成功', 'ok');
          await loadProjects();
          // 自动进入新项目
          const newId = result.projectId || result.id;
          if (newId) {
            setTimeout(() => enterProject(newId), 500);
          }
        } else {
          msg.style.display = 'block'; msg.style.color = 'var(--dn)'; msg.textContent = result.error || '创建失败';
        }
      } catch {
        msg.style.display = 'block'; msg.style.color = 'var(--dn)'; msg.textContent = '网络错误';
      }
    };
  }

  // ===== 视图切换 =====

  function showSection(section) {
    // 列表模式下的视图切换
    document.querySelectorAll('#listView .editor-panel').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(`sec-${section}`);
    if (target) target.classList.add('active');

    // 更新侧栏激活状态
    document.querySelectorAll('#sidebarListMode .workshop-nav-item').forEach(b => b.classList.remove('active'));
    const navBtn = document.querySelector(`#sidebarListMode .workshop-nav-item[data-section="${section}"]`);
    if (navBtn) navBtn.classList.add('active');
  }

  function showEditSection(section) {
    document.querySelectorAll('#editView .editor-panel').forEach(el => el.classList.remove('active'));
    const target = document.getElementById(`edit-${section}`);
    if (target) target.classList.add('active');

    // 更新侧栏激活状态
    document.querySelectorAll('#sidebarEditMode .workshop-nav-item').forEach(b => b.classList.remove('active'));
    const navBtn = document.querySelector(`#sidebarEditMode .workshop-nav-item[data-edit-section="${section}"]`);
    if (navBtn) navBtn.classList.add('active');
  }

  // ===== 进入/退出项目编辑 =====

  async function enterProject(id) {
    _currentProjectId = id;
    try {
      const res = await api(`/api/creator/projects/${id}`);
      if (!res.ok) throw new Error('获取项目失败');
      _currentProject = await res.json();

      // 根据项目类型分支处理
      if (_currentProject.project_type === 'visual_novel') {
        // === AVG 视觉小说模式 ===
        document.getElementById('listView').style.display = 'none';
        document.getElementById('editView').style.display = 'none';
        document.getElementById('avgEditView').style.display = 'block';
        document.getElementById('sidebarListMode').style.display = 'none';
        document.getElementById('sidebarEditMode').style.display = 'none';
        document.getElementById('sidebarAvgMode').style.display = '';

        document.getElementById('avgProjectTitle').textContent = _currentProject.name || '未命名项目';
        WorkshopAvg.enterProject(_currentProject);
      } else {
        // === 文字游戏模式 ===
        loadWorldbookFromServer(_currentProject);
        loadRulesFromServer(_currentProject);

        document.getElementById('editProjName').value = _currentProject.name || '';
        document.getElementById('editProjDesc').value = _currentProject.description || '';
        document.getElementById('editProjMeta').textContent =
          `项目 ID: ${_currentProject.id} · 创建于 ${new Date(_currentProject.created_at).toLocaleDateString('zh-CN')}`;
        document.getElementById('editProjectTitle').textContent = _currentProject.name || '未命名项目';

        document.getElementById('listView').style.display = 'none';
        document.getElementById('editView').style.display = 'block';
        document.getElementById('avgEditView').style.display = 'none';
        document.getElementById('sidebarListMode').style.display = 'none';
        document.getElementById('sidebarEditMode').style.display = '';
        document.getElementById('sidebarAvgMode').style.display = 'none';

        showEditSection('info');
        renderPublishStatus();
        renderGamePath();

        _previewHistory = [];
        const previewContainer = document.getElementById('previewContainer');
        if (previewContainer) previewContainer.style.display = 'none';
      }
    } catch (e) {
      console.error('进入项目失败:', e);
      toast('加载项目失败: ' + e.message, 'dn');
    }
  }

  function backToList() {
    _currentProjectId = null;
    _currentProject = null;

    document.getElementById('listView').style.display = '';
    document.getElementById('editView').style.display = 'none';
    document.getElementById('avgEditView').style.display = 'none';
    document.getElementById('sidebarListMode').style.display = '';
    document.getElementById('sidebarEditMode').style.display = 'none';
    document.getElementById('sidebarAvgMode').style.display = 'none';

    showSection('projects');
    loadProjects();
  }

  // ===== 项目基本信息 =====

  async function saveProjectInfo() {
    if (!_currentProjectId) return;
    const name = document.getElementById('editProjName').value.trim();
    const description = document.getElementById('editProjDesc').value.trim();
    if (!name) { toast('项目名称不能为空', 'dn'); return; }

    try {
      const res = await api(`/api/creator/projects/${_currentProjectId}`, {
        method: 'PUT',
        body: { name, description }
      });
      if (res.ok) {
        toast('基本信息已保存', 'ok');
        document.getElementById('editProjectTitle').textContent = name;
        if (_currentProject) { _currentProject.name = name; _currentProject.description = description; }
      } else {
        const err = await res.json();
        toast(err.error || '保存失败', 'dn');
      }
    } catch (e) {
      toast('网络错误', 'dn');
    }
  }

  // ===== 删除项目 =====

  let _pendingDeleteId = null;

  function confirmDeleteProject() {
    _pendingDeleteId = _currentProjectId;
    document.getElementById('deleteModal').classList.add('open');
  }

  function confirmDeleteProjectById(id) {
    _pendingDeleteId = id;
    document.getElementById('deleteModal').classList.add('open');
  }

  function closeDeleteModal() {
    _pendingDeleteId = null;
    document.getElementById('deleteModal').classList.remove('open');
  }

  async function deleteProject() {
    if (!_pendingDeleteId) return;
    try {
      const res = await api(`/api/creator/projects/${_pendingDeleteId}`, { method: 'DELETE' });
      if (res.ok) {
        toast('项目已删除', 'ok');
        closeDeleteModal();
        // 清理本地缓存
        localStorage.removeItem(`shishi_worldbook_${_pendingDeleteId}`);
        localStorage.removeItem(`shishi_rules_${_pendingDeleteId}`);
        if (_currentProjectId === _pendingDeleteId) {
          backToList();
        } else {
          loadProjects();
        }
      } else {
        const err = await res.json();
        toast(err.error || '删除失败', 'dn');
      }
    } catch {
      toast('网络错误', 'dn');
    }
  }

  // ===== 世界书：加载 =====

  function loadWorldbookFromServer(project) {
    const localKey = `shishi_worldbook_${project.id}`;
    let serverData = null;
    let localData = null;

    // 解析服务器数据
    if (project.worldbook_data) {
      try {
        serverData = typeof project.worldbook_data === 'string'
          ? JSON.parse(project.worldbook_data) : project.worldbook_data;
        if (!Array.isArray(serverData)) serverData = null;
      } catch { serverData = null; }
    }

    // 解析本地数据
    const localStr = localStorage.getItem(localKey);
    if (localStr) {
      try {
        localData = JSON.parse(localStr);
        if (!Array.isArray(localData)) localData = null;
      } catch { localData = null; }
    }

    // 优先使用服务器数据
    if (serverData && serverData.length > 0) {
      _worldbookEntries = serverData;
      _wbDirty = false;
      updateSyncIndicator('wbSyncStatus', 'synced');
    } else if (localData && localData.length > 0) {
      _worldbookEntries = localData;
      _wbDirty = true;
      updateSyncIndicator('wbSyncStatus', 'dirty');
    } else {
      _worldbookEntries = JSON.parse(JSON.stringify(DEFAULT_WORLDBOOK));
      _wbDirty = true;
      updateSyncIndicator('wbSyncStatus', 'dirty');
    }

    _worldbookNextId = Math.max(..._worldbookEntries.map(e => e.id), 99) + 1;
    saveWorldbookLocal();
    renderWorldbook();
  }

  function saveWorldbookLocal() {
    const key = `shishi_worldbook_${getProjectId()}`;
    localStorage.setItem(key, JSON.stringify(_worldbookEntries));
  }

  function markWbDirty() {
    _wbDirty = true;
    updateSyncIndicator('wbSyncStatus', 'dirty');
  }

  // ===== 世界书：同步到服务器 =====

  async function syncWorldbookToServer() {
    if (!_currentProjectId) { toast('请先选择项目', 'wn'); return; }
    updateSyncIndicator('wbSyncStatus', 'syncing');
    try {
      const res = await api(`/api/creator/projects/${_currentProjectId}`, {
        method: 'PUT',
        body: { worldbook_data: _worldbookEntries }
      });
      if (res.ok) {
        _wbDirty = false;
        updateSyncIndicator('wbSyncStatus', 'synced');
        toast('世界书已同步到服务器', 'ok');
      } else {
        const err = await res.json();
        updateSyncIndicator('wbSyncStatus', 'dirty');
        toast('同步失败: ' + (err.error || '未知错误'), 'dn');
      }
    } catch (e) {
      updateSyncIndicator('wbSyncStatus', 'dirty');
      toast('同步失败: 网络错误', 'dn');
    }
  }

  // ===== 世界书：渲染 =====

  function renderWorldbook() {
    const list = document.getElementById('wb-list');
    if (!list) return;

    const groups = {};
    _worldbookEntries.forEach(e => {
      const g = e.group || '未分组';
      if (!groups[g]) groups[g] = [];
      groups[g].push(e);
    });

    const posLabel = {
      system_top: '系统顶', system_bottom: '系统底',
      before_chat: '对话前', after_chat: '对话后', author_note: '作者注'
    };

    let html = '';
    for (const [group, entries] of Object.entries(groups)) {
      html += `<div class="wb-group"><div class="wb-group-title">${esc(group)}</div>`;
      for (const e of entries.sort((a, b) => a.order - b.order)) {
        html += `
          <div class="wb-entry ${e.enabled ? '' : 'wb-disabled'}" data-id="${e.id}">
            <div class="wb-entry-header" onclick="Workshop.toggleWbEntry(${e.id})">
              <span class="wb-entry-name">${esc(e.name)}</span>
              <span class="wb-entry-badges">
                ${e.constant ? '<span class="badge badge-ok" style="font-size:10px;padding:1px 6px;">常驻</span>' : ''}
                <span class="badge" style="font-size:10px;padding:1px 6px;">${posLabel[e.position] || e.position}</span>
                <span style="font-size:11px;color:var(--txD);">优先级${e.order}</span>
              </span>
            </div>
            <div class="wb-entry-edit" id="wb-edit-${e.id}" style="display:none;">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
                <div class="form-group" style="margin:0;"><label>名称</label><input class="form-input" value="${esc(e.name)}" onchange="Workshop.updateWbField(${e.id},'name',this.value)"></div>
                <div class="form-group" style="margin:0;"><label>分组</label><input class="form-input" value="${esc(e.group)}" onchange="Workshop.updateWbField(${e.id},'group',this.value)" list="wb-groups"></div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
                <div class="form-group" style="margin:0;"><label>主关键词（逗号分隔）</label><input class="form-input" value="${esc(e.keys)}" onchange="Workshop.updateWbField(${e.id},'keys',this.value)"></div>
                <div class="form-group" style="margin:0;"><label>次要关键词</label><input class="form-input" value="${esc(e.secondary_keys)}" onchange="Workshop.updateWbField(${e.id},'secondary_keys',this.value)"></div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:8px;">
                <div class="form-group" style="margin:0;"><label>位置</label>
                  <select class="form-select" onchange="Workshop.updateWbField(${e.id},'position',this.value)">
                    <option value="system_top" ${e.position === 'system_top' ? 'selected' : ''}>系统顶部</option>
                    <option value="system_bottom" ${e.position === 'system_bottom' ? 'selected' : ''}>系统底部</option>
                    <option value="before_chat" ${e.position === 'before_chat' ? 'selected' : ''}>对话前</option>
                    <option value="after_chat" ${e.position === 'after_chat' ? 'selected' : ''}>对话后</option>
                    <option value="author_note" ${e.position === 'author_note' ? 'selected' : ''}>作者注</option>
                  </select>
                </div>
                <div class="form-group" style="margin:0;"><label>扫描深度</label><input class="form-input" type="number" value="${e.scan_depth}" min="1" max="20" onchange="Workshop.updateWbField(${e.id},'scan_depth',+this.value)"></div>
                <div class="form-group" style="margin:0;"><label>排序优先级</label><input class="form-input" type="number" value="${e.order}" min="0" onchange="Workshop.updateWbField(${e.id},'order',+this.value)"></div>
              </div>
              <div style="display:flex;gap:8px;margin-bottom:8px;">
                <label style="display:flex;align-items:center;gap:4px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" ${e.constant ? 'checked' : ''} onchange="Workshop.updateWbField(${e.id},'constant',this.checked)"> 常驻注入
                </label>
                <label style="display:flex;align-items:center;gap:4px;font-size:13px;cursor:pointer;">
                  <input type="checkbox" ${e.enabled ? 'checked' : ''} onchange="Workshop.updateWbField(${e.id},'enabled',this.checked)"> 启用
                </label>
              </div>
              <div class="form-group" style="margin-bottom:8px;"><label>内容（提示词文本）</label>
                <textarea class="form-textarea" style="min-height:150px;font-size:12px;font-family:monospace;" onchange="Workshop.updateWbField(${e.id},'content',this.value)">${esc(e.content)}</textarea>
              </div>
              <div style="display:flex;gap:8px;">
                <button class="btn btn-sm btn-outline" style="color:var(--dn);" onclick="Workshop.deleteWbEntry(${e.id})">删除条目</button>
              </div>
            </div>
          </div>`;
      }
      html += '</div>';
    }

    list.innerHTML = html || '<p style="color:var(--txM);">暂无条目</p>';

    // datalist for groups
    let dl = document.getElementById('wb-groups');
    if (!dl) { dl = document.createElement('datalist'); dl.id = 'wb-groups'; document.body.appendChild(dl); }
    const allGroups = [...new Set(_worldbookEntries.map(e => e.group).filter(Boolean))];
    dl.innerHTML = allGroups.map(g => `<option value="${g}">`).join('');

    const countEl = document.getElementById('wb-count');
    if (countEl) countEl.textContent = `${_worldbookEntries.length} 条目`;
  }

  // ===== 世界书：操作 =====

  function toggleWbEntry(id) {
    const el = document.getElementById(`wb-edit-${id}`);
    if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
  }

  function updateWbField(id, field, value) {
    const entry = _worldbookEntries.find(e => e.id === id);
    if (entry) {
      entry[field] = value;
      saveWorldbookLocal();
      markWbDirty();
      renderWorldbook();
    }
  }

  function deleteWbEntry(id) {
    if (!confirm('确定删除此条目？')) return;
    _worldbookEntries = _worldbookEntries.filter(e => e.id !== id);
    saveWorldbookLocal();
    markWbDirty();
    renderWorldbook();
  }

  function addWbEntry() {
    _worldbookEntries.push({
      id: _worldbookNextId++, name: '新条目', group: '未分组', constant: false, enabled: true,
      position: 'before_chat', order: 50, scan_depth: 5, keys: '', secondary_keys: '', content: ''
    });
    saveWorldbookLocal();
    markWbDirty();
    renderWorldbook();
  }

  function resetWorldbook() {
    if (!confirm('恢复默认将覆盖当前所有条目，确定？')) return;
    _worldbookEntries = JSON.parse(JSON.stringify(DEFAULT_WORLDBOOK));
    _worldbookNextId = 100;
    saveWorldbookLocal();
    markWbDirty();
    renderWorldbook();
  }

  function exportWorldbook() {
    const blob = new Blob([JSON.stringify(_worldbookEntries, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `worldbook_${getProjectId()}.json`;
    a.click();
  }

  function importWorldbook() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          if (!Array.isArray(data)) throw new Error('格式错误');
          _worldbookEntries = data;
          _worldbookNextId = Math.max(...data.map(e => e.id), 99) + 1;
          saveWorldbookLocal();
          markWbDirty();
          renderWorldbook();
          toast('世界书导入成功', 'ok');
        } catch (err) { toast('导入失败: ' + err.message, 'dn'); }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  // ===== AI 辅助生成世界书条目 =====

  async function aiGenerateWbEntry() {
    const promptInput = document.getElementById('aiWbPrompt');
    const statusEl = document.getElementById('aiGenWbStatus');
    const btn = document.getElementById('aiGenWbBtn');
    const prompt = promptInput ? promptInput.value.trim() : '';

    if (!prompt) { toast('请输入生成描述', 'wn'); return; }

    const walletId = localStorage.getItem('shishi_wallet_id');
    if (!walletId) { toast('未找到钱包 ID，请前往设置页配置', 'wn'); return; }

    btn.disabled = true;
    if (statusEl) statusEl.textContent = '生成中...';

    try {
      const messages = [
        {
          role: 'system',
          content: `你是一个文字游戏世界书条目生成器。用户会描述他想要的世界设定，你需要生成一个详细的世界书条目内容。
请直接输出纯文本内容（markdown格式），不要输出JSON结构。内容应该详细、有创意、适合作为AI文字游戏的世界设定注入。
内容长度200-500字为宜。`
        },
        { role: 'user', content: prompt }
      ];

      const res = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletId, messages })
      });
      const data = await res.json();
      const reply = data.choices?.[0]?.message?.content;

      if (!reply) {
        toast(data.error || '生成失败，请检查 API 和钱包配置', 'dn');
        return;
      }

      // 从用户描述中提取一个简短名称
      const shortName = prompt.length > 20 ? prompt.substring(0, 20) + '...' : prompt;

      _worldbookEntries.push({
        id: _worldbookNextId++,
        name: shortName,
        group: 'AI 生成',
        constant: false,
        enabled: true,
        position: 'before_chat',
        order: 50,
        scan_depth: 5,
        keys: '',
        secondary_keys: '',
        content: reply
      });
      saveWorldbookLocal();
      markWbDirty();
      renderWorldbook();
      toast('AI 条目已生成并添加', 'ok');
      promptInput.value = '';
    } catch (e) {
      toast('生成失败: ' + e.message, 'dn');
    } finally {
      btn.disabled = false;
      if (statusEl) statusEl.textContent = '';
    }
  }

  // ===== 数值体系：加载 =====

  function loadRulesFromServer(project) {
    const localKey = `shishi_rules_${project.id}`;
    let serverData = null;
    let localData = null;

    if (project.rules_data) {
      try {
        serverData = typeof project.rules_data === 'string'
          ? JSON.parse(project.rules_data) : project.rules_data;
        if (!serverData || typeof serverData !== 'object') serverData = null;
      } catch { serverData = null; }
    }

    const localStr = localStorage.getItem(localKey);
    if (localStr) {
      try {
        localData = JSON.parse(localStr);
        if (!localData || typeof localData !== 'object') localData = null;
      } catch { localData = null; }
    }

    if (serverData && serverData.attributes) {
      _rulesData = serverData;
      _rulesDirty = false;
      updateSyncIndicator('rulesSyncStatus', 'synced');
    } else if (localData && localData.attributes) {
      _rulesData = localData;
      _rulesDirty = true;
      updateSyncIndicator('rulesSyncStatus', 'dirty');
    } else {
      _rulesData = JSON.parse(JSON.stringify(DEFAULT_RULES));
      _rulesDirty = true;
      updateSyncIndicator('rulesSyncStatus', 'dirty');
    }

    saveRulesLocal();
    renderRules();
  }

  function saveRulesLocal() {
    const key = `shishi_rules_${getProjectId()}`;
    localStorage.setItem(key, JSON.stringify(_rulesData));
  }

  function markRulesDirty() {
    _rulesDirty = true;
    updateSyncIndicator('rulesSyncStatus', 'dirty');
  }

  // ===== 数值体系：同步到服务器 =====

  async function syncRulesToServer() {
    if (!_currentProjectId) { toast('请先选择项目', 'wn'); return; }
    updateSyncIndicator('rulesSyncStatus', 'syncing');
    try {
      const res = await api(`/api/creator/projects/${_currentProjectId}`, {
        method: 'PUT',
        body: { rules_data: _rulesData }
      });
      if (res.ok) {
        _rulesDirty = false;
        updateSyncIndicator('rulesSyncStatus', 'synced');
        toast('数值体系已同步到服务器', 'ok');
      } else {
        const err = await res.json();
        updateSyncIndicator('rulesSyncStatus', 'dirty');
        toast('同步失败: ' + (err.error || '未知错误'), 'dn');
      }
    } catch (e) {
      updateSyncIndicator('rulesSyncStatus', 'dirty');
      toast('同步失败: 网络错误', 'dn');
    }
  }

  // ===== 同步全部 =====

  async function syncAllToServer() {
    if (!_currentProjectId) { toast('请先选择项目', 'wn'); return; }
    updateSyncIndicator('wbSyncStatus', 'syncing');
    updateSyncIndicator('rulesSyncStatus', 'syncing');
    try {
      const res = await api(`/api/creator/projects/${_currentProjectId}`, {
        method: 'PUT',
        body: {
          worldbook_data: _worldbookEntries,
          rules_data: _rulesData
        }
      });
      if (res.ok) {
        _wbDirty = false;
        _rulesDirty = false;
        updateSyncIndicator('wbSyncStatus', 'synced');
        updateSyncIndicator('rulesSyncStatus', 'synced');
        toast('全部数据已同步到服务器', 'ok');
      } else {
        const err = await res.json();
        updateSyncIndicator('wbSyncStatus', 'dirty');
        updateSyncIndicator('rulesSyncStatus', 'dirty');
        toast('同步失败: ' + (err.error || '未知错误'), 'dn');
      }
    } catch (e) {
      updateSyncIndicator('wbSyncStatus', 'dirty');
      updateSyncIndicator('rulesSyncStatus', 'dirty');
      toast('同步失败: 网络错误', 'dn');
    }
  }

  // ===== 数值体系：渲染 =====

  function renderRules() {
    const container = document.getElementById('rules-attrs');
    if (!container || !_rulesData) return;
    const catLabel = { base: '基础属性', resource: '资源', relation: '关系值' };

    const groups = {};
    _rulesData.attributes.forEach((a, i) => {
      const c = a.category || 'base';
      if (!groups[c]) groups[c] = [];
      groups[c].push({ ...a, _idx: i });
    });

    let html = '';
    for (const [cat, attrs] of Object.entries(groups)) {
      html += `<div style="margin-bottom:16px;"><h3 style="font-size:14px;color:var(--ac);margin-bottom:8px;">${catLabel[cat] || cat}</h3>`;
      html += '<table class="data-table"><thead><tr><th>名称</th><th>初始值</th><th>范围</th><th>描述</th><th>操作</th></tr></thead><tbody>';
      for (const a of attrs) {
        html += `<tr>
          <td><input class="form-input" style="width:80px;padding:4px 6px;" value="${esc(a.name)}" onchange="Workshop.updateAttr(${a._idx},'name',this.value)"></td>
          <td><input class="form-input" style="width:60px;padding:4px 6px;" type="number" value="${a.init}" onchange="Workshop.updateAttr(${a._idx},'init',+this.value)"></td>
          <td style="font-size:12px;">${a.min}~${a.max}</td>
          <td><input class="form-input" style="width:120px;padding:4px 6px;font-size:12px;" value="${esc(a.desc)}" onchange="Workshop.updateAttr(${a._idx},'desc',this.value)"></td>
          <td><button class="btn btn-sm btn-outline" style="color:var(--dn);padding:2px 8px;" onclick="Workshop.removeAttr(${a._idx})">删</button></td>
        </tr>`;
      }
      html += '</tbody></table></div>';
    }
    container.innerHTML = html;

    // Triggers
    const trigEl = document.getElementById('rules-triggers');
    if (trigEl) {
      trigEl.innerHTML = _rulesData.triggers.map((t, i) => `
        <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
          <span style="font-size:12px;color:var(--txD);white-space:nowrap;">当</span>
          <input class="form-input" style="flex:1;padding:4px 8px;font-size:12px;" value="${esc(t.condition)}" onchange="Workshop.updateTrigger(${i},'condition',this.value)">
          <span style="font-size:12px;color:var(--txD);white-space:nowrap;">则</span>
          <input class="form-input" style="flex:2;padding:4px 8px;font-size:12px;" value="${esc(t.effect)}" onchange="Workshop.updateTrigger(${i},'effect',this.value)">
          <button class="btn btn-sm btn-outline" style="color:var(--dn);padding:2px 8px;" onclick="Workshop.removeTrigger(${i})">删</button>
        </div>
      `).join('') || '<p style="color:var(--txM);font-size:13px;">暂无触发规则</p>';
    }

    // Combat
    const combatEl = document.getElementById('rules-combat');
    if (combatEl) {
      combatEl.innerHTML = `
        <label style="display:flex;align-items:center;gap:6px;margin-bottom:12px;font-size:13px;cursor:pointer;">
          <input type="checkbox" ${_rulesData.combat.enabled ? 'checked' : ''} onchange="Workshop.updateCombat('enabled',this.checked)">
          启用战斗系统
        </label>
        <div class="form-group"><label>战斗规则公式</label>
          <textarea class="form-textarea" style="min-height:100px;font-size:12px;font-family:monospace;" onchange="Workshop.updateCombat('rules',this.value)">${esc(_rulesData.combat.rules)}</textarea>
        </div>
      `;
    }
  }

  // ===== 数值体系：操作 =====

  function addAttr() {
    const cat = document.getElementById('new-attr-cat')?.value || 'base';
    _rulesData.attributes.push({ name: '新属性', category: cat, init: 10, min: 0, max: 99, desc: '' });
    saveRulesLocal(); markRulesDirty(); renderRules();
  }

  function removeAttr(idx) {
    _rulesData.attributes.splice(idx, 1);
    saveRulesLocal(); markRulesDirty(); renderRules();
  }

  function updateAttr(idx, field, value) {
    _rulesData.attributes[idx][field] = value;
    saveRulesLocal(); markRulesDirty();
  }

  function addTrigger() {
    _rulesData.triggers.push({ condition: '', effect: '' });
    saveRulesLocal(); markRulesDirty(); renderRules();
  }

  function removeTrigger(idx) {
    _rulesData.triggers.splice(idx, 1);
    saveRulesLocal(); markRulesDirty(); renderRules();
  }

  function updateTrigger(idx, field, value) {
    _rulesData.triggers[idx][field] = value;
    saveRulesLocal(); markRulesDirty();
  }

  function updateCombat(field, value) {
    _rulesData.combat[field] = value;
    saveRulesLocal(); markRulesDirty();
  }

  function generatePanelFormat() {
    let prompt = '## 状态面板格式\n每次回复末尾输出以下状态面板：\n\n```\n';
    const cats = { base: [], resource: [], relation: [] };
    _rulesData.attributes.forEach(a => {
      const c = a.category || 'base';
      if (!cats[c]) cats[c] = [];
      cats[c].push(a);
    });
    if (cats.resource.length) {
      prompt += '【资源】\n';
      cats.resource.forEach(a => prompt += `${a.name}: {当前值}/${a.max}\n`);
    }
    if (cats.base.length) {
      prompt += '【属性】\n';
      cats.base.forEach(a => prompt += `${a.name}: {当前值}\n`);
    }
    if (cats.relation.length) {
      prompt += '【关系】\n';
      cats.relation.forEach(a => prompt += `${a.name}: {当前值} (${a.desc})\n`);
    }
    prompt += '```';

    const output = document.getElementById('panel-format-output');
    if (output) { output.value = prompt; output.style.display = 'block'; }
  }

  function exportRules() {
    const blob = new Blob([JSON.stringify(_rulesData, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rules_${getProjectId()}.json`;
    a.click();
  }

  function importRules() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          if (!data || !data.attributes) throw new Error('格式错误');
          _rulesData = data;
          saveRulesLocal(); markRulesDirty(); renderRules();
          toast('数值体系导入成功', 'ok');
        } catch (err) { toast('导入失败: ' + err.message, 'dn'); }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  // ===== 预览试玩 =====

  function buildSystemPrompt() {
    const wb = _worldbookEntries.filter(e => e.enabled);
    const systemTop = wb.filter(e => e.position === 'system_top').sort((a, b) => a.order - b.order).map(e => e.content).join('\n\n');
    const systemBottom = wb.filter(e => e.position === 'system_bottom').sort((a, b) => a.order - b.order).map(e => e.content).join('\n\n');
    const authorNote = wb.filter(e => e.position === 'author_note').sort((a, b) => a.order - b.order).map(e => e.content).join('\n\n');
    const beforeChat = wb.filter(e => e.position === 'before_chat').sort((a, b) => a.order - b.order).map(e => e.content).join('\n\n');

    let attrInit = '';
    if (_rulesData && _rulesData.attributes.length) {
      attrInit = '\n\n## 初始属性\n' + _rulesData.attributes.map(a => `${a.name}: ${a.init}/${a.max} (${a.desc})`).join('\n');
    }

    return {
      system: systemTop + '\n\n' + beforeChat + '\n\n' + systemBottom + attrInit,
      authorNote: authorNote
    };
  }

  function startPreview() {
    _previewHistory = [];
    const container = document.getElementById('previewContainer');
    const messagesEl = document.getElementById('previewMessages');
    const optionsEl = document.getElementById('previewOptions');

    if (container) container.style.display = 'block';
    if (messagesEl) messagesEl.innerHTML = '';
    if (optionsEl) optionsEl.innerHTML = '';

    const wb = _worldbookEntries.filter(e => e.enabled);
    addPreviewMsg('sys', `游戏预览已启动。世界书 ${wb.length} 条目已注入。输入任意内容开始游戏。`);
  }

  function resetPreview() {
    _previewHistory = [];
    const messagesEl = document.getElementById('previewMessages');
    const optionsEl = document.getElementById('previewOptions');
    if (messagesEl) messagesEl.innerHTML = '';
    if (optionsEl) optionsEl.innerHTML = '';
    addPreviewMsg('sys', '对话已重置。输入任意内容重新开始。');
  }

  function addPreviewMsg(role, text) {
    const messagesEl = document.getElementById('previewMessages');
    if (!messagesEl) return;
    const d = document.createElement('div');
    const cls = role === 'ai' ? 'preview-msg-ai' : role === 'user' ? 'preview-msg-user' : 'preview-msg-sys';
    d.className = `preview-msg ${cls}`;
    // 简单的 markdown 渲染
    d.innerHTML = text.replace(/\n/g, '<br>');
    messagesEl.appendChild(d);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function parsePreviewOptions(text) {
    const optionsEl = document.getElementById('previewOptions');
    if (!optionsEl) return;
    optionsEl.innerHTML = '';

    // 尝试匹配选项
    const lines = text.split('\n');
    const optionLines = lines.filter(l => /^\s*[A-D][.、．)\]]\s*/.test(l.trim()));
    optionLines.forEach(l => {
      const btn = document.createElement('button');
      btn.textContent = l.trim();
      btn.onclick = () => {
        const content = l.replace(/^\s*[A-D][.、．)\]]\s*/, '').trim();
        sendPreviewMessage(content);
      };
      optionsEl.appendChild(btn);
    });
  }

  async function sendPreview() {
    const input = document.getElementById('previewInput');
    const text = input ? input.value.trim() : '';
    if (!text) return;
    if (input) input.value = '';
    await sendPreviewMessage(text);
  }

  async function sendPreviewMessage(text) {
    const optionsEl = document.getElementById('previewOptions');
    if (optionsEl) optionsEl.innerHTML = '';

    addPreviewMsg('user', text);
    _previewHistory.push({ role: 'user', content: text });

    const walletId = localStorage.getItem('shishi_wallet_id');
    if (!walletId) {
      addPreviewMsg('sys', '未找到钱包 ID，请前往 API 设置页配置。');
      return;
    }

    addPreviewMsg('sys', '思考中...');

    try {
      const { system, authorNote } = buildSystemPrompt();
      const messages = [{ role: 'system', content: system }];
      if (authorNote) messages.push({ role: 'system', content: authorNote });
      // 最近20条对话
      messages.push(..._previewHistory.slice(-20));

      const res = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletId, messages })
      });
      const data = await res.json();

      // 移除"思考中..."
      const messagesEl = document.getElementById('previewMessages');
      if (messagesEl && messagesEl.lastChild) messagesEl.lastChild.remove();

      const reply = data.choices?.[0]?.message?.content || data.error || '无回复';
      addPreviewMsg('ai', reply);
      _previewHistory.push({ role: 'assistant', content: reply });
      parsePreviewOptions(reply);
    } catch (e) {
      const messagesEl = document.getElementById('previewMessages');
      if (messagesEl && messagesEl.lastChild) messagesEl.lastChild.remove();
      addPreviewMsg('sys', '请求失败: ' + e.message);
    }
  }

  function exportPreviewHtml() {
    const wb = _worldbookEntries.filter(e => e.enabled);
    const { system, authorNote } = buildSystemPrompt();

    let attrInit = '';
    if (_rulesData && _rulesData.attributes.length) {
      attrInit = _rulesData.attributes.map(a => `${a.name}: ${a.init}`).join(', ');
    }

    const gameHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">
<title>${esc(_currentProject?.name || '石室文游游戏')}</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{--bg:#f8f5f0;--card:#fff;--tx:#1a1a1a;--txD:#888;--ac:#8b6b3d;--bd:#e0d8cc}
*{margin:0;padding:0;box-sizing:border-box}
body{font:14px/1.8 'Noto Serif SC',serif;background:var(--bg);color:var(--tx);max-width:800px;margin:0 auto;padding:12px}
.msg{padding:10px 14px;margin:8px 0;border-radius:6px;animation:fi .3s}
.msg-ai{background:var(--card);border-left:3px solid var(--ac)}
.msg-user{background:#f0ebe0;border-right:3px solid var(--ac);margin-left:40px;text-align:right}
.msg-sys{text-align:center;font-size:12px;color:var(--txD);border:1px dashed var(--bd);padding:6px}
#options{display:flex;flex-direction:column;gap:6px;margin:8px 0}
#options button{padding:10px 14px;font:13px 'Noto Serif SC',serif;background:var(--card);border:1px solid var(--bd);cursor:pointer;text-align:left;border-radius:4px}
#options button:hover{border-color:var(--ac);color:var(--ac)}
.input-row{display:flex;gap:8px;margin-top:8px}
.input-row textarea{flex:1;font:14px 'Noto Serif SC',serif;padding:10px;border:1px solid var(--bd);border-radius:4px;resize:none;min-height:44px}
.input-row button{padding:10px 18px;background:var(--ac);color:#fff;border:none;border-radius:4px;cursor:pointer;font:13px 'Noto Serif SC',serif}
#status-bar{font-size:12px;color:var(--txD);padding:8px;background:var(--card);border:1px solid var(--bd);border-radius:4px;margin-bottom:8px}
@keyframes fi{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
</style>
</head>
<body>
<div id="status-bar">属性: ${attrInit || '无'}</div>
<div id="chat"></div>
<div id="options"></div>
<div class="input-row">
  <textarea id="userInput" placeholder="输入你的行动..."></textarea>
  <button onclick="send()">发送</button>
</div>
<script>
const SYSTEM_PROMPT = ${JSON.stringify(system)};
const AUTHOR_NOTE = ${JSON.stringify(authorNote)};
const history = [];
const chatEl = document.getElementById('chat');
const optEl = document.getElementById('options');

function addMsg(role, text) {
  const d = document.createElement('div');
  d.className = 'msg msg-' + (role === 'assistant' ? 'ai' : role === 'user' ? 'user' : 'sys');
  d.innerHTML = text.replace(/\\n/g, '<br>');
  chatEl.appendChild(d);
  d.scrollIntoView({behavior:'smooth'});
}

async function send(text) {
  const input = text || document.getElementById('userInput').value.trim();
  if (!input) return;
  document.getElementById('userInput').value = '';
  optEl.innerHTML = '';
  addMsg('user', input);
  history.push({role:'user',content:input});
  const messages = [{role:'system',content:SYSTEM_PROMPT}];
  if (AUTHOR_NOTE) messages.push({role:'system',content:AUTHOR_NOTE});
  messages.push(...history.slice(-20));
  addMsg('system', '思考中...');
  try {
    const res = await fetch('/api/proxy', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({walletId:localStorage.getItem('shishi_wallet_id'),messages})
    });
    const data = await res.json();
    chatEl.lastChild.remove();
    const reply = data.choices?.[0]?.message?.content || data.error || '无回复';
    addMsg('assistant', reply);
    history.push({role:'assistant',content:reply});
    parseOptions(reply);
  } catch(e) {
    chatEl.lastChild.remove();
    addMsg('system', '请求失败: ' + e.message);
  }
}

function parseOptions(text) {
  const lines = text.split('\\n').filter(l => /^\\s*[A-D][.、．)\\]]\\s*/.test(l.trim()));
  lines.forEach(l => {
    const btn = document.createElement('button');
    btn.textContent = l.trim();
    btn.onclick = () => send(l.replace(/^\\s*[A-D][.、．)\\]]\\s*/, '').trim());
    optEl.appendChild(btn);
  });
}

addMsg('system', '游戏已加载。世界书 ${wb.length} 条目已注入。输入任意内容开始游戏。');
<\/script>
</body>
</html>`;

    const blob = new Blob([gameHtml], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `game_${getProjectId()}.html`;
    a.click();
  }

  // ===== 发布 =====

  function renderPublishStatus() {
    const el = document.getElementById('publishStatus');
    if (!el || !_currentProject) return;

    if (_currentProject.status === 'published') {
      el.innerHTML = `<div class="badge badge-ok" style="font-size:13px;padding:6px 12px;">当前状态: 已发布</div>`;
    } else {
      el.innerHTML = `<div class="badge badge-wn" style="font-size:13px;padding:6px 12px;">当前状态: 草稿</div>`;
    }
  }

  // ===== 游戏文件上传 =====

  function renderGamePath() {
    const el = document.getElementById('gameFilePath');
    if (!el) return;
    if (_currentProject && _currentProject.game_path) {
      el.innerHTML = `<span style="color:var(--ok);">✓ 已上传游戏文件</span>`;
    } else {
      el.textContent = '尚未上传游戏文件';
    }
  }

  async function uploadGameFile() {
    if (!_currentProjectId) return;
    const fileInput = document.getElementById('uploadGameFile');
    const msgEl = document.getElementById('uploadGameMsg');
    if (!fileInput || !fileInput.files.length) {
      toast('请先选择 HTML 文件', 'dn');
      return;
    }
    const file = fileInput.files[0];
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext !== 'html' && ext !== 'htm') {
      toast('只支持 .html 或 .htm 文件', 'dn');
      return;
    }

    const formData = new FormData();
    formData.append('gameFile', file);

    if (msgEl) { msgEl.style.display = 'block'; msgEl.style.color = 'var(--txM)'; msgEl.textContent = '上传中...'; }

    try {
      const res = await fetch(`/api/creator/projects/${_currentProjectId}/upload`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${_token}` },
        body: formData
      });
      if (res.ok) {
        const data = await res.json();
        if (_currentProject) _currentProject.game_path = data.gamePath;
        renderGamePath();
        toast('游戏文件上传成功', 'ok');
        if (msgEl) { msgEl.style.color = 'var(--ok)'; msgEl.textContent = '上传成功'; }
        fileInput.value = '';
      } else {
        const err = await res.json();
        toast('上传失败: ' + (err.error || '未知错误'), 'dn');
        if (msgEl) { msgEl.style.color = 'var(--dn)'; msgEl.textContent = err.error || '上传失败'; }
      }
    } catch (e) {
      toast('上传失败: 网络错误', 'dn');
      if (msgEl) { msgEl.style.color = 'var(--dn)'; msgEl.textContent = '网络错误'; }
    }
  }

  // ===== 发布 =====

  async function publishProject() {
    if (!_currentProjectId) return;

    // 先同步
    if (_wbDirty || _rulesDirty) {
      toast('正在先同步数据到服务器...', 'info');
      await syncAllToServer();
    }

    try {
      const res = await api(`/api/creator/projects/${_currentProjectId}/publish`, { method: 'POST' });
      if (res.ok) {
        toast('游戏发布成功！', 'ok');
        if (_currentProject) _currentProject.status = 'published';
        renderPublishStatus();
      } else {
        const err = await res.json();
        toast('发布失败: ' + (err.error || '未知错误'), 'dn');
      }
    } catch (e) {
      toast('发布失败: 网络错误', 'dn');
    }
  }

  // ===== API 设置与钱包 =====

  async function refreshWallet() {
    const walletIdInput = document.getElementById('apiWalletId');
    const creditsEl = document.getElementById('apiCredits');
    const walletId = localStorage.getItem('shishi_wallet_id');

    if (walletIdInput) walletIdInput.value = walletId || '未创建';

    if (!walletId) {
      if (creditsEl) creditsEl.textContent = '—';
      // 尝试创建
      if (typeof initWallet === 'function') {
        const wallet = await initWallet();
        if (wallet) {
          if (walletIdInput) walletIdInput.value = wallet.id;
          if (creditsEl) creditsEl.textContent = wallet.credits ?? '—';
        }
      }
      return;
    }

    try {
      const res = await fetch(`/api/wallet/${walletId}`);
      if (res.ok) {
        const wallet = await res.json();
        if (creditsEl) creditsEl.textContent = wallet.credits ?? '—';
      } else {
        if (creditsEl) creditsEl.textContent = '错误';
      }
    } catch {
      if (creditsEl) creditsEl.textContent = '—';
    }
  }

  async function testApi() {
    const resultEl = document.getElementById('apiTestResult');
    const btn = document.getElementById('testApiBtn');
    const walletId = localStorage.getItem('shishi_wallet_id');

    if (!walletId) {
      if (resultEl) { resultEl.style.display = 'block'; resultEl.style.color = 'var(--dn)'; resultEl.textContent = '未找到钱包 ID'; }
      return;
    }

    if (btn) btn.disabled = true;
    if (resultEl) { resultEl.style.display = 'block'; resultEl.style.color = 'var(--txM)'; resultEl.textContent = '测试中...'; }

    try {
      const res = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletId,
          messages: [
            { role: 'system', content: '你是一个测试助手。' },
            { role: 'user', content: '请回复"连接成功"四个字。' }
          ]
        })
      });
      const data = await res.json();
      if (data.choices?.[0]?.message?.content) {
        if (resultEl) { resultEl.style.color = 'var(--ok)'; resultEl.textContent = 'API 连接成功: ' + data.choices[0].message.content.substring(0, 50); }
      } else {
        if (resultEl) { resultEl.style.color = 'var(--dn)'; resultEl.textContent = '失败: ' + (data.error || JSON.stringify(data)); }
      }
    } catch (e) {
      if (resultEl) { resultEl.style.color = 'var(--dn)'; resultEl.textContent = '请求失败: ' + e.message; }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ===== DOMContentLoaded 绑定 =====

  document.addEventListener('DOMContentLoaded', () => {
    bindCreateProject();
  });

  // ===== 公开 API =====

  return {
    init,
    showSection,
    showEditSection,
    enterProject,
    backToList,
    saveProjectInfo,
    confirmDeleteProject,
    confirmDeleteProjectById,
    closeDeleteModal,
    deleteProject,
    // 世界书
    toggleWbEntry,
    updateWbField,
    deleteWbEntry,
    addWbEntry,
    resetWorldbook,
    exportWorldbook,
    importWorldbook,
    syncWorldbookToServer,
    aiGenerateWbEntry,
    // 数值
    addAttr,
    removeAttr,
    updateAttr,
    addTrigger,
    removeTrigger,
    updateTrigger,
    updateCombat,
    generatePanelFormat,
    exportRules,
    importRules,
    syncRulesToServer,
    // 全部同步
    syncAllToServer,
    // 预览
    startPreview,
    resetPreview,
    sendPreview,
    exportPreviewHtml,
    // 发布
    publishProject,
    // 游戏文件上传
    uploadGameFile,
    // API 设置
    refreshWallet,
    testApi,
  };
})();
