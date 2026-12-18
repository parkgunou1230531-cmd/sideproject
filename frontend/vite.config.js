import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // 프록시: React(5173)가 /api로 보낸 요청을 Flask(5050)에 대신 전달
    // → 브라우저 입장에서는 같은 주소라서 로그인 출입증(쿠키)이 그대로 붙음
    proxy: {
      '/api': 'http://127.0.0.1:5050',
    },
  },
})