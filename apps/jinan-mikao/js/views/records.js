// 练习记录：每次提交的试卷、正确率、用时
// total 存的是「已判定的题数」（客观题自动判定 + 主观题自评后回写），
// 所以正确率 = correct / total 与刷题结果页口径一致
import { listSessions } from '../api.js'
import { esc, formatDate, formatDuration } from '../util.js'
import { state } from '../cloud.js'
import { demoBanner } from '../demoBanner.js'
import { go } from '../app.js'

export async function renderRecords(view) {
  const sessions = await listSessions(100)
  const totalQ = sessions.reduce((a, s) => a + (s.total || 0), 0)
  const totalRight = sessions.reduce((a, s) => a + (s.correct || 0), 0)
  const totalTime = sessions.reduce((a, s) => a + (s.duration_sec || 0), 0)

  // 按名校统计练了多少套、正确率多少，备考方向一眼看清
  const bySchool = new Map()
  for (const s of sessions) {
    const key = s.paper?.school
    if (!key) continue
    const cur = bySchool.get(key) || { sessions: 0, total: 0, correct: 0 }
    cur.sessions += 1
    cur.total += s.total || 0
    cur.correct += s.correct || 0
    bySchool.set(key, cur)
  }
  const schoolRows = Array.from(bySchool.entries()).sort((a, b) => b[1].sessions - a[1].sessions)

  view.innerHTML = `
    ${demoBanner(state.user)}
    <div class="stat-grid">
      <div class="card stat"><span>练习次数</span><strong>${sessions.length}</strong></div>
      <div class="card stat"><span>累计已判题</span><strong>${totalQ}</strong></div>
      <div class="card stat"><span>总正确率</span><strong>${totalQ ? `${Math.round((totalRight / totalQ) * 100)}%` : '—'}</strong></div>
      <div class="card stat"><span>累计用时</span><strong style="font-size:19px">${formatDuration(totalTime)}</strong></div>
    </div>

    ${
      schoolRows.length
        ? `<h2 class="section-title">各名校练习情况</h2>
           <div class="card card-pad" style="margin-bottom:16px;display:grid;gap:12px">
             ${schoolRows
               .map(([school, v]) => {
                 const rate = v.total ? Math.round((v.correct / v.total) * 100) : 0
                 return `
                   <div>
                     <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:4px">
                       <b>${esc(school)}</b>
                       <span style="color:var(--muted)">${v.sessions} 次 · 正确率 ${v.total ? `${rate}%` : '—'}</span>
                     </div>
                     <div class="progress"><i style="width:${v.total ? rate : 0}%"></i></div>
                   </div>`
               })
               .join('')}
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
                return `
                <div class="paper-row">
                  <div class="paper-year">
                    <strong>${s.total ? `${rate}%` : '—'}</strong>
                    <span>${formatDate(s.created_at).slice(5)}</span>
                  </div>
                  <div class="paper-main">
                    <div class="paper-title">${esc(s.paper?.title || '试卷已删除')}</div>
                    <div class="paper-meta">
                      <span>${esc(s.paper?.school || '')} ${esc(s.paper?.subject || '')}</span>
                      <span>${s.mode === 'retry' ? '错题重做' : '整卷练习'}</span>
                      <span>${s.total ? `${s.correct}/${s.total} 题正确` : '全部待自评'}</span>
                      <span>用时 ${formatDuration(s.duration_sec)}</span>
                    </div>
                  </div>
                  <div class="paper-actions">
                    ${s.paper?.id ? `<button type="button" class="btn btn-sm" data-again="${s.paper.id}">再刷一次</button>` : ''}
                  </div>
                </div>`
              })
              .join('')
          : `<div class="empty"><strong>还没有练习记录</strong>去真题库挑一套卷子开始刷题。</div>`
      }
    </div>`

  view.querySelectorAll('[data-again]').forEach((btn) =>
    btn.addEventListener('click', () => go(`/practice/${btn.dataset.again}`)),
  )
}
