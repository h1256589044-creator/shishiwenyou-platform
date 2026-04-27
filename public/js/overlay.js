/**
 * overlay.js — 浮窗系统（API 选择 + Bug 提交）
 * 在 play.html 中使用
 */

function initOverlay(gameSlug) {
  const walletId = localStorage.getItem('shishi_wallet_id') || '';

  // ===== 浮窗面板切换 =====
  const apiPanel = document.getElementById('apiPanel');
  const bugPanel = document.getElementById('bugPanel');
  const apiBtn = document.getElementById('apiBtnToggle');
  const bugBtn = document.getElementById('bugBtnToggle');

  apiBtn.onclick = () => {
    bugPanel.classList.remove('open');
    apiPanel.classList.toggle('open');
    if (apiPanel.classList.contains('open')) loadOverlayData();
  };

  bugBtn.onclick = () => {
    apiPanel.classList.remove('open');
    bugPanel.classList.toggle('open');
  };

  // 点击外部关闭
  document.addEventListener('click', (e) => {
    const container = document.getElementById('overlayContainer');
    if (container && !container.contains(e.target)) {
      apiPanel.classList.remove('open');
      bugPanel.classList.remove('open');
    }
  });

  // ===== 加载 API 面板数据 =====
  async function loadOverlayData() {
    // 加载余额
    if (walletId) {
      try {
        const res = await fetch(`/api/wallet/${walletId}`);
        if (res.ok) {
          const wallet = await res.json();
          document.getElementById('overlayCredits').textContent = wallet.credits;
        }
      } catch {}
    }

    // 加载供应商列表
    try {
      const res = await fetch('/api/providers');
      const providers = await res.json();
      const select = document.getElementById('modelSelect');
      const selectedId = localStorage.getItem('shishi_selected_provider') || '';

      select.innerHTML = providers.map(p =>
        `<option value="${p.id}" ${String(p.id) === selectedId ? 'selected' : ''}>${p.name} (${p.cost_per_call}点/次)</option>`
      ).join('');

      // 显示当前模型
      const current = providers.find(p => String(p.id) === selectedId) || providers[0];
      if (current) {
        document.getElementById('currentModel').textContent = `${current.name} (${current.cost_per_call}点/次)`;
      }

      // 切换模型
      select.onchange = () => {
        localStorage.setItem('shishi_selected_provider', select.value);
        const p = providers.find(pr => String(pr.id) === select.value);
        if (p) {
          document.getElementById('currentModel').textContent = `${p.name} (${p.cost_per_call}点/次)`;
        }
      };
    } catch {}
  }

  // ===== Bug 提交 =====
  document.getElementById('submitBug').onclick = async () => {
    const bugType = document.getElementById('bugType').value;
    const description = document.getElementById('bugDesc').value.trim();
    const msg = document.getElementById('bugMsg');

    if (!description) {
      msg.style.display = 'block';
      msg.style.color = 'var(--dn)';
      msg.textContent = '请填写描述';
      return;
    }

    try {
      const res = await fetch('/api/bugs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameSlug, bugType, description, walletId })
      });
      const result = await res.json();
      msg.style.display = 'block';
      if (result.ok) {
        msg.style.color = 'var(--ok)';
        msg.textContent = '提交成功！感谢反馈';
        document.getElementById('bugDesc').value = '';
      } else {
        msg.style.color = 'var(--dn)';
        msg.textContent = result.error || '提交失败';
      }
    } catch {
      msg.style.display = 'block';
      msg.style.color = 'var(--dn)';
      msg.textContent = '网络错误';
    }
  };
}
