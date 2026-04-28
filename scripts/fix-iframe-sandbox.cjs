/**
 * 修复 iframe sandbox 安全漏洞
 * 移除 allow-same-origin，改用 postMessage 传递钱包凭证
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

// === 1. 修改 play.html ===
let playHtml = fs.readFileSync(path.join(root, 'public/pages/play.html'), 'utf-8');

// 1a. 移除 allow-same-origin
playHtml = playHtml.replace(
  'sandbox="allow-scripts allow-same-origin allow-popups allow-forms"',
  'sandbox="allow-scripts allow-popups allow-forms"'
);
console.log('play.html: 移除 allow-same-origin');

// 1b. 在 loadGame 函数中，iframe 加载后通过 postMessage 发送钱包凭证
// 找到 iframe src 设置的行，在其后添加 postMessage 逻辑
playHtml = playHtml.replace(
  "document.getElementById('gameFrame').src = `/game-content/${slug}/index.html`;",
  `const frame = document.getElementById('gameFrame');
        frame.src = \`/game-content/\${slug}/index.html\`;
        // iframe 加载后发送钱包凭证
        frame.onload = () => {
          const wId = localStorage.getItem('shishi_wallet_id') || '';
          const wSecret = localStorage.getItem('shishi_wallet_secret') || '';
          const pId = localStorage.getItem('shishi_selected_provider') || '';
          frame.contentWindow.postMessage({
            type: 'shishi_wallet_init',
            walletId: wId,
            walletSecret: wSecret,
            providerId: pId
          }, '*');
        };`
);
console.log('play.html: 添加 postMessage 凭证传递');

fs.writeFileSync(path.join(root, 'public/pages/play.html'), playHtml);

// === 2. 修改 bridge.js ===
let bridge = fs.readFileSync(path.join(root, 'public/js/bridge.js'), 'utf-8');

// 2a. 在 IIFE 内部添加凭证存储变量和 postMessage 监听
// 在 const originalFetch = window.fetch; 之前添加
bridge = bridge.replace(
  "// 保存原始 fetch\n  const originalFetch = window.fetch;",
  `// 钱包凭证（通过 postMessage 从父页面接收）
  let _walletId = '';
  let _walletSecret = '';
  let _providerId = '';

  // 监听父页面传来的钱包凭证
  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'shishi_wallet_init') {
      _walletId = event.data.walletId || '';
      _walletSecret = event.data.walletSecret || '';
      _providerId = event.data.providerId || '';
      console.log('[石室文游] 钱包凭证已接收');
    }
  });

  // 保存原始 fetch
  const originalFetch = window.fetch;`
);
console.log('bridge.js: 添加 postMessage 凭证接收');

// 2b. 将 localStorage 读取改为使用内存中的凭证
bridge = bridge.replace(
  "const walletId = localStorage.getItem('shishi_wallet_id') || '';",
  "const walletId = _walletId;"
);
bridge = bridge.replace(
  "const walletSecret = localStorage.getItem('shishi_wallet_secret') || '';",
  "const walletSecret = _walletSecret;"
);
bridge = bridge.replace(
  "const providerId = localStorage.getItem('shishi_selected_provider') || '';",
  "const providerId = _providerId;"
);
console.log('bridge.js: 改为使用内存凭证');

fs.writeFileSync(path.join(root, 'public/js/bridge.js'), bridge);

// === 验证 ===
console.log('\n=== 验证 ===');
const playCheck = fs.readFileSync(path.join(root, 'public/pages/play.html'), 'utf-8');
const bridgeCheck = fs.readFileSync(path.join(root, 'public/js/bridge.js'), 'utf-8');

console.log('play.html 不再包含 allow-same-origin:', !playCheck.includes('allow-same-origin'));
console.log('play.html 包含 postMessage:', playCheck.includes('postMessage'));
console.log('bridge.js 包含 message 监听:', bridgeCheck.includes("'shishi_wallet_init'"));
console.log('bridge.js 不再读取 localStorage.getItem(shishi_wallet_id):', !bridgeCheck.includes("localStorage.getItem('shishi_wallet_id')"));
