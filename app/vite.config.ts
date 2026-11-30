import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const buildTime =
  process.env.BUILD_TIME && process.env.BUILD_TIME.trim().length > 0
    ? process.env.BUILD_TIME.trim()
    : new Date().toISOString()

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
})
