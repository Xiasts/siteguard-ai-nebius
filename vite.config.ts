import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api/nebius': {
        target: 'https://api.tokenfactory.nebius.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/nebius/, ''),
      },
      '/api/bigmodel': {
        target: 'https://open.bigmodel.cn',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/bigmodel/, ''),
      },
    },
  },
});
