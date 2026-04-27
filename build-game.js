/**
 * build-game.js — 根据世界书和数值规则生成可玩的单文件 HTML 游戏
 */

export function buildGameHtml(title, worldbook, rules) {
  const wb = (worldbook || []).filter(e => e.enabled);
  const systemTop = wb.filter(e => e.position === 'system_top').sort((a, b) => a.order - b.order).map(e => e.content).join('\n\n');
  const systemBottom = wb.filter(e => e.position === 'system_bottom').sort((a, b) => a.order - b.order).map(e => e.content).join('\n\n');
  const authorNote = wb.filter(e => e.position === 'author_note').sort((a, b) => a.order - b.order).map(e => e.content).join('\n\n');

  let attrInit = '';
  if (rules && rules.attributes && rules.attributes.length) {
    attrInit = rules.attributes.map(a => `${a.name}: ${a.init}`).join(', ');
  }

  const safeTitle = (title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const systemPromptJson = JSON.stringify(systemTop + '\n\n' + systemBottom);
  const authorNoteJson = JSON.stringify(authorNote);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">
<title>${safeTitle} — 石室文游</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{--bg:#f8f5f0;--card:#fff;--tx:#1a1a1a;--txD:#888;--ac:#8b6b3d;--bd:#e0d8cc}
[data-theme="dark"]{--bg:#1a1610;--card:#2e2720;--tx:#e8dcc8;--txD:#9a8b72;--ac:#c9a24d;--bd:#3d3427}
*{margin:0;padding:0;box-sizing:border-box}
body{font:14px/1.8 'Noto Serif SC',serif;background:var(--bg);color:var(--tx);max-width:800px;margin:0 auto;padding:12px;transition:background .3s,color .3s}
.topbar{display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--bd);margin-bottom:12px}
.topbar h1{font-size:18px;color:var(--ac);letter-spacing:2px}
.topbar button{background:none;border:1px solid var(--bd);color:var(--txD);padding:4px 10px;cursor:pointer;font-size:12px;border-radius:4px}
.msg{padding:10px 14px;margin:8px 0;border-radius:6px;animation:fi .3s;white-space:pre-wrap;word-wrap:break-word}
.msg-ai{background:var(--card);border-left:3px solid var(--ac)}
.msg-user{background:rgba(139,107,61,.08);border-right:3px solid var(--ac);margin-left:40px;text-align:right}
.msg-sys{text-align:center;font-size:12px;color:var(--txD);border:1px dashed var(--bd);padding:6px}
#options{display:flex;flex-direction:column;gap:6px;margin:8px 0}
#options button{padding:10px 14px;font:13px 'Noto Serif SC',serif;background:var(--card);border:1px solid var(--bd);cursor:pointer;text-align:left;border-radius:4px;transition:all .2s}
#options button:hover{border-color:var(--ac);color:var(--ac)}
.input-row{display:flex;gap:8px;margin-top:8px;position:sticky;bottom:0;background:var(--bg);padding:8px 0}
.input-row textarea{flex:1;font:14px 'Noto Serif SC',serif;padding:10px;border:1px solid var(--bd);border-radius:4px;resize:none;min-height:44px;background:var(--card);color:var(--tx)}
.input-row button{padding:10px 18px;background:var(--ac);color:#fff;border:none;border-radius:4px;cursor:pointer;font:13px 'Noto Serif SC',serif}
#status-bar{font-size:12px;color:var(--txD);padding:8px;background:var(--card);border:1px solid var(--bd);border-radius:4px;margin-bottom:8px}
@keyframes fi{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
</style>
</head>
<body>
<div class="topbar">
  <h1>${safeTitle}</h1>
  <div>
    <button onclick="document.body.dataset.theme=document.body.dataset.theme==='dark'?'light':'dark'">&#127763;</button>
    <button onclick="regenerate()">&#8635; 重新生成</button>
  </div>
</div>
<div id="status-bar">属性: ${attrInit || '无'}</div>
<div id="chat"></div>
<div id="options"></div>
<div class="input-row">
  <textarea id="userInput" placeholder="输入你的行动..." onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send()}"></textarea>
  <button onclick="send()">发送</button>
</div>
<script>
var SYSTEM_PROMPT = ${systemPromptJson};
var AUTHOR_NOTE = ${authorNoteJson};
var history = [];
var chatEl = document.getElementById('chat');
var optEl = document.getElementById('options');

function addMsg(role, text) {
  var d = document.createElement('div');
  d.className = 'msg msg-' + (role === 'assistant' ? 'ai' : role === 'user' ? 'user' : 'sys');
  d.textContent = text;
  chatEl.appendChild(d);
  d.scrollIntoView({behavior:'smooth'});
}

async function send(text) {
  var input = text || document.getElementById('userInput').value.trim();
  if (!input) return;
  document.getElementById('userInput').value = '';
  optEl.innerHTML = '';
  addMsg('user', input);
  history.push({role:'user',content:input});
  var messages = [{role:'system',content:SYSTEM_PROMPT}];
  if (AUTHOR_NOTE) messages.push({role:'system',content:AUTHOR_NOTE.replace('{round}', Math.ceil(history.length/2))});
  messages.push.apply(messages, history.slice(-20));
  addMsg('system', '思考中...');
  try {
    var res = await fetch('/api/proxy', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({walletId:localStorage.getItem('shishi_wallet_id'),messages:messages})});
    var data = await res.json();
    chatEl.lastChild.remove();
    var reply = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || data.error || '无回复';
    addMsg('assistant', reply);
    history.push({role:'assistant',content:reply});
    parseOptions(reply);
  } catch(e) { chatEl.lastChild.remove(); addMsg('system', '请求失败: ' + e.message); }
}

function regenerate() {
  if (history.length < 2) return;
  history.pop(); var lastInput = history.pop();
  chatEl.lastChild.remove(); chatEl.lastChild.remove();
  send(lastInput.content);
}

function parseOptions(text) {
  var m = text.match(/[【\\[]选项[】\\]]([\\s\\S]*?)$/);
  if (!m) return;
  m[1].split('\\n').filter(function(l){return /^[A-D][.、．]/.test(l.trim())}).forEach(function(l){
    var btn = document.createElement('button');
    btn.textContent = l.trim();
    btn.onclick = function(){ send(l.replace(/^[A-D][.、．]\\s*/, '')) };
    optEl.appendChild(btn);
  });
}

addMsg('system', '游戏已加载 — ${safeTitle}。世界书 ${wb.length} 条目已注入。输入任意内容开始游戏。');
</script>
</body>
</html>`;
}
