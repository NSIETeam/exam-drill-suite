// 错题本：按年级 / 篇章 / 状态筛选，考点归类，重做，标记掌握，打印
import * as store from '../store.js'
import { GRADES, SECTIONS, getLesson } from '../data/catalog.js'
import { esc, escLines, optionsOf, judge, formatDate, toast, AUTO_TYPES } from '../util.js'
import { go, confirmDialog } from '../app.js'

export async function renderWrongBook(view) {
  const profile = store.currentProfile()
  if (!profile) {
    view.innerHTML = `<div class="empty"><strong>请先设置身份</strong><button class="btn" id="go-profile">去设置</button></div>`
    view.querySelector('#go-profile').addEventListener('click', () => go('/profile'))
    return
  }

  const ui = { grade: '', section: '', status: 'pending', keyword: '' }
  let rows = []
  const redo = {}

  function load() {
    const mastered = ui.status === 'mastered' ? true : ui.status === 'pending' ? false : undefined
    rows = store.hydrateWrong(
      store.listWrong(profile.id, {
        mastered,
        grade: ui.grade || undefined,
        section: ui.section || undefined,
      }),
    )
    if (ui.keyword) {
      const kw = ui.keyword.toLowerCase()
      rows = rows.filter(
        (r) =>
          (r.question.stem || '').toLowerCase().includes(kw) ||
          (r.question.knowledgePoint || '').toLowerCase().includes(kw),
      )
    }
  }

  function pointStats() {
    const map = new Map()
    for (const r of rows) {
      const key = r.question.knowledgePoint || '未归类'
      map.set(key, (map.get(key) || 0) + 1)
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 14)
  }

  function printAs(withAnswer) {
    document.body.classList.toggle('print-answer', withAnswer)
    const done = () => document.body.classList.remove('print-answer')
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    setTimeout(done, 800)
  }

  function render() {
    const stats = pointStats()
    view.innerHTML = `
      <div class="print-head">
        <h2 style="margin:0 0 4px">错题本 · ${esc(profile.name)}</h2>
        <div style="font-size:12.5px;color:#666">共 ${rows.length} 题 · 打印时间 ${formatDate(new Date().toISOString())}</div>
      </div>

      <div class="card filters no-print" style="grid-template-columns: 1fr 1fr 1fr 1.4fr">
        <div class="field">
          <label>年级</label>
          <select class="select" id="f-grade">
            <option value="">全部年级</option>
            ${GRADES.map((g) => `<option value="${g}" ${g === ui.grade ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>篇章</label>
          <select class="select" id="f-section">
            <option value="">全部</option>
            ${SECTIONS.map((s) => `<option value="${s}" ${s === ui.section ? 'selected' : ''}>${s}</option>`).join('')}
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
            <input class="input" id="f-kw" placeholder="搜题干或知识点" value="${esc(ui.keyword)}" />
            <button type="button" class="btn btn-dark" id="f-btn">筛选</button>
          </div>
        </div>
      </div>

      ${
        stats.length
          ? `<div class="card card-pad no-print" style="margin-bottom:14px">
               <div style="font-size:13px;color:var(--muted);margin-bottom:8px">知识点分布（错得最多的在前）</div>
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
        ${rows.length ? rows.map(renderRow).join('') : `<div class="empty"><strong>这里还没有错题</strong>去刷题，做错的题会自动收进来。</div>`}
      </div>`

    wire()
  }

  function renderRow(row) {
    const q = row.question
    const opts = optionsOf(q)
    const state = redo[row.id] || {}
    const isAuto = AUTO_TYPES.includes(q.qtype)
    const lesson = getLesson(row.grade, row.lessonNo)

    let redoBlock = ''
    if (state.open) {
      let input = ''
      if (q.qtype === '单选' || q.qtype === '多选') {
        const selected = new Set(String(state.value || '').split('').filter(Boolean))
        input = `<div class="opt-list">
          ${opts
            .map((o) => {
              let cls = selected.has(o.k) ? 'selected' : ''
              if (state.checked) {
                const correct = new Set(String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '').split(''))
                if (correct.has(o.k)) cls = 'correct'
                else if (selected.has(o.k)) cls = 'wrong'
              }
              return `<button type="button" class="opt ${cls}" data-redo="${row.id}" data-k="${esc(o.k)}" ${state.checked ? 'disabled' : ''}>
                <span class="opt-k">${esc(o.k)}</span><span>${escLines(o.t)}</span></button>`
            })
            .join('')}
        </div>`
      } else if (q.qtype === '判断') {
        input = `<div class="judge-row">
          ${['对', '错']
            .map((c) => {
              let cls = state.value === c ? 'selected' : ''
              if (state.checked) {
                if (String(q.answer || '').includes(c)) cls = 'correct'
                else if (state.value === c) cls = 'wrong'
              }
              return `<button type="button" class="opt ${cls}" data-redojudge="${row.id}" data-val="${c}" ${state.checked ? 'disabled' : ''}><span>${c}</span></button>`
            })
            .join('')}
        </div>`
      } else {
        input = `<textarea class="textarea" data-redoinput="${row.id}" placeholder="重新做一遍" ${state.checked ? 'disabled' : ''}>${esc(state.value || '')}</textarea>`
      }

      redoBlock = `
        <div class="no-print" style="margin-top:12px;padding:12px;border-radius:12px;background:#f7f8fa">
          ${input}
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
            ${state.checked ? '' : `<button type="button" class="btn btn-dark btn-sm" data-check="${row.id}">核对答案</button>`}
            <button type="button" class="btn btn-sm" data-close="${row.id}">收起</button>
          </div>
          ${
            state.checked
              ? `<div class="answer-box" style="background:#fff">
                   <div><b>${isAuto ? (state.right ? '答对了' : '还是错') : '对照答案自己判断'} · 正确答案：</b>${escLines(q.answer || '—')}</div>
                   ${q.analysis ? `<div style="margin-top:6px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
                 </div>`
              : ''
          }
        </div>`
    }

    return `
      <div class="wrong-row">
        <div class="wrong-head">
          <span class="tag tag-dark">${esc(row.grade)}</span>
          <span class="tag">${esc(row.section)}</span>
          <span class="tag">${lesson ? `第 ${lesson.no} 讲 ${esc(lesson.title)}` : `第 ${row.lessonNo} 讲`}</span>
          ${q.knowledgePoint ? `<span class="tag tag-amber">${esc(q.knowledgePoint)}</span>` : ''}
          <span class="tag tag-bad">错 ${row.wrongCount} 次</span>
          ${row.mastered ? `<span class="tag tag-ok">已掌握</span>` : ''}
          <span class="spacer"></span>
          <span style="font-size:12.5px;color:var(--muted)">${formatDate(row.lastWrongAt)}</span>
        </div>
        <div class="q-stem">${escLines(q.stem)}</div>
        ${opts.length && !state.open ? `<ul class="q-options">${opts.map((o) => `<li><b>${esc(o.k)}.</b><span>${escLines(o.t)}</span></li>`).join('')}</ul>` : ''}
        ${row.userAnswer ? `<div class="print-extra" style="margin-top:8px;font-size:13.5px;color:var(--bad)">上次作答：${escLines(row.userAnswer)}</div>` : ''}
        ${row.note ? `<div class="print-extra" style="margin-top:6px;font-size:13.5px;color:var(--muted)">笔记：${escLines(row.note)}</div>` : ''}
        <div class="print-answer-block">
          <div><b>正确答案：</b>${escLines(q.answer || '—')}${q.answerSource === 'ai' ? '（AI 生成，请核对）' : ''}</div>
          ${q.analysis ? `<div style="margin-top:4px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
          ${row.userAnswer ? `<div style="margin-top:4px"><b>你上次答：</b>${escLines(row.userAnswer)}</div>` : ''}
          ${row.note ? `<div style="margin-top:4px"><b>笔记：</b>${escLines(row.note)}</div>` : ''}
        </div>
        ${redoBlock}
        <div class="wrong-actions no-print">
          <button type="button" class="btn btn-sm" data-open="${row.id}">${state.open ? '收起重做' : '重做'}</button>
          <button type="button" class="btn btn-sm" data-master="${row.id}" data-val="${row.mastered ? '0' : '1'}">${row.mastered ? '标为未掌握' : '标为已掌握'}</button>
          <button type="button" class="btn btn-sm" data-note="${row.id}">${row.note ? '改笔记' : '加笔记'}</button>
          <button type="button" class="btn btn-sm" data-goto="${row.id}">看原讲</button>
          <button type="button" class="btn btn-sm btn-danger" data-del="${row.id}">移除</button>
        </div>
      </div>`
  }

  function wire() {
    const bind = (id, fn) => view.querySelector(id)?.addEventListener('change', fn)
    bind('#f-grade', async (e) => {
      ui.grade = e.target.value
      load()
      render()
    })
    bind('#f-section', async (e) => {
      ui.section = e.target.value
      load()
      render()
    })
    bind('#f-status', async (e) => {
      ui.status = e.target.value
      load()
      render()
    })
    view.querySelector('#f-btn')?.addEventListener('click', () => {
      ui.keyword = view.querySelector('#f-kw').value.trim()
      load()
      render()
    })
    view.querySelector('#f-kw')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') view.querySelector('#f-btn').click()
    })
    view.querySelector('#print-blank')?.addEventListener('click', () => printAs(false))
    view.querySelector('#print-full')?.addEventListener('click', () => printAs(true))

    view.querySelectorAll('[data-open]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.open
        redo[id] = redo[id]?.open ? {} : { open: true, value: '' }
        render()
      }),
    )
    view.querySelectorAll('[data-close]').forEach((btn) =>
      btn.addEventListener('click', () => {
        redo[btn.dataset.close] = {}
        render()
      }),
    )
    view.querySelectorAll('[data-redo]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const id = btn.dataset.redo
        const row = rows.find((r) => r.id === id)
        const cur = redo[id] || { open: true, value: '' }
        if (row.question.qtype === '多选') {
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
        const id = btn.dataset.redojudge
        redo[id] = { ...(redo[id] || { open: true }), value: btn.dataset.val }
        render()
      }),
    )
    view.querySelectorAll('[data-redoinput]').forEach((area) =>
      area.addEventListener('input', () => {
        const id = area.dataset.redoinput
        redo[id] = { ...(redo[id] || { open: true }), value: area.value }
      }),
    )
    view.querySelectorAll('[data-check]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = btn.dataset.check
        const row = rows.find((r) => r.id === id)
        const cur = redo[id] || {}
        const q = row.question
        const auto = judge(q, cur.value)
        cur.checked = true
        if (auto === null) {
          cur.right = null
          toast('这道题需要你自己对照答案判断')
        } else {
          cur.right = auto
          try {
            if (auto) await store.recordRight({ profileId: profile.id, questionId: q.id })
            else await store.recordWrong({ profileId: profile.id, question: q, userAnswer: String(cur.value || '') })
          } catch (error) {
            console.error('[redo]', error)
          }
        }
        redo[id] = cur
        render()
      }),
    )

    view.querySelectorAll('[data-master]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const mastered = btn.dataset.val === '1'
        await store.updateWrong(btn.dataset.master, { mastered })
        toast(mastered ? '已标为掌握' : '已放回待攻克')
        load()
        render()
      }),
    )

    view.querySelectorAll('[data-note]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const row = rows.find((r) => r.id === btn.dataset.note)
        const text = window.prompt('写一句提醒自己的话：', row.note || '')
        if (text === null) return
        await store.updateWrong(row.id, { note: text.trim() })
        load()
        render()
      }),
    )

    view.querySelectorAll('[data-goto]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const row = rows.find((r) => r.id === btn.dataset.goto)
        if (row) go(`/lesson/${encodeURIComponent(row.grade)}/${row.lessonNo}?section=${encodeURIComponent(row.section)}`)
      }),
    )

    view.querySelectorAll('[data-del]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '从错题本移除',
          message: '移除后这道题不再出现在错题本里，题目本身不受影响。',
          confirmText: '移除',
          danger: true,
        })
        if (!ok) return
        await store.removeWrong(btn.dataset.del)
        toast('已移除')
        load()
        render()
      }),
    )
  }

  load()
  render()
}
