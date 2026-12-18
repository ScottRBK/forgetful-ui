import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { checkoutIdentityPlugin, resolveDevServerAddress } from './uiAddress'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = (env.FORGETFUL_API_URL || 'http://127.0.0.1:8022').replace(/\/+$/, '')
  // Only the dev server binds a socket: build/preview must not fail on a
  // hostile dev-address value they will never use.
  const { host, port } =
    command === 'serve' ? resolveDevServerAddress(mode) : { host: '127.0.0.1', port: 5174 }
  const proxy = {
    '/api': { target, changeOrigin: false },
    '/health': { target, changeOrigin: false },
    '/.well-known': { target, changeOrigin: false },
  }

  return {
    base: './',
    plugins: [react(), tailwindcss(), checkoutIdentityPlugin()],
    server: {
      host,
      port,
      strictPort: true,
      proxy,
    },
    preview: {
      host: '127.0.0.1',
      port: 4174,
      strictPort: true,
      proxy,
    },
    build: {
      outDir: 'dist',
    },
  }
})
