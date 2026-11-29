import { defineConfig } from 'vite';

// GitHub Pages のプロジェクトページは /keito-hodoki/ 配下。本番ビルドだけベースパスを付ける。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/keito-hodoki/' : '/',
}));
