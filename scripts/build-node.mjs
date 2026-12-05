import { fileURLToPath } from 'node:url';
import { build } from 'vite';

// 将 Node 后端连同共享 TypeScript 规划/校验模块打成单一 ESM 产物，确保 Node 18/20/22/24 均可零依赖运行。
await build({
  configFile: false,
  ssr: { target: 'node', noExternal: true },
  build: {
    ssr: fileURLToPath(new URL('../server/index.mjs', import.meta.url)),
    outDir: fileURLToPath(new URL('../dist/server/', import.meta.url)),
    emptyOutDir: false,
    minify: false,
    rollupOptions: {
      external: [/^node:/],
      output: { entryFileNames: 'node.mjs' },
    },
  },
});
