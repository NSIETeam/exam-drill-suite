// 应用入口：初始化本机存储 → 渲染框架 → 路由
import * as store from './store.js'
import { $, esc, toast } from './util.js'
import { APP_NAME } from './config.js'

import { renderHome } from './views/home.js'
import { renderCatalog } from './views/catalog.js'
import { renderLesson } from './views/lesson.js'
import { renderPractice } from './views/practice.js'
import { renderWrongBook } from './views/wrongbook.js'
import { renderRecords } from './views/records.js'
import { renderRank } from './views/rank.js'
import { renderAdmin } from './views/admin.js'
import { renderProfile } from './views/profile.js'

const routes = [
  { path: /^\/?$/, title: '首页', render: renderHome, key: 'home' },
  { path: /^\/catalog$/, title: '讲次目录', render: renderCatalog, key: 'catalog' },
  { path: /^\/lesson\/([^/]+)\/(\d+)$/, title: '讲次详情', render: renderLesson, key: 'catalog' },
  { path: /^\/practice\/([^/]+)\/(\d+)$/, title: '线上刷题', render: renderPractice, key: 'catalog' },
  { path: /^\/wrongbook$/, title: '错题本', render: renderWrongBook, key: 'wrongbook' },
  { path: /^\/records$/, title: '练习记录', render: renderRecords, key: 'records' },
  { path: /^\/rank$/, title: '排行榜', render: renderRank, key: 'rank' },
  { path: /^\/admin$/, title: '题库管理', render: renderAdmin, key: 'admin' },
  { path: /^\/profile$/, title: '身份', render: renderProfile, key: 'profile' },
]

const NAV = [
  { key: 'home', label: '首页', href: '#/', icon: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z"/>' },
  { key: 'catalog', label: '讲次目录', href: '#/catalog', icon: '<path d="M6 3h9l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v6h6"/>' },
  { key: 'wrongbook', label: '错题本', href: '#/wrongbook', icon: '<path d="M4 5h16v14H4z"/><path d="M9 10l6 6M15 10l-6 6"/>' },
  { key: 'records', label: '练习记录', href: '#/records', icon: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 15l3-4 3 3 4-6"/>' },
  { key: 'rank', label: '排行榜', href: '#/rank', icon: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/><path d="M12 14v3M8 21h8M9 17h6l1 4H8l1-4z"/>' },
  { key: 'admin', label: '题库管理', href: '#/admin', icon: '<path d="M12 3l8 4v5c0 5-3.4 8.4-8 9-4.6-.6-8-4-8-9V7l8-4z"/>' },
]

function parseHash() {
  const raw = (location.hash || '#/').replace(/^#/, '') || '/'
  const [pathPart, queryPart] = raw.split('?')
  let path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`
  try {
    path = decodeURIComponent(path)
  } catch {
    /* 保留原样 */
  }
  const query = {}
  if (queryPart) {
    for (const [k, v] of new URLSearchParams(queryPart)) query[k] = v
  }
  return { path, query }
}

export function go(path) {
  location.hash = path.startsWith('#') ? path.slice(1) : path
}

export function currentQuery() {
  return parseHash().query
}

function renderNav(activeKey) {
  const nav = $('#nav')
  nav.innerHTML = NAV.map(
    (item) => `
      <button type="button" class="nav-item ${item.key === activeKey ? 'active' : ''}" data-href="${item.href}">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${item.icon}</svg>
        <span>${item.label}</span>
      </button>`,
  ).join('')
  nav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      go(btn.dataset.href)
      closeSidebar()
    })
  })
}

function renderUser() {
  const box = $('#user-card')
  const p = store.currentProfile()
  if (!p) {
    box.innerHTML = `<div class="avatar">?</div><div class="user-meta"><strong>未设置身份</strong><span>点这里创建</span></div>`
    box.style.cursor = 'pointer'
    box.onclick = () => go('/profile')
    return
  }
  box.style.cursor = 'pointer'
  box.onclick = () => go('/profile')
  box.innerHTML = `
    <div class="avatar">${esc(p.name.slice(0, 1))}</div>
    <div class="user-meta">
      <strong>${esc(p.name)}</strong>
      <span>${p.role === 'teacher' ? '老师' : '学生'} · ${esc(p.grade)}</span>
    </div>
    <button type="button" class="btn btn-ghost btn-sm" id="btn-switch">切换</button>`
  $('#btn-switch').addEventListener('click', (e) => {
    e.stopPropagation()
    go('/profile')
  })
}

function openSidebar() {
  $('#sidebar').classList.add('open')
  $('#scrim').classList.add('show')
}
function closeSidebar() {
  $('#sidebar').classList.remove('open')
  $('#scrim').classList.remove('show')
}

export function refreshShell() {
  renderUser()
}

export function setTopActions(html, handlers = {}) {
  const box = $('#topbar-actions')
  box.innerHTML = html
  for (const [id, fn] of Object.entries(handlers)) {
    const el = box.querySelector(`#${id}`)
    if (el) el.addEventListener('click', fn)
  }
}

// ---------- 弹窗 ----------
export function openModal({ title, body, foot = '', width = 720, onMount }) {
  const modal = $('#modal')
  const card = $('#modal-card')
  card.style.maxWidth = `${width}px`
  card.innerHTML = `
    <div class="modal-head"><span>${esc(title)}</span><span class="spacer"></span>
      <button type="button" class="btn btn-ghost btn-sm" id="modal-close">关闭</button></div>
    <div class="modal-body">${body}</div>
    ${foot ? `<div class="modal-foot">${foot}</div>` : ''}`
  modal.hidden = false
  card.querySelector('#modal-close').addEventListener('click', closeModal)
  onMount?.(card)
  return card
}

export function closeModal() {
  $('#modal').hidden = true
  $('#modal-card').innerHTML = ''
}

export function confirmDialog({ title, message, confirmText = '确定', danger = false }) {
  return new Promise((resolve) => {
    const card = openModal({
      title,
      width: 440,
      body: `<div style="font-size:14.5px;line-height:1.8">${message}</div>`,
      foot: `<button type="button" class="btn" id="m-cancel">取消</button>
             <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-dark'}" id="m-ok">${esc(confirmText)}</button>`,
    })
    const done = (v) => {
      closeModal()
      resolve(v)
    }
    card.querySelector('#m-cancel').addEventListener('click', () => done(false))
    card.querySelector('#m-ok').addEventListener('click', () => done(true))
  })
}

async function route() {
  const { path, query } = parseHash()
  const match = routes.find((r) => r.path.test(path))
  const view = $('#view')
  $('#topbar-actions').innerHTML = ''
  closeModal()

  if (!match) {
    view.innerHTML = `<div class="empty"><strong>页面不存在</strong><button class="btn" id="back-home">回首页</button></div>`
    view.querySelector('#back-home').addEventListener('click', () => go('/'))
    return
  }

  const params = (path.match(match.path) || []).slice(1)
  renderNav(match.key)
  $('#view-title').textContent = match.title
  view.innerHTML = `<div class="skeleton sk-row"></div><div class="skeleton sk-row"></div><div class="skeleton sk-row"></div>`

  try {
    await match.render(view, params, query)
  } catch (error) {
    console.error('[route]', error)
    view.innerHTML = `<div class="empty"><strong>页面加载失败</strong>${esc(error?.message || '请稍后重试')}</div>`
  }
  window.scrollTo({ top: 0 })
}

async function boot() {
  try {
    await store.init()
  } catch (err) {
    console.error('[boot:store]', err)
    throw new Error('本机存储不可用（可能是隐私模式），请换用普通窗口打开。')
  }

  $('#boot').hidden = true
  $('#app').hidden = false
  renderUser()

  $('#menu-btn').addEventListener('click', openSidebar)
  $('#scrim').addEventListener('click', closeSidebar)
  $('#modal').addEventListener('click', (e) => {
    if (e.target.id === 'modal') closeModal()
  })
  window.addEventListener('hashchange', route)
  await route()
}

boot().catch((err) => {
  console.error('[boot:fatal]', err)
  if (typeof window.__bootFail === 'function') {
    window.__bootFail(err?.message || `${APP_NAME}启动失败`)
  }
})
