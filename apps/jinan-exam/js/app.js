// 应用入口：会话恢复 → 渲染框架 → 路由
import { cloud, state } from './cloud.js'
import { restoreAuth, watchAuth, signOut } from './auth.js'
import { refreshAdminFlag, touchProfile } from './api.js'
import { $, esc, toast } from './util.js'

import { renderHome } from './views/home.js'
import { renderPapers } from './views/papers.js'
import { renderPaperDetail } from './views/paperDetail.js'
import { renderPractice } from './views/practice.js'
import { renderWrongBook } from './views/wrongbook.js'
import { renderRecords } from './views/records.js'
import { renderRank } from './views/rank.js'
import { renderAdmin } from './views/admin.js'
import { renderLogin } from './views/login.js'

const routes = [
  { path: /^\/?$/, title: '首页', render: renderHome, auth: false },
  { path: /^\/papers$/, title: '真题库', render: renderPapers, auth: false },
  { path: /^\/paper\/(\d+)$/, title: '试卷详情', render: renderPaperDetail, auth: false },
  { path: /^\/practice\/(\d+)$/, title: '线上刷题', render: renderPractice },
  { path: /^\/wrongbook$/, title: '错题本', render: renderWrongBook },
  { path: /^\/records$/, title: '练习记录', render: renderRecords },
  { path: /^\/rank$/, title: '排行榜', render: renderRank },
  { path: /^\/admin$/, title: '题库管理', render: renderAdmin, auth: true },
  { path: /^\/login$/, title: '登录', render: renderLogin, auth: false },
]

const NAV = [
  { key: 'home', label: '首页', href: '#/', icon: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z"/>' },
  { key: 'papers', label: '真题库', href: '#/papers', icon: '<path d="M6 3h9l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v6h6"/>' },
  { key: 'wrongbook', label: '错题本', href: '#/wrongbook', icon: '<path d="M4 5h16v14H4z"/><path d="M9 10l6 6M15 10l-6 6"/>' },
  { key: 'records', label: '练习记录', href: '#/records', icon: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="M8 15l3-4 3 3 4-6"/>' },
  { key: 'rank', label: '排行榜', href: '#/rank', icon: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v2a3 3 0 0 0 3 3"/><path d="M17 6h3v2a3 3 0 0 1-3 3"/>' },
  { key: 'admin', label: '题库管理', href: '#/admin', icon: '<path d="M12 3l8 4v5c0 5-3.4 8.4-8 9-4.6-.6-8-4-8-9V7l8-4z"/>' },
]

let pendingRedirect = null

function currentPath() {
  const hash = location.hash || '#/'
  const raw = (hash.replace(/^#/, '') || '/').split('?')[0]
  return raw.startsWith('/') ? raw : `/${raw}`
}

// 解析 hash 里的查询参数，例如 #/papers?stage=初中
function currentQuery() {
  const hash = location.hash || ''
  const idx = hash.indexOf('?')
  if (idx === -1) return new URLSearchParams()
  return new URLSearchParams(hash.slice(idx + 1))
}

export function go(path) {
  location.hash = path
}

function renderNav(activeKey) {
  const nav = $('#nav')
  const items = NAV.slice()
  nav.innerHTML = items
    .map(
      (item) => `
      <button type="button" class="nav-item ${item.key === activeKey ? 'active' : ''}" data-href="${item.href}">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${item.icon}</svg>
        <span>${item.label}</span>
      </button>`,
    )
    .join('')
  nav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      go(btn.dataset.href)
      closeSidebar()
    })
  })
}

function renderUser() {
  const box = $('#user-card')
  const user = state.user
  if (!user) {
    box.innerHTML = `
      <div class="avatar">?</div>
      <div class="user-meta"><strong>试玩中</strong><span>不登录也能刷题</span></div>
      <button type="button" class="btn btn-sm" id="btn-login">登录</button>`
    $('#btn-login').addEventListener('click', () => go('/login'))
    return
  }
  const name = user.name || '同学'
  const initial = name.slice(0, 1)
  box.innerHTML = `
    ${user.avatarUrl ? `<div class="avatar"><img src="${esc(user.avatarUrl)}" alt=""></div>` : `<div class="avatar">${esc(initial)}</div>`}
    <div class="user-meta">
      <strong>${esc(name)}</strong>
      <span>${state.isAdmin ? '管理员' : '学生'}</span>
    </div>
    <button type="button" class="btn btn-ghost btn-sm" id="btn-logout">退出</button>`
  $('#btn-logout').addEventListener('click', async () => {
    await signOut()
    await refreshAdminFlag()
    renderUser()
    toast('已退出登录')
    go('/')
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

async function route() {
  const path = currentPath()
  const match = routes.find((r) => r.path.test(path))
  const view = $('#view')
  $('#topbar-actions').innerHTML = ''

  if (!match) {
    view.innerHTML = `<div class="empty"><strong>页面不存在</strong>返回首页看看</div>`
    return
  }

  if (match.auth && !state.user) {
    pendingRedirect = path
    renderNav('')
    $('#view-title').textContent = '登录'
    await renderLogin(view, { redirect: path })
    return
  }

  const params = (path.match(match.path) || []).slice(1)
  const activeKey =
    path.startsWith('/papers') || path.startsWith('/paper/')
      ? 'papers'
      : path.startsWith('/wrongbook')
        ? 'wrongbook'
        : path.startsWith('/records')
          ? 'records'
          : path.startsWith('/admin')
            ? 'admin'
            : path === '/'
              ? 'home'
              : ''
  renderNav(activeKey)
  $('#view-title').textContent = match.title
  view.innerHTML = `<div class="skeleton sk-row"></div><div class="skeleton sk-row"></div><div class="skeleton sk-row"></div>`

  try {
    await match.render(view, params, currentQuery())
  } catch (error) {
    console.error('[route]', error)
    view.innerHTML = `<div class="empty"><strong>加载失败</strong>${esc(error?.message || '请稍后重试')}</div>`
  }
  window.scrollTo({ top: 0 })
}

export function setTopActions(html, handlers = {}) {
  const box = $('#topbar-actions')
  box.innerHTML = html
  for (const [id, fn] of Object.entries(handlers)) {
    const el = box.querySelector(`#${id}`)
    if (el) el.addEventListener('click', fn)
  }
}

export function getPendingRedirect() {
  const target = pendingRedirect
  pendingRedirect = null
  return target
}

export function refreshShell() {
  renderUser()
  renderNav('')
}

// 会话恢复最多等这么久，超时就按未登录继续，避免卡在启动页
function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ])
}

async function boot() {
  const bootText = $('#boot-text')
  try {
    const { session, error } = await withTimeout(restoreAuth(), 8000, {
      session: null,
      error: null,
      timedOut: true,
    })
    if (error) {
      toast(error.message || '登录失败，请重试', 'error')
    }
    state.user = session?.user ?? null
    if (state.user) {
      try {
        await withTimeout(refreshAdminFlag(), 6000, false)
      } catch {
        state.isAdmin = false
      }
      // 登记到 profiles，后台配置里才能按账号授权管理员
      touchProfile(state.user.name)
    }
  } catch (err) {
    // 登录态拿不到不影响浏览题库，降级为未登录继续渲染
    console.error('[boot]', err)
    state.user = null
    state.isAdmin = false
  }

  try {
    watchAuth((event) => {
      if (event === 'SIGNED_OUT') {
        state.user = null
        state.isAdmin = false
      }
      refreshShell()
    })
  } catch (err) {
    console.error('[watchAuth]', err)
  }

  $('#boot').hidden = true
  $('#app').hidden = false
  renderUser()

  $('#menu-btn').addEventListener('click', openSidebar)
  $('#scrim').addEventListener('click', closeSidebar)
  window.addEventListener('hashchange', route)
  try {
    await route()
  } catch (err) {
    console.error('[route:boot]', err)
    bootText.textContent = '页面加载失败，请刷新重试。'
  }
}

boot().catch((err) => {
  console.error('[boot:fatal]', err)
  if (typeof window.__bootFail === 'function') {
    window.__bootFail(err?.message || '应用启动失败')
  }
})
