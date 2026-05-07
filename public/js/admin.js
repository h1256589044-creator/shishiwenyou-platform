/**
 * admin.js — 管理后台逻辑
 */

let adminCredentials = '';

// ===== 登录 =====
document.getElementById('adminLoginBtn').onclick = () => {
  const user = document.getElementById('adminUser').value;
  const pass = document.getElementById('adminPass').value;
  adminCredentials = btoa(`${user}:${pass}`);
  loadStats().then(ok => {
    if (ok) {
      document.getElementById('loginOverlay').style.display = 'none';
      loadAllData();
    } else {
      const err = document.getElementById('loginError');
      err.style.display = 'block';
      err.textContent = '密码错误';
    }
  });
};

// Enter 键登录
document.getElementById('adminPass').onkeydown = (e) => {
  if (e.key === 'Enter') document.getElementById('adminLoginBtn').click();
};

// ===== 标签页切换 =====
document.querySelectorAll('.admin-tab').forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.admin-panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`panel-${tab.dataset.panel}`).classList.add('active');
  };
});

// ===== API 调用辅助 =====
function adminFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      'Authorization': `Basic ${adminCredentials}`
    }
  });
}

// ===== 加载统计 =====
async function loadStats() {
  try {
    const res = await adminFetch('/api/admin/stats');
    if (!res.ok) return false;
    const s = await res.json();
    document.getElementById('s-wallets').textContent = s.walletCount;
    document.getElementById('s-games').textContent = s.gameCount;
    document.getElementById('s-bugs').textContent = s.bugCount;
    document.getElementById('s-api').textContent = s.apiCallCount;
    document.getElementById('s-credits').textContent = s.totalCreditsUsed;
    document.getElementById('s-keys').textContent = `${s.usedKeyCount}/${s.keyCount}`;
    return true;
  } catch {
    return false;
  }
}

// ===== 加载所有数据 =====
function loadAllData() {
  loadGames();
  loadProviders();
  loadBugs();
  loadKeys();
  loadInvites();
  loadUsers();
  loadCreatorProjects();
}

// ===== 游戏管理 =====
async function loadGames() {
  const res = await adminFetch('/api/admin/games');
  const games = await res.json();
  const tbody = document.getElementById('gamesTable');
  tbody.innerHTML = games.map(g => `
    <tr>
      <td><code>${g.slug}</code></td>
      <td>${g.title}</td>
      <td><span class="badge ${g.status === 'published' ? 'badge-ok' : 'badge-wn'}">${g.status}</span></td>
      <td>
        ${g.status === 'published'
          ? `<button class="btn btn-sm btn-outline" onclick="toggleGame('${g.slug}','removed')">下架</button>`
          : `<button class="btn btn-sm" onclick="toggleGame('${g.slug}','published')">上架</button>`}
      </td>
    </tr>
  `).join('');
}

async function toggleGame(slug, status) {
  await adminFetch(`/api/admin/games/${slug}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
  loadGames();
  loadStats();
}

// 上传游戏
document.getElementById('uploadGameBtn').onclick = async () => {
  const slug = document.getElementById('newSlug').value.trim();
  const title = document.getElementById('newTitle').value.trim();
  const summary = document.getElementById('newSummary').value.trim();
  const gameFile = document.getElementById('newGameFile').files[0];
  const coverFile = document.getElementById('newCoverFile').files[0];
  const msg = document.getElementById('uploadMsg');

  if (!slug || !title) {
    msg.style.display = 'block'; msg.style.color = 'var(--dn)'; msg.textContent = '请填写标识和名称';
    return;
  }

  const formData = new FormData();
  formData.append('slug', slug);
  formData.append('title', title);
  formData.append('summary', summary);
  if (gameFile) formData.append('gameFile', gameFile);
  if (coverFile) formData.append('coverFile', coverFile);

  try {
    const res = await adminFetch('/api/admin/games', { method: 'POST', body: formData });
    const data = await res.json();
    msg.style.display = 'block';
    if (data.ok) {
      msg.style.color = 'var(--ok)'; msg.textContent = '上架成功！';
      document.getElementById('newSlug').value = '';
      document.getElementById('newTitle').value = '';
      document.getElementById('newSummary').value = '';
      loadGames();
      loadStats();
    } else {
      msg.style.color = 'var(--dn)'; msg.textContent = data.error || '上架失败';
    }
  } catch {
    msg.style.display = 'block'; msg.style.color = 'var(--dn)'; msg.textContent = '网络错误';
  }
};

// ===== API 供应商 =====
const PROVIDER_TYPE_MAP = { chat: '文本对话', image: '生图', tts: '语音', video: '生视频' };
const PROVIDER_TYPE_ORDER = ['chat', 'image', 'tts', 'video'];
const PROVIDER_TYPE_COLORS = { chat: '', image: 'badge-wn', tts: 'badge-ok', video: 'badge-wn' };

async function loadProviders() {
  const res = await adminFetch('/api/admin/providers');
  const providers = await res.json();
  const tbody = document.getElementById('providersTable');

  // 按类型分组
  const grouped = {};
  for (const type of PROVIDER_TYPE_ORDER) {
    grouped[type] = [];
  }
  for (const p of providers) {
    const t = p.type || 'chat';
    if (!grouped[t]) grouped[t] = [];
    grouped[t].push(p);
  }

  let html = '';
  for (const type of PROVIDER_TYPE_ORDER) {
    const list = grouped[type];
    if (!list || list.length === 0) continue;
    html += `<tr><td colspan="7" style="background:var(--bg1);font-weight:700;font-size:14px;padding:10px 12px;border-bottom:2px solid var(--bd);">${PROVIDER_TYPE_MAP[type] || type}（${list.length}）</td></tr>`;
    for (const p of list) {
      html += `
        <tr>
          <td>${p.name}</td>
          <td><span class="badge ${PROVIDER_TYPE_COLORS[p.type] || ''}">${PROVIDER_TYPE_MAP[p.type] || p.type}</span></td>
          <td><code>${p.model || '—'}</code></td>
          <td>${p.cost_per_call}</td>
          <td><span class="badge ${p.enabled ? 'badge-ok' : 'badge-wn'}">${p.enabled ? '启用' : '禁用'}</span></td>
          <td>${p.api_key_encrypted ? '已配置' : '<span style="color:var(--txD)">未配置</span>'}</td>
          <td style="white-space:nowrap;">
            <button class="btn btn-sm" onclick="editProvider(${p.id})" title="设置密钥">🔑</button>
            <button class="btn btn-sm" onclick="toggleProvider(${p.id},${p.enabled?0:1})" title="${p.enabled?'禁用':'启用'}">${p.enabled?'⏸':'▶'}</button>
            <button class="btn btn-sm btn-outline" onclick="deleteProviderConfirm(${p.id},'${p.name.replace(/'/g,"\\'")}')">🗑</button>
          </td>
        </tr>`;
    }
  }

  const knownTypes = new Set(PROVIDER_TYPE_ORDER);
  const otherProviders = providers.filter(p => !knownTypes.has(p.type || 'chat'));
  if (otherProviders.length > 0) {
    html += `<tr><td colspan="7" style="background:var(--bg1);font-weight:700;font-size:14px;padding:10px 12px;border-bottom:2px solid var(--bd);">其他（${otherProviders.length}）</td></tr>`;
    for (const p of otherProviders) {
      html += `
        <tr>
          <td>${p.name}</td>
          <td><span class="badge">${PROVIDER_TYPE_MAP[p.type] || p.type}</span></td>
          <td><code>${p.model || '—'}</code></td>
          <td>${p.cost_per_call}</td>
          <td><span class="badge ${p.enabled ? 'badge-ok' : 'badge-wn'}">${p.enabled ? '启用' : '禁用'}</span></td>
          <td>${p.api_key_encrypted ? '已配置' : '<span style="color:var(--txD)">未配置</span>'}</td>
          <td style="white-space:nowrap;">
            <button class="btn btn-sm" onclick="editProvider(${p.id})" title="设置密钥">🔑</button>
            <button class="btn btn-sm" onclick="toggleProvider(${p.id},${p.enabled?0:1})" title="${p.enabled?'禁用':'启用'}">${p.enabled?'⏸':'▶'}</button>
            <button class="btn btn-sm btn-outline" onclick="deleteProviderConfirm(${p.id},'${p.name.replace(/'/g,"\\'")}')">🗑</button>
          </td>
        </tr>`;
    }
  }

  if (html === '') {
    html = '<tr><td colspan="7" style="text-align:center;color:var(--txM);padding:24px;">暂无供应商</td></tr>';
  }

  tbody.innerHTML = html;
}

document.getElementById('addProviderBtn').onclick = async () => {
  const pName = document.getElementById('pName').value.trim();
  const pType = document.getElementById('pType').value;
  const pUrl = document.getElementById('pUrl').value.trim();
  const pModel = document.getElementById('pModel').value.trim();
  const pApiKeyEl = document.getElementById('pApiKey');
  const pApiKey = pApiKeyEl ? pApiKeyEl.value.trim() : '';
  const pCost = parseInt(document.getElementById('pCost').value) || 1;

  if (!pName) {
    alert('请填写供应商名称');
    return;
  }

  try {
    const res = await adminFetch('/api/admin/providers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: pName,
        type: pType,
        baseUrl: pUrl,
        model: pModel,
        apiKey: pApiKey,
        costPerCall: pCost
      })
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || '添加失败');
      return;
    }
  } catch (e) {
    alert('网络错误');
    return;
  }

  document.getElementById('pName').value = '';
  document.getElementById('pUrl').value = '';
  document.getElementById('pModel').value = '';
  if (pApiKeyEl) pApiKeyEl.value = '';
  document.getElementById('pCost').value = '1';
  loadProviders();
  loadStats();
};

// ===== 供应商编辑/删除/切换 =====
async function editProvider(id) {
  const apiKey = prompt('输入该供应商的 API Key（留空则清除）：');
  if (apiKey === null) return;
  try {
    await adminFetch('/api/admin/providers/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: apiKey })
    });
    loadProviders();
  } catch { alert('操作失败'); }
}

async function toggleProvider(id, enabled) {
  try {
    await adminFetch('/api/admin/providers/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: enabled })
    });
    loadProviders();
  } catch { alert('操作失败'); }
}

async function deleteProviderConfirm(id, name) {
  if (!confirm('确定删除供应商「' + name + '」？此操作不可撤销。')) return;
  try {
    await adminFetch('/api/admin/providers/' + id, { method: 'DELETE' });
    loadProviders();
    loadStats();
  } catch { alert('删除失败'); }
}

// ===== 抓取模型 & 测试连接 =====

async function fetchModels() {
  const baseUrl = document.getElementById('pUrl').value.trim();
  const apiKeyEl = document.getElementById('pApiKey');
  const apiKey = apiKeyEl ? apiKeyEl.value.trim() : '';
  const btn = document.getElementById('fetchModelsBtn');
  const resultEl = document.getElementById('modelsResult');

  if (!baseUrl) { alert('请先填写 Base URL'); return; }

  btn.disabled = true;
  btn.textContent = '抓取中...';
  if (resultEl) { resultEl.style.display = 'block'; resultEl.innerHTML = '<span style="color:var(--ac);">正在获取模型列表...</span>'; }

  try {
    const res = await adminFetch('/api/admin/providers/fetch-models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl, apiKey })
    });
    const data = await res.json();

    if (data.ok && data.models.length > 0) {
      const modelInput = document.getElementById('pModel');
      let html = `<span style="color:var(--ok);">找到 ${data.models.length} 个模型：</span> `;
      // 显示前30个模型作为可点击的标签
      const showModels = data.models.slice(0, 30);
      html += '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">';
      for (const m of showModels) {
        html += `<span style="background:var(--bg2);color:var(--ac);padding:2px 8px;border-radius:10px;cursor:pointer;font-size:11px;font-family:monospace;border:1px solid var(--bg3);" onclick="document.getElementById('pModel').value='${m.replace(/'/g,"\\'")}';this.style.background='var(--ac)';this.style.color='#fff';" title="点击填入模型名">${m}</span>`;
      }
      if (data.models.length > 30) {
        html += `<span style="color:var(--txM);font-size:11px;">...还有 ${data.models.length - 30} 个</span>`;
      }
      html += '</div>';
      html += `<div style="font-size:10px;color:var(--txM);margin-top:4px;">端点: ${data.endpoint}</div>`;
      if (resultEl) resultEl.innerHTML = html;
    } else {
      if (resultEl) resultEl.innerHTML = `<span style="color:var(--dn);">${data.error || '未找到模型'}</span>`;
    }
  } catch (e) {
    if (resultEl) resultEl.innerHTML = `<span style="color:var(--dn);">请求失败: ${e.message}</span>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '📡 抓取模型';
  }
}

async function testConnection() {
  const baseUrl = document.getElementById('pUrl').value.trim();
  const apiKeyEl = document.getElementById('pApiKey');
  const apiKey = apiKeyEl ? apiKeyEl.value.trim() : '';
  const btn = document.getElementById('testConnBtn');
  const resultEl = document.getElementById('testConnResult');

  if (!baseUrl) { alert('请先填写 Base URL'); return; }

  btn.disabled = true;
  btn.textContent = '测试中...';
  if (resultEl) resultEl.textContent = '';

  try {
    const res = await adminFetch('/api/admin/providers/fetch-models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl, apiKey })
    });
    const data = await res.json();
    if (data.ok) {
      if (resultEl) resultEl.innerHTML = `<span style="color:var(--ok);">✅ 连接成功，${data.models.length} 个模型可用</span>`;
    } else {
      if (resultEl) resultEl.innerHTML = `<span style="color:var(--dn);">⚠️ ${data.error}</span>`;
    }
  } catch (e) {
    if (resultEl) resultEl.innerHTML = `<span style="color:var(--dn);">❌ 连接失败: ${e.message}</span>`;
  } finally {
    btn.disabled = false;
    btn.textContent = '🔌 测试连接';
  }
}

// ===== Bug 中心 =====
async function loadBugs(gameFilter) {
  const url = gameFilter ? `/api/admin/bugs?game=${gameFilter}` : '/api/admin/bugs';
  const res = await adminFetch(url);
  const bugs = await res.json();
  const tbody = document.getElementById('bugsTable');
  const typeEmoji = { crash: '🔴', display: '🟡', text: '🟢', ai_quality: '🔵', other: '⚪' };

  tbody.innerHTML = bugs.map(b => `
    <tr>
      <td>#${b.id}</td>
      <td>${b.game_slug || '—'}</td>
      <td>${typeEmoji[b.bug_type] || '⚪'} ${b.bug_type}</td>
      <td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${b.description}</td>
      <td>
        <select class="form-select" style="width:100px;padding:4px 8px;font-size:12px;"
          onchange="updateBug(${b.id}, this.value)">
          <option value="pending" ${b.status==='pending'?'selected':''}>待处理</option>
          <option value="fixed" ${b.status==='fixed'?'selected':''}>已修复</option>
          <option value="wontfix" ${b.status==='wontfix'?'selected':''}>不修复</option>
        </select>
      </td>
      <td style="font-size:12px;color:var(--txM);">${b.created_at || '—'}</td>
    </tr>
  `).join('');

  const filter = document.getElementById('bugFilter');
  const games = [...new Set(bugs.map(b => b.game_slug).filter(Boolean))];
  const currentVal = filter.value;
  filter.innerHTML = '<option value="">全部游戏</option>' +
    games.map(g => `<option value="${g}" ${g===currentVal?'selected':''}>${g}</option>`).join('');
}

async function updateBug(id, status) {
  await adminFetch(`/api/admin/bugs/${id}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status })
  });
}

document.getElementById('bugFilter').onchange = () => {
  loadBugs(document.getElementById('bugFilter').value || null);
};

// ===== 充值密钥 =====
async function loadKeys() {
  const res = await adminFetch('/api/admin/recharge-keys');
  const keys = await res.json();
  const tbody = document.getElementById('keysTable');
  tbody.innerHTML = keys.map(k => `
    <tr>
      <td><code>${k.code}</code></td>
      <td>${k.credits}</td>
      <td>${k.usedBy ? `<code style="font-size:11px;">${k.usedBy.slice(0,8)}...</code>` : '—'}</td>
      <td style="font-size:12px;color:var(--txM);">${k.usedAt || '—'}</td>
      <td style="font-size:12px;color:var(--txM);">${k.createdAt || '—'}</td>
    </tr>
  `).join('');
}

document.getElementById('genKeysBtn').onclick = async () => {
  const count = parseInt(document.getElementById('keyCount').value) || 5;
  const credits = parseInt(document.getElementById('keyCredits').value) || 100;
  const res = await adminFetch('/api/admin/recharge-keys/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count, credits })
  });
  const keys = await res.json();
  document.getElementById('newKeys').innerHTML =
    '<div style="margin-bottom:8px;color:var(--ok);">生成成功：</div>' +
    keys.map(k => `<div>${k.code} (${k.credits}点)</div>`).join('');
  loadKeys();
  loadStats();
};

// ===== 邀请码管理 =====
async function loadInvites() {
  try {
    const res = await adminFetch('/api/admin/invite-codes');
    const codes = await res.json();
    const tbody = document.getElementById('invitesTable');
    if (!tbody) return;
    tbody.innerHTML = codes.map(c => `
      <tr>
        <td><code>${c.code}</code></td>
        <td>${c.max_uses}</td>
        <td>${c.used_count}</td>
        <td><span class="badge ${c.enabled ? 'badge-ok' : 'badge-wn'}">${c.enabled ? '启用' : '停用'}</span></td>
        <td style="font-size:12px;color:var(--txM);">${c.expires_at || '永不'}</td>
        <td style="font-size:12px;color:var(--txM);">${c.created_at || '—'}</td>
        <td style="white-space:nowrap;">
          <button class="btn btn-sm" onclick="toggleInvite(${c.id},${c.enabled?0:1})">${c.enabled?'停用':'启用'}</button>
          <button class="btn btn-sm btn-outline" onclick="deleteInviteConfirm(${c.id},'${c.code}')">删除</button>
        </td>
      </tr>
    `).join('');
    if (codes.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--txM);padding:24px;">暂无邀请码</td></tr>';
    }
  } catch {}
}

document.getElementById('genInvBtn').onclick = async () => {
  const count = parseInt(document.getElementById('invCount').value) || 5;
  const maxUses = parseInt(document.getElementById('invMaxUses').value) || 1;
  const expiresEl = document.getElementById('invExpires');
  const expiresAt = expiresEl && expiresEl.value ? new Date(expiresEl.value).toISOString() : null;
  const res = await adminFetch('/api/admin/invite-codes/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count, maxUses, expiresAt })
  });
  const codes = await res.json();
  document.getElementById('newInvites').innerHTML =
    '<div style="margin-bottom:8px;color:var(--ok);">生成成功：</div>' +
    codes.map(c => '<div>' + c.code + '</div>').join('');
  loadInvites();
};

async function toggleInvite(id, enabled) {
  try {
    await adminFetch('/api/admin/invite-codes/' + id, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: enabled })
    });
    loadInvites();
  } catch { alert('操作失败'); }
}

async function deleteInviteConfirm(id, code) {
  if (!confirm('确定删除邀请码「' + code + '」？')) return;
  try {
    await adminFetch('/api/admin/invite-codes/' + id, { method: 'DELETE' });
    loadInvites();
  } catch { alert('删除失败'); }
}

// ===== 用户管理 =====
async function loadUsers() {
  try {
    const res = await adminFetch('/api/admin/users');
    const users = await res.json();
    const tbody = document.getElementById('usersTable');
    if (!tbody) return;
    tbody.innerHTML = users.map(u => `
      <tr>
        <td>${u.id}</td>
        <td>${u.email}</td>
        <td>${u.display_name || '—'}</td>
        <td><code style="font-size:11px;">${u.wallet_id ? u.wallet_id.slice(0,8) + '...' : '—'}</code></td>
        <td><span class="badge ${u.status === 'active' ? 'badge-ok' : 'badge-wn'}">${u.status}</span></td>
        <td style="font-size:12px;color:var(--txM);">${u.created_at || '—'}</td>
        <td>
          ${u.status === 'active'
            ? '<button class="btn btn-sm btn-outline" onclick="toggleUserStatus(' + u.id + ',\'suspended\')">停用</button>'
            : '<button class="btn btn-sm" onclick="toggleUserStatus(' + u.id + ',\'active\')">启用</button>'}
        </td>
      </tr>
    `).join('');
    if (users.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--txM);padding:24px;">暂无注册用户</td></tr>';
    }
  } catch {}
}

async function toggleUserStatus(id, status) {
  try {
    await adminFetch('/api/admin/users/' + id + '/status', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: status })
    });
    loadUsers();
  } catch { alert('操作失败'); }
}

// ===== 创作者项目审核 =====
async function loadCreatorProjects(statusFilter) {
  try {
    const res = await adminFetch('/api/admin/creator-projects');
    let projects = await res.json();
    const tbody = document.getElementById('creatorProjectsTable');
    if (!tbody) return;

    if (statusFilter) {
      projects = projects.filter(p => p.status === statusFilter);
    }

    tbody.innerHTML = projects.map(p => `
      <tr>
        <td>${p.id}</td>
        <td>${p.creator_username || '未知'}</td>
        <td>${p.name}</td>
        <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${p.description || '—'}</td>
        <td>${p.game_path ? '<span style="color:var(--ok);">已上传</span>' : '<span style="color:var(--txD);">无</span>'}</td>
        <td><span class="badge ${p.status === 'published' ? 'badge-ok' : p.status === 'removed' ? 'badge-wn' : ''}">${p.status}</span></td>
        <td style="font-size:12px;color:var(--txM);">${p.created_at || '—'}</td>
        <td style="white-space:nowrap;">
          ${p.status === 'draft'
            ? '<button class="btn btn-sm" onclick="setProjectStatus(' + p.id + ',\'published\')">发布</button>'
            : p.status === 'published'
              ? '<button class="btn btn-sm btn-outline" onclick="setProjectStatus(' + p.id + ',\'removed\')">下架</button>'
              : '<button class="btn btn-sm" onclick="setProjectStatus(' + p.id + ',\'published\')">上架</button>'}
          <button class="btn btn-sm btn-outline" onclick="deleteCreatorProjectConfirm(${p.id},'${(p.name||'').replace(/'/g,"\\'")}')">删除</button>
        </td>
      </tr>
    `).join('');

    if (projects.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--txM);padding:24px;">暂无创作者项目</td></tr>';
    }
  } catch {}
}

async function setProjectStatus(id, status) {
  try {
    await adminFetch('/api/admin/creator-projects/' + id + '/status', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    loadCreatorProjects(document.getElementById('projectStatusFilter')?.value || null);
  } catch { alert('操作失败'); }
}

async function deleteCreatorProjectConfirm(id, name) {
  if (!confirm('确定删除项目「' + name + '」？此操作不可撤销。')) return;
  try {
    await adminFetch('/api/admin/creator-projects/' + id, { method: 'DELETE' });
    loadCreatorProjects(document.getElementById('projectStatusFilter')?.value || null);
  } catch { alert('删除失败'); }
}

// 项目状态筛选
const projectStatusFilterEl = document.getElementById('projectStatusFilter');
if (projectStatusFilterEl) {
  projectStatusFilterEl.onchange = () => {
    loadCreatorProjects(projectStatusFilterEl.value || null);
  };
}

// 主题初始化
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
});
