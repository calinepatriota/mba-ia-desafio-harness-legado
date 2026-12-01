import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// A porta vem de WEB_PORT (web/.env.local, gravado pelo `npm run up` com a porta desta cópia).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, '')
  return {
    plugins: [react()],
    server: {
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
    },
  }
})
