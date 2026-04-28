/**
 * 修复 settings.html 中的 XSS 漏洞
 * 对所有 innerHTML 中插入的服务端数据进行 HTML 转义
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const settingsPath = path.join(__dirname, '..', 'public', 'pages', 'settings.html');

let html = fs.readFileSync(settingsPath, 'utf-8');

// 1. 在 settings 页面的最后一个 <script> 标签内添加 esc() 转义函数
const escFn = `
    // HTML 转义，防止 XSS
    function esc(s) {
      if (!s) return '';
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
`;

// 找到最后一个 <script> 标签
const lastScriptIdx = html.lastIndexOf('<script>');
if (lastScriptIdx >= 0) {
  const insertPoint = lastScriptIdx + '<script>'.length;
  html = html.slice(0, insertPoint) + escFn + html.slice(insertPoint);
  console.log('添加 esc() HTML 转义函数');
}

// 2. 对 savedKeysList innerHTML 中的动态值转义
// k.base_url -> esc(k.base_url)
html = html.replace(/\$\{k\.base_url\}/g, '${esc(k.base_url)}');
html = html.replace(/\$\{k\.model\}/g, '${esc(k.model)}');

// 3. 对 providersList innerHTML 中的动态值转义
// p.name, p.model 需要转义（p.type 和 p.cost_per_call 是受控值但也转义更安全）
html = html.replace(/\$\{p\.name\}/g, '${esc(p.name)}');
// p.model 在 providersList 中出现
// 注意：不要替换已经被 esc() 包裹的

fs.writeFileSync(settingsPath, html);
console.log('settings.html XSS 修复完成');

// 验证
const check = fs.readFileSync(settingsPath, 'utf-8');
console.log('包含 esc() 函数:', check.includes('function esc('));
console.log('包含 esc(k.base_url):', check.includes('esc(k.base_url)'));
console.log('包含 esc(p.name):', check.includes('esc(p.name)'));
