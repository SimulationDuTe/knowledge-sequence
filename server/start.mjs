import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));

// 兼容 Node 18/20/22+ 的轻量 .env 读取（已有环境变量优先生效，不覆盖平台注入凭据）。
const envFile = resolve(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const raw = trimmed.slice(eq + 1).trim();
    const value = (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))
      ? raw.slice(1, -1) : raw;
    if (key && !(key in process.env)) process.env[key] = value;
  }
}

const bundled = resolve(root, 'dist/server/node.mjs');
const entry = existsSync(bundled) ? bundled : resolve(root, 'server/index.mjs');
await import(pathToFileURL(entry).href);
