// 练习记录：每次提交的讲次、篇章、正确率、用时
import * as store from '../store.js'
import { getLesson } from '../data/catalog.js'
import { esc, formatDate, formatDuration } from '../util.js'
import { go } from '../app.js'

const MODE_LABEL = {
  practice: '自主练习',
  retry: '错题重做',
}

export async function renderRecords(view) {
  const profile = store.currentProfile()
  if (!profile) {
    view.innerHTML = `<div class="empty"><strong>请先设置身份</strong><button class="btn" id="go-profile">去设置</button></div>`
    view.querySelector('#go-profile').addEventListener('click', () => go('/profile'))
    return
  }

  const sessions = store.listSessions(profile.id, 200)
  const totalQ = sessions.reduce((a, s) => a + (s.total || 0), 0)
  const totalRight = sessions.reduce((a, s) => a + (s.correct || 0), 0)
  const totalTime = sessions.reduce((a, s) => a + (s.durationSec || 0), 0)

  // 按讲次汇总：刷过哪些讲、每讲正确率
  const byLesson = new Map()
  for (const s of sessions) {
    if (s.mode === 'retry') continue
    const key = s.lessonKey
    const row = byLesson.get(key) || { key, grade: s.grade, lessonNo: s.lessonNo, total: 0, correct: 0, times: 0 }
    row.total += s.total || 0
    row.correct += s.correct || 0
    row.times += 1
    byLesson.set(key, row)
  }
  const lessonRows = Array.from(byLesson.values()).sort((a, b) => b.times - a.times).slice(0, 12)

  view.innerHTML = `
    <div class="stat-grid">
      <div class="card stat"><span>练习次数</span><strong>${sessions.length}</strong></div>
      <div class="card stat"><span>累计已判题</span><strong>${totalQ}</strong></div>
      <div class="card stat"><span>总正确率</span><strong>${totalQ ? `${Math.round((totalRight / totalQ) * 100)}%` : '—'}</strong></div>
      <div class="card stat"><span>累计用时</span><strong style="font-size:19px">${formatDuration(totalTime)}</strong></div>
    </div>

    ${
      lessonRows.length
        ? `<h2 class="section-title">各讲正确率 <small>按练习次数排序</small></h2>
           <div class="card card-pad">
             ${lessonRows
               .map((r) => {
                 const lesson = getLesson(r.grade, r.lessonNo)
                 const rate = r.total ? Math.round((r.correct / r.total) * 100) : 0
                 return `
                   <div class="bar-row">
                     <span class="name" title="${esc(r.grade)} 第 ${r.lessonNo} 讲">${esc(r.grade.slice(0, 2))}·第${r.lessonNo}讲</span>
                     <span class="track"><i class="${rate < 60 ? 'bad' : rate >= 85 ? 'ok' : ''}" style="width:${rate}%"></i></span>
                     <span class="val">${r.total ? `${rate}%` : '—'} · ${r.times}次</span>
                   </div>`
               })
               .join('')}
             <div class="hint" style="margin-top:8px">讲次名：${lessonRows
               .slice(0, 6)
               .map((r) => `第${r.lessonNo}讲 ${esc(getLesson(r.grade, r.lessonNo)?.title || '')}`)
               .join('、')}${lessonRows.length > 6 ? ' 等' : ''}</div>
           </div>`
        : ''
    }

    <h2 class="section-title">全部记录</h2>
    <div class="card">
      ${
        sessions.length
          ? sessions
              .map((s) => {
                const rate = s.total ? Math.round((s.correct / s.total) * 100) : 0
                const lesson = getLesson(s.grade, s.lessonNo)
                return `
                <div class="paper-row">
                  <div class="paper-year">
                    <strong>${s.total ? `${rate}%` : '—'}</strong>
                    <span>${formatDate(s.createdAt).slice(5)}</span>
                  </div>
                  <div class="paper-main">
                    <div class="paper-title">${esc(s.grade)} 第 ${s.lessonNo} 讲 ${esc(lesson?.title || '')}</div>
                    <div class="paper-meta">
                      <span>${MODE_LABEL[s.mode] || '练习'}</span>
                      <span>${esc((s.sections || []).join(' / ') || '整讲')}</span>
                      <span>${s.total ? `${s.correct}/${s.total} 题正确` : '未自评'}</span>
                      <span>用时 ${formatDuration(s.durationSec)}</span>
                    </div>
                  </div>
                  <div class="paper-actions">
                    <button type="button" class="btn btn-sm" data-again="${s.id}">再刷一次</button>
                  </div>
                </div>`
              })
              .join('')
          : `<div class="empty"><strong>还没有练习记录</strong>到讲次目录里挑一讲开始刷题。</div>`
      }
    </div>`

  view.querySelectorAll('[data-again]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const s = store.getSession(btn.dataset.again)
      if (!s) return
      const q = (s.sections || []).length === 1 ? `?section=${encodeURIComponent(s.sections[0])}` : ''
      go(`/practice/${encodeURIComponent(s.grade)}/${s.lessonNo}${q}`)
    }),
  )
}
