import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const dist = new URL('../dist/', import.meta.url);
const publicAssets = await readdir(new URL('assets/', dist));
const keys = ['index.html', ...publicAssets.map(name => `assets/${name}`)];
const assets = Object.fromEntries(await Promise.all(keys.map(async key => [
  key === 'index.html' ? '/' : `/${key}`,
  await readFile(new URL(key, dist), 'utf8'),
])));

// 预览的静态资源较小，打入同一个 Worker，运行时无需另外配置资源绑定。
await build({
  configFile: false,
  ssr: { target: 'webworker' },
  plugins: [{
    name: 'knowledge-sequence-site-assets',
    resolveId: id => id === 'virtual:knowledge-sequence-assets' ? '\0knowledge-sequence-assets' : null,
    load: id => id === '\0knowledge-sequence-assets' ? `export default ${JSON.stringify(assets)};` : null,
  }],
  build: {
    ssr: fileURLToPath(new URL('../server/worker.mjs', import.meta.url)),
    outDir: fileURLToPath(new URL('server/', dist)),
    emptyOutDir: true,
    minify: true,
    rollupOptions: { output: { entryFileNames: 'index.js' } },
  },
});
