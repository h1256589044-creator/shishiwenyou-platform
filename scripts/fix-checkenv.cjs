/**
 * 修复 checkEnv 函数中的跨行字符串语法错误
 */
const fs = require('fs');
const path = require('path');

const serverPath = path.join(__dirname, '..', 'server.js');
const lines = fs.readFileSync(serverPath, 'utf-8').split('\n');

// 找到 checkEnv 函数的起始行
let startIdx = -1;
let endIdx = -1;

for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('function checkEnv()')) {
    startIdx = i;
    // 找到函数结束的 }（独立一行的）
    let braceCount = 0;
    for (let j = i; j < lines.length; j++) {
      const line = lines[j];
      for (const ch of line) {
        if (ch === '{') braceCount++;
        if (ch === '}') braceCount--;
      }
      if (braceCount === 0 && j > i) {
        endIdx = j;
        break;
      }
    }
    break;
  }
}

if (startIdx < 0 || endIdx < 0) {
  console.log('找不到 checkEnv 函数');
  process.exit(1);
}

console.log('找到 checkEnv 函数: 行', startIdx + 1, '到', endIdx + 1);

// 替换整个函数
const newFn = [
  'function checkEnv() {',
  '  const warnings = [];',
  '  if (!process.env.JWT_SECRET) warnings.push("JWT_SECRET not set, using default (insecure)");',
  '  if (!process.env.ADMIN_USERNAME) warnings.push("ADMIN_USERNAME not set, using default");',
  '  if (!process.env.ADMIN_PASSWORD) warnings.push("ADMIN_PASSWORD not set, using default");',
  '  if (warnings.length > 0) {',
  '    console.warn("\\n  Security warnings:");',
  '    warnings.forEach(w => console.warn("    - " + w));',
  '    console.warn("    Please configure these in .env file\\n");',
  '  }',
  '}'
];

lines.splice(startIdx, endIdx - startIdx + 1, ...newFn);
fs.writeFileSync(serverPath, lines.join('\n'));

console.log('checkEnv 函数已修复');

// 验证
const check = fs.readFileSync(serverPath, 'utf-8');
const checkLines = check.split('\n');
for (let i = 0; i < checkLines.length; i++) {
  if (checkLines[i].includes('function checkEnv')) {
    for (let j = i; j < i + 15; j++) {
      console.log('行', j + 1, ':', checkLines[j]);
    }
    break;
  }
}
