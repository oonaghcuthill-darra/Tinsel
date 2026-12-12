import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import recipe from './api/recipe'

// Vercel runs api/recipe.ts in production. This serves the same code locally.
const api = (): Plugin => ({
  name: 'tinsel-api',
  configureServer: (s) => void s.middlewares.use('/api/recipe', (req, res) => void recipe(req, res)),
  configurePreviewServer: (s) => void s.middlewares.use('/api/recipe', (req, res) => void recipe(req, res)),
})

export default defineConfig({
  plugins: [react(), api()],
})
