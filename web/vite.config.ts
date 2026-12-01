import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In `npm run dev`, forward API calls to the Go server (go run ./cmd/server) so the UI stays same-origin.
const api = { target: 'http://localhost:8080', changeOrigin: true }

// The demo has no server to send headers, so its policy is a meta tag. 'wasm-unsafe-eval' lets it compile the WebAssembly.
const demoPolicy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'"
const demoCsp = {
  name: 'demo-csp',
  transformIndexHtml: (html: string) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${demoPolicy}" />`),
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'demo' && demoCsp],
  server: {
    port: 5173,
    proxy: { '/v1': api, '/health': api },
  },
}))
