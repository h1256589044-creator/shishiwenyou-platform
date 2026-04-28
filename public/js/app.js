/**
 * app.js — 前台公共逻辑
 * 用户认证、钱包管理、主题切换、粒子动画
 */

// ===== 用户认证 =====

function getUserToken() {
  return localStorage.getItem('shishi_user_token') || '';
}

function isLoggedIn() {
  return !!localStorage.getItem('shishi_user_token');
}

function getCurrentUser() {
  try {
    const raw = localStorage.getItem('shishi_user');
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

async function initUser() {
  const token = getUserToken();
  if (!token) return null;

  try {
    const res = await fetch('/api/auth/me', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!res.ok) {
      localStorage.removeItem('shishi_user_token');
      localStorage.removeItem('shishi_user');
      return null;
    }
    const data = await res.json();
    localStorage.setItem('shishi_user', JSON.stringify(data.user));
    if (data.walletId) {
      localStorage.setItem('shishi_wallet_id', data.walletId);
    }
    return data;
  } catch (e) {
    console.error('验证用户失败:', e);
    return null;
  }
}

async function userLogin(email, password) {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (data.ok) {
    localStorage.setItem('shishi_user_token', data.token);
    localStorage.setItem('shishi_user', JSON.stringify(data.user));
    if (data.walletId) localStorage.setItem('shishi_wallet_id', data.walletId);
    if (data.walletSecret) localStorage.setItem('shishi_wallet_secret', data.walletSecret);
  }
  return data;
}

async function userRegister(email, password, inviteCode, displayName) {
  const existingWalletId = localStorage.getItem('shishi_wallet_id') || '';
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, inviteCode, displayName, existingWalletId })
  });
  const data = await res.json();
  if (data.ok) {
    localStorage.setItem('shishi_user_token', data.token);
    localStorage.setItem('shishi_user', JSON.stringify(data.user));
    if (data.walletId) localStorage.setItem('shishi_wallet_id', data.walletId);
    if (data.walletSecret) localStorage.setItem('shishi_wallet_secret', data.walletSecret);
  }
  return data;
}

async function userLogout() {
  const token = getUserToken();
  if (token) {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
    } catch {}
  }
  localStorage.removeItem('shishi_user_token');
  localStorage.removeItem('shishi_user');
}

// 更新顶栏用户状态
function updateTopbarAuth() {
  const container = document.getElementById('topbarAuth');
  if (!container) return;
  const user = getCurrentUser();
  if (user) {
    container.innerHTML = '<span style="font-size:13px;color:var(--txM);">' + (user.displayName || user.email) + '</span> <a href="/settings">设置</a>';
  } else {
    container.innerHTML = '<a href="/settings#auth">登录/注册</a>';
  }
}

// ===== 钱包 =====
async function initWallet() {
  // 先检查是否有登录用户
  if (isLoggedIn()) {
    const userData = await initUser();
    if (userData && userData.walletId) {
      try {
        const res = await fetch('/api/wallet/' + userData.walletId);
        if (res.ok) return await res.json();
      } catch {}
    }
  }

  // 匿名钱包逻辑（不变）
  let walletId = localStorage.getItem('shishi_wallet_id');
  if (!walletId) {
    try {
      const res = await fetch('/api/wallet/create', { method: 'POST' });
      const wallet = await res.json();
      walletId = wallet.id;
      localStorage.setItem('shishi_wallet_id', walletId);
      if (wallet.secret) localStorage.setItem('shishi_wallet_secret', wallet.secret);
      return wallet;
    } catch (e) {
      console.error('创建钱包失败:', e);
      return null;
    }
  }
  try {
    const res = await fetch('/api/wallet/' + walletId);
    if (!res.ok) {
      localStorage.removeItem('shishi_wallet_id');
      return initWallet();
    }
    return await res.json();
  } catch (e) {
    console.error('获取钱包失败:', e);
    return null;
  }
}

function getWalletId() {
  return localStorage.getItem('shishi_wallet_id') || '';
}

// ===== 主题切换 =====
function initTheme() {
  const saved = localStorage.getItem('shishi_theme') || 'day';
  document.body.dataset.theme = saved;
  updateThemeBtn();

  const btn = document.getElementById('themeToggle');
  if (btn) {
    btn.onclick = () => {
      const current = document.body.dataset.theme;
      const next = current === 'day' ? 'night' : 'day';
      document.body.dataset.theme = next;
      localStorage.setItem('shishi_theme', next);
      updateThemeBtn();
    };
  }
}

function updateThemeBtn() {
  const btn = document.getElementById('themeToggle');
  if (btn) {
    btn.textContent = document.body.dataset.theme === 'day' ? '☀' : '◑';
  }
}

// ===== 粒子动画 =====
function initParticles() {
  const canvas = document.getElementById('particles');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  let particles = [];
  const count = 40;

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  function createParticle() {
    return {
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: Math.random() * 2 + 0.5,
      vx: (Math.random() - 0.5) * 0.3,
      vy: (Math.random() - 0.5) * 0.3,
    };
  }

  function init() {
    resize();
    particles = Array.from({ length: count }, createParticle);
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const style = getComputedStyle(document.body);
    const ac = style.getPropertyValue('--ac').trim() || '#6b5c3e';
    const alpha = parseFloat(style.getPropertyValue('--particleAlpha')) || 0.04;

    particles.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
      if (p.y < 0 || p.y > canvas.height) p.vy *= -1;

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = ac;
      ctx.globalAlpha = alpha;
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  init();
  draw();
}

// ===== 自动初始化 =====
document.addEventListener('DOMContentLoaded', () => {
  initTheme();
  initParticles();
  updateTopbarAuth();
});
