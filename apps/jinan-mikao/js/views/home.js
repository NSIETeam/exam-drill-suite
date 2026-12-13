// 首页：四大名校入口 + 题库概览 + 最近真题 + 我的学习情况
import { SCHOOLS, SCHOOL_BRIEF } from '../config.js'
import { state } from '../cloud.js'
import { fetchSchoolCounts, listPapers, listWrongBook, listSessions } from '../api.js'
import { esc, formatDate } from '../util.js'
import { downloadPaper, paperMeta } from '../paperUtil.js'
import { demoBanner } from '../demoBanner.js'
import { go } from '../app.js'

export async function renderHome(view) {
  const [counts, recent] = await Promise.all([
    fetchSchoolCounts(),
    listPapers({}, 1, 6),
  ])

  const total = Object.values(counts).reduce((a, b) => a + b, 0)

  let mine = null
  try {
    const [wrong, sessions] = await Promise.all([
      listWrongBook({}),
      listSessions(20),
    ])
    const pending = wrong.filter((w) => !w.mastered)
    const doneTotal = sessions.reduce((a, s) => a + (s.total || 0), 0)
    const doneCorrect = sessions.reduce((a, s) => a + (s.correct || 0), 0)
    if (state.user || pending.length || sessions.length) {
      mine = {
        demo: !state.user,
        wrong: pending.length,
        sessions: sessions.length,
        accuracy: doneTotal ? Math.round((doneCorrect / doneTotal) * 100) : null,
        last: sessions[0] || null,
      }
    }
  } catch (error) {
    console.error('[home]', error)
  }

  view.innerHTML = `
    ${demoBanner(state.user)}
    <section class="hero">
      <div>
        <h1>济南小升初密考 · 四大名校刷题班</h1>
        <p>稼轩、海川、济南外国语、振声四所名校的密考真题与模拟卷。线上刷题自动批改，错题按考点归类。</p>
      </div>
      <div class="hero-actions">
        <button type="button" class="btn btn-dark btn-lg" id="go-papers">进入真题库</button>
        <button type="button" class="btn btn-lg" id="go-wrong">我的错题本</button>
      </div>
    </section>

    <section class="stat-grid">
      <div class="card stat"><span>真题总量</span><strong>${total} <small style="font-size:13px;font-weight:500;color:var(--muted)">套</small></strong></div>
      ${mine ? `
        <div class="card stat"><span>待攻克错题</span><strong>${mine.wrong}</strong></div>
        <div class="card stat"><span>刷题正确率</span><strong>${mine.accuracy === null ? '—' : `${mine.accuracy}%`}</strong></div>
        <div class="card stat"><span>练习次数</span><strong>${mine.sessions}</strong></div>` : ''}
    </section>

    <h2 class="section-title">四大目标名校 <small>点进去只看这所学校的卷子</small></h2>
    <div class="entry-grid">
      ${SCHOOLS.map((s) => {
        const n = counts[s] || 0
        return `
        <button type="button" class="entry-card" data-school="${esc(s)}">
          <div class="entry-name">${esc(s)}</div>
          <div class="entry-brief">${esc(SCHOOL_BRIEF[s] || '')}</div>
          <div class="entry-count"><b>${n}</b>套真题</div>
        </button>`
      }).join('')}
    </div>

    <h2 class="section-title">最近上传 <small>共 ${recent.total} 套</small></h2>
    <div class="card" id="recent">
      ${
        recent.rows.length
          ? recent.rows
              .map(
                (p) => `
                <div class="paper-row">
                  <div class="paper-year"><strong>${esc(p.exam_year || '—')}年</strong><span>${esc(p.subject || '')}</span></div>
                  <div class="paper-main">
                    <div class="paper-title">${esc(p.title)}${p.is_sample ? ' <span class="tag tag-amber">示例卷</span>' : ''}</div>
                    <div class="paper-meta">${paperMeta(p).map((m) => `<span>${esc(m)}</span>`).join('')}</div>
                  </div>
                  <div class="paper-actions">
                    <button type="button" class="btn" data-act="view" data-id="${p.id}">查看试卷</button>
                    <button type="button" class="btn btn-dark" data-act="practice" data-id="${p.id}">线上刷题</button>
                    ${p.file_path ? `<button type="button" class="btn btn-ghost" data-act="download" data-id="${p.id}">下载</button>` : ''}
                  </div>
                </div>`,
              )
              .join('')
          : `<div class="empty"><strong>题库还是空的</strong>管理员在后台上传真题后，这里会显示最新试卷。</div>`
      }
    </div>

    ${
      mine?.last
        ? `<h2 class="section-title">上次练习</h2>
           <div class="card card-pad" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
             <div style="flex:1;min-width:200px">
               <div style="font-weight:600">${esc(mine.last.paper?.title || '试卷')}</div>
               <div style="font-size:13px;color:var(--muted)">
                 ${formatDate(mine.last.created_at)} · ${mine.last.correct}/${mine.last.total} 题正确
               </div>
             </div>
             <button type="button" class="btn" id="go-records">查看全部记录</button>
           </div>`
        : ''
    }`

  view.querySelector('#go-papers').addEventListener('click', () => go('/papers'))
  view.querySelector('#go-wrong').addEventListener('click', () => go('/wrongbook'))
  view.querySelector('#go-records')?.addEventListener('click', () => go('/records'))

  view.querySelectorAll('[data-school]').forEach((card) =>
    card.addEventListener('click', () => go(`/papers?school=${encodeURIComponent(card.dataset.school)}`)),
  )

  const byId = new Map(recent.rows.map((r) => [String(r.id), r]))
  view.querySelectorAll('[data-act]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const paper = byId.get(btn.dataset.id)
      if (!paper) return
      if (btn.dataset.act === 'view') go(`/paper/${paper.id}`)
      else if (btn.dataset.act === 'practice') go(`/practice/${paper.id}`)
      else downloadPaper(paper)
    }),
  )
}
