// 试卷详情：左侧原卷 PDF，右侧题目与解析
import { state } from '../cloud.js'
import { getPaper, getQuestions, getSignedUrl } from '../api.js'
import { esc, escLines, optionsOf, formatSize } from '../util.js'
import { downloadPaper } from '../paperUtil.js'
import { showImage } from '../imageViewer.js'
import { go } from '../app.js'

export async function renderPaperDetail(view, params) {
  const id = Number(params[0])
  const paper = await getPaper(id)
  if (!paper) {
    view.innerHTML = `<div class="empty"><strong>试卷不存在或已下架</strong><button class="btn" id="back">返回真题库</button></div>`
    view.querySelector('#back').addEventListener('click', () => go('/papers'))
    return
  }
  const questions = await getQuestions(id)
  // 拆题时把每页渲染成图片存在这里，题目标了「有图」时用它回查原卷版面
  const pageImages = Array.isArray(paper.page_images) ? paper.page_images : []
  let showAnswers = false

  view.innerHTML = `
    <div class="card card-pad" style="margin-bottom:16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap">
      <div style="flex:1;min-width:240px">
        <div style="font-size:17px;font-weight:700">${esc(paper.title)}</div>
        <div style="font-size:13px;color:var(--muted);margin-top:4px">
          ${esc(paper.school)} · ${esc(paper.subject)} · ${esc(paper.exam_year || '')}年 · ${esc(paper.exam_type || '')}
          ${paper.duration_min ? ` · 限时 ${paper.duration_min} 分钟` : ''}
          ${paper.total_score ? ` · 满分 ${paper.total_score} 分` : ''}
          ${paper.file_size ? ` · ${formatSize(paper.file_size)}` : ''} · ${questions.length} 道题
        </div>
        ${paper.is_sample ? `<div style="margin-top:8px;font-size:12.5px;color:var(--muted)">这套是按该校密考题型编写的示例卷，仅用于体验功能；真实密考卷请由老师在「题库管理」上传。</div>` : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn" id="back">返回</button>
        ${paper.file_path ? `<button type="button" class="btn" id="dl">下载 / 打印原卷</button>` : ''}
        ${questions.length ? `<button type="button" class="btn btn-amber" id="practice">线上刷题</button>` : ''}
      </div>
    </div>

    <div class="detail-grid">
      <div class="card">
        <div class="card-head">原卷预览</div>
        <div id="pdf-box"></div>
      </div>
      <div class="card">
        <div class="card-head">
          题目列表
          <span class="spacer"></span>
          <button type="button" class="btn btn-sm" id="toggle-ans">显示答案解析</button>
        </div>
        <div id="q-list"></div>
      </div>
    </div>`

  view.querySelector('#back').addEventListener('click', () => history.back())
  view.querySelector('#dl')?.addEventListener('click', () => downloadPaper(paper))
  view.querySelector('#practice')?.addEventListener('click', () => go(`/practice/${paper.id}`))

  // PDF 预览需要登录（云存储只对登录用户签发链接）
  const pdfBox = view.querySelector('#pdf-box')
  if (!paper.file_path) {
    pdfBox.innerHTML = `<div class="empty"><strong>未上传原卷</strong>这份试卷只有线上题目。</div>`
  } else if (!state.user) {
    pdfBox.innerHTML = `
      <div class="empty">
        <strong>登录后查看原卷</strong>
        <button type="button" class="btn btn-dark" id="login-now">去登录</button>
      </div>`
    pdfBox.querySelector('#login-now').addEventListener('click', () => go('/login'))
  } else {
    pdfBox.innerHTML = `<div class="empty"><span>正在生成预览…</span></div>`
    try {
      const url = await getSignedUrl(paper.file_path, 3600)
      pdfBox.innerHTML = `<iframe class="pdf-frame" src="${esc(url)}" title="${esc(paper.title)}"></iframe>`
    } catch (error) {
      console.error('[pdf]', error)
      pdfBox.innerHTML = `<div class="empty"><strong>预览失败</strong>${esc(error?.message || '请稍后重试')}</div>`
    }
  }

  const qList = view.querySelector('#q-list')
  function renderQuestions() {
    if (!questions.length) {
      qList.innerHTML = `<div class="empty"><strong>还没有拆出题目</strong>管理员上传并拆题后可以线上刷。</div>`
      return
    }
    qList.innerHTML = questions
      .map((q) => {
        const opts = optionsOf(q)
        return `
        <div class="q-item">
          <div class="q-head">
            <span class="q-index">${q.seq}.</span>
            <span class="tag">${esc(q.qtype)}</span>
            ${q.knowledge_point ? `<span class="tag tag-amber">${esc(q.knowledge_point)}</span>` : ''}
            ${q.score ? `<span class="tag">${esc(q.score)} 分</span>` : ''}
          </div>
          <div class="q-stem">${escLines(q.stem)}</div>
          ${
            q.has_figure && pageImages.length
              ? `<button type="button" class="fig-link" data-page="${q.source_page || ''}">原题有图 · 看第 ${q.source_page || '?'} 页原图</button>`
              : ''
          }
          ${
            opts.length
              ? `<ul class="q-options">${opts.map((o) => `<li><b>${esc(o.k)}.</b><span>${escLines(o.t)}</span></li>`).join('')}</ul>`
              : ''
          }
          ${
            showAnswers
              ? `<div class="answer-box">
                   <div><b>答案：</b>${escLines(q.answer || '—')}</div>
                   ${q.analysis ? `<div style="margin-top:6px"><b>解析：</b>${escLines(q.analysis)}</div>` : ''}
                   ${q.answer_source === 'ai' ? `<div style="margin-top:6px;color:var(--muted);font-size:12.5px">答案由 AI 生成，请以原卷为准</div>` : ''}
                 </div>`
              : ''
          }
        </div>`
      })
      .join('')

    qList.querySelectorAll('.fig-link').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const page = Number(btn.dataset.page)
        const path = pageImages[page - 1]
        if (!path) {
          btn.textContent = '这一页没有留存原图'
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
          btn.textContent = '原图加载失败'
        } finally {
          btn.disabled = false
          setTimeout(() => {
            btn.textContent = label
          }, 600)
        }
      }),
    )
  }

  view.querySelector('#toggle-ans').addEventListener('click', (e) => {
    showAnswers = !showAnswers
    e.currentTarget.textContent = showAnswers ? '隐藏答案解析' : '显示答案解析'
    renderQuestions()
  })

  renderQuestions()
}
