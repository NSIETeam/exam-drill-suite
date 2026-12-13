// 题库管理：上传 PDF / 扫描图 → AI 拆题 → 人工校对 → 入库；也支持手动录题
import * as store from '../store.js'
import { GRADES, SECTIONS, getLesson, lessonsOf } from '../data/catalog.js'
import { esc, escLines, toast, copyText, formatSize, uniq } from '../util.js'
import * as parse from '../parse.js'
import { go, confirmDialog } from '../app.js'

export async function renderAdmin(view, params, query) {
  const profile = store.currentProfile()
  const st = {
    grade: GRADES.includes(query.grade) ? query.grade : profile?.grade || '三年级',
    lessonNo: Number(query.lesson) || 1,
    fileName: '',
    fileSize: 0,
    pageCount: 0,
    textLen: 0,
    chunks: [],
    chunkIndex: 0,
    images: [], // [{page, dataUrl}]
    imageMode: false,
    pending: [], // 待入库的题目
    busy: '',
    progress: '',
    models: [],
    model: '',
  }

  const cloudOn = parse.cloudReady()

  function lesson() {
    return getLesson(st.grade, st.lessonNo)
  }

  function existing() {
    return store.getQuestions(st.grade, st.lessonNo)
  }

  function draw() {
    const l = lesson()
    const count = existing().length
    view.innerHTML = `
      <div class="card card-pad" style="margin-bottom:14px">
        <div style="display:grid;grid-template-columns:1fr 1.4fr auto;gap:12px;align-items:end">
          <div class="field"><label>年级</label>
            <select class="select" id="a-grade">
              ${GRADES.map((g) => `<option value="${g}" ${g === st.grade ? 'selected' : ''}>${g}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>讲次</label><select class="select" id="a-lesson"></select></div>
          <button type="button" class="btn" id="a-open-lesson">查看这一讲（${count} 题）</button>
        </div>
        ${
          l?.special
            ? `<div class="hint" style="margin-top:10px">这一讲是阅读拓展，书里没有练习题，不用录入。</div>`
            : ''
        }
      </div>

      <div class="steps">
        <span class="step ${st.fileName ? 'done' : 'active'}"><i>1</i> 上传这一讲的 PDF / 扫描图</span>
        <span class="step ${st.chunks.length || st.imageMode ? 'active' : ''}"><i>2</i> 让 AI 拆题</span>
        <span class="step ${st.pending.length ? 'active' : ''}"><i>3</i> 校对并入库</span>
      </div>

      <div class="card card-pad" style="margin-bottom:14px">
        <div class="dropzone" id="drop">
          <strong>把这一讲的 PDF 或图片拖进来，或点击选择</strong>
          <span>支持 PDF、扫描件、JPG/PNG。整页会被存成图片，做题时点「看原图」就能回查图形。</span>
        </div>
        <input type="file" id="file" accept="application/pdf,image/*" multiple hidden />
        ${
          st.fileName
            ? `<div style="margin-top:12px;font-size:13.5px;color:var(--ink-2)">
                 已载入 <b>${esc(st.fileName)}</b>（${formatSize(st.fileSize)}${st.pageCount ? ` · ${st.pageCount} 页` : ''}）
                 · 提取到文字 ${st.textLen} 字${st.images.length ? ` · 存了 ${st.images.length} 张页面图` : ''}
               </div>`
            : ''
        }
        ${st.busy ? `<div style="margin-top:12px"><div class="progress"><i style="width:${st.progress || '10%'}"></i></div><div class="hint" style="margin-top:6px">${esc(st.busy)}</div></div>` : ''}
      </div>

      ${st.fileName ? stepTwo() : ''}
      ${st.pending.length ? stepThree() : ''}

      <div class="card card-pad" style="margin-top:14px">
        <div style="font-weight:600;margin-bottom:10px">手动加一道题</div>
        <div style="display:grid;gap:10px">
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
            <div class="field"><label>所属篇</label>
              <select class="select" id="m-section">${SECTIONS.map((s) => `<option value="${s}">${s}</option>`).join('')}</select>
            </div>
            <div class="field"><label>题号</label><input class="input" id="m-seq" type="number" placeholder="留空自动排" /></div>
            <div class="field"><label>难度星级</label><input class="input" id="m-stars" type="number" min="1" max="5" placeholder="1-5，可空" /></div>
          </div>
          <div class="field"><label>题干</label><textarea class="textarea" id="m-stem" placeholder="照书抄题干，图形题写清「如图」"></textarea></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="field"><label>答案</label><textarea class="textarea" id="m-answer" style="min-height:70px"></textarea></div>
            <div class="field"><label>解析</label><textarea class="textarea" id="m-analysis" style="min-height:70px"></textarea></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end">
            <div class="field"><label>知识点</label><input class="input" id="m-kp" placeholder="例如：鸡兔同笼" /></div>
            <button type="button" class="btn btn-dark" id="m-add">加入待入库</button>
          </div>
        </div>
      </div>`

    wire()
  }

  function stepTwo() {
    const l = lesson()
    const chunk = st.chunks[st.chunkIndex] || ''
    const promptText = parse.buildClipboardPrompt({
      grade: st.grade,
      lesson: l,
      chunk,
      index: st.chunkIndex,
      total: st.chunks.length,
      imageMode: st.imageMode,
    })

    return `
      <div class="card card-pad" style="margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div style="font-weight:600">第 2 步 · 让 AI 拆题</div>
          <span class="spacer" style="margin-left:auto"></span>
          ${
            cloudOn && !st.imageMode
              ? `<select class="select" id="model" style="width:auto;min-width:180px">
                   ${st.models.map((m) => `<option value="${esc(m.id || m.name)}" ${(m.id || m.name) === st.model ? 'selected' : ''}>${esc(m.name || m.id)}</option>`).join('')}
                 </select>
                 <button type="button" class="btn btn-dark" id="auto-parse">AI 一键拆题</button>`
              : ''
          }
        </div>

        ${
          cloudOn && !st.imageMode
            ? ''
            : `<div class="notice">
                 <strong>这份材料需要手动拆题：</strong>
                 ① 点「复制提示词」；② 粘贴到任意 AI 对话（WorkBuddy、DeepSeek、ChatGPT 都可以）；
                 ③ 把 AI 返回的 JSON 整段粘贴到下面的框里，点「解析」。
                 ${st.imageMode ? '这是扫描件，没有文字层：请把页面图片一起发给支持看图的 AI。' : ''}
               </div>`
        }

        ${
          st.chunks.length > 1
            ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
                 <button type="button" class="btn btn-sm" id="prev-chunk" ${st.chunkIndex === 0 ? 'disabled' : ''}>上一段</button>
                 <span style="font-size:13px;color:var(--muted)">第 ${st.chunkIndex + 1} / ${st.chunks.length} 段</span>
                 <button type="button" class="btn btn-sm" id="next-chunk" ${st.chunkIndex >= st.chunks.length - 1 ? 'disabled' : ''}>下一段</button>
               </div>`
            : ''
        }

        <div class="field">
          <label>提示词（已包含拆题规则和这一段的文字）</label>
          <textarea class="prompt-box" id="prompt" readonly>${esc(promptText)}</textarea>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 14px">
          <button type="button" class="btn btn-dark" id="copy-prompt">复制提示词</button>
          ${
            st.images.length
              ? `<button type="button" class="btn" id="dl-pages">下载页面图片（发给看图 AI 用）</button>`
              : ''
          }
        </div>

        <div class="field">
          <label>把 AI 返回的 JSON 粘贴到这里</label>
          <textarea class="prompt-box" id="json" placeholder='{"questions": [ ... ]}'></textarea>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button type="button" class="btn btn-dark" id="parse-json">解析到待校对列表</button>
          <button type="button" class="btn btn-ghost" id="clear-json">清空</button>
        </div>
        ${st.busy && cloudOn ? `<div class="hint" style="margin-top:8px">${esc(st.busy)}</div>` : ''}
      </div>`
  }

  function stepThree() {
    return `
      <div class="card" style="margin-bottom:14px">
        <div class="card-head">
          <span>第 3 步 · 校对（${st.pending.length} 题待入库）</span>
          <span class="spacer"></span>
          <button type="button" class="btn btn-sm" id="p-clear">清空</button>
          <button type="button" class="btn btn-sm btn-dark" id="p-save">全部入库</button>
        </div>
        ${st.pending
          .map(
            (q, i) => `
          <div class="review-item">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="q-index">${i + 1}.</span>
              <select class="select" data-f="section" data-i="${i}" style="width:auto">
                ${SECTIONS.map((s) => `<option value="${s}" ${s === q.section ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
              <input class="input" data-f="seq" data-i="${i}" type="number" value="${q.seq}" style="width:76px" title="题号" />
              <input class="input" data-f="stars" data-i="${i}" type="number" min="1" max="5" value="${q.stars ?? ''}" style="width:76px" placeholder="星级" />
              <input class="input" data-f="knowledgePoint" data-i="${i}" value="${esc(q.knowledgePoint)}" placeholder="知识点" style="width:140px" />
              <span style="margin-left:auto"></span>
              <button type="button" class="btn btn-sm btn-danger" data-del="${i}">去掉</button>
            </div>
            <div class="grid">
              <div class="field"><label>题干</label><textarea class="textarea" data-f="stem" data-i="${i}" style="min-height:70px">${esc(q.stem)}</textarea></div>
              <div class="two">
                <div class="field"><label>答案</label><textarea class="textarea" data-f="answer" data-i="${i}" style="min-height:70px">${esc(q.answer)}</textarea></div>
                <div class="field"><label>解析</label><textarea class="textarea" data-f="analysis" data-i="${i}" style="min-height:70px">${esc(q.analysis)}</textarea></div>
              </div>
            </div>
          </div>`,
          )
          .join('')}
        <div style="padding:14px 18px;display:flex;justify-content:flex-end;gap:8px">
          <button type="button" class="btn btn-dark" id="p-save2">全部入库</button>
        </div>
      </div>`
  }

  function fillLessonSelect() {
    const sel = view.querySelector('#a-lesson')
    if (!sel) return
    const list = lessonsOf(st.grade)
    const counts = store.questionCounts()
    sel.innerHTML = list
      .map((l) => {
        const n = counts[`${st.grade}-${l.no}`]?.total || 0
        return `<option value="${l.no}" ${l.no === st.lessonNo ? 'selected' : ''}>第 ${l.no} 讲 ${esc(l.title)}${n ? `（${n} 题）` : ''}</option>`
      })
      .join('')
  }

  function wire() {
    fillLessonSelect()

    view.querySelector('#a-grade')?.addEventListener('change', (e) => {
      st.grade = e.target.value
      st.lessonNo = 1
      resetUpload()
      draw()
    })
    view.querySelector('#a-lesson')?.addEventListener('change', (e) => {
      st.lessonNo = Number(e.target.value)
      resetUpload()
      draw()
    })
    view.querySelector('#a-open-lesson')?.addEventListener('click', () =>
      go(`/lesson/${encodeURIComponent(st.grade)}/${st.lessonNo}`),
    )

    const drop = view.querySelector('#drop')
    const fileInput = view.querySelector('#file')
    if (drop) {
      drop.addEventListener('click', () => fileInput.click())
      drop.addEventListener('dragover', (e) => {
        e.preventDefault()
        drop.classList.add('drag')
      })
      drop.addEventListener('dragleave', () => drop.classList.remove('drag'))
      drop.addEventListener('drop', (e) => {
        e.preventDefault()
        drop.classList.remove('drag')
        if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files)
      })
      fileInput.addEventListener('change', () => {
        if (fileInput.files?.length) handleFiles(fileInput.files)
      })
    }

    view.querySelector('#prev-chunk')?.addEventListener('click', () => {
      st.chunkIndex = Math.max(0, st.chunkIndex - 1)
      draw()
    })
    view.querySelector('#next-chunk')?.addEventListener('click', () => {
      st.chunkIndex = Math.min(st.chunks.length - 1, st.chunkIndex + 1)
      draw()
    })
    view.querySelector('#copy-prompt')?.addEventListener('click', async () => {
      const ok = await copyText(view.querySelector('#prompt').value)
      toast(ok ? '提示词已复制，去 AI 对话里粘贴' : '复制失败，请手动全选复制', ok ? 'ok' : 'error')
    })
    view.querySelector('#dl-pages')?.addEventListener('click', downloadPages)
    view.querySelector('#clear-json')?.addEventListener('click', () => {
      view.querySelector('#json').value = ''
    })
    view.querySelector('#parse-json')?.addEventListener('click', () => {
      try {
        const list = parse.parseQuestionsJson(view.querySelector('#json').value)
        st.pending = parse.dedupeQuestions([...st.pending, ...list])
        toast(`解析出 ${list.length} 题，已加入待校对列表`, 'ok')
        draw()
      } catch (error) {
        toast(error.message || '解析失败', 'error')
      }
    })

    view.querySelector('#auto-parse')?.addEventListener('click', autoParse)

    view.querySelectorAll('[data-f]').forEach((el) =>
      el.addEventListener('input', () => {
        const i = Number(el.dataset.i)
        const f = el.dataset.f
        const v = el.value
        st.pending[i][f] = f === 'seq' || f === 'stars' ? (v === '' ? null : Number(v)) : v
      }),
    )
    view.querySelectorAll('[data-del]').forEach((btn) =>
      btn.addEventListener('click', () => {
        st.pending.splice(Number(btn.dataset.del), 1)
        draw()
      }),
    )
    view.querySelector('#p-clear')?.addEventListener('click', () => {
      st.pending = []
      draw()
    })
    const saveAll = async () => {
      if (!st.pending.length) return
      await store.addQuestions(st.grade, st.lessonNo, st.pending)
      const n = st.pending.length
      st.pending = []
      toast(`已入库 ${n} 题`, 'ok')
      draw()
    }
    view.querySelector('#p-save')?.addEventListener('click', saveAll)
    view.querySelector('#p-save2')?.addEventListener('click', saveAll)

    view.querySelector('#m-add')?.addEventListener('click', () => {
      const stem = view.querySelector('#m-stem').value.trim()
      if (!stem) {
        toast('先写题干', 'error')
        return
      }
      st.pending.push({
        section: view.querySelector('#m-section').value,
        seq: Number(view.querySelector('#m-seq').value) || 0,
        stars: view.querySelector('#m-stars').value ? Number(view.querySelector('#m-stars').value) : null,
        stem,
        answer: view.querySelector('#m-answer').value,
        analysis: view.querySelector('#m-analysis').value,
        knowledgePoint: view.querySelector('#m-kp').value,
        qtype: '解答',
        options: [],
        hasFigure: false,
        sourcePage: null,
        answerSource: 'manual',
      })
      draw()
    })
  }

  function resetUpload() {
    st.fileName = ''
    st.fileSize = 0
    st.pageCount = 0
    st.textLen = 0
    st.chunks = []
    st.chunkIndex = 0
    st.images = []
    st.imageMode = false
    st.busy = ''
  }

  async function handleFiles(files) {
    const list = Array.from(files)
    const pdf = list.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name))
    const images = list.filter((f) => f !== pdf)
    const tooBig = list.find((f) => f.size > parse.MAX_UPLOAD_BYTES)
    if (tooBig) {
      toast(`文件太大（${formatSize(tooBig.size)}），单次上限 ${formatSize(parse.MAX_UPLOAD_BYTES)}`, 'error')
      return
    }

    try {
      if (pdf) {
        st.busy = '正在读取 PDF 文字…'
        st.progress = '20%'
        draw()
        const extracted = await parse.extractTextFromPdf(pdf, (i, n) => {
          st.busy = `正在读取 PDF 文字… 第 ${i} / ${n} 页`
          st.progress = `${Math.round((i / n) * 40)}%`
          const bar = view.querySelector('.progress i')
          if (bar) bar.style.width = st.progress
        })
        st.textLen = extracted.text.replace(/\s/g, '').length
        st.pageCount = extracted.pageCount
        st.chunks = parse.splitIntoChunks(extracted.text)
        st.chunkIndex = 0

        st.busy = '正在把每一页存成图片…'
        draw()
        st.images = await parse.renderPageImages(pdf, (i, n) => {
          st.busy = `正在把每一页存成图片… 第 ${i} / ${n} 页`
          const bar = view.querySelector('.progress i')
          if (bar) bar.style.width = `${40 + Math.round((i / n) * 55)}%`
        })
        st.imageMode = st.textLen < 200
      } else if (images.length) {
        st.busy = '正在读取图片…'
        draw()
        st.images = await parse.readImageFiles(images)
        st.pageCount = st.images.length
        st.textLen = 0
        st.chunks = []
        st.imageMode = true
      } else {
        toast('请选择 PDF 或图片', 'error')
        return
      }

      st.fileName = pdf ? pdf.name : `${images.length} 张图片`
      st.fileSize = list.reduce((a, f) => a + f.size, 0)
      await store.savePageImages(st.grade, st.lessonNo, st.images)
      st.busy = ''
      st.progress = '100%'
      toast(
        st.imageMode
          ? '这是扫描件，没有文字层：按提示用「图片 + 提示词」让 AI 拆题'
          : `已提取 ${st.chunks.length} 段文字，可以开始拆题`,
        'ok',
      )
      draw()
    } catch (error) {
      console.error('[upload]', error)
      st.busy = ''
      toast(error.message || '文件读取失败', 'error')
      draw()
    }
  }

  async function downloadPages() {
    for (const item of st.images) {
      const a = document.createElement('a')
      a.href = item.dataUrl
      a.download = `${st.grade}-第${st.lessonNo}讲-第${item.page}页.jpg`
      document.body.appendChild(a)
      a.click()
      a.remove()
      await new Promise((r) => setTimeout(r, 350))
    }
    toast(`已开始下载 ${st.images.length} 张页面图`, 'ok')
  }

  async function autoParse() {
    if (!st.chunks.length) {
      toast('扫描件没有文字层，无法自动拆题，请用图片 + 提示词的方式', 'error')
      return
    }
    const l = lesson()
    const all = []
    try {
      for (let i = 0; i < st.chunks.length; i += 1) {
        st.busy = `AI 正在拆第 ${i + 1} / ${st.chunks.length} 段…`
        const bar = view.querySelector('.progress i')
        if (bar) bar.style.width = `${Math.round(((i + 1) / st.chunks.length) * 100)}%`
        const list = await parse.parseChunkWithCloud({
          grade: st.grade,
          lesson: l,
          chunk: st.chunks[i],
          index: i,
          total: st.chunks.length,
          model: st.model,
        })
        all.push(...list)
      }
      st.pending = parse.dedupeQuestions([...st.pending, ...all])
      st.busy = ''
      toast(`AI 拆出 ${all.length} 题，请校对后入库`, 'ok')
      draw()
    } catch (error) {
      console.error('[auto-parse]', error)
      st.busy = ''
      toast(parse.describeLlmError(error), 'error')
      draw()
    }
  }

  async function loadModels() {
    try {
      st.models = await parse.listModels()
      st.model = st.models[0]?.id || st.models[0]?.name || ''
    } catch (error) {
      console.error('[models]', error)
    }
  }

  if (cloudOn) await loadModels()
  draw()
}
