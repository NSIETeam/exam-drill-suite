// 真题库：学段 → 年级 → 学科 / 区域 / 学年 / 学期 筛选 + 关键词搜索
import { STAGES, GRADES } from '../config.js'
import { fetchGradeCounts, fetchFacets, listPapers } from '../api.js'
import { esc, $, $$, toast } from '../util.js'
import { downloadPaper, paperMeta } from '../paperUtil.js'
import { go } from '../app.js'

const PAGE_SIZE = 20
const STORE_KEY = 'jn_exam_filter_v1'

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY)) || {}
  } catch {
    return {}
  }
}

export async function renderPapers(view, _params, query) {
  const prefs = loadPrefs()
  // 首页的学段入口会带 ?stage=xxx 进来，优先于上次记住的筛选
  const fromStage = query?.get('stage')
  const fromGrade = query?.get('grade')
  const prefsStage = STAGES.includes(fromStage)
    ? fromStage
    : STAGES.includes(prefs.stage)
      ? prefs.stage
      : '初中'
  // 年级口径会调整，旧缓存里的年级如果已不存在就丢弃，否则会筛出空列表
  const prefsGrade = (GRADES[prefsStage] || []).includes(fromGrade)
    ? fromGrade
    : (GRADES[prefsStage] || []).includes(prefs.grade)
      ? prefs.grade
      : ''
  const ui = {
    stage: prefsStage,
    grade: prefsGrade,
    subject: '',
    region: '',
    schoolYear: '',
    term: '',
    keyword: '',
    page: 1,
  }

  const [counts, facets] = await Promise.all([fetchGradeCounts(), fetchFacets()])

  function savePrefs() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ stage: ui.stage, grade: ui.grade }))
    } catch {
      /* 忽略 */
    }
  }

  function gradesOf(stage) {
    return GRADES[stage] || []
  }

  function optionsFor(field, stage, grade) {
    const rows = facets.filter((f) => f.stage === stage && (!grade || f.grade === grade))
    const values = Array.from(new Set(rows.map((r) => r[field]).filter(Boolean)))
    if (field === 'school_year') return values.sort().reverse()
    return values.sort()
  }

  function totalOf(stage, grade) {
    return counts[`${stage}/${grade}`] || 0
  }

  function stageTotal(stage) {
    return gradesOf(stage).reduce((sum, g) => sum + totalOf(stage, g), 0)
  }

  view.innerHTML = `
    <div class="stage-tabs" id="stage-tabs"></div>
    <div class="grade-tabs" id="grade-tabs"></div>
    <div class="card filters" id="filters"></div>
    <div class="list-head"><span id="count-text">加载中…</span><span id="reset-wrap"></span></div>
    <div class="card" id="paper-list"></div>
    <div class="pager" id="pager"></div>`

  function renderStages() {
    $('#stage-tabs', view).innerHTML = STAGES.map(
      (s) => `<button type="button" class="stage-tab ${s === ui.stage ? 'active' : ''}" data-stage="${s}">
        ${s} <span style="opacity:.7;font-size:12.5px">${stageTotal(s)}</span>
      </button>`,
    ).join('')
    $$('#stage-tabs .stage-tab', view).forEach((btn) =>
      btn.addEventListener('click', () => {
        ui.stage = btn.dataset.stage
        ui.grade = ''
        ui.subject = ''
        ui.region = ''
        ui.schoolYear = ''
        ui.term = ''
        ui.page = 1
        savePrefs()
        renderAll()
        load()
      }),
    )
  }

  function renderGrades() {
    const grades = gradesOf(ui.stage)
    $('#grade-tabs', view).innerHTML = grades
      .map(
        (g) => `
        <button type="button" class="grade-tab ${g === ui.grade ? 'active' : ''}" data-grade="${g}">
          <div class="g-name">${g}</div>
          <div class="g-count">${totalOf(ui.stage, g)}<small>套</small></div>
        </button>`,
      )
      .join('')
    $$('#grade-tabs .grade-tab', view).forEach((btn) =>
      btn.addEventListener('click', () => {
        ui.grade = ui.grade === btn.dataset.grade ? '' : btn.dataset.grade
        ui.page = 1
        savePrefs()
        renderGrades()
        renderFilters()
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
    $('#filters', view).innerHTML = `
      ${selectHtml('subject', '学科', ui.subject, optionsFor('subject', ui.stage, ui.grade))}
      ${selectHtml('region', '区域', ui.region, optionsFor('region', ui.stage, ui.grade))}
      ${selectHtml('school_year', '学年', ui.schoolYear, optionsFor('school_year', ui.stage, ui.grade))}
      ${selectHtml('term', '学期', ui.term, optionsFor('term', ui.stage, ui.grade))}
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
    $('#count-text', view).textContent = `共 ${total} 套真题`
    const hasFilter = ui.grade || ui.subject || ui.region || ui.schoolYear || ui.term || ui.keyword
    $('#reset-wrap', view).innerHTML = hasFilter
      ? `<button type="button" class="btn btn-ghost btn-sm" id="reset">清除筛选</button>`
      : ''
    $('#reset', view)?.addEventListener('click', () => {
      Object.assign(ui, { grade: '', subject: '', region: '', schoolYear: '', term: '', keyword: '', page: 1 })
      savePrefs()
      renderAll()
      load()
    })

    if (!rows.length) {
      $('#paper-list', view).innerHTML = `
        <div class="empty">
          <strong>还没有符合条件的真题</strong>
          换个学段或学科看看，管理员上传后会出现在这里。
        </div>`
      $('#pager', view).innerHTML = ''
      return
    }

    $('#paper-list', view).innerHTML = rows
      .map((p) => {
        const year = (p.school_year || '').slice(0, 4) || '—'
        return `
        <div class="paper-row">
          <div class="paper-year">
            <strong>${esc(year)}年</strong>
            <span>${esc(p.term || '')}</span>
          </div>
          <div class="paper-main">
            <div class="paper-title">${esc(p.title)}</div>
            <div class="paper-meta">${paperMeta(p).map((m) => `<span>${esc(m)}</span>`).join('')}</div>
          </div>
          <div class="paper-actions">
            <button type="button" class="btn" data-act="view" data-id="${p.id}">查看试卷</button>
            <button type="button" class="btn btn-dark" data-act="practice" data-id="${p.id}">线上刷题</button>
            <button type="button" class="btn btn-ghost" data-act="download" data-id="${p.id}">下载</button>
          </div>
        </div>`
      })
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
    list.innerHTML = `<div style="padding:16px"><div class="skeleton sk-row"></div><div class="skeleton sk-row"></div></div>`
    try {
      const { rows, total } = await listPapers(
        {
          stage: ui.stage,
          grade: ui.grade,
          subject: ui.subject,
          region: ui.region,
          schoolYear: ui.schoolYear,
          term: ui.term,
          keyword: ui.keyword,
        },
        ui.page,
        PAGE_SIZE,
      )
      renderList(rows, total)
    } catch (error) {
      console.error('[papers]', error)
      list.innerHTML = `<div class="empty"><strong>加载失败</strong>${esc(error?.message || '请稍后重试')}</div>`
      toast('真题列表加载失败', 'error')
    }
  }

  function renderAll() {
    renderStages()
    renderGrades()
    renderFilters()
  }

  renderAll()
  await load()
}
