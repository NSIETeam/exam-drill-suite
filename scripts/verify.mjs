#!/usr/bin/env node
// 静态自检：确认每个 app 的 HTML 资源引用、ES Module import、import.meta.url 里的路径都真实存在。
// 不需要浏览器，秒级跑完；改动共享层之后先跑这个，再跑 smoke.py。
//
// 用法：node scripts/verify.mjs [app名 ...]

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const APPS = ['jinan-exam', 'jinan-mikao', 'gaosi-daoyin']
const TEXT_EXT = new Set(['.html', '.js', '.css'])

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

// 找出文件里所有相对路径引用
function refsOf(file, text) {
  const refs = []
  const ext = extname(file)
  if (ext === '.html') {
    for (const m of text.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/g)) refs.push(m[1])
  }
  if (ext === '.js') {
    for (const m of text.matchAll(/(?:^|[\s;])(?:import|export)[\s\S]{0,200}?from\s*['"]([^"']+)['"]/g)) refs.push(m[1])
    for (const m of text.matchAll(/import\s*\(\s*['"]([^"']+)['"]\s*\)/g)) refs.push(m[1])
    for (const m of text.matchAll(/import\s*['"]([^"']+)['"]/g)) refs.push(m[1])
    for (const m of text.matchAll(/new URL\(\s*['"]([^"']+)['"]\s*,\s*import\.meta\.url\s*\)/g)) refs.push(m[1])
  }
  if (ext === '.css') {
    for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) refs.push(m[1])
  }
  return refs.filter((r) => r.startsWith('./') || r.startsWith('../'))
}

function checkDir(base) {
  const problems = []
  let checked = 0
  for (const file of walk(base)) {    if (!TEXT_EXT.has(extname(file))) continue
    const text = readFileSync(file, 'utf8')
    for (const ref of refsOf(file, text)) {
      checked += 1
      const target = resolve(dirname(file), ref.split('?')[0].split('#')[0])
      if (!existsSync(target)) problems.push(`${relative(ROOT, file)} → ${ref}`)
    }
  }
  return { checked, problems }
}

const targets = process.argv.slice(2)
const list = targets.length ? targets : APPS
let failed = false

function report(label, base) {
  const { checked, problems } = checkDir(base)
  if (problems.length) {
    failed = true
    console.log(`✗ ${label}: ${problems.length} 个断链（共检查 ${checked} 处）`)
    for (const p of problems) console.log(`   ${p}`)
  } else {
    console.log(`✓ ${label}: ${checked} 处引用全部可解析`)
  }
}

for (const app of list) {
  report(`${app}（源码）`, join(ROOT, 'apps', app))
  const dist = join(ROOT, 'dist', app)
  if (existsSync(dist)) report(`${app}（dist）`, dist)
}
process.exit(failed ? 1 : 0)
