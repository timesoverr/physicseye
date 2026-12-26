import { build } from 'esbuild'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
// A release build regenerates the only embedded video from public equations.
const sample = process.argv.includes('--sample')
if (sample) execFileSync(process.execPath, ['scripts/sample.mjs', '--verify'], { stdio: 'inherit' })
const bundle = await build({
  entryPoints: ['src/app.js'],
  target: 'es2022',
  bundle: true,
  define: {
    __LAB_CLIP__: JSON.stringify(sample ? readFileSync('dist/marker.webm').toString('base64') : ''),
  },
  legalComments: 'inline',
  write: false,
  minify: true,
  format: 'iife',
})
const read = (f) => readFileSync(f, 'utf8')
const html = read('index.html')
  .replace(
    '<link rel="stylesheet" href="src/style.css">',
    () => '<style>' + read('src/style.css') + '</style>',
  )
  .replace(
    '<script type="module" src="src/app.js"></script>',
    () =>
      '<script>' + bundle.outputFiles[0].text.replaceAll(/<\\?\/script/gi, '<\\/script') + '</script>',
  )
mkdirSync('dist', { recursive: true })
for (const file of ['dist/index.html', 'dist/PhysicsEye.html']) writeFileSync(file, html)
console.log('PhysicsEye • offline build', Buffer.byteLength(html), 'bytes')
