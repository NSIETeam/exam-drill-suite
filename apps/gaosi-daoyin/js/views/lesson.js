// 讲次详情：三篇切换、题目列表（可展开答案）、刷题 / 打印 / 录入入口
import * as store from '../store.js'
import { getLesson, topicTag, SECTIONS, SECTION_DESC } from '../data/catalog.js'
import { esc, escLines, optionsOf, stars, toast } from '../util.js'
import { showImage } from '../imageViewer.js'
import { go, openModal, closeModal, confirmDialog } from '../app.js'

export async function renderLesson(view, params, query) {
  const [grade, noStr] = params
  const no = Number(noStr)
  const lesson = getLesson(grade, no)
  if (!lesson) {
    view.innerHTML = `<div class="empty"><strong>没有这一讲</strong><button class="btn" id="back">回目录</button></div>`
    view.querySelector('#back').addEventListener('click', () => go('/catalog'))
    return
  }

  let section = SECTIONS.includes(query.section) ? query.section : ''
  let showAnswers = false

  function questions() {
    const all = store.getQuestions(grade, no)
    return section ? all.filter((q) => q.section === section) : all
  }

  function draw() {
    const all = store.getQuestions(grade, no)
    const list = questions()
    const bySection = Object.fromEntries(SECTIONS.map((s) => [s, all.filter((q) => q.section === s).length]))

    view.innerHTML = `
      <div class="card card-pad" style="margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="flex:1;min-width:220px">
            <div style="font-size:12.5px;color:var(--muted)">${esc(grade)} · ${esc(topicTag(lesson))}</div>
            <h2 style="margin:2px 0 0;font-size:20px">第 ${lesson.no} 讲　${esc(lesson.title)}</h2>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn" id="back-cat">目录</button>
            ${
              lesson.special
                ? ''
                : `<button type="button" class="btn btn-dark" id="practice-all" ${all.length ? '' : 'disabled'}>刷这一讲${all.length ? `（${all.length} 题）` : ''}</button>`
            }
          </div>
        </div>
        ${
          lesson.special
            ? `<div class="hint" style="margin-top:10px">这一讲是阅读拓展（数学万花筒 / 数学家的故事），书里没有练习题。</div>`
            : ''
        }
      </div>

      ${
        lesson.special
          ? ''
          : `<div class="section-tabs">
               <button type="button" class="section-tab ${section === '' ? 'active' : ''}" data-sec="">
                 <span class="cnt">${all.length} 题</span>
                 <strong>全部</strong><span>三篇合在一起</span>
               </button>
               ${SECTIONS.map(
                 (s) => `
                 <button type="button" class="section-tab ${section === s ? 'active' : ''}" data-sec="${s}">
                   <span class="cnt">${bySection[s]} 题</span>
                   <strong>${s}</strong><span>${esc(SECTION_DESC[s])}</span>
                 </button>`,
               ).join('')}
             </div>`
      }

      <div class="list-head no-print">
        <span>${list.length} 道题${section ? ` · ${section}` : ''}</span>
        <span style="display:flex;gap:8px;flex-wrap:wrap">
          ${
            list.length
              ? `<button type="button" class="btn btn-sm" id="toggle-ans">${showAnswers ? '收起答案' : '展开答案'}</button>
                 <button type="button" class="btn btn-sm" id="print-blank">打印复做卷</button>
                 <button type="button" class="btn btn-sm" id="print-full">打印（含答案）</button>
                 ${section ? `<button type="button" class="btn btn-sm btn-dark" id="practice-sec">刷${section}</button>` : ''}`
              : ''
          }
          <button type="button" class="btn btn-sm" id="to-admin">录入 / 拆题</button>
        </span>
      </div>

      <div class="card" id="qlist">
        ${
          list.length
            ? list.map((q, i) => renderQ(q, i)).join('')
            : `<div class="empty">
                 <strong>这一讲还没有题目</strong>
                 到「题库管理」上传这一讲的 PDF 或扫描图，让 AI 拆题后校对入库。
                 <div style="margin-top:14px"><button class="btn btn-dark" id="empty-admin">去录入</button></div>
               </div>`
        }
      </div>`

    wire(list)
  }

  function renderQ(q, i) {
    const opts = optionsOf(q)
    return `
      <div class="q-item">
        <div class="q-item-head">
          <span class="q-index">${q.seq || i + 1}.</span>
          <span class="tag">${esc(q.section)}</span>
          ${q.knowledgePoint ? `<span class="tag tag-amber">${esc(q.knowledgePoint)}</span>` : ''}
          ${q.stars ? `<span class="stars" title="难度星级">${stars(q.stars)}</span>` : ''}
          <span class="q-tools no-print">
            ${q.hasFigure && q.sourcePage ? `<button type="button" class="btn btn-sm" data-fig="${q.sourcePage}">看原图</button>` : ''}
            <button type="button" class="btn btn-sm" data-edit="${q.id}">编辑</button>
            <button type="button" class="btn btn-sm btn-danger" data-del="${q.id}">删除</button>
          </span>
        </div>
        <div class="q-stem">${escLines(q.stem)}</div>
        ${opts.length ? `<ul class="q-options">${opts.map((o) => `<li><b>${esc(o.k)}.</b><span>${escLines(o.t)}</span></li>`).join('')}</ul>` : ''}
        <div class="answer-box print-answer-block" style="${showAnswers ? 'display:block' : ''}">
          <div><b>答案：</b>${escLines(q.answer || '—')}</div>
          ${q.analysis ? `<div style="margin-top:4px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
          ${q.answerSource === 'ai' ? `<div style="margin-top:4px;color:var(--muted);font-size:12.5px">答案由 AI 生成，请以原书为准</div>` : ''}
        </div>
      </div>`
  }

  function wire(list) {
    view.querySelector('#back-cat').addEventListener('click', () =>
      go(`/catalog?grade=${encodeURIComponent(grade)}`),
    )
    view.querySelector('#practice-all')?.addEventListener('click', () =>
      go(`/practice/${encodeURIComponent(grade)}/${no}`),
    )
    view.querySelector('#practice-sec')?.addEventListener('click', () =>
      go(`/practice/${encodeURIComponent(grade)}/${no}?section=${encodeURIComponent(section)}`),
    )
    view.querySelector('#to-admin').addEventListener('click', () =>
      go(`/admin?grade=${encodeURIComponent(grade)}&lesson=${no}`),
    )
    view.querySelector('#empty-admin')?.addEventListener('click', () =>
      go(`/admin?grade=${encodeURIComponent(grade)}&lesson=${no}`),
    )
    view.querySelector('#toggle-ans')?.addEventListener('click', () => {
      showAnswers = !showAnswers
      draw()
    })
    view.querySelector('#print-blank')?.addEventListener('click', () => printAs(false))
    view.querySelector('#print-full')?.addEventListener('click', () => printAs(true))

    view.querySelectorAll('[data-sec]').forEach((btn) =>
      btn.addEventListener('click', () => {
        section = btn.dataset.sec
        draw()
      }),
    )

    view.querySelectorAll('[data-fig]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const page = Number(btn.dataset.fig)
        const url = await store.getPageImage(grade, no, page)
        if (!url) {
          toast('这一页没有留存原图')
          return
        }
        showImage(url, `${grade} 第 ${no} 讲 · 第 ${page} 页原图`)
      }),
    )

    view.querySelectorAll('[data-edit]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const q = list.find((x) => x.id === btn.dataset.edit)
        if (q) editQuestion(q)
      }),
    )

    view.querySelectorAll('[data-del]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: '删除这道题',
          message: '删除后无法恢复，练习记录里的作答不受影响。',
          confirmText: '删除',
          danger: true,
        })
        if (!ok) return
        await store.deleteQuestion(grade, no, btn.dataset.del)
        toast('已删除')
        draw()
      }),
    )
  }

  function printAs(withAnswer) {
    document.body.classList.toggle('print-answer', withAnswer)
    document.body.classList.toggle('print-blank', !withAnswer)
    const done = () => {
      document.body.classList.remove('print-answer')
      document.body.classList.remove('print-blank')
    }
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    setTimeout(done, 800)
  }

  function editQuestion(q) {
    const card = openModal({
      title: '编辑题目',
      width: 760,
      body: `
        <div class="review-item" style="border:0;padding:0">
          <div class="grid">
            <div class="three">
              <div class="field"><label>所属篇</label>
                <select class="select" id="e-section">
                  ${SECTIONS.map((s) => `<option value="${s}" ${s === q.section ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
              </div>
              <div class="field"><label>题号</label><input class="input" id="e-seq" type="number" value="${q.seq}" /></div>
              <div class="field"><label>难度星级（1-5，可空）</label><input class="input" id="e-stars" type="number" min="1" max="5" value="${q.stars ?? ''}" /></div>
            </div>
            <div class="field"><label>题干</label><textarea class="textarea" id="e-stem">${esc(q.stem)}</textarea></div>
            <div class="field"><label>答案</label><textarea class="textarea" id="e-answer" style="min-height:70px">${esc(q.answer)}</textarea></div>
            <div class="field"><label>解析</label><textarea class="textarea" id="e-analysis" style="min-height:90px">${esc(q.analysis)}</textarea></div>
            <div class="two">
              <div class="field"><label>知识点</label><input class="input" id="e-kp" value="${esc(q.knowledgePoint)}" /></div>
              <div class="field"><label>原书页码（看图用）</label><input class="input" id="e-page" type="number" value="${q.sourcePage ?? ''}" /></div>
            </div>
          </div>
        </div>`,
      foot: `<button type="button" class="btn" id="e-cancel">取消</button>
             <button type="button" class="btn btn-dark" id="e-save">保存</button>`,
    })
    card.querySelector('#e-cancel').addEventListener('click', closeModal)
    card.querySelector('#e-save').addEventListener('click', async () => {
      await store.updateQuestion(grade, no, q.id, {
        section: card.querySelector('#e-section').value,
        seq: Number(card.querySelector('#e-seq').value) || q.seq,
        stars: card.querySelector('#e-stars').value ? Number(card.querySelector('#e-stars').value) : null,
        stem: card.querySelector('#e-stem').value,
        answer: card.querySelector('#e-answer').value,
        analysis: card.querySelector('#e-analysis').value,
        knowledgePoint: card.querySelector('#e-kp').value,
        sourcePage: card.querySelector('#e-page').value ? Number(card.querySelector('#e-page').value) : null,
        answerSource: 'manual',
      })
      closeModal()
      toast('已保存')
      draw()
    })
  }

  draw()
}
