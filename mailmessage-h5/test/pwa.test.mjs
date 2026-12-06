import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('入口页声明 iPhone 主屏幕安装所需的相对路径与元信息', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8')

  assert.match(html, /<link\s+rel="manifest"\s+href="\.\/manifest\.webmanifest"\s*\/>/)
  assert.match(html, /<link\s+rel="apple-touch-icon"\s+href="\.\/apple-touch-icon\.png"\s*\/>/)
  assert.match(html, /<meta\s+name="apple-mobile-web-app-capable"\s+content="yes"\s*\/>/)
  assert.match(html, /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="default"\s*\/>/)
  assert.match(html, /<meta\s+name="apple-mobile-web-app-title"\s+content="邮信"\s*\/>/)
  assert.match(html, /<meta\s+name="theme-color"\s+content="#07824F"\s*\/>/)
})

test('manifest 使用相对路径并引用正确尺寸的 PNG 图标', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'public', 'manifest.webmanifest'), 'utf8'))
  const expectedIcons = [
    ['icon-192.png', 192],
    ['icon-512.png', 512],
  ]

  assert.equal(manifest.start_url, './')
  assert.equal(manifest.scope, './')
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.background_color, '#F3F1EA')
  assert.equal(manifest.theme_color, '#07824F')
  assert.deepEqual(manifest.icons.map(icon => [icon.src.replace(/^\.\//, ''), icon.sizes]), expectedIcons.map(([src, size]) => [src, `${size}x${size}`]))

  for (const [name, size] of [...expectedIcons, ['apple-touch-icon.png', 180]]) {
    const png = readFileSync(join(ROOT, 'public', name))
    assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG')
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
  }
})

test('构建产物包含可托管安装的 manifest、入口元信息与图标', () => {
  const dist = join(ROOT, 'dist')
  const html = readFileSync(join(dist, 'index.html'), 'utf8')

  assert.match(html, /href="\.\/manifest\.webmanifest"/)
  assert.match(html, /href="\.\/apple-touch-icon\.png"/)
  assert.match(html, /name="apple-mobile-web-app-capable"\s+content="yes"/)
  assert.ok(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8').includes('"display": "standalone"'))
  for (const name of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
    assert.equal(readFileSync(join(dist, name)).subarray(1, 4).toString('ascii'), 'PNG')
  }
})
