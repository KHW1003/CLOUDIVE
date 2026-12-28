import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    // 배포할 때처럼 화면과 API 를 같은 주소로 쓴다.
    // changeOrigin 을 켜면 서버가 다른 주소에서 온 요청으로 보고 막는다
    proxy: {
      '/api': { target: process.env.API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: false },
    },
  },
  test: { environment: 'jsdom' },
})
