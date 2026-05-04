/**
 * build-avg-game.js — AVG 视觉小说 HTML 导出构建器
 * 将角色、场景、章节、节拍打包为单文件 HTML，内含完整播放引擎
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 尝试读取图片文件并转为 base64 data URL
 * 如果文件不存在则返回空字符串
 */
function imageToDataUrl(imgPath) {
  if (!imgPath) return '';
  // imgPath 格式: /storage/avg/characters/5/1/portrait.webp
  const abs = path.join(__dirname, imgPath.replace(/^\//, ''));
  if (!fs.existsSync(abs)) return '';
  try {
    const buf = fs.readFileSync(abs);
    const ext = path.extname(abs).toLowerCase().replace('.', '');
    const mime = ext === 'webp' ? 'image/webp'
      : ext === 'png' ? 'image/png'
      : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
      : ext === 'gif' ? 'image/gif'
      : 'image/webp';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch { return ''; }
}

/**
 * 构建 AVG 游戏 HTML
 * @param {string} title - 游戏标题
 * @param {Array} characters - 角色列表
 * @param {Array} scenes - 场景列表
 * @param {Array} chapters - 章节列表（已排序）
 * @param {Object} beats - { chapterId: [beat, ...] }
 */
export function buildAvgGameHtml(title, characters, scenes, chapters, beats) {
  const safeTitle = (title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // 转换角色图片为 base64
  const charData = (characters || []).map(c => {
    const expressions = {};
    if (c.expressions && typeof c.expressions === 'object') {
      for (const [k, v] of Object.entries(c.expressions)) {
        expressions[k] = imageToDataUrl(v);
      }
    }
    return {
      id: c.id,
      name: c.name,
      color: c.color || '#c8b888',
      portrait: imageToDataUrl(c.portrait_path),
      expressions
    };
  });

  // 转换场景图片为 base64
  const sceneData = (scenes || []).map(s => {
    const variants = {};
    if (s.variants && typeof s.variants === 'object') {
      for (const [k, v] of Object.entries(s.variants)) {
        variants[k] = imageToDataUrl(v);
      }
    }
    return {
      id: s.id,
      name: s.name,
      image: imageToDataUrl(s.image_path),
      variants
    };
  });

  // 展平节拍列表
  const allBeats = [];
  for (const ch of (chapters || [])) {
    const chBeats = beats[ch.id] || [];
    for (const b of chBeats) {
      allBeats.push({
        id: b.id,
        chapter_id: ch.id,
        chapter_name: ch.name,
        type: b.beat_type,
        data: typeof b.data === 'string' ? JSON.parse(b.data) : (b.data || {})
      });
    }
  }

  const gameDataJson = JSON.stringify({
    title: title || '',
    characters: charData,
    scenes: sceneData,
    chapters: (chapters || []).map(c => ({ id: c.id, name: c.name })),
    beats: allBeats
  });

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">
<title>${safeTitle} — 石室文游</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Noto Serif SC',serif;background:#000;color:#fff;overflow:hidden;user-select:none}
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;600;700&display=swap');

#avg-container{position:relative;width:100vw;height:100vh;overflow:hidden}

/* 场景背景 */
#scene-bg,#scene-bg-next{position:absolute;inset:0;background-size:cover;background-position:center;transition:opacity .8s}
#scene-bg-next{opacity:0}

/* 角色层 */
#character-layer{position:absolute;inset:0;pointer-events:none}
.char-slot{position:absolute;bottom:0;height:85%;transition:all .6s ease;opacity:0}
.char-slot.visible{opacity:1}
.char-slot.left{left:5%;transform:translateX(-20%)}
.char-slot.left.visible{transform:translateX(0)}
.char-slot.center{left:50%;transform:translateX(-50%)}
.char-slot.right{right:5%;transform:translateX(20%)}
.char-slot.right.visible{transform:translateX(0)}
.char-slot img{height:100%;width:auto;filter:drop-shadow(0 4px 20px rgba(0,0,0,.5))}

/* 对话框 */
#dialogue-box{position:absolute;bottom:0;left:0;right:0;background:linear-gradient(transparent,rgba(0,0,0,.85) 30%);padding:80px 40px 30px;min-height:200px;cursor:pointer;z-index:10}
#speaker-name{font-size:18px;font-weight:700;margin-bottom:8px;letter-spacing:2px;text-shadow:0 2px 8px rgba(0,0,0,.8)}
#dialogue-text{font-size:16px;line-height:1.8;min-height:60px;text-shadow:0 1px 4px rgba(0,0,0,.6)}
#dialogue-box .indicator{position:absolute;bottom:12px;right:40px;font-size:12px;opacity:.5;animation:blink 1.2s infinite}
@keyframes blink{0%,100%{opacity:.3}50%{opacity:.8}}

/* 旁白框 */
#narration-box{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.7);z-index:10;cursor:pointer;padding:40px}
#narration-text{max-width:700px;font-size:18px;line-height:2;text-align:center;text-shadow:0 2px 8px rgba(0,0,0,.8)}

/* 选择面板 */
#choice-panel{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:rgba(0,0,0,.6);z-index:20;padding:20px}
#choice-prompt{font-size:18px;margin-bottom:16px;text-align:center;max-width:600px}
.choice-btn{padding:14px 32px;min-width:300px;max-width:500px;font:16px 'Noto Serif SC',serif;color:#e8dcc8;background:rgba(139,107,61,.15);border:1px solid rgba(200,180,130,.3);border-radius:8px;cursor:pointer;transition:all .3s;text-align:center}
.choice-btn:hover{background:rgba(139,107,61,.3);border-color:rgba(200,180,130,.6);transform:scale(1.02)}

/* 控制栏 */
#control-bar{position:absolute;top:12px;right:12px;display:flex;gap:8px;z-index:30}
.ctrl-btn{padding:6px 12px;font:12px 'SF Mono',Consolas,monospace;background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.15);color:rgba(255,255,255,.6);border-radius:4px;cursor:pointer;backdrop-filter:blur(4px)}
.ctrl-btn:hover{background:rgba(255,255,255,.1);color:#fff}
.ctrl-btn.active{background:rgba(139,107,61,.4);border-color:rgba(200,180,130,.5);color:#e8dcc8}

/* 转场遮罩 */
#transition-overlay{position:absolute;inset:0;background:#000;z-index:50;opacity:0;pointer-events:none;transition:opacity .6s}

/* 历史面板 */
#history-panel{position:absolute;inset:0;z-index:40;background:rgba(0,0,0,.9);overflow-y:auto;padding:40px;display:none}
#history-panel h2{font-size:20px;margin-bottom:20px;color:#c8b888;letter-spacing:3px}
.history-item{padding:12px 0;border-bottom:1px solid rgba(255,255,255,.08)}
.history-speaker{font-size:14px;font-weight:600;margin-bottom:4px}
.history-text{font-size:14px;line-height:1.8;opacity:.8}
#history-close{position:fixed;top:20px;right:20px;font-size:24px;cursor:pointer;color:#c8b888;z-index:41}

/* 标题画面 */
#title-screen{position:absolute;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(0,0,0,.8);cursor:pointer}
#title-screen h1{font-size:36px;letter-spacing:8px;color:#c8b888;margin-bottom:16px;text-shadow:0 4px 16px rgba(0,0,0,.8)}
#title-screen p{font-size:14px;color:rgba(255,255,255,.4);animation:blink 2s infinite}
</style>
</head>
<body>
<div id="avg-container">
  <div id="scene-bg"></div>
  <div id="scene-bg-next"></div>
  <div id="character-layer"></div>
  <div id="dialogue-box" style="display:none" onclick="AVG.advance()">
    <div id="speaker-name"></div>
    <div id="dialogue-text"></div>
    <div class="indicator">&#9660;</div>
  </div>
  <div id="narration-box" style="display:none" onclick="AVG.advance()">
    <div id="narration-text"></div>
  </div>
  <div id="choice-panel" style="display:none">
    <div id="choice-prompt"></div>
    <div id="choice-options"></div>
  </div>
  <div id="transition-overlay"></div>
  <div id="control-bar">
    <button class="ctrl-btn" onclick="AVG.toggleAuto()" id="btn-auto">AUTO</button>
    <button class="ctrl-btn" onclick="AVG.toggleSkip()" id="btn-skip">SKIP</button>
    <button class="ctrl-btn" onclick="AVG.showHistory()">LOG</button>
    <button class="ctrl-btn" onclick="AVG.saveGame()">SAVE</button>
    <button class="ctrl-btn" onclick="AVG.loadGame()">LOAD</button>
  </div>
  <div id="history-panel">
    <span id="history-close" onclick="AVG.hideHistory()">&#10005;</span>
    <h2>对话记录</h2>
    <div id="history-list"></div>
  </div>
  <div id="title-screen">
    <h1>${safeTitle}</h1>
    <p>点击任意处开始</p>
  </div>
</div>

<script>
var GAME_DATA = ${gameDataJson};

var AVG = (function() {
  var data = GAME_DATA;
  var beats = data.beats || [];
  var currentIdx = 0;
  var history = [];
  var autoMode = false;
  var skipMode = false;
  var typing = false;
  var typingTimer = null;
  var autoTimer = null;
  var currentSceneId = null;

  // 索引表
  var charMap = {};
  (data.characters || []).forEach(function(c) { charMap[c.id] = c; });
  var sceneMap = {};
  (data.scenes || []).forEach(function(s) { sceneMap[s.id] = s; });
  var beatIdToIndex = {};
  beats.forEach(function(b, i) { if (b.id) beatIdToIndex[b.id] = i; });

  function start() {
    document.getElementById('title-screen').onclick = function() {
      this.style.opacity = '0';
      this.style.transition = 'opacity .8s';
      setTimeout(function() {
        document.getElementById('title-screen').style.display = 'none';
        currentIdx = 0;
        playBeat();
      }, 800);
    };
  }

  function playBeat() {
    if (currentIdx >= beats.length) {
      showNarration('~ FIN ~');
      return;
    }

    var beat = beats[currentIdx];
    var d = beat.data || {};

    // 隐藏所有面板
    hide('dialogue-box');
    hide('narration-box');
    hide('choice-panel');

    // 处理场景切换
    var sceneId = d.scene_id || d.to_scene_id;
    if (sceneId && sceneId !== currentSceneId) {
      var variant = d.scene_variant || d.to_scene_variant;
      setScene(sceneId, variant, d.transition_type || 'fade');
    }

    switch (beat.type) {
      case 'narration':
        showNarration(d.text || '');
        updateCharacters(d.characters_present || [], d.character_positions || {});
        addHistory(null, d.text || '');
        break;

      case 'dialogue':
        var char = charMap[d.speaker_id];
        var name = char ? char.name : '???';
        var color = char ? char.color : '#c8b888';
        showDialogue(name, color, d.text || '', d.speaker_id, d.expression);
        updateCharacters(d.characters_present || [], d.character_positions || {});
        addHistory(name, d.text || '', color);
        break;

      case 'choice':
        showChoice(d.prompt || '', d.options || []);
        return; // 不自动前进

      case 'transition':
        doTransition(d.transition_type || 'fade', d.text, function() {
          currentIdx++;
          playBeat();
        });
        return;

      default:
        currentIdx++;
        playBeat();
        return;
    }
  }

  function advance() {
    if (typing) {
      // 快速完成打字
      clearInterval(typingTimer);
      typing = false;
      var el = document.getElementById('dialogue-text') || document.getElementById('narration-text');
      if (el) el.textContent = el.dataset.fullText || '';
      return;
    }
    currentIdx++;
    playBeat();
  }

  // === 场景 ===
  function setScene(sceneId, variant, transType) {
    var scene = sceneMap[sceneId];
    if (!scene) return;
    var img = (variant && scene.variants[variant]) || scene.image;
    if (!img) return;

    var bg = document.getElementById('scene-bg');
    var bgNext = document.getElementById('scene-bg-next');

    if (transType === 'cut') {
      bg.style.backgroundImage = 'url(' + img + ')';
    } else {
      bgNext.style.backgroundImage = 'url(' + img + ')';
      bgNext.style.opacity = '1';
      setTimeout(function() {
        bg.style.backgroundImage = 'url(' + img + ')';
        bgNext.style.opacity = '0';
      }, 800);
    }
    currentSceneId = sceneId;
  }

  // === 角色 ===
  function updateCharacters(present, positions) {
    var layer = document.getElementById('character-layer');
    // 淡出不在场的角色
    var slots = layer.querySelectorAll('.char-slot');
    slots.forEach(function(s) {
      var cid = +s.dataset.charId;
      if (present.indexOf(cid) < 0) {
        s.classList.remove('visible');
        setTimeout(function() { s.remove(); }, 600);
      }
    });

    // 添加/更新在场角色
    present.forEach(function(cid) {
      var char = charMap[cid];
      if (!char) return;
      var pos = (positions[cid] || positions[String(cid)]) || 'center';
      var existing = layer.querySelector('[data-char-id="' + cid + '"]');
      var img = char.portrait;

      if (!existing) {
        var slot = document.createElement('div');
        slot.className = 'char-slot ' + pos;
        slot.dataset.charId = cid;
        if (img) slot.innerHTML = '<img src="' + img + '">';
        layer.appendChild(slot);
        requestAnimationFrame(function() { slot.classList.add('visible'); });
      } else {
        // 更新位置
        existing.className = 'char-slot visible ' + pos;
      }
    });
  }

  function setCharacterExpression(charId, expression) {
    var char = charMap[charId];
    if (!char) return;
    var slot = document.getElementById('character-layer').querySelector('[data-char-id="' + charId + '"]');
    if (!slot) return;
    var img = (expression && char.expressions[expression]) || char.portrait;
    if (img) slot.innerHTML = '<img src="' + img + '">';
  }

  // === 对话 ===
  function showDialogue(name, color, text, speakerId, expression) {
    if (speakerId && expression) setCharacterExpression(speakerId, expression);

    var box = document.getElementById('dialogue-box');
    var nameEl = document.getElementById('speaker-name');
    var textEl = document.getElementById('dialogue-text');

    nameEl.textContent = name;
    nameEl.style.color = color;
    box.style.display = '';
    typeText(textEl, text);
  }

  // === 旁白 ===
  function showNarration(text) {
    var box = document.getElementById('narration-box');
    var textEl = document.getElementById('narration-text');
    box.style.display = '';
    typeText(textEl, text);
  }

  // === 打字机 ===
  function typeText(el, text) {
    el.dataset.fullText = text;
    if (skipMode) {
      el.textContent = text;
      typing = false;
      scheduleAuto();
      return;
    }

    typing = true;
    el.textContent = '';
    var i = 0;
    clearInterval(typingTimer);
    typingTimer = setInterval(function() {
      if (i < text.length) {
        el.textContent += text[i];
        i++;
      } else {
        clearInterval(typingTimer);
        typing = false;
        scheduleAuto();
      }
    }, 30);
  }

  // === 选择 ===
  function showChoice(prompt, options) {
    var panel = document.getElementById('choice-panel');
    var promptEl = document.getElementById('choice-prompt');
    var optsEl = document.getElementById('choice-options');

    promptEl.textContent = prompt;
    optsEl.innerHTML = '';

    options.forEach(function(opt, idx) {
      var btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.textContent = opt.text;
      btn.onclick = function() {
        addHistory(null, '[选择] ' + opt.text);
        hide('choice-panel');
        if (opt.goto && beatIdToIndex[opt.goto] !== undefined) {
          currentIdx = beatIdToIndex[opt.goto];
        } else {
          currentIdx++;
        }
        playBeat();
      };
      optsEl.appendChild(btn);
    });

    panel.style.display = '';
  }

  // === 转场 ===
  function doTransition(type, text, callback) {
    var overlay = document.getElementById('transition-overlay');
    overlay.style.opacity = '1';

    if (text) {
      overlay.innerHTML = '<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:20px;letter-spacing:4px;color:#c8b888;">' + escHtml(text) + '</div>';
    } else {
      overlay.innerHTML = '';
    }

    setTimeout(function() {
      overlay.style.opacity = '0';
      setTimeout(function() {
        overlay.innerHTML = '';
        if (callback) callback();
      }, 600);
    }, text ? 2000 : 800);
  }

  // === 自动/快进 ===
  function toggleAuto() {
    autoMode = !autoMode;
    skipMode = false;
    document.getElementById('btn-auto').classList.toggle('active', autoMode);
    document.getElementById('btn-skip').classList.remove('active');
    if (autoMode) scheduleAuto();
    else clearTimeout(autoTimer);
  }

  function toggleSkip() {
    skipMode = !skipMode;
    autoMode = false;
    document.getElementById('btn-skip').classList.toggle('active', skipMode);
    document.getElementById('btn-auto').classList.remove('active');
    if (skipMode && !typing) advance();
  }

  function scheduleAuto() {
    if (!autoMode && !skipMode) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(function() {
      advance();
    }, skipMode ? 100 : 2500);
  }

  // === 历史 ===
  function addHistory(speaker, text, color) {
    history.push({ speaker: speaker, text: text, color: color || '#c8b888' });
  }

  function showHistory() {
    var panel = document.getElementById('history-panel');
    var list = document.getElementById('history-list');
    list.innerHTML = history.map(function(h) {
      return '<div class="history-item">' +
        (h.speaker ? '<div class="history-speaker" style="color:' + h.color + '">' + escHtml(h.speaker) + '</div>' : '') +
        '<div class="history-text">' + escHtml(h.text) + '</div></div>';
    }).join('');
    panel.style.display = '';
  }

  function hideHistory() {
    document.getElementById('history-panel').style.display = 'none';
  }

  // === 存读档 ===
  function saveGame() {
    var state = { idx: currentIdx, sceneId: currentSceneId, history: history.slice(-50) };
    var key = 'avg_save_' + encodeURIComponent(data.title);
    localStorage.setItem(key, JSON.stringify(state));
    showToast('已保存');
  }

  function loadGame() {
    var key = 'avg_save_' + encodeURIComponent(data.title);
    var raw = localStorage.getItem(key);
    if (!raw) return showToast('没有存档');
    try {
      var state = JSON.parse(raw);
      currentIdx = state.idx || 0;
      currentSceneId = state.sceneId;
      history = state.history || [];
      // 恢复场景
      if (currentSceneId) {
        var scene = sceneMap[currentSceneId];
        if (scene && scene.image) {
          document.getElementById('scene-bg').style.backgroundImage = 'url(' + scene.image + ')';
        }
      }
      document.getElementById('title-screen').style.display = 'none';
      document.getElementById('character-layer').innerHTML = '';
      playBeat();
      showToast('已读取存档');
    } catch(e) { showToast('存档损坏'); }
  }

  // === 工具 ===
  function hide(id) { document.getElementById(id).style.display = 'none'; }
  function escHtml(s) { return (s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
  function showToast(msg) {
    var t = document.createElement('div');
    t.style.cssText = 'position:fixed;bottom:60px;left:50%;transform:translateX(-50%);padding:8px 24px;background:rgba(200,180,130,.9);color:#1a1610;border-radius:20px;font-size:14px;z-index:100;pointer-events:none;';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function() { t.style.opacity = '0'; t.style.transition = 'opacity .5s'; }, 1500);
    setTimeout(function() { t.remove(); }, 2000);
  }

  // 初始化
  document.addEventListener('DOMContentLoaded', start);

  return {
    advance: advance,
    toggleAuto: toggleAuto,
    toggleSkip: toggleSkip,
    showHistory: showHistory,
    hideHistory: hideHistory,
    saveGame: saveGame,
    loadGame: loadGame
  };
})();
</script>
</body>
</html>`;
}
