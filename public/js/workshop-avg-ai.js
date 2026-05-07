/**
 * workshop-avg-ai.js — AVG 视觉小说 AI 导入面板
 * 剧本粘贴 → LLM 解析 → 预览 → 确认导入
 * IIFE，暴露 WorkshopAvgAi 全局对象
 */
const WorkshopAvgAi = (() => {
  let _token = '';
  let _projectId = null;
  let _parsedData = null;    // 解析结果缓存
  let _isLoading = false;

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
    if (res.status === 401) {
      toast('登录已过期，请重新登录', 'dn');
      localStorage.removeItem('shishi_creator_token');
      setTimeout(() => location.reload(), 2000);
      throw new Error('Unauthorized');
    }
    return res;
  }

  // ===== 初始化 =====

  function init(token) {
    _token = token;
  }

  // ===== 显示导入面板 =====

  function showImportPanel(projectId) {
    _projectId = projectId;
    _parsedData = null;

    const container = document.getElementById('avgAiImportPanel');
    if (!container) return;

    container.style.display = 'block';
    container.innerHTML = `
      <div class="ai-import-overlay" onclick="WorkshopAvgAi.closePanel()">
        <div class="ai-import-dialog" onclick="event.stopPropagation()">
          <div class="ai-import-header">
            <h2 style="margin:0;font-size:18px;">&#129302; AI 剧本导入</h2>
            <button class="btn btn-sm btn-outline" onclick="WorkshopAvgAi.closePanel()" style="font-size:18px;line-height:1;">&times;</button>
          </div>

          <div style="display:flex;gap:16px;min-height:50vh;max-height:70vh;">

            <!-- 左侧：输入区 -->
            <div style="flex:1;display:flex;flex-direction:column;gap:12px;">
              <div style="flex:1;">
                <label style="display:block;margin-bottom:6px;font-size:13px;font-weight:600;color:var(--tx);">
                  粘贴剧本内容 <span style="font-weight:normal;color:var(--txM);font-size:11px;">（世界观、角色设定、剧情大纲等自由格式）</span>
                </label>
                <textarea id="aiScriptInput" placeholder="在此粘贴你的剧本内容...

例如：
这是一所被诅咒的学校。主角是一位年轻的语文老师，她发现学生们会在月圆之夜消失...
角色：
- 颉老师：严厉但关心学生，黑长发戴眼镜
- 小明：调皮的学生会长
- 林校长：神秘的老校长
场景：教室、图书馆、校长办公室
剧情走向：颉老师调查学生失踪事件..." style="width:100%;height:100%;min-height:300px;background:var(--bg0);color:var(--tx);border:1px solid var(--bg3);border-radius:8px;padding:12px;font-size:13px;resize:none;font-family:inherit;line-height:1.6;"></textarea>
              </div>

              <!-- AI 配置 -->
              <div style="background:var(--bg0);border:1px solid var(--bg3);border-radius:8px;padding:12px;">
                <div style="font-size:13px;font-weight:600;margin-bottom:8px;color:var(--tx);">AI 配置</div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                  <label style="display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
                    <input type="radio" name="aiConfigMode" value="platform" checked onchange="WorkshopAvgAi.toggleAiConfig()">
                    <span>平台内置</span>
                  </label>
                  <label style="display:flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
                    <input type="radio" name="aiConfigMode" value="custom" onchange="WorkshopAvgAi.toggleAiConfig()">
                    <span>自有 Key</span>
                  </label>
                </div>
                <div id="aiCustomConfig" style="display:none;margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;">
                  <div style="flex:1;min-width:140px;">
                    <label style="font-size:11px;color:var(--txM);">接口地址</label>
                    <input id="aiCustomBaseUrl" class="form-input" placeholder="https://api.deepseek.com/v1" style="font-size:12px;padding:4px 8px;">
                  </div>
                  <div style="flex:1;min-width:140px;">
                    <label style="font-size:11px;color:var(--txM);">API Key</label>
                    <input id="aiCustomKey" class="form-input" type="password" placeholder="sk-..." style="font-size:12px;padding:4px 8px;">
                  </div>
                  <div style="width:120px;">
                    <label style="font-size:11px;color:var(--txM);">模型</label>
                    <input id="aiCustomModel" class="form-input" placeholder="deepseek-chat" style="font-size:12px;padding:4px 8px;">
                  </div>
                </div>
              </div>

              <button class="btn" id="aiParseBtn" onclick="WorkshopAvgAi.startParse()" style="width:100%;padding:10px;font-size:14px;">
                开始解析
              </button>
              <div id="aiParseStatus" style="font-size:12px;color:var(--txM);text-align:center;min-height:20px;"></div>
            </div>

            <!-- 右侧：预览区 -->
            <div style="flex:1;overflow-y:auto;" id="aiPreviewArea">
              <div style="text-align:center;padding:40px 20px;color:var(--txD);">
                <div style="font-size:48px;margin-bottom:12px;">&#128196;</div>
                <p style="font-size:13px;">解析结果将在此显示</p>
                <p style="font-size:11px;color:var(--txM);">粘贴剧本并点击「开始解析」</p>
              </div>
            </div>

          </div>
        </div>
      </div>
    `;

    // 初始化自定义配置的显示状态
    toggleAiConfig();
  }

  function toggleAiConfig() {
    const mode = document.querySelector('input[name="aiConfigMode"]:checked')?.value;
    const customDiv = document.getElementById('aiCustomConfig');
    if (customDiv) customDiv.style.display = mode === 'custom' ? 'flex' : 'none';
  }

  // ===== 关闭面板 =====

  function closePanel() {
    const container = document.getElementById('avgAiImportPanel');
    if (container) {
      container.style.display = 'none';
      container.innerHTML = '';
    }
    _parsedData = null;
    _isLoading = false;
  }

  // ===== 执行解析 =====

  async function startParse() {
    if (_isLoading) return;

    const script = document.getElementById('aiScriptInput')?.value;
    if (!script || script.trim().length < 10) {
      return toast('请至少输入 10 个字的内容', 'wn');
    }

    const mode = document.querySelector('input[name="aiConfigMode"]:checked')?.value;
    const statusEl = document.getElementById('aiParseStatus');
    const btnEl = document.getElementById('aiParseBtn');
    const previewEl = document.getElementById('aiPreviewArea');

    _isLoading = true;
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = '解析中...'; }
    if (statusEl) statusEl.innerHTML = '<span style="color:var(--ac);">AI 正在分析剧本...</span>';
    if (previewEl) previewEl.innerHTML = `
      <div style="text-align:center;padding:40px;">
        <div style="font-size:32px;animation:pulse 1.5s infinite;">&#129504;</div>
        <p style="margin-top:12px;color:var(--txM);">AI 正在解析剧本，请稍候...</p>
      </div>
    `;

    try {
      const body = { script: script.trim() };

      if (mode === 'custom') {
        const baseUrl = document.getElementById('aiCustomBaseUrl')?.value.trim();
        const apiKey = document.getElementById('aiCustomKey')?.value.trim();
        const model = document.getElementById('aiCustomModel')?.value.trim();
        if (!apiKey) {
          _isLoading = false;
          if (btnEl) { btnEl.disabled = false; btnEl.textContent = '开始解析'; }
          return toast('请填写 API Key', 'wn');
        }
        body.customConfig = {
          baseUrl: baseUrl || 'https://api.deepseek.com/v1',
          apiKey,
          model: model || 'deepseek-chat'
        };
      }

      const res = await api(`/api/creator/projects/${_projectId}/avg/parse-script`, {
        method: 'POST', body
      });
      const result = await res.json();

      if (result.success) {
        _parsedData = result.data;
        if (statusEl) statusEl.innerHTML = '<span style="color:var(--ok);">解析完成！</span>';
        renderPreview(result.data, result.warnings || [], result.stats || {});
      } else {
        if (statusEl) statusEl.innerHTML = `<span style="color:var(--dn);">${esc(result.error)}</span>`;
        if (previewEl) previewEl.innerHTML = `
          <div style="text-align:center;padding:40px;">
            <div style="font-size:32px;">&#9888;</div>
            <p style="color:var(--dn);margin-top:12px;">${esc(result.error)}</p>
            ${result.raw ? `<pre style="font-size:11px;color:var(--txM);text-align:left;margin-top:12px;max-height:150px;overflow:auto;">${esc(result.raw)}</pre>` : ''}
            ${result.rawContent ? `<pre style="font-size:11px;color:var(--txM);text-align:left;margin-top:12px;max-height:150px;overflow:auto;">${esc(result.rawContent)}</pre>` : ''}
          </div>
        `;
      }
    } catch (e) {
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--dn);">解析失败: ${esc(e.message)}</span>`;
    } finally {
      _isLoading = false;
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = '开始解析'; }
    }
  }

  // ===== 渲染预览 =====

  function renderPreview(data, warnings, stats) {
    const previewEl = document.getElementById('aiPreviewArea');
    if (!previewEl) return;

    // 警告标签样式
    const warnBadges = warnings.length > 0 ? `
      <div style="margin-bottom:12px;font-size:11px;">
        ${warnings.map(w => {
          const cls = w.startsWith('[待完善]') ? 'wn' : 'ok';
          return `<div style="color:var(--${cls === 'wn' ? 'dn' : 'txM'});padding:2px 0;">${esc(w)}</div>`;
        }).join('')}
      </div>
    ` : '';

    // 角色卡片
    const charCards = data.characters.map((c, i) => `
      <div style="background:var(--bg0);border:1px solid var(--bg3);border-radius:6px;padding:8px 10px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <span style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${esc(c.color)};flex-shrink:0;"></span>
          <span style="font-weight:600;font-size:13px;">${esc(c.name)}</span>
        </div>
        <div style="font-size:11px;color:var(--txM);margin-top:4px;line-height:1.4;">${esc(c.personality || '(无性格描述)')}</div>
      </div>
    `).join('');

    // 场景卡片
    const sceneCards = data.scenes.map(s => `
      <div style="background:var(--bg0);border:1px solid var(--bg3);border-radius:6px;padding:8px 10px;">
        <div style="font-weight:600;font-size:13px;">&#127745; ${esc(s.name)}</div>
        <div style="font-size:11px;color:var(--txM);margin-top:4px;">${esc(s.description || '(无描述)')}</div>
      </div>
    `).join('');

    // 章节树
    const chapterTree = data.chapters.map((ch, ci) => {
      const beatItems = (ch.beats || []).map((b, bi) => {
        let icon = '&#128172;'; // narration
        let detail = '';
        if (b.type === 'dialog') { icon = '&#128101;'; detail = `<span style="color:var(--ac);">${esc(b.speaker || '?')}</span> `; }
        else if (b.type === 'choice') { icon = '&#9878;'; detail = `${(b.options || []).length}个选项 `; }
        else if (b.type === 'transition') { icon = '&#128257;'; detail = `→${esc(b.target || '?')} `; }
        return `<div style="padding:2px 4px;font-size:11px;display:flex;gap:4px;align-items:center;">
          <span>${icon}</span>${detail}<span style="color:var(--txM);">${esc((b.prompt || '').slice(0, 30))}</span>
        </div>`;
      }).join('');

      return `<details ${ci === 0 ? 'open' : ''} style="margin-bottom:4px;">
        <summary style="cursor:pointer;font-weight:600;font-size:13px;padding:4px 0;">${esc(ch.name)} (${ch.beats.length} 个节拍)</summary>
        <div style="padding-left:8px;border-left:2px solid var(--bg3);margin-left:6px;">${beatItems}</div>
      </details>`;
    }).join('');

    previewEl.innerHTML = `
      ${warnBadges}
      <div style="margin-bottom:12px;">
        <div style="display:flex;gap:8px;font-size:12px;color:var(--txM);margin-bottom:12px;">
          <span>&#128100; ${stats.characterCount} 角色</span>
          <span>&#127745; ${stats.sceneCount} 场景</span>
          <span>&#128214; ${stats.chapterCount} 章节</span>
          <span>&#128172; ${stats.beatCount} 节拍</span>
        </div>
      </div>

      ${data.characters.length > 0 ? `
      <div style="margin-bottom:16px;">
        <h4 style="font-size:13px;margin-bottom:8px;">&#128100; 角色</h4>
        <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(160px, 1fr));gap:6px;">${charCards}</div>
      </div>` : ''}

      ${data.scenes.length > 0 ? `
      <div style="margin-bottom:16px;">
        <h4 style="font-size:13px;margin-bottom:8px;">&#127745; 场景</h4>
        <div style="display:grid;grid-template-columns:repeat(auto-fill, minmax(160px, 1fr));gap:6px;">${sceneCards}</div>
      </div>` : ''}

      ${data.chapters.length > 0 ? `
      <div style="margin-bottom:16px;">
        <h4 style="font-size:13px;margin-bottom:8px;">&#128214; 章节</h4>
        ${chapterTree}
      </div>` : ''}

      <button class="btn" onclick="WorkshopAvgAi.confirmImport()" style="width:100%;margin-top:8px;padding:10px;">
        确认导入 (${stats.characterCount}角色 ${stats.sceneCount}场景 ${stats.beatCount}节拍)
      </button>
    `;
  }

  // ===== 确认导入 =====

  async function confirmImport() {
    if (!_parsedData) return;
    const data = _parsedData;

    if (!confirm(`确认导入以下内容？\n\n角色: ${data.characters.length} 个\n场景: ${data.scenes.length} 个\n章节: ${data.chapters.length} 个\n总计: ${data.chapters.reduce((s, c) => s + c.beats.length, 0)} 个节拍\n\n注意：这将清空项目现有角色/场景/章节数据。`)) {
      return;
    }

    const statusEl = document.getElementById('aiParseStatus');
    if (statusEl) statusEl.innerHTML = '<span style="color:var(--ac);">正在导入...</span>';

    try {
      // 1. 更新项目标题和 meta
      if (data.meta?.title) {
        await api(`/api/creator/projects/${_projectId}`, {
          method: 'PUT',
          body: { name: data.meta.title, description: data.meta.artStyle || '', ai_enabled: 1 }
        });
      }

      // 2. 创建角色
      const charIdMap = {}; // name → DB id
      for (const c of data.characters) {
        const res = await api(`/api/creator/projects/${_projectId}/avg/characters`, {
          method: 'POST', body: { name: c.name }
        });
        const r = await res.json();
        if (r.ok) {
          charIdMap[c.name] = r.id;
          // 更新角色详细信息
          await api(`/api/creator/avg/characters/${r.id}`, {
            method: 'PUT',
            body: {
              name: c.name,
              description: c.portraitPrompt || '',
              personality: c.personality || '',
              color: c.color || '#c8b888'
            }
          });
        }
      }

      // 3. 创建场景
      const sceneIdMap = {}; // name → DB id
      for (const s of data.scenes) {
        const res = await api(`/api/creator/projects/${_projectId}/avg/scenes`, {
          method: 'POST', body: { name: s.name, description: s.imagePrompt || s.description || '' }
        });
        const r = await res.json();
        if (r.ok) sceneIdMap[s.name] = r.id;
      }

      // 4. 创建章节和节拍
      for (const ch of data.chapters) {
        const chRes = await api(`/api/creator/projects/${_projectId}/avg/chapters`, {
          method: 'POST', body: { name: ch.name }
        });
        const chData = await chRes.json();
        if (!chData.ok) continue;
        const chapterId = chData.id;

        // 逐个创建节拍
        for (const beat of ch.beats) {
          await api(`/api/creator/avg/chapters/${chapterId}/beats`, {
            method: 'POST',
            body: {
              beat_type: beat.type,
              data: JSON.stringify({
                speaker: beat.speaker || '',
                prompt: beat.prompt || '',
                emotion: beat.emotion || 'neutral',
                options: beat.options || [],
                target: beat.target || ''
              })
            }
          });
        }
      }

      // 5. 标记项目为 AI 启用
      await api(`/api/creator/projects/${_projectId}`, {
        method: 'PUT', body: { ai_enabled: 1 }
      });

      toast('导入成功！角色、场景、章节已写入项目', 'ok');
      closePanel();

      // 通知 WorkshopAvg 刷新
      if (typeof WorkshopAvg !== 'undefined' && WorkshopAvg.enterProject) {
        // 重新进入项目刷新数据
        setTimeout(() => WorkshopAvg.enterProject(_projectId), 500);
      }

    } catch (e) {
      toast('导入失败: ' + e.message, 'dn');
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--dn);">导入失败: ${esc(e.message)}</span>`;
    }
  }

  return {
    init,
    showImportPanel,
    closePanel,
    toggleAiConfig,
    startParse,
    confirmImport
  };
})();
