/**
 * avg-ai-parser.js — AVG 剧本 AI 解析引擎
 * 将创作者自由格式文本解析为结构化 AVG 项目 JSON
 * 三级修复：L1自动填充 → L2 LLM补充 → L3留空标记
 */

// ===== System Prompt =====

const SYSTEM_PROMPT = `你是一个 AVG 视觉小说数据解析器。你的任务是将用户提供的文字内容解析为固定的 JSON 格式。

## 输入内容类型
用户可能提供：世界观设定、角色描述、剧情大纲、章节走向、关键事件节点等。
格式不固定，创作者不会标注格式，你需要自行判断。

## 输出要求
你必须输出一个严格的 JSON 对象，结构如下：

{
  "meta": {
    "title": "游戏标题（从内容推断，20字以内）",
    "artStyle": "美术风格描述（供生图使用，30字以内）",
    "globalPrompt": "全局生图提示词前缀（详细描述画风、色调、质感）"
  },
  "characters": [
    {
      "name": "角色名",
      "personality": "性格描述（50字以内）",
      "portraitPrompt": "立绘生成提示词（详细描述外貌特征、发型、服装、表情气质，日系动画风格半身立绘，纯白背景）",
      "color": "#十六进制台词颜色（选一个适合该角色的颜色）"
    }
  ],
  "scenes": [
    {
      "name": "场景名",
      "description": "场景描述（30字以内）",
      "imagePrompt": "场景图生成提示词（详细描述环境特征、光线氛围、物件细节，日系动画风格背景）"
    }
  ],
  "chapters": [
    {
      "name": "章节名（如'第一章'）",
      "beats": [
        { "type": "narration", "prompt": "旁白生成提示词（描述当前场景氛围、事件、情感）" },
        { "type": "dialog", "speaker": "角色名（必须在characters列表中）", "prompt": "对话生成提示词（描述说话意图、情绪、上下文）", "emotion": "neutral|joy|sad|angry|surprised" },
        { "type": "choice", "prompt": "选择提示文字", "options": [{"text": "选项文字", "goto": "目标章节序号如1"}], "emotionTarget": "选项触发情绪" },
        { "type": "transition", "target": "场景名（必须在scenes列表中）", "prompt": "转场提示词" }
      ]
    }
  ]
}

## 关键规则
1. speaker 字段必须引用 characters 列表中已定义的角色名
2. transition.target 必须引用 scenes 列表中已定义的场景名
3. 所有 beat 必须包含 prompt 字段，prompt 是运行时 LLM 生成具体文本的依据
4. 不要添加 text 字段（文本由运行时生成），只添加 prompt 字段
5. 至少包含 1 个角色、1 个场景、1 个章节
6. 角色数量不超过 8 个，场景数量不超过 6 个
7. 如果用户提供的内容很少，只根据已有信息解析，不要编造额外细节
8. 对于无法确定的信息，用空字符串 "" 表示，不要猜测
9. 颜色 color 字段从以下选择：#c8b888(暖金), #4A90D9(蓝), #96c864(绿), #c86496(粉), #d9c84a(黄), #c86464(红), #8b6bcd(紫), #64c8c8(青)
10. 每个章节的 beats 数量建议 5-15 个
11. 必须只返回 JSON 对象，不要加任何解释、前言或后缀文字
12. 如果用 markdown 包裹 JSON，请使用 \`\`\`json ... \`\`\` 格式`;

// ===== 角色颜色候选 =====

const COLOR_POOL = ['#c8b888', '#4A90D9', '#96c864', '#c86496', '#d9c84a', '#c86464', '#8b6bcd', '#64c8c8'];

// ===== 表情候选 =====

const VALID_EMOTIONS = ['neutral', 'joy', 'sad', 'angry', 'surprised'];

// ===== L1: 自动修复 =====

function autoFix(data, warnings) {
  // 确保顶层结构存在
  if (!data.meta || typeof data.meta !== 'object') data.meta = {};
  if (!Array.isArray(data.characters)) data.characters = [];
  if (!Array.isArray(data.scenes)) data.scenes = [];
  if (!Array.isArray(data.chapters)) data.chapters = [];

  // meta 默认值
  if (!data.meta.title) { data.meta.title = '未命名作品'; warnings.push('[AI填充] meta.title 已设为默认值'); }
  if (!data.meta.artStyle) { data.meta.artStyle = '日系动画风格'; warnings.push('[AI填充] meta.artStyle 已设为默认值'); }
  if (!data.meta.globalPrompt) { data.meta.globalPrompt = '日系动画风格，画面精美，色调柔和'; warnings.push('[AI填充] meta.globalPrompt 已设为默认值'); }

  // 每个角色补全字段
  for (let i = 0; i < data.characters.length; i++) {
    const ch = data.characters[i];
    if (!ch.name || typeof ch.name !== 'string') {
      ch.name = `角色${i + 1}`;
      warnings.push(`[AI填充] characters[${i}].name 缺失，已设为 "${ch.name}"`);
    }
    if (!ch.personality) { ch.personality = ''; warnings.push(`[待完善] characters[${i}](${ch.name}).personality 为空`); }
    if (!ch.portraitPrompt) {
      ch.portraitPrompt = `${ch.name}，日系动画风格半身立绘，纯白背景`;
      warnings.push(`[AI填充] characters[${i}](${ch.name}).portraitPrompt 已生成默认值`);
    }
    if (!ch.color || !COLOR_POOL.includes(ch.color)) {
      ch.color = COLOR_POOL[i % COLOR_POOL.length];
      warnings.push(`[AI填充] characters[${i}](${ch.name}).color 已设为 ${ch.color}`);
    }
  }

  // 提取有效角色名列表（用于引用验证）
  const charNames = new Set(data.characters.map(c => c.name));

  // 每个场景补全
  for (let i = 0; i < data.scenes.length; i++) {
    const sc = data.scenes[i];
    if (!sc.name || typeof sc.name !== 'string') {
      sc.name = `场景${i + 1}`;
      warnings.push(`[AI填充] scenes[${i}].name 缺失，已设为 "${sc.name}"`);
    }
    if (!sc.description) { sc.description = ''; warnings.push(`[待完善] scenes[${i}](${sc.name}).description 为空`); }
    if (!sc.imagePrompt) {
      sc.imagePrompt = `${sc.name}，日系动画风格背景`;
      warnings.push(`[AI填充] scenes[${i}](${sc.name}).imagePrompt 已生成默认值`);
    }
  }

  // 提取有效场景名列表
  const sceneNames = new Set(data.scenes.map(s => s.name));

  // 每个章节和节拍补全
  let beatCount = 0;
  for (let ci = 0; ci < data.chapters.length; ci++) {
    const chapter = data.chapters[ci];
    if (!chapter.name) { chapter.name = `第${ci + 1}章`; warnings.push(`[AI填充] chapters[${ci}].name 已设为默认值`); }
    if (!Array.isArray(chapter.beats)) chapter.beats = [];

    for (let bi = 0; bi < chapter.beats.length; bi++) {
      const beat = chapter.beats[bi];
      beatCount++;

      // type 校验
      if (!['narration', 'dialog', 'choice', 'transition'].includes(beat.type)) {
        beat.type = 'narration';
        warnings.push(`[AI填充] chapters[${ci}].beats[${bi}].type 无效，已设为 narration`);
      }

      // prompt 字段
      if (!beat.prompt) {
        beat.prompt = beat.type === 'narration' ? '描述当前场景氛围' :
                      beat.type === 'dialog' ? `角色${beat.speaker || ''}的对话` :
                      beat.type === 'choice' ? '玩家面临选择' : '场景切换';
        warnings.push(`[AI填充] chapters[${ci}].beats[${bi}].prompt 缺失，已生成默认值`);
      }

      // dialog speaker 校验
      if (beat.type === 'dialog') {
        if (!beat.speaker) {
          beat.speaker = data.characters[0]?.name || '未知角色';
          warnings.push(`[AI填充] chapters[${ci}].beats[${bi}].speaker 缺失`);
        } else if (!charNames.has(beat.speaker) && data.characters.length > 0) {
          // 尝试模糊匹配
          const matched = data.characters.find(c => c.name.includes(beat.speaker) || beat.speaker.includes(c.name));
          if (matched) {
            warnings.push(`[AI修复] beat[${beatCount}].speaker "${beat.speaker}" 模糊匹配为 "${matched.name}"`);
            beat.speaker = matched.name;
          } else {
            warnings.push(`[待完善] beat[${beatCount}].speaker "${beat.speaker}" 不在角色列表中`);
          }
        }
        if (!beat.emotion || !VALID_EMOTIONS.includes(beat.emotion)) {
          beat.emotion = 'neutral';
        }
      }

      // choice 校验
      if (beat.type === 'choice') {
        if (!Array.isArray(beat.options)) beat.options = [];
        for (const opt of beat.options) {
          if (!opt.text) opt.text = '继续';
          if (!opt.goto) opt.goto = ci + 1;
        }
      }

      // transition 校验
      if (beat.type === 'transition') {
        if (!beat.target) {
          beat.target = data.scenes[0]?.name || '未知场景';
          warnings.push(`[AI填充] chapters[${ci}].beats[${bi}].target 缺失`);
        } else if (!sceneNames.has(beat.target)) {
          warnings.push(`[待完善] beat[${beatCount}].transition.target "${beat.target}" 不在场景列表中`);
        }
      }
    }

    // 空章节给一个默认 beat
    if (chapter.beats.length === 0) {
      chapter.beats = [{ type: 'narration', prompt: '故事开始' }];
      warnings.push(`[AI填充] chapters[${ci}](${chapter.name}) 无节拍，已添加默认开场`);
    }
  }

  return data;
}

// ===== JSON 提取（处理 LLM 可能包裹 markdown 或被截断的情况） =====

function extractJson(text) {
  // 尝试直接解析
  try { return JSON.parse(text); } catch {}

  // 尝试提取 ```json ... ``` 代码块
  const mdMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)```/);
  if (mdMatch) {
    try { return JSON.parse(mdMatch[1].trim()); } catch {}
    // 代码块内容可能被截断，尝试修复
    const fixed = tryFixTruncatedJson(mdMatch[1].trim());
    if (fixed) return fixed;
  }

  // 尝试提取第一个 { 到最后一个 } 之间的内容
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = text.slice(firstBrace, lastBrace + 1);
    try { return JSON.parse(slice); } catch {}
    // 尝试修复截断
    const fixed = tryFixTruncatedJson(slice);
    if (fixed) return fixed;
  }

  // 最后一搏：从第一个 { 到文本末尾尝试修复
  if (firstBrace !== -1) {
    const fixed = tryFixTruncatedJson(text.slice(firstBrace));
    if (fixed) return fixed;
  }

  return null;
}

/**
 * 尝试修复被截断的 JSON（补全缺失的括号和引号）
 * 策略：逐步回退末尾内容直到能补全括号后解析成功
 */
function tryFixTruncatedJson(text) {
  // 多种清理策略，从宽松到激进
  const cleanStrategies = [
    // 策略1：只移除末尾不完整的字符串值
    t => t.replace(/,\s*"[^"]*"?\s*:\s*"[^"]*$/, ''),
    // 策略2：移除末尾不完整的键值对
    t => t.replace(/,\s*\{[^{}]*$/, ''),
    // 策略3：移除最后一个不完整的数组元素（对象）
    t => t.replace(/,\s*\{[\s\S]{0,500}$/, ''),
    // 策略4：找到最后一个完整的 } 或 ] 结尾
    t => {
      // 从末尾往回找到最后一个 }, ] 后的逗号或新内容都去掉
      const lastClose = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
      return lastClose > 0 ? t.slice(0, lastClose + 1) : t;
    }
  ];

  for (const strategy of cleanStrategies) {
    let cleaned = strategy(text);
    cleaned = cleaned.replace(/,\s*$/, '');

    // 统计未闭合的括号
    let braces = 0, brackets = 0;
    let inString = false, escape = false;
    for (const ch of cleaned) {
      if (escape) { escape = false; continue; }
      if (ch === '\\' && inString) { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === '{') braces++;
      else if (ch === '}') braces--;
      else if (ch === '[') brackets++;
      else if (ch === ']') brackets--;
    }

    // 补全
    let suffix = '';
    while (brackets > 0) { suffix += ']'; brackets--; }
    while (braces > 0) { suffix += '}'; braces--; }

    if (suffix || braces === 0 && brackets === 0) {
      try {
        const result = JSON.parse(cleaned + suffix);
        if (result && typeof result === 'object') return result;
      } catch {}
    }
  }
  return null;
}

// ===== 主函数 =====

/**
 * 解析创作者提供的剧本文字
 * @param {string} script - 创作者输入的自由格式文本
 * @param {Object} llmConfig - { baseUrl, apiKey, model }
 * @returns {Promise<{success: boolean, data?: Object, warnings?: string[], error?: string}>}
 */
export async function parseScript(script, llmConfig) {
  if (!script || typeof script !== 'string' || script.trim().length < 10) {
    return { success: false, error: '剧本内容太短，请至少提供 10 个字的描述' };
  }

  const { baseUrl, apiKey, model } = llmConfig;
  if (!baseUrl || !apiKey || !model) {
    return { success: false, error: 'LLM 配置不完整，请检查 API 设置' };
  }

  // 构造请求
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `请解析以下内容为 AVG 视觉小说项目 JSON：\n\n${script.trim()}` }
  ];

  const targetUrl = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;

  // 构造请求体（V4 模型不兼容 temperature 参数；必须显式关闭 stream）
  const isV4Model = ['deepseek-v4-pro', 'deepseek-v4-flash'].includes(model);
  const requestBody = { model, messages, max_tokens: 32768, stream: false };
  if (!isV4Model) {
    requestBody.temperature = 0.3;
  }

  let response;
  try {
    response = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(180000)  // 180秒超时（V4模型生成较慢）
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return { success: false, error: 'LLM API 请求超时（180秒），请检查网络连接、中转站是否正常、或尝试其他 API' };
    }
    return { success: false, error: `LLM API 调用失败: ${err.message}` };
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    // 检测 Cloudflare / CDN / 网页 错误
    if (errText.includes('<!DOCTYPE') || errText.includes('<html')) {
      // 检测常见 URL 填错情况
      let urlHint = '';
      const lowerUrl = baseUrl.toLowerCase();
      if (lowerUrl.includes('platform.deepseek.com')) {
        urlHint = ' | 提示：DeepSeek API 地址是 api.deepseek.com，不是 platform.deepseek.com（那是官网）';
      } else if (lowerUrl.includes('chat.openai.com') || lowerUrl.includes('platform.openai.com')) {
        urlHint = ' | 提示：OpenAI API 地址是 api.openai.com/v1';
      } else if (lowerUrl.includes('open.bigmodel.cn') && !lowerUrl.includes('/api')) {
        urlHint = ' | 提示：智谱 API 地址应包含 /api，如 https://open.bigmodel.cn/api/paas/v4';
      }

      const statusHints = {
        429: ' (请求过多/限流：可能访问的是网页而非 API 端点，或 API 配额已用尽)',
        403: ' (禁止访问：API Key 可能无效或无权访问该端点)',
        404: ' (端点不存在：请检查 Base URL 是否正确，系统已自动拼接 /chat/completions)',
        524: ' (Cloudflare 超时：源服务器响应过慢或不可达)',
        502: ' (Bad Gateway：中转站可能挂了)',
        503: ' (服务暂不可用)',
        401: ' (认证失败：API Key 无效)',
      };
      const hint = statusHints[response.status] || ' (返回了网页而非 API 响应，请检查 Base URL 是否正确)';
      return { success: false, error: `API 端点异常 (${response.status})${hint}${urlHint}` };
    }
    // 尝试解析 JSON 错误
    let errJson = null;
    try { errJson = JSON.parse(errText); } catch {}
    const errMsg = errJson?.error?.message || errJson?.error || errText.slice(0, 200);
    return { success: false, error: `LLM API 返回错误 (${response.status}): ${errMsg}` };
  }

  // Step 1: 读取响应文本（与 JSON 解析分离，以便精准诊断）
  // 注意：某些 API 的 chunked 响应可能被 response.text() 提前关闭
  // 先 clone，text() 返回空时用 clone 的 buffer 兜底
  const responseClone = response.clone();
  let rawText = '';
  try {
    rawText = await response.text();
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return { success: false, error: 'API 响应读取超时（模型生成时间过长），请尝试缩短输入内容或换用更快的模型（如 deepseek-chat）' };
    }
    return { success: false, error: `读取 API 响应流失败: ${err.message}` };
  }

  // 如果 text() 返回空，尝试通过 clone 的 buffer 方式再读一次
  if (!rawText || rawText.trim().length === 0) {
    try {
      const buf = await responseClone.arrayBuffer();
      if (buf.byteLength > 0) {
        rawText = new TextDecoder().decode(buf);
        console.error(`[AVG AI Parser] response.text() 返回空但 clone.arrayBuffer() 有 ${buf.byteLength} 字节，已通过 buffer 恢复`);
      }
    } catch { /* clone 可能不可用 */ }
  }

  // Step 2: 空响应检测
  if (!rawText || rawText.trim().length === 0) {
    let modelHint = '';
    if (baseUrl.includes('api.deepseek.com') && !['deepseek-chat', 'deepseek-reasoner', 'deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-v3', 'deepseek-v3.2', 'deepseek-r1-250528'].includes(model)) {
      modelHint = ` | 提示：当前填入的 "${model}" 可能不是已知的 DeepSeek 模型名`;
    }
    if (['deepseek-v4-pro', 'deepseek-v4-flash'].includes(model)) {
      modelHint += ' | 提示：DeepSeek V4 非思考模式下 temperature 可能不兼容，已自动移除';
    }
    const contentLength = response.headers.get('content-length');
    const transferEncoding = response.headers.get('transfer-encoding');
    const ct = response.headers.get('content-type') || '未知';
    const diagnostics = [
      `HTTP ${response.status}`,
      `Content-Type: ${ct}`,
      `Content-Length: ${contentLength || '无（chunked 传输）'}`,
      transferEncoding ? `Transfer-Encoding: ${transferEncoding}` : '',
      `响应体字节数: ${rawText.length}`
    ].filter(Boolean).join(', ');
    console.error(`[AVG AI Parser] 空响应诊断: ${diagnostics}`);
    console.error(`[AVG AI Parser] 请求体 keys: ${Object.keys(requestBody).join(', ')}`);
    return { success: false, error: `API 返回了空响应 (${diagnostics})。可能原因：模型名不存在、API 配额耗尽、API 开启了流式输出但未传 stream:false、或 Base URL 不完整${modelHint}` };
  }

  // Step 3: 解析 JSON
  let llmResponse;
  try {
    llmResponse = JSON.parse(rawText);
  } catch {
    // 检查是否是流式响应 (SSE)
    if (rawText.startsWith('data:') || rawText.includes('data: {')) {
      return { success: false, error: 'API 返回了流式 (SSE) 响应而非 JSON。系统不支持流式解析，请在 API 配置中关闭 stream 模式。' };
    }
    // 检查截断
    if (rawText.trim().endsWith('...') || rawText.length < 50) {
      return { success: false, error: `API 返回了不完整的响应: ${rawText.slice(0, 200)}` };
    }
    return { success: false, error: `LLM 返回内容无法解析为 JSON`, rawPreview: rawText.slice(0, 300) };
  }

  const content = llmResponse?.choices?.[0]?.message?.content;
  if (!content) {
    // 检查是否有其他错误信息
    const finishReason = llmResponse?.choices?.[0]?.finish_reason;
    const hint = finishReason === 'length' ? ' (生成被截断，请减少输入的剧本长度)'
               : finishReason === 'content_filter' ? ' (内容被过滤)'
               : finishReason ? ` (finish_reason: ${finishReason})`
               : '';
    return { success: false, error: `LLM 未返回有效内容${hint}`, raw: JSON.stringify(llmResponse).slice(0, 500) };
  }

  // 提取 JSON
  const data = extractJson(content);
  if (!data) {
    return { success: false, error: 'LLM 返回的内容不是有效的 JSON 格式', rawContent: content.slice(0, 500) };
  }

  // L1 自动修复
  const warnings = [];
  const fixedData = autoFix(data, warnings);

  // L2 检查：是否有严重缺陷需要 LLM 重试
  const criticalIssues = [];
  if (fixedData.characters.length === 0) criticalIssues.push('缺少角色');
  if (fixedData.scenes.length === 0) criticalIssues.push('缺少场景');
  if (fixedData.chapters.length === 0) criticalIssues.push('缺少章节');

  if (criticalIssues.length > 0) {
    // 尝试让 LLM 补充缺失部分
    const fixMessages = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `请解析以下内容为 AVG 视觉小说项目 JSON：\n\n${script.trim()}` },
      { role: 'assistant', content: content },
      { role: 'user', content: `你返回的 JSON 有以下问题：${criticalIssues.join('、')}。请补充完整的 JSON，确保包含所有必需字段。只返回 JSON。` }
    ];

    try {
      const fixResponse = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({ model, messages: fixMessages, ...(isV4Model ? {} : { temperature: 0.3 }), max_tokens: 32768, stream: false }),
        signal: AbortSignal.timeout(180000)
      });
      if (fixResponse.ok) {
        const fixJson = await fixResponse.json();
        const fixContent = fixJson?.choices?.[0]?.message?.content;
        if (fixContent) {
          const retryData = extractJson(fixContent);
          if (retryData) {
            // 合并：用重试数据补全，但保留原始数据的有效部分
            if (fixedData.characters.length === 0 && retryData.characters?.length > 0) {
              fixedData.characters = retryData.characters;
              warnings.push('[AI重试] 已补充角色列表');
            }
            if (fixedData.scenes.length === 0 && retryData.scenes?.length > 0) {
              fixedData.scenes = retryData.scenes;
              warnings.push('[AI重试] 已补充场景列表');
            }
            if (fixedData.chapters.length === 0 && retryData.chapters?.length > 0) {
              fixedData.chapters = retryData.chapters;
              warnings.push('[AI重试] 已补充章节列表');
            }
          }
        }
      }
    } catch { /* 重试失败不影响主流程 */ }
  }

  // L3: 最终检查 — 标记仍无法修复的问题
  let l3Warnings = 0;
  if (fixedData.characters.length === 0) { l3Warnings++; warnings.push('[待完善] 无法解析出角色，请手动创建'); }
  if (fixedData.scenes.length === 0) { l3Warnings++; warnings.push('[待完善] 无法解析出场景，请手动创建'); }
  if (fixedData.chapters.length === 0) { l3Warnings++; warnings.push('[待完善] 无法解析出章节，请手动创建'); }

  // 清理多余字段、确保输出简洁
  const cleanData = {
    meta: fixedData.meta,
    characters: fixedData.characters.map(c => ({
      name: c.name, personality: c.personality || '', portraitPrompt: c.portraitPrompt || '', color: c.color || '#c8b888'
    })),
    scenes: fixedData.scenes.map(s => ({
      name: s.name, description: s.description || '', imagePrompt: s.imagePrompt || ''
    })),
    chapters: fixedData.chapters.map(ch => ({
      name: ch.name,
      beats: (ch.beats || []).map(b => {
        const beat = { type: b.type, prompt: b.prompt || '' };
        if (b.type === 'dialog') { beat.speaker = b.speaker; beat.emotion = b.emotion || 'neutral'; }
        if (b.type === 'choice') { beat.prompt = b.prompt || '请选择'; beat.options = (b.options || []).map(o => ({ text: o.text || '继续', goto: o.goto || '' })); }
        if (b.type === 'transition') beat.target = b.target || '';
        return beat;
      })
    }))
  };

  return {
    success: true,
    data: cleanData,
    warnings,
    stats: {
      characterCount: cleanData.characters.length,
      sceneCount: cleanData.scenes.length,
      chapterCount: cleanData.chapters.length,
      beatCount: cleanData.chapters.reduce((sum, ch) => sum + ch.beats.length, 0)
    }
  };
}

/**
 * 组装多轮编辑的上下文
 * @param {string} instruction - 用户的修改指令
 * @param {Object} projectData - 当前项目的完整 JSON
 * @param {Array} chatHistory - 历史对话 [{role, content}, ...]
 * @returns {Array} messages 数组
 */
export function buildEditMessages(instruction, projectData, chatHistory) {
  const systemMsg = `你是一个 AVG 视觉小说项目编辑助手。根据用户的修改要求，修改项目的 JSON 数据并返回完整结果。

## 当前项目数据
\`\`\`json
${JSON.stringify(projectData, null, 2)}
\`\`\`

## 规则
1. 只修改用户要求的部分，其他字段保持原样
2. 返回完整的项目 JSON（与上述结构相同）
3. 如果用户的修改涉及角色增删，同步更新所有 beat 中的 speaker 引用
4. 如果用户的修改涉及场景增删，同步更新所有 transition.target 引用
5. 不要返回任何解释文字，只返回 JSON`;

  return [
    { role: 'system', content: systemMsg },
    ...chatHistory.slice(-20), // 最近 20 条历史（约 10 轮对话）
    { role: 'user', content: instruction }
  ];
}
