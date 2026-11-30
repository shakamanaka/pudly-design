import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.PUDLY_PORT ?? '5174'}`,
        changeOrigin: true,
      },
      '/image-bank': {
        target: `http://127.0.0.1:${process.env.PUDLY_PORT ?? '5174'}`,
        changeOrigin: true,
      },
    },
  },
});
