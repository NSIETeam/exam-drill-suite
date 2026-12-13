// 首页：年级入口 + 我的学习情况 + 最近练习
import * as store from '../store.js'
import { GRADES, lessonsOf } from '../data/catalog.js'
import { esc, formatDate, formatDuration } from '../util.js'
import { go } from '../app.js'

export async function renderHome(view) {
  const profile = store.currentProfile()
  const totals = store.gradeTotals()
  const stats = profile ? store.profileStats(profile.id) : null
  const allQ = store.allQuestions().length

  const gradeCards = GRADES.map((g) => {
    const row = totals[g] || { total: 0, lessons: 0 }
    const lessons = lessonsOf(g).filter((l) => !l.special).length
    return `
      <button type="button" class="entry-card" data-grade="${esc(g)}">
        <div class="entry-name">${esc(g)}</div>
        <div class="entry-brief">${lessons} 讲 · 兴趣 / 拓展 / 超越三篇</div>
        <div class="entry-count"><b>${row.total}</b>题已录入</div>
      </button>`
  }).join('')

  view.innerHTML = `
    <section class="hero">
      <div>
        <h1>高思竞赛数学导引 · 三到六年级</h1>
        <p>每讲分兴趣篇、拓展篇、超越篇，由浅入深。线上刷题自动收错题，排行榜记录积分和进步。</p>
      </div>
      <div class="hero-actions">
        <button type="button" class="btn btn-dark btn-lg" id="go-catalog">进入讲次目录</button>
        <button type="button" class="btn btn-lg" id="go-wrong">我的错题本</button>
        <button type="button" class="btn btn-lg" id="go-rank">排行榜</button>
      </div>
    </section>

    <div class="stat-grid">
      <div class="card stat"><span>题库总量</span><strong>${allQ} <small style="font-size:13px;font-weight:500;color:var(--muted)">题</small></strong></div>
      <div class="card stat"><span>我的练习</span><strong>${stats ? stats.sessions : 0} <small style="font-size:13px;font-weight:500;color:var(--muted)">次</small></strong></div>
      <div class="card stat"><span>正确率</span><strong>${stats?.accuracy === null || !stats ? '—' : `${stats.accuracy}%`}</strong></div>
      <div class="card stat"><span>待攻克错题</span><strong>${stats ? stats.wrong : 0}</strong></div>
    </div>


    <h2 class="section-title">选择年级 <small>每册 24 讲，按讲刷题</small></h2>
    <div class="entry-grid">${gradeCards}</div>

    ${
      stats?.last
        ? `<h2 class="section-title">上次练习</h2>
           <div class="card card-pad" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
             <div style="flex:1;min-width:200px">
               <div style="font-weight:600">${esc(stats.last.grade)} 第 ${stats.last.lessonNo} 讲 · ${esc((stats.last.sections || []).join(' / ') || '整讲')}</div>
               <div style="font-size:13px;color:var(--muted)">
                 ${formatDate(stats.last.createdAt)} · ${stats.last.correct}/${stats.last.total} 题正确 · 用时 ${formatDuration(stats.last.durationSec)}
               </div>
             </div>
             <button type="button" class="btn" id="go-records">全部记录</button>
           </div>`
        : ''
    }

    ${
      allQ === 0
        ? `<div class="notice" style="margin-top:18px">
             <strong>题库还是空的。</strong>这套系统不带书里的题目，需要你把《导引》的页面传进来：
             到「题库管理」上传 PDF 或扫描图片，按提示让 AI 拆题，校对后入库。
             <button type="button" class="btn btn-sm btn-dark" id="go-admin" style="margin-left:8px">去题库管理</button>
           </div>`
        : ''
    }`

  view.querySelector('#go-catalog').addEventListener('click', () => go('/catalog'))
  view.querySelector('#go-wrong').addEventListener('click', () => go('/wrongbook'))
  view.querySelector('#go-rank').addEventListener('click', () => go('/rank'))
  view.querySelector('#go-records')?.addEventListener('click', () => go('/records'))
  view.querySelector('#go-admin')?.addEventListener('click', () => go('/admin'))

  view.querySelectorAll('[data-grade]').forEach((btn) =>
    btn.addEventListener('click', () => go(`/catalog?grade=${encodeURIComponent(btn.dataset.grade)}`)),
  )

}
