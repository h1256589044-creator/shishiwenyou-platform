/**
 * bridge.js — 游戏 SDK / Fetch 拦截器
 * 自动拦截游戏中对 LLM API 的调用，重定向到平台代理
 */
(function() {
  'use strict';

  const PROXY_ENDPOINT = '/api/proxy';
  const IMAGE_PROXY_ENDPOINT = '/api/proxy/image';

  // 已知的 LLM API 域名（文本 + 生图共用）
  const LLM_HOSTS = [
    'api.deepseek.com',
    'api.openai.com',
    'api.siliconflow.cn',
    'api.together.xyz',
    'api.groq.com',
    'generativelanguage.googleapis.com',
    'open.bigmodel.cn',
    'api.anthropic.com',
    'api.moonshot.cn',
    'api.minimax.chat',
    'api.lingyiwanwu.com',
    'dashscope.aliyuncs.com',
    'aip.baidubce.com',
    'openrouter.ai',
    'api.stability.ai',
    // 中转站域名
    'pay.kxaug.xyz',
    'naapi.cc',
    'api.keeps.cc',
    'llm.pylindex.top'
  ];

  // 生图 API 路径段匹配
  const IMAGE_PATH_PATTERNS = [
    '/images/generations',
    '/v1/images',
    '/text-to-image',
    '/generate',
    '/image/generations'
  ];

  // 钱包凭证（通过 postMessage 从父页面接收）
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
  const originalFetch = window.fetch;

  // 判断 URL 是否为 LLM API
  function isLLMUrl(url) {
    try {
      const parsed = new URL(url, window.location.origin);
      return LLM_HOSTS.some(host => parsed.hostname === host || parsed.hostname.endsWith('.' + host));
    } catch {
      return false;
    }
  }

  // 判断 URL 是否为生图 API 请求
  function isImageUrl(url) {
    try {
      const parsed = new URL(url, window.location.origin);
      const pathname = parsed.pathname.toLowerCase();
      return IMAGE_PATH_PATTERNS.some(pattern => pathname.includes(pattern));
    } catch {
      return false;
    }
  }

  // 替换 fetch
  window.fetch = function(input, init) {
    const url = typeof input === 'string' ? input : (input instanceof Request ? input.url : String(input));

    if (!isLLMUrl(url)) {
      return originalFetch.apply(this, arguments);
    }

    // 获取钱包 ID
    const walletId = _walletId;
    const walletSecret = _walletSecret;
    const providerId = _providerId;

    // 获取原始请求体
    let originalBody = null;
    if (init && init.body) {
      try {
        originalBody = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
      } catch {
        originalBody = init.body;
      }
    }

    // 判断是否为生图请求
    const isImage = isImageUrl(url);

    // 选择代理端点：生图走 /api/proxy/image，文本走 /api/proxy
    const endpoint = isImage ? IMAGE_PROXY_ENDPOINT : PROXY_ENDPOINT;

    // 检查是否是流式请求（生图请求通常不需要流式）
    const isStream = !isImage && originalBody && originalBody.stream;

    // 构建代理请求
    const proxyBody = {
      walletId,
      walletSecret,
      providerId: providerId ? parseInt(providerId) : undefined,
      originalBody,
      stream: isStream
    };

    // 如果是流式请求，直接透传
    if (isStream) {
      return originalFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(proxyBody)
      });
    }

    // 非流式请求（包括生图请求）
    return originalFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proxyBody)
    });
  };

  // 全局标记
  window.__SHISHI_BRIDGE_LOADED__ = true;

  console.log('[石室文游] Bridge SDK 已加载，API 调用将通过平台代理');
})();
