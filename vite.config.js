import { createReadStream, existsSync } from 'node:fs'
import { cp, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

/**
 * Keeps the canonical dataset in ./data and mirrors it into dist/data on build.
 * During `vite dev`, /data/*.json is served straight from the repository so no
 * duplicate copy needs to be maintained.
 */
function dataAssetsPlugin() {
  const dataRoot = path.resolve(rootDir, 'data') + path.sep

  return {
    name: 'grab-stars-data-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url || '').split('?')[0]
        if (!rawUrl.startsWith('/data/')) return next()
        let target
        try {
          target = path.resolve(rootDir, '.' + decodeURIComponent(rawUrl))
        } catch {
          res.statusCode = 400
          res.end('Bad request')
          return
        }
        if (!target.startsWith(dataRoot)) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        if (!existsSync(target)) return next()
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        createReadStream(target).pipe(res)
      })
    },
    async closeBundle() {
      const source = path.resolve(rootDir, 'data')
      const destination = path.resolve(rootDir, 'dist', 'data')
      if (existsSync(source)) {
        await mkdir(destination, { recursive: true })
        await cp(source, destination, { recursive: true })
      }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [vue(), dataAssetsPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'node',
    include: ['tests/frontend/**/*.test.js'],
  },
})
