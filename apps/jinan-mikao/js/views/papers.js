// 密考真题库：名校 → 学科 / 年份 / 类型 筛选 + 关键词搜索
import { SCHOOLS, SUBJECTS, EXAM_TYPES } from '../config.js'
import { fetchSchoolCounts, fetchFacets, listPapers } from '../api.js'
import { esc, $, $$, toast } from '../util.js'
import { downloadPaper, paperMeta } from '../paperUtil.js'
import { go } from '../app.js'

const PAGE_SIZE = 20
const STORE_KEY = 'mk_exam_filter_v1'

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || {}
  } catch {
    return {}
  }
}

export async function renderPapers(view, _params, query) {
  const prefs = loadPrefs()
  const fromUrl = query?.get('school')
  const ui = {
    school: SCHOOLS.includes(fromUrl) ? fromUrl : SCHOOLS.includes(prefs.school) ? prefs.school : '',
    subject: '',
    examYear: '',
    examType: '',
    keyword: '',
    page: 1,
  }

  const [counts, facets] = await Promise.all([fetchSchoolCounts(), fetchFacets()])

  function savePrefs() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ school: ui.school }))
    } catch {
      /* 忽略 */
    }
  }

  function optionsFor(field) {
    const rows = facets.filter((f) => !ui.school || f.school === ui.school)
    const values = Array.from(new Set(rows.map((r) => r[field]).filter(Boolean)))
    if (field === 'exam_year') return values.sort().reverse()
    return values.sort()
  }

  view.innerHTML = `
    <div class="stage-tabs" id="school-tabs"></div>
    <div class="card filters" id="filters"></div>
    <div class="list-head"><span id="count-text">加载中…</span><span id="reset-wrap"></span></div>
    <div class="card" id="paper-list"></div>
    <div class="pager" id="pager"></div>`

  function renderSchools() {
    const total = SCHOOLS.reduce((sum, s) => sum + (counts[s] || 0), 0)
    $('#school-tabs', view).innerHTML =
      `<button type="button" class="stage-tab ${ui.school === '' ? 'active' : ''}" data-school="">全部名校 <span style="opacity:.7;font-size:12.5px">${total}</span></button>` +
      SCHOOLS.map(
        (s) => `<button type="button" class="stage-tab ${s === ui.school ? 'active' : ''}" data-school="${esc(s)}">
          ${esc(s)} <span style="opacity:.7;font-size:12.5px">${counts[s] || 0}</span>
        </button>`,
      ).join('')
    $$('#school-tabs .stage-tab', view).forEach((btn) =>
      btn.addEventListener('click', () => {
        ui.school = btn.dataset.school
        ui.subject = ''
        ui.examYear = ''
        ui.examType = ''
        ui.page = 1
        savePrefs()
        renderAll()
        load()
      }),
    )
  }

  function selectHtml(field, label, value, options) {
    return `
      <div class="field">
        <label>${label}</label>
        <select class="select" data-field="${field}">
          <option value="">全部${label}</option>
          ${options.map((o) => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('')}
        </select>
      </div>`
  }

  function renderFilters() {
    const years = optionsFor('exam_year')
    $('#filters', view).innerHTML = `
      ${selectHtml('subject', '学科', ui.subject, SUBJECTS)}
      ${selectHtml('exam_year', '年份', ui.examYear, years)}
      ${selectHtml('exam_type', '类型', ui.examType, EXAM_TYPES)}
      <div class="field">
        <label>搜索</label>
        <div class="search-wrap">
          <input class="input" id="kw" placeholder="按试卷名搜索" value="${esc(ui.keyword)}" />
          <button type="button" class="btn btn-dark" id="kw-btn">搜索</button>
        </div>
      </div>`

    $$('#filters select', view).forEach((sel) =>
      sel.addEventListener('change', () => {
        ui[sel.dataset.field] = sel.value
        ui.page = 1
        load()
      }),
    )
    $('#kw-btn', view).addEventListener('click', () => {
      ui.keyword = $('#kw', view).value.trim()
      ui.page = 1
      load()
    })
    $('#kw', view).addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('#kw-btn', view).click()
    })
  }

  function renderList(rows, total) {
    // 快速切页时，异步加载回来时这个视图可能已经被替换掉了
    if (!view.isConnected || !$('#count-text', view)) return
    $('#count-text', view).textContent = `共 ${total} 套密考卷`
    const hasFilter = ui.school || ui.subject || ui.examYear || ui.examType || ui.keyword
    $('#reset-wrap', view).innerHTML = hasFilter
      ? `<button type="button" class="btn btn-ghost btn-sm" id="reset">清除筛选</button>`
      : ''
    $('#reset', view)?.addEventListener('click', () => {
      Object.assign(ui, { school: '', subject: '', examYear: '', examType: '', keyword: '', page: 1 })
      savePrefs()
      renderAll()
      load()
    })

    if (!rows.length) {
      $('#paper-list', view).innerHTML = `
        <div class="empty">
          <strong>还没有符合条件的密考卷</strong>
          换个学校或学科看看，管理员上传后会出现在这里。
        </div>`
      $('#pager', view).innerHTML = ''
      return
    }

    $('#paper-list', view).innerHTML = rows
      .map(
        (p) => `
        <div class="paper-row">
          <div class="paper-year">
            <strong>${esc(p.exam_year || '—')}年</strong>
            <span>${esc(p.subject || '')}</span>
          </div>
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

    const byId = new Map(rows.map((r) => [String(r.id), r]))
    $$('#paper-list [data-act]', view).forEach((btn) =>
      btn.addEventListener('click', () => {
        const paper = byId.get(btn.dataset.id)
        if (!paper) return
        if (btn.dataset.act === 'view') go(`/paper/${paper.id}`)
        else if (btn.dataset.act === 'practice') go(`/practice/${paper.id}`)
        else downloadPaper(paper)
      }),
    )

    const pages = Math.ceil(total / PAGE_SIZE)
    if (pages <= 1) {
      $('#pager', view).innerHTML = ''
      return
    }
    $('#pager', view).innerHTML = `
      <button type="button" class="btn btn-sm" id="prev" ${ui.page <= 1 ? 'disabled' : ''}>上一页</button>
      <span>第 ${ui.page} / ${pages} 页</span>
      <button type="button" class="btn btn-sm" id="next" ${ui.page >= pages ? 'disabled' : ''}>下一页</button>`
    $('#prev', view)?.addEventListener('click', () => {
      ui.page -= 1
      load()
    })
    $('#next', view)?.addEventListener('click', () => {
      ui.page += 1
      load()
    })
  }

  async function load() {
    const list = $('#paper-list', view)
    if (!list) return
    list.innerHTML = `<div style="padding:16px"><div class="skeleton sk-row"></div><div class="skeleton sk-row"></div></div>`
    try {
      const { rows, total } = await listPapers(
        {
          school: ui.school,
          subject: ui.subject,
          examYear: ui.examYear,
          examType: ui.examType,
          keyword: ui.keyword,
        },
        ui.page,
        PAGE_SIZE,
      )
      renderList(rows, total)
    } catch (error) {
      if (!view.isConnected) return
      console.error('[papers]', error)
      list.innerHTML = `<div class="empty"><strong>加载失败</strong>${esc(error?.message || '请稍后重试')}</div>`
      toast('真题列表加载失败', 'error')
    }
  }

  function renderAll() {
    renderSchools()
    renderFilters()
  }

  renderAll()
  await load()
}
