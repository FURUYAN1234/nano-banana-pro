import { webSecurity } from './scripts/web-security.mjs';
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import process from 'node:process'
import { copyFile, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Some static hosts serve .mjs as application/octet-stream + nosniff. Keep
// the original modules for existing consumers and publish JS aliases for
// the browser workers, including their relative imports and the ORT loader.
export async function publishSvgWorkers(outDir) {
  const dir = join(outDir, 'svg-export')
  for (const folder of [dir, join(dir, 'runtime')]) {
    const names = await readdir(folder)
    for (const name of names.filter(n => n.endsWith('.mjs'))) {
      const alias = name.slice(0, -4) + '.js'
      if (names.includes(alias)) throw new Error('Duplicate SVG worker module: ' + alias)
      const source = join(folder, name)
      const target = join(folder, alias)
      if (folder !== dir) {
        await copyFile(source, target)
      } else {
        const body = await readFile(source, 'utf8')
        await writeFile(target, body.replace(/\.mjs(?=['"])/g, '.js'))
      }
    }
  }
}

const svgWorkerAssets = {
  name: 'svg-export-browser-modules',
  apply: 'build',
  writeBundle({dir}) { return publishSvgWorkers(dir) },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [webSecurity({ allowMicrophone: true, connectSources: ["https://api.openai.com","https://generativelanguage.googleapis.com","https://api.codetabs.com","https://*.blob.core.windows.net"] }), react(), svgWorkerAssets],
  base: './',
  server: {
    // SSRテストでは再帰監視を省き、通常の開発時は自動更新を保つ。
    watch: process.env.NODE_TEST_CONTEXT ? null : undefined,
    port: 5173,
    strictPort: true,
    // ローカル開発時にブラウザのOriginヘッダーでAPIキーが拒否される問題を回避
    // 本番ビルド（GitHub Pages等）では使用されない
    proxy: {
      '/gemini-api': {
        target: 'https://generativelanguage.googleapis.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/gemini-api/, ''),
      },
    },
  },
})
