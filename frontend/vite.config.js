import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:5000', '/socket.io': { target: 'http://127.0.0.1:5000', ws: true } } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/, priority: 20 },
            { name: 'chart-vendor', test: /node_modules[\\/](recharts|lightweight-charts|d3-[^\\/]+)[\\/]/, priority: 15, maxSize: 300_000 },
            { name: 'vendor', test: /node_modules[\\/]/, priority: 5, maxSize: 300_000 },
          ],
        },
      },
    },
  },
})
