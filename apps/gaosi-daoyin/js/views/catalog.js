// 讲次目录：按年级 → 专题分组 → 24 讲
import * as store from '../store.js'
import { GRADES, lessonsByTopic, topicTag, SECTIONS } from '../data/catalog.js'
import { esc } from '../util.js'
import { go } from '../app.js'

export async function renderCatalog(view, params, query) {
  const profile = store.currentProfile()
  const grade = GRADES.includes(query.grade) ? query.grade : profile?.grade || '三年级'
  const counts = store.questionCounts()

  function draw() {
    const groups = lessonsByTopic(grade)
    view.innerHTML = `
      <div class="grade-bar">
        ${GRADES.map(
          (g) => `
          <button type="button" class="grade-pill ${g === grade ? 'active' : ''}" data-g="${esc(g)}">
            ${esc(g)}<small>${store.gradeTotals()[g]?.total || 0} 题</small>
          </button>`,
        ).join('')}
      </div>

      ${groups
        .map(
          (group) => `
        <div class="topic-block">
          <div class="topic-head">
            <span class="dot"></span>${esc(group.topic)}
            <small>${group.lessons.length} 讲</small>
          </div>
          <div class="lesson-grid">
            ${group.lessons.map((l) => lessonCard(l)).join('')}
          </div>
        </div>`,
        )
        .join('')}

      <div class="hint" style="margin-top:20px">
        讲次编号与书中一致，每册 24 讲。点进某一讲可以按「兴趣篇 / 拓展篇 / 超越篇」刷题、打印或录入题目。
      </div>`

    view.querySelectorAll('[data-g]').forEach((btn) =>
      btn.addEventListener('click', () => go(`/catalog?grade=${encodeURIComponent(btn.dataset.g)}`)),
    )
    view.querySelectorAll('[data-lesson]').forEach((btn) =>
      btn.addEventListener('click', () =>
        go(`/lesson/${encodeURIComponent(grade)}/${btn.dataset.lesson}`),
      ),
    )
  }

  function lessonCard(lesson) {
    const key = `${grade}-${lesson.no}`
    const row = counts[key]
    const done = profile ? store.lessonProgress(profile.id, grade, lesson.no) : new Set()
    const chips = lesson.special
      ? `<span class="sec-chip">阅读拓展 · 无练习题</span>`
      : SECTIONS.map((s) => {
          const n = row?.[s] || 0
          const cls = n === 0 ? '' : done.has(s) ? 'done' : 'on'
          return `<span class="sec-chip ${cls}">${s.slice(0, 2)} ${n}</span>`
        }).join('')
    return `
      <button type="button" class="lesson-card ${row ? '' : 'empty-lesson'}" data-lesson="${lesson.no}">
        <div class="lesson-no">第 ${lesson.no} 讲 · ${esc(topicTag(lesson))}</div>
        <div class="lesson-title">${esc(lesson.title)}</div>
        <div class="lesson-foot">${chips}</div>
      </button>`
  }

  draw()
}
