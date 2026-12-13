#!/usr/bin/env node
// 把每个 app 组装成「自包含、可直接发布」的目录：dist/<app>/
//
// 为什么需要这一步：源码里三个 app 共用 shared/（样式、vendor、工具函数、PDF 解析、云端客户端）。
// 但发布时每个站点必须是独立根目录（微信登录只认发布域名、分享链接是根路径），
// 所以构建时把 shared/ 拷进每个 app，并把源码里的 ../../shared/ 改写成相对 dist/<app>/ 的正确深度。
//
// 零依赖、零打包：只做文件拷贝 + 路径改写，产物与源码逐字一致，浏览器直接跑 ES Module。
//
// 用法：node scripts/build.mjs [app名 ...]   不带参数 = 全部

import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const APPS = ['jinan-exam', 'jinan-mikao', 'gaosi-daoyin']
const TEXT_EXT = new Set(['.html', '.js', '.css'])
const SHARED_REF = /(?:\.\.\/)+shared\//g

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

function build(app) {
  const src = join(ROOT, 'apps', app)
  const dist = join(ROOT, 'dist', app)
  rmSync(dist, { recursive: true, force: true })
  mkdirSync(dist, { recursive: true })

  // 1) app 自己的代码
  cpSync(src, dist, { recursive: true })
  // 2) 共享层挂到 dist/<app>/shared
  cpSync(join(ROOT, 'shared'), join(dist, 'shared'), { recursive: true })

  // 3) 只改写 app 自己的文件里的 shared 引用（shared 内部的相对路径本来就自洽）
  let rewritten = 0
  for (const file of walk(dist)) {
    const rel = relative(dist, file)
    if (rel.split(sep)[0] === 'shared') continue
    if (!TEXT_EXT.has(extname(file))) continue
    const depth = dirname(rel) === '.' ? 0 : dirname(rel).split(sep).length
    const before = readFileSync(file, 'utf8')
    const after = before.replace(SHARED_REF, `${'../'.repeat(depth)}shared/`)
    if (after !== before) {
      writeFileSync(file, after)
      rewritten += 1
    }
  }

  const files = walk(dist)
  const bytes = files.reduce((sum, f) => sum + statSync(f).size, 0)
  console.log(`✓ ${app}: ${files.length} 个文件, ${(bytes / 1024 / 1024).toFixed(2)} MB, 改写路径 ${rewritten} 个文件`)
}

const targets = process.argv.slice(2)
const list = targets.length ? targets : APPS
for (const app of list) {
  if (!APPS.includes(app)) {
    console.error(`未知 app：${app}（可选：${APPS.join(' / ')}）`)
    process.exit(1)
  }
  build(app)
}
