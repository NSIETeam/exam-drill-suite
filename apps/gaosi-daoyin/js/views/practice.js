// 线上刷题：作答 → 提交 → 对答案自评 → 错题入库
import * as store from '../store.js'
import { getLesson, SECTIONS } from '../data/catalog.js'
import { esc, escLines, optionsOf, judge, formatDuration, formatDate, toast, AUTO_TYPES } from '../util.js'
import { showImage } from '../imageViewer.js'
import { go } from '../app.js'

export async function renderPractice(view, params, query) {
  const [grade, noStr] = params
  const no = Number(noStr)
  const lesson = getLesson(grade, no)
  const profile = store.currentProfile()

  if (!lesson || !profile) {
    view.innerHTML = `<div class="empty"><strong>无法开始练习</strong><button class="btn" id="back">回目录</button></div>`
    view.querySelector('#back').addEventListener('click', () => go('/catalog'))
    return
  }

  const all = store.getQuestions(grade, no)

  let questions = []
  let sections = []
  if (query.section && SECTIONS.includes(query.section)) {
    questions = all.filter((q) => q.section === query.section)
    sections = [query.section]
  } else {
    questions = all.slice()
    sections = SECTIONS.filter((s) => questions.some((q) => q.section === s))
  }

  if (!questions.length) {
    view.innerHTML = `
      <div class="empty">
        <strong>这一讲还没有题目</strong>
        先到「题库管理」把题目录入进来。
        <div style="margin-top:14px"><button class="btn btn-dark" id="to-admin">去题库管理</button></div>
      </div>`
    view.querySelector('#to-admin').addEventListener('click', () =>
      go(`/admin?grade=${encodeURIComponent(grade)}&lesson=${no}`),
    )
    return
  }

  let answers = {}
  let results = {}
  let submitted = false
  let sessionId = null
  let isRetry = false
  let startedAt = Date.now()
  let timerId = null

  view.innerHTML = `<div class="practice-wrap" id="wrap"></div>`
  const wrap = view.querySelector('#wrap')

  function stopTimer() {
    if (timerId) clearInterval(timerId)
    timerId = null
  }

  function startTimer() {
    stopTimer()
    startedAt = Date.now()
    timerId = setInterval(() => {
      if (!wrap.isConnected) {
        stopTimer()
        return
      }
      const el = wrap.querySelector('#timer')
      if (el) el.textContent = formatDuration((Date.now() - startedAt) / 1000)
    }, 1000)
  }

  function hasAnswer(q) {
    const v = answers[q.id]
    return v !== undefined && v !== null && String(v).trim() !== ''
  }

  function title() {
    return `${grade} 第 ${no} 讲 ${lesson.title}`
  }

  function subTitle() {
    const parts = []
    parts.push(isRetry ? '错题重做' : sections.length === 3 || !sections.length ? '整讲练习' : sections.join(' / '))
    parts.push(`${questions.length} 题`)
    return parts.join(' · ')
  }

  function render() {
    const done = questions.filter(hasAnswer).length
    wrap.innerHTML = `
      <div class="print-head">
        <h2 style="margin:0 0 4px">${esc(title())}</h2>
        <div style="font-size:12.5px;color:#666">${esc(subTitle())} · 打印时间 ${formatDate(new Date().toISOString())}</div>
      </div>

      <div class="card card-pad no-print" style="margin-bottom:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <div style="flex:1;min-width:200px">
          <div style="font-weight:700">${esc(title())}</div>
          <div style="font-size:13px;color:var(--muted)">${esc(subTitle())} · 已答 ${done} 题</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="quit">退出</button>
      </div>

      ${submitted ? resultBanner() : ''}

      <div class="card card-pad no-print" style="margin-bottom:14px">
        <div style="font-size:13px;color:var(--muted);margin-bottom:6px">答题卡</div>
        <div class="sheet" id="sheet">
          ${questions
            .map((q, i) => {
              const has = hasAnswer(q)
              const cls = !submitted
                ? has
                  ? 'done'
                  : ''
                : results[q.id] === true
                  ? 'right'
                  : results[q.id] === false
                    ? 'wrong'
                    : has
                      ? 'done'
                      : ''
              return `<button type="button" class="${cls}" data-seq="${i}">${i + 1}</button>`
            })
            .join('')}
        </div>
      </div>

      <div id="questions">
        ${questions.map((q, i) => renderQuestion(q, i)).join('')}
      </div>

      ${
        submitted
          ? `<div class="card card-pad no-print" style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center">
               <button type="button" class="btn" id="again">再刷一遍</button>
               <button type="button" class="btn btn-amber" id="retry-wrong">只重做错题</button>
               <button type="button" class="btn" id="print-wrong">打印本场错题</button>
               <button type="button" class="btn" id="to-wrongbook">去错题本</button>
             </div>`
          : `<div class="practice-bar no-print">
               <span class="timer" id="timer">0 秒</span>
               <span style="font-size:13px;color:var(--muted)">已答 ${done} / ${questions.length}</span>
               <span class="spacer"></span>
               <button type="button" class="btn btn-dark btn-lg" id="submit">提交并对答案</button>
             </div>`
      }`

    wire()
  }

  function resultBanner() {
    const judged = questions.filter((q) => results[q.id] === true || results[q.id] === false)
    const correct = judged.filter((q) => results[q.id] === true).length
    const pending = questions.length - judged.length
    const rate = judged.length ? Math.round((correct / judged.length) * 100) : 0
    return `
      <div class="result-banner no-print">
        <div>
          <strong>${correct} / ${judged.length}</strong>
          <div><span>正确率 ${rate}%${pending ? ` · 还有 ${pending} 题没自评` : ''}</span></div>
        </div>
        <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
          ${pending ? `<button type="button" class="btn btn-sm btn-amber" id="mark-rest">剩下的都算做对</button>` : ''}
          <span class="tag tag-bad">错题已自动收入错题本</span>
        </div>
      </div>`
  }

  function renderQuestion(q, index) {
    const opts = optionsOf(q)
    const value = answers[q.id]
    const result = results[q.id]
    const isAuto = AUTO_TYPES.includes(q.qtype)

    let body = ''
    if (q.qtype === '单选' || q.qtype === '多选') {
      const selected = new Set(String(value || '').split('').filter(Boolean))
      body = `<div class="opt-list">
        ${opts
          .map((o) => {
            const isSel = selected.has(o.k)
            let cls = isSel ? 'selected' : ''
            if (submitted && result !== undefined && result !== null) {
              const correctSet = new Set(
                String(q.answer || '').toUpperCase().replace(/[^A-Z]/g, '').split(''),
              )
              if (correctSet.has(o.k)) cls = 'correct'
              else if (isSel) cls = 'wrong'
            }
            return `<button type="button" class="opt ${cls}" data-qid="${q.id}" data-k="${esc(o.k)}" ${submitted ? 'disabled' : ''}>
              <span class="opt-k">${esc(o.k)}</span><span>${escLines(o.t)}</span>
            </button>`
          })
          .join('')}
      </div>`
    } else if (q.qtype === '判断') {
      body = `<div class="judge-row">
        ${['对', '错']
          .map((c) => {
            const isSel = value === c
            let cls = isSel ? 'selected' : ''
            if (submitted && result !== undefined && result !== null) {
              if (String(q.answer || '').includes(c)) cls = 'correct'
              else if (isSel) cls = 'wrong'
            }
            return `<button type="button" class="opt ${cls}" data-qid="${q.id}" data-judge="${c}" ${submitted ? 'disabled' : ''}>
              <span>${c}</span>
            </button>`
          })
          .join('')}
      </div>`
    } else {
      body = `<textarea class="textarea" data-input="${q.id}" placeholder="在这里写你的答案或解题过程，提交后对照答案自评" ${submitted ? 'disabled' : ''}>${esc(value || '')}</textarea>`
    }

    const answerBlock = submitted
      ? `<div class="answer-box">
           <div><b>参考答案：</b>${escLines(q.answer || '—')}</div>
           ${q.analysis ? `<div style="margin-top:6px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
           ${q.answerSource === 'ai' ? `<div style="margin-top:6px;color:var(--muted);font-size:12.5px">答案由 AI 生成，请以原书为准</div>` : ''}
         </div>
         ${
           !isAuto && (result === null || result === undefined)
             ? `<div class="self-check">
                  <p>对照答案，这道题你做对了吗？</p>
                  <div class="row">
                    <button type="button" class="btn btn-sm" data-self="${q.id}" data-val="1">我做对了</button>
                    <button type="button" class="btn btn-sm btn-danger" data-self="${q.id}" data-val="0">我做错了</button>
                  </div>
                </div>`
             : ''
         }`
      : ''

    const statusTag = submitted
      ? result === true
        ? '<span class="tag tag-ok">正确</span>'
        : result === false
          ? '<span class="tag tag-bad">错误</span>'
          : '<span class="tag">待自评</span>'
      : ''

    return `
      <div class="card q-card" id="q-${index}" data-right="${result === true ? '1' : result === false ? '0' : ''}">
        <div class="q-head">
          <span class="q-index">${index + 1}.</span>
          <span class="tag">${esc(q.section)}</span>
          ${q.knowledgePoint ? `<span class="tag tag-amber">${esc(q.knowledgePoint)}</span>` : ''}
          ${q.stars ? `<span class="stars">${'★'.repeat(q.stars)}</span>` : ''}
          <span style="margin-left:auto">${statusTag}</span>
        </div>
        <div class="q-stem">${escLines(q.stem)}</div>
        ${
          q.hasFigure && q.sourcePage
            ? `<button type="button" class="fig-link no-print" data-page="${q.sourcePage}">这题有图 · 看第 ${q.sourcePage} 页原图</button>`
            : ''
        }
        ${body}
        ${answerBlock}
      </div>`
  }

  function printWrongOfSession() {
    const wrongCount = questions.filter((q) => results[q.id] === false).length
    if (!wrongCount) {
      toast('这一场没有错题')
      return
    }
    document.body.classList.add('print-wrong-only')
    const done = () => document.body.classList.remove('print-wrong-only')
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    setTimeout(done, 800)
  }

  function wire() {
    wrap.querySelector('#quit')?.addEventListener('click', () => {
      stopTimer()
      go(`/lesson/${encodeURIComponent(grade)}/${no}`)
    })

    wrap.querySelectorAll('#sheet button').forEach((btn) =>
      btn.addEventListener('click', () => {
        wrap.querySelector(`#q-${btn.dataset.seq}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }),
    )

    wrap.querySelectorAll('.opt[data-k]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const qid = btn.dataset.qid
        const q = questions.find((x) => x.id === qid)
        if (!q || submitted) return
        if (q.qtype === '多选') {
          const set = new Set(String(answers[qid] || '').split('').filter(Boolean))
          if (set.has(btn.dataset.k)) set.delete(btn.dataset.k)
          else set.add(btn.dataset.k)
          answers[qid] = Array.from(set).sort().join('')
        } else {
          answers[qid] = btn.dataset.k
        }
        render()
      }),
    )

    wrap.querySelectorAll('.opt[data-judge]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (submitted) return
        answers[btn.dataset.qid] = btn.dataset.judge
        render()
      }),
    )

    wrap.querySelectorAll('[data-input]').forEach((area) =>
      area.addEventListener('input', () => {
        answers[area.dataset.input] = area.value
      }),
    )

    wrap.querySelector('#submit')?.addEventListener('click', submit)
    wrap.querySelector('#again')?.addEventListener('click', () => restart(questions, false))
    wrap.querySelector('#retry-wrong')?.addEventListener('click', retryWrong)
    wrap.querySelector('#print-wrong')?.addEventListener('click', printWrongOfSession)
    wrap.querySelector('#to-wrongbook')?.addEventListener('click', () => go('/wrongbook'))
    wrap.querySelector('#mark-rest')?.addEventListener('click', markRestRight)

    wrap.querySelectorAll('[data-self]').forEach((btn) =>
      btn.addEventListener('click', () => selfJudge(btn.dataset.self, btn.dataset.val === '1')),
    )

    wrap.querySelectorAll('.fig-link').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const page = Number(btn.dataset.page)
        const url = await store.getPageImage(grade, no, page)
        if (!url) {
          toast('这一页没有留存原图')
          return
        }
        showImage(url, `${grade} 第 ${no} 讲 · 第 ${page} 页原图`)
      }),
    )
  }

  function counts() {
    const judged = questions.filter((q) => results[q.id] === true || results[q.id] === false)
    const correct = judged.filter((q) => results[q.id] === true).length
    return { total: judged.length, correct }
  }

  async function submit() {
    stopTimer()
    const duration = Math.round((Date.now() - startedAt) / 1000)
    submitted = true

    for (const q of questions) {
      const r = judge(q, answers[q.id])
      results[q.id] = r === null ? null : r
    }

    try {
      const { total, correct } = counts()
      const session = await store.saveSession({
        profileId: profile.id,
        lessonKey: `${grade}-${no}`,
        grade,
        lessonNo: no,
        sections,
        mode: isRetry ? 'retry' : 'practice',
        total,
        correct,
        answers,
        results,
        durationSec: duration,
      })
      sessionId = session.id
    } catch (error) {
      console.error('[session]', error)
      toast('练习记录保存失败，但批改结果不受影响', 'error')
    }

    for (const q of questions) {
      if (results[q.id] === false) {
        try {
          await store.recordWrong({ profileId: profile.id, question: q, userAnswer: String(answers[q.id] ?? '') })
        } catch (error) {
          console.error('[wrong]', error)
        }
      }
    }

    render()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function selfJudge(qid, right) {
    results[qid] = right
    const q = questions.find((x) => x.id === qid)
    try {
      if (right) await store.recordRight({ profileId: profile.id, questionId: qid })
      else await store.recordWrong({ profileId: profile.id, question: q, userAnswer: String(answers[qid] ?? '') })
    } catch (error) {
      console.error('[self]', error)
    }
    if (sessionId) {
      const { total, correct } = counts()
      await store.updateSession(sessionId, { correct, total, results })
    }
    render()
    if (q) toast(right ? '已记为做对' : '已加入错题本')
  }

  async function markRestRight() {
    for (const q of questions) {
      if (results[q.id] === null || results[q.id] === undefined) {
        results[q.id] = true
        try {
          await store.recordRight({ profileId: profile.id, questionId: q.id })
        } catch (error) {
          console.error('[mark]', error)
        }
      }
    }
    if (sessionId) {
      const { total, correct } = counts()
      await store.updateSession(sessionId, { correct, total, results })
    }
    render()
  }

  function restart(list, retry) {
    questions = list.slice()
    answers = {}
    results = {}
    submitted = false
    sessionId = null
    isRetry = retry
    render()
    startTimer()
    window.scrollTo({ top: 0 })
  }

  function retryWrong() {
    const wrong = questions.filter((q) => results[q.id] === false)
    if (!wrong.length) {
      toast('这一轮没有错题')
      return
    }
    restart(wrong, true)
  }

  render()
  startTimer()
}
