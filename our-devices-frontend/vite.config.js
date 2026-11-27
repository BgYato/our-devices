import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from "@tailwindcss/vite";
import process from 'node:process'

// En desarrollo, las rutas de la API se reenvían al backend como hace nginx en producción,
// así el frontend funciona sin configurar VITE_API_URL.
const API_PATHS = '^/(auth|users|devices|device-specs|device-types|device-logs)(/|$)';
const apiTarget = process.env.API_PROXY_TARGET || 'http://localhost:8080';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss()
  ],
  server: {
    proxy: {
      [API_PATHS]: { target: apiTarget, changeOrigin: true },
    },
  },
})
