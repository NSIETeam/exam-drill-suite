// 错题本：按名校 / 学科 / 状态筛选、考点归类、重做、标记掌握、打印
import { listWrongBook, updateWrong, removeWrong, recordWrong, recordRight } from '../api.js'
import { AUTO_TYPES, SCHOOLS } from '../config.js'
import { esc, escLines, optionsOf, judge, formatDate, toast } from '../util.js'
import { state } from '../cloud.js'
import { demoBanner } from '../demoBanner.js'
import { go } from '../app.js'

export async function renderWrongBook(view) {
  const ui = { subject: '', school: '', status: 'pending', keyword: '' }
  let rows = []
  const redo = {} // id -> { open, value, checked, right }

  async function load() {
    const mastered = ui.status === 'mastered' ? true : ui.status === 'pending' ? false : undefined
    rows = await listWrongBook({
      subject: ui.subject || undefined,
      school: ui.school || undefined,
      mastered,
    })
    if (ui.keyword) {
      const kw = ui.keyword.toLowerCase()
      rows = rows.filter(
        (r) =>
          (r.question?.stem || '').toLowerCase().includes(kw) ||
          (r.question?.knowledge_point || '').toLowerCase().includes(kw) ||
          (r.paper?.title || '').toLowerCase().includes(kw),
      )
    }
  }

  function subjects() {
    return Array.from(new Set(rows.map((r) => r.paper?.subject).filter(Boolean))).sort()
  }

  function pointStats() {
    const map = new Map()
    for (const r of rows) {
      const key = r.question?.knowledge_point || '未归类'
      map.set(key, (map.get(key) || 0) + 1)
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12)
  }

  // 打印：withAnswer = false 打「复做卷」（题面 + 作答留白），true 打「含答案解析」
  function printAs(withAnswer) {
    document.body.classList.toggle('print-answer', withAnswer)
    const done = () => document.body.classList.remove('print-answer')
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    setTimeout(done, 800)
  }

  function schoolLabel() {
    if (ui.school) return ui.school
    const set = Array.from(new Set(rows.map((r) => r.paper?.school).filter(Boolean)))
    if (set.length === 1) return set[0]
    return '全部名校'
  }

  function subjectLabel() {
    if (ui.subject) return ui.subject
    const set = Array.from(new Set(rows.map((r) => r.paper?.subject).filter(Boolean)))
    if (set.length === 1) return set[0]
    return '全部学科'
  }

  function render() {
    const stats = pointStats()
    view.innerHTML = `
      <div class="print-head">
        <h2 style="margin:0 0 4px">错题本 · ${esc(schoolLabel())} · ${esc(subjectLabel())}</h2>
        <div style="font-size:12.5px;color:#666">共 ${rows.length} 题 · 打印时间 ${formatDate(new Date().toISOString())}</div>
      </div>
      ${demoBanner(state.user)}

      <div class="card filters no-print" style="grid-template-columns: 1fr 1fr 1fr 1.4fr">
        <div class="field">
          <label>名校</label>
          <select class="select" id="f-school">
            <option value="">全部名校</option>
            ${SCHOOLS.map((s) => `<option value="${esc(s)}" ${s === ui.school ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>学科</label>
          <select class="select" id="f-subject">
            <option value="">全部学科</option>
            ${subjects().map((s) => `<option value="${esc(s)}" ${s === ui.subject ? 'selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>状态</label>
          <select class="select" id="f-status">
            <option value="pending" ${ui.status === 'pending' ? 'selected' : ''}>待攻克</option>
            <option value="mastered" ${ui.status === 'mastered' ? 'selected' : ''}>已掌握</option>
            <option value="all" ${ui.status === 'all' ? 'selected' : ''}>全部</option>
          </select>
        </div>
        <div class="field">
          <label>搜索</label>
          <div class="search-wrap">
            <input class="input" id="f-kw" placeholder="搜题干、考点、试卷名" value="${esc(ui.keyword)}" />
            <button type="button" class="btn btn-dark" id="f-btn">筛选</button>
          </div>
        </div>
      </div>

      ${
        stats.length
          ? `<div class="card card-pad no-print" style="margin-bottom:14px">
               <div style="font-size:13px;color:var(--muted);margin-bottom:8px">考点分布（错得最多的在前）</div>
               <div style="display:flex;gap:8px;flex-wrap:wrap">
                 ${stats.map(([name, n]) => `<span class="tag tag-amber">${esc(name)} × ${n}</span>`).join('')}
               </div>
             </div>`
          : ''
      }

      <div class="list-head no-print">
        <span>共 ${rows.length} 道错题</span>
        <span style="display:flex;gap:8px;flex-wrap:wrap">
          ${
            rows.length
              ? `<button type="button" class="btn btn-sm" id="print-blank">打印复做卷</button>
                 <button type="button" class="btn btn-sm btn-dark" id="print-full">打印（含答案解析）</button>`
              : ''
          }
        </span>
      </div>

      <div class="card" id="rows">
        ${rows.length ? rows.map(renderRow).join('') : `<div class="empty"><strong>这里还没有错题</strong>去刷一套密考真题，做错的题会自动收进来。</div>`}
      </div>`

    wire()
  }

  function renderRow(row) {
    const q = row.question
    if (!q) return ''
    const opts = optionsOf(q)
    const rs = redo[row.id] || {}

    let redoBlock = ''
    if (rs.open) {
      let input = ''
      if (q.qtype === '单选' || q.qtype === '多选') {
        const selected = new Set(String(rs.value || '').split('').filter(Boolean))
        input = `<div class="opt-list">
          ${opts
            .map((o) => {
              let cls = selected.has(o.k) ? 'selected' : ''
              if (rs.checked) {
                const correct = new Set(String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '').split(''))
                if (correct.has(o.k)) cls = 'correct'
                else if (selected.has(o.k)) cls = 'wrong'
              }
              return `<button type="button" class="opt ${cls}" data-redo="${row.id}" data-k="${esc(o.k)}" ${rs.checked ? 'disabled' : ''}>
                <span class="opt-k">${esc(o.k)}</span><span>${escLines(o.t)}</span></button>`
            })
            .join('')}
        </div>`
      } else if (q.qtype === '判断') {
        input = `<div class="judge-row">
          ${['对', '错']
            .map((c) => {
              let cls = rs.value === c ? 'selected' : ''
              if (rs.checked) {
                if (String(q.answer || '').includes(c)) cls = 'correct'
                else if (rs.value === c) cls = 'wrong'
              }
              return `<button type="button" class="opt ${cls}" data-redojudge="${row.id}" data-val="${c}" ${rs.checked ? 'disabled' : ''}><span>${c}</span></button>`
            })
            .join('')}
        </div>`
      } else {
        input = `<textarea class="textarea" data-redoinput="${row.id}" placeholder="重新写一遍" ${rs.checked ? 'disabled' : ''}>${esc(rs.value || '')}</textarea>`
      }

      redoBlock = `
        <div class="no-print" style="margin-top:12px;padding:12px;border-radius:12px;background:#f7f8fa">
          ${input}
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
            ${rs.checked ? '' : `<button type="button" class="btn btn-dark btn-sm" data-check="${row.id}">核对答案</button>`}
            <button type="button" class="btn btn-sm" data-close="${row.id}">收起</button>
          </div>
          ${
            rs.checked
              ? `<div class="answer-box" style="background:#fff">
                   <div><b>${rs.right ? '答对了' : '还是错'} · 正确答案：</b>${escLines(q.answer || '—')}</div>
                   ${q.analysis ? `<div style="margin-top:6px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
                 </div>`
              : ''
          }
        </div>`
    }

    return `
      <div class="wrong-row">
        <div class="wrong-head">
          <span class="tag tag-dark">${esc(row.paper?.school || '—')}</span>
          <span class="tag">${esc(row.paper?.subject || '—')}</span>
          <span class="tag">${esc(q.qtype)}</span>
          ${q.knowledge_point ? `<span class="tag tag-amber">${esc(q.knowledge_point)}</span>` : ''}
          <span class="tag tag-bad">错 ${row.wrong_count} 次</span>
          ${row.mastered ? `<span class="tag tag-ok">已掌握</span>` : ''}
          <span class="spacer"></span>
          <span style="font-size:12.5px;color:var(--muted)">${formatDate(row.last_wrong_at)}</span>
        </div>
        <div class="q-stem">${escLines(q.stem)}</div>
        ${opts.length && !rs.open ? `<ul class="q-options">${opts.map((o) => `<li><b>${esc(o.k)}.</b><span>${escLines(o.t)}</span></li>`).join('')}</ul>` : ''}
        ${row.user_answer ? `<div class="print-extra" style="margin-top:8px;font-size:13.5px;color:var(--bad)">上次作答：${escLines(row.user_answer)}</div>` : ''}
        ${row.note ? `<div class="print-extra" style="margin-top:6px;font-size:13.5px;color:var(--muted)">笔记：${escLines(row.note)}</div>` : ''}
        <div style="margin-top:8px;font-size:12.5px;color:var(--muted)">
          来源：<a href="#/paper/${row.paper?.id}" style="text-decoration:underline">${esc(row.paper?.title || '试卷')}</a>
          ${row.paper?.exam_year ? ` · ${esc(row.paper.exam_year)}年` : ''}
        </div>
        <div class="print-answer-block">
          <div><b>正确答案：</b>${escLines(q.answer || '—')}${q.answer_source === 'ai' ? '（答案由 AI 生成，请核对）' : ''}</div>
          ${q.analysis ? `<div style="margin-top:4px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
          ${row.user_answer ? `<div style="margin-top:4px"><b>你上次答：</b>${escLines(row.user_answer)}</div>` : ''}
          ${row.note ? `<div style="margin-top:4px"><b>笔记：</b>${escLines(row.note)}</div>` : ''}
        </div>
        ${redoBlock}
        <div class="wrong-actions no-print">
          <button type="button" class="btn btn-sm" data-open="${row.id}">${rs.open ? '收起重做' : '重做'}</button>
          <button type="button" class="btn btn-sm" data-master="${row.id}" data-val="${row.mastered ? '0' : '1'}">${row.mastered ? '标为未掌握' : '标为已掌握'}</button>
          <button type="button" class="btn btn-sm" data-note="${row.id}">${row.note ? '改笔记' : '加笔记'}</button>
          <button type="button" class="btn btn-sm btn-danger" data-del="${row.id}">移除</button>
        </div>
      </div>`
  }

  function wire() {
    view.querySelector('#f-school')?.addEventListener('change', async (e) => {
      ui.school = e.target.value
      await load()
      render()
    })
    view.querySelector('#f-subject')?.addEventListener('change', async (e) => {
      ui.subject = e.target.value
      await load()
      render()
    })
    view.querySelector('#f-status')?.addEventListener('change', async (e) => {
      ui.status = e.target.value
      await load()
      render()
    })
    view.querySelector('#f-btn')?.addEventListener('click', async () => {
      ui.keyword = view.querySelector('#f-kw').value.trim()
      await load()
      render()
    })
    view.querySelector('#f-kw')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') view.querySelector('#f-btn').click()
    })
    view.querySelector('#print-blank')?.addEventListener('click', () => printAs(false))
    view.querySelector('#print-full')?.addEventListener('click', () => printAs(true))

    view.querySelectorAll('[data-open]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.open)
        redo[id] = redo[id]?.open ? {} : { open: true, value: '' }
        render()
      }),
    )
    view.querySelectorAll('[data-close]').forEach((btn) =>
      btn.addEventListener('click', () => {
        redo[Number(btn.dataset.close)] = {}
        render()
      }),
    )
    view.querySelectorAll('[data-redo]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.redo)
        const row = rows.find((r) => r.id === id)
        const q = row.question
        const cur = redo[id] || { open: true, value: '' }
        if (q.qtype === '多选') {
          const set = new Set(String(cur.value || '').split('').filter(Boolean))
          if (set.has(btn.dataset.k)) set.delete(btn.dataset.k)
          else set.add(btn.dataset.k)
          cur.value = Array.from(set).sort().join('')
        } else {
          cur.value = btn.dataset.k
        }
        redo[id] = cur
        render()
      }),
    )
    view.querySelectorAll('[data-redojudge]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.redojudge)
        redo[id] = { ...(redo[id] || { open: true }), value: btn.dataset.val }
        render()
      }),
    )
    view.querySelectorAll('[data-redoinput]').forEach((area) =>
      area.addEventListener('input', () => {
        const id = Number(area.dataset.redoinput)
        redo[id] = { ...(redo[id] || { open: true }), value: area.value }
      }),
    )
    view.querySelectorAll('[data-check]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.check)
        const row = rows.find((r) => r.id === id)
        const cur = redo[id] || {}
        const q = row.question
        const auto = judge(q, cur.value)
        if (auto === null) {
          // 填空 / 解答 / 作文：只能自己对照答案判断
          toast('这道题需要你自己对照答案判断')
          cur.checked = true
          cur.right = false
          redo[id] = cur
          render()
          return
        }
        cur.checked = true
        cur.right = auto
        redo[id] = cur
        try {
          if (auto) await recordRight({ questionId: q.id })
          else await recordWrong({ questionId: q.id, paperId: row.paper_id, userAnswer: String(cur.value || '') })
        } catch (error) {
          console.error('[redo]', error)
        }
        render()
      }),
    )

    view.querySelectorAll('[data-master]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.master)
        const mastered = btn.dataset.val === '1'
        try {
          await updateWrong(id, { mastered })
          toast(mastered ? '已标为掌握' : '已放回待攻克')
          await load()
          render()
        } catch (error) {
          toast(error?.message || '操作失败', 'error')
        }
      }),
    )

    view.querySelectorAll('[data-note]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.note)
        const row = rows.find((r) => r.id === id)
        const text = window.prompt('写一句提醒自己的话：', row.note || '')
        if (text === null) return
        try {
          await updateWrong(id, { note: text.trim() || null })
          await load()
          render()
        } catch (error) {
          toast(error?.message || '保存失败', 'error')
        }
      }),
    )

    view.querySelectorAll('[data-del]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.del)
        if (!window.confirm('从错题本移除这道题？')) return
        try {
          await removeWrong(id)
          toast('已移除')
          await load()
          render()
        } catch (error) {
          toast(error?.message || '移除失败', 'error')
        }
      }),
    )

    view.querySelectorAll('a[href^="#/paper/"]').forEach((link) =>
      link.addEventListener('click', (e) => {
        e.preventDefault()
        go(link.getAttribute('href').slice(1))
      }),
    )
  }

  await load()
  render()
}
