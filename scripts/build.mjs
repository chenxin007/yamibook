import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpSync, rmSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const outDir = resolve(root, 'dist');

// 清空输出目录
rmSync(outDir, { recursive: true, force: true });

// 公共构建配置：不压缩、单文件 IIFE、替换 process.env.NODE_ENV 避免浏览器运行时引用 process
const commonBuild = {
  outDir,
  emptyOutDir: false,
  minify: false,
  sourcemap: false,
};

// 1) 构建 background service worker（无 JSX，不需要 react 插件）
await build({
  root,
  configFile: false,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    ...commonBuild,
    rollupOptions: {
      input: resolve(root, 'src/background/index.ts'),
      output: {
        format: 'iife',
        name: 'YamiBookBackground',
        entryFileNames: 'background.js',
      },
    },
  },
});

// 2) 构建 content script（React 应用 + 内联样式，单文件 IIFE）
await build({
  root,
  configFile: false,
  logLevel: 'info',
  plugins: [react()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    ...commonBuild,
    rollupOptions: {
      input: resolve(root, 'src/content/index.tsx'),
      output: {
        format: 'iife',
        name: 'YamiBookContent',
        entryFileNames: 'content.js',
      },
    },
  },
});

// 3) 复制静态资源到 dist（manifest.json / 图标 / 国际化文案）
cpSync(resolve(root, 'manifest.json'), resolve(outDir, 'manifest.json'));
cpSync(resolve(root, 'icons'), resolve(outDir, 'icons'), { recursive: true });
cpSync(resolve(root, '_locales'), resolve(outDir, '_locales'), { recursive: true });

console.log('✅ 构建完成，加载目录：dist/');
