import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'dist', assetsInlineLimit: 8192 },
  server: { port: 5173 },
  preview: { port: 4173, strictPort: true },
})