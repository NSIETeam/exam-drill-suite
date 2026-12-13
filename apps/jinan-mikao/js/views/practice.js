// 线上刷题：作答 → 提交批改 → 错题自动入库 → 可只重做错题
import {
  getPaper,
  getQuestions,
  saveSession,
  updateSession,
  recordWrong,
  recordRight,
  getSignedUrl,
} from '../api.js'
import { AUTO_TYPES } from '../config.js'
import { esc, escLines, optionsOf, judge, formatDuration, formatDate, toast } from '../util.js'
import { state } from '../cloud.js'
import { showImage } from '../imageViewer.js'
import { demoBanner } from '../demoBanner.js'
import { go } from '../app.js'

export async function renderPractice(view, params) {
  const paperId = Number(params[0])

  const paper = await getPaper(paperId)
  if (!paper) {
    view.innerHTML = `<div class="empty"><strong>试卷不存在</strong><button class="btn" id="back">返回真题库</button></div>`
    view.querySelector('#back').addEventListener('click', () => go('/papers'))
    return
  }

  const all = await getQuestions(paperId)
  // 拆题时留存的整页图片，题干带图时可以回查原卷版面
  const pageImages = Array.isArray(paper.page_images) ? paper.page_images : []
  if (!all.length) {
    view.innerHTML = `
      <div class="empty">
        <strong>这份试卷还没有拆出题目</strong>
        可以先下载原卷打印练习。
        <div style="margin-top:14px"><button class="btn" id="back">返回</button></div>
      </div>`
    view.querySelector('#back').addEventListener('click', () => go(`/paper/${paperId}`))
    return
  }

  let questions = all.slice()
  let answers = {}
  let results = {} // qid -> true / false / null(待自评)
  let submitted = false
  let sessionId = null
  let startedAt = Date.now()
  let timerId = null
  let isRetry = false

  // 限时：按试卷标注的时长倒计时，到点自动交卷
  const limitSec = paper.duration_min ? paper.duration_min * 60 : 0
  let remainSec = limitSec

  view.innerHTML = `<div class="practice-wrap" id="wrap"></div>`
  const wrap = view.querySelector('#wrap')

  function stopTimer() {
    if (timerId) clearInterval(timerId)
    timerId = null
  }

  function startTimer() {
    stopTimer()
    startedAt = Date.now()
    if (limitSec) remainSec = limitSec
    timerId = setInterval(() => {
      if (!wrap.isConnected) {
        stopTimer()
        return
      }
      const el = wrap.querySelector('#timer')
      if (!el) return
      if (limitSec) {
        remainSec -= 1
        if (remainSec <= 0) {
          remainSec = 0
          el.textContent = '时间到'
          stopTimer()
          toast('时间到，已自动交卷')
          submit()
          return
        }
        const m = Math.floor(remainSec / 60)
        const s = remainSec % 60
        el.textContent = `剩余 ${m}:${String(s).padStart(2, '0')}`
        if (remainSec <= 300) el.classList.add('timer-warn')
      } else {
        el.textContent = formatDuration((Date.now() - startedAt) / 1000)
      }
    }, 1000)
  }

  function answeredCount() {
    return questions.filter((q) => {
      const v = answers[q.id]
      return v !== undefined && v !== null && String(v).trim() !== ''
    }).length
  }

  function render() {
    const done = answeredCount()
    wrap.innerHTML = `
      <div class="print-head">
        <h2 style="margin:0 0 4px">${esc(paper.title)}</h2>
        <div style="font-size:12.5px;color:#666">${isRetry ? '错题重做' : '整卷练习'} · ${questions.length} 题 · 打印时间 ${formatDate(new Date().toISOString())}</div>
      </div>
      ${demoBanner(state.user)}
      <div class="card card-pad no-print" style="margin-bottom:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <div style="flex:1;min-width:200px">
          <div style="font-weight:700">${esc(paper.title)}</div>
          <div style="font-size:13px;color:var(--muted)">
            ${esc(paper.school)} · ${esc(paper.subject)} · ${isRetry ? '错题重做' : '整卷练习'} · ${questions.length} 题 · 已答 ${done} 题
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="quit">退出</button>
      </div>

      ${submitted ? resultBanner() : ''}

      <div class="card card-pad no-print" style="margin-bottom:14px">
        <div style="font-size:13px;color:var(--muted);margin-bottom:6px">答题卡</div>
        <div class="sheet" id="sheet">
          ${questions
            .map((q, i) => {
              const has = answers[q.id] !== undefined && String(answers[q.id] ?? '').trim() !== ''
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
              return `<button type="button" class="${cls}" data-seq="${q.seq}">${i + 1}</button>`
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
               <span class="timer" id="timer">${limitSec ? '准备计时' : '0 秒'}</span>
               <span style="font-size:13px;color:var(--muted)">已答 ${done} / ${questions.length}</span>
               <span class="spacer"></span>
               <button type="button" class="btn btn-dark btn-lg" id="submit">提交并批改</button>
             </div>`
      }`

    wire()
  }

  function resultBanner() {
    const autoOrJudged = questions.filter((q) => results[q.id] === true || results[q.id] === false)
    const correct = autoOrJudged.filter((q) => results[q.id] === true).length
    const pending = questions.filter((q) => results[q.id] === null || results[q.id] === undefined).length
    const rate = autoOrJudged.length ? Math.round((correct / autoOrJudged.length) * 100) : 0
    return `
      <div class="result-banner no-print">
        <div>
          <strong>${correct} / ${autoOrJudged.length}</strong>
          <div><span>正确率 ${rate}%${pending ? ` · 还有 ${pending} 题待自评` : ''}</span></div>
        </div>
        <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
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
                String(q.answer || '')
                  .toUpperCase()
                  .replace(/[^A-Z]/g, '')
                  .split(''),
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
      body = `<textarea class="textarea" data-input="${q.id}" placeholder="在这里作答，提交后对照答案自评" ${submitted ? 'disabled' : ''}>${esc(value || '')}</textarea>`
    }

    const answerBlock = submitted
      ? `<div class="answer-box">
           <div><b>参考答案：</b>${escLines(q.answer || '—')}</div>
           ${q.analysis ? `<div style="margin-top:6px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
           ${q.answer_source === 'ai' ? `<div style="margin-top:6px;color:var(--muted);font-size:12.5px">答案由 AI 生成，请以原卷为准</div>` : ''}
         </div>
         ${
           !isAuto && (result === null || result === undefined)
             ? `<div class="self-check">
                  <p>这道题需要你自己对照答案判断：</p>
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
      <div class="card q-card" id="q-${q.seq}" data-right="${result === true ? '1' : result === false ? '0' : ''}">
        <div class="q-head">
          <span class="q-index">${index + 1}.</span>
          <span class="tag">${esc(q.qtype)}</span>
          ${q.knowledge_point ? `<span class="tag tag-amber">${esc(q.knowledge_point)}</span>` : ''}
          ${q.score ? `<span class="tag">${esc(q.score)} 分</span>` : ''}
          <span style="margin-left:auto">${statusTag}</span>
        </div>
        <div class="q-stem">${escLines(q.stem)}</div>
        ${
          q.has_figure && pageImages.length && q.source_page
            ? `<button type="button" class="fig-link" data-page="${q.source_page}">这题有图 · 看第 ${q.source_page} 页原图</button>`
            : ''
        }
        ${body}
        ${answerBlock}
      </div>`
  }

  // 打印：只打这一场的错题（含答案与解析），方便家长直接跟着卷子讲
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
      go(`/paper/${paperId}`)
    })

    wrap.querySelectorAll('#sheet button').forEach((btn) =>
      btn.addEventListener('click', () => {
        const el = wrap.querySelector(`#q-${btn.dataset.seq}`)
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }),
    )

    wrap.querySelectorAll('.opt[data-k]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const qid = Number(btn.dataset.qid)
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
        answers[Number(btn.dataset.qid)] = btn.dataset.judge
        render()
      }),
    )

    wrap.querySelectorAll('[data-input]').forEach((area) =>
      area.addEventListener('input', () => {
        answers[Number(area.dataset.input)] = area.value
      }),
    )

    wrap.querySelector('#submit')?.addEventListener('click', submit)
    wrap.querySelector('#again')?.addEventListener('click', () => restart(all, false))
    wrap.querySelector('#retry-wrong')?.addEventListener('click', retryWrong)
    wrap.querySelector('#print-wrong')?.addEventListener('click', printWrongOfSession)
    wrap.querySelector('#to-wrongbook')?.addEventListener('click', () => go('/wrongbook'))

    wrap.querySelectorAll('[data-self]').forEach((btn) =>
      btn.addEventListener('click', () => selfJudge(Number(btn.dataset.self), btn.dataset.val === '1')),
    )

    // 题干带图：点开看原卷这一页
    wrap.querySelectorAll('.fig-link').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const page = Number(btn.dataset.page)
        const path = pageImages[page - 1]
        if (!path) {
          toast('这一页没有留存原图')
          return
        }
        btn.disabled = true
        const label = btn.textContent
        btn.textContent = '正在加载原图…'
        try {
          const url = await getSignedUrl(path, 1800)
          showImage(url, `原卷第 ${page} 页 · ${paper.title}`)
        } catch (error) {
          console.error('[page-image]', error)
          toast('原图加载失败')
        } finally {
          btn.disabled = false
          btn.textContent = label
        }
      }),
    )
  }

  async function submit() {
    if (submitted) return
    stopTimer()
    const duration = Math.round((Date.now() - startedAt) / 1000)
    submitted = true

    for (const q of questions) {
      const r = judge(q, answers[q.id])
      results[q.id] = r === null ? null : r
    }

    // 先落库练习记录，再写错题本
    // total 只统计「已判定」的题（客观题自动判定，主观题待自评后回写），
    // 否则主观题一律算错，正确率会被压低，和结果页显示的对不上
    const autoQs = questions.filter((q) => AUTO_TYPES.includes(q.qtype))
    const autoCorrect = autoQs.filter((q) => results[q.id] === true).length
    try {
      const session = await saveSession({
        paperId,
        mode: isRetry ? 'retry' : 'exam',
        total: autoQs.length,
        correct: autoCorrect,
        answers,
        durationSec: duration,
      })
      sessionId = session?.id ?? null
    } catch (error) {
      console.error('[session]', error)
      toast('练习记录保存失败，但批改结果不受影响', 'error')
    }

    for (const q of questions) {
      if (results[q.id] === false) {
        try {
          await recordWrong({ questionId: q.id, paperId, userAnswer: String(answers[q.id] ?? '') })
        } catch (error) {
          console.error('[wrong]', error)
        }
      } else if (results[q.id] === true) {
        try {
          await recordRight({ questionId: q.id })
        } catch (error) {
          console.error('[right]', error)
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
      if (right) await recordRight({ questionId: qid })
      else await recordWrong({ questionId: qid, paperId, userAnswer: String(answers[qid] ?? '') })
    } catch (error) {
      console.error('[self]', error)
    }

    if (sessionId) {
      const judged = questions.filter((x) => results[x.id] === true || results[x.id] === false)
      const correct = judged.filter((x) => results[x.id] === true).length
      try {
        await updateSession(sessionId, { correct, total: judged.length })
      } catch (error) {
        console.error('[session-update]', error)
      }
    }
    render()
    if (q) toast(right ? '已记为做对' : '已加入错题本')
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
