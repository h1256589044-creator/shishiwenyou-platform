/**
 * app.js — 前台公共逻辑
 * 钱包管理、主题切换、粒子动画
 */

// ===== 钱包 =====
async function initWallet() {
  let walletId = localStorage.getItem('shishi_wallet_id');
  if (!walletId) {
    try {
      const res = await fetch('/api/wallet/create', { method: 'POST' });
      const wallet = await res.json();
      walletId = wallet.id;
      localStorage.setItem('shishi_wallet_id', walletId);
      return wallet;
    } catch (e) {
      console.error('创建钱包失败:', e);
      return null;
    }
  }
  try {
    const res = await fetch(`/api/wallet/${walletId}`);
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
});
