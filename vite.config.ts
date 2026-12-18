import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const directoryProxy = {
  '/api/xiph': {
    target: 'https://dir.xiph.org',
    changeOrigin: true,
    secure: true,
    rewrite: (path: string) => path.replace(/^\/api\/xiph/, ''),
  },
}

export default defineConfig({
  plugins: [react()],
  server: { proxy: directoryProxy },
  preview: { proxy: directoryProxy },
  test: { environment: 'jsdom', setupFiles: './src/test/setup.ts' },
})
