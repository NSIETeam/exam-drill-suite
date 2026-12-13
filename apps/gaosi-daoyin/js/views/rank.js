// 排行榜：积分 / 刷题量 / 正确率三个榜，按本周、本月、全部时间统计
// 只统计这台设备上的学生身份；老师身份不参与排名。
import * as store from '../store.js'
import { GRADES } from '../data/catalog.js'
import { esc } from '../util.js'
import { go } from '../app.js'

const RANGES = [
  { key: 'week', label: '本周', days: 7 },
  { key: 'month', label: '本月', days: 30 },
  { key: 'all', label: '全部', days: null },
]

const BOARDS = [
  { key: 'points', label: '积分榜', unit: '分', hint: '答对题、完成练习、全对和连续打卡都会加分' },
  { key: 'volume', label: '刷题量榜', unit: '题', hint: '比谁刷得多，量上去了成绩自然稳' },
  { key: 'accuracy', label: '正确率榜', unit: '%', hint: '至少要判满 10 题才上榜，避免只刷一题就拿满分' },
]

const ACC_MIN = 10

export async function renderRank(view) {
  const me = store.currentProfile()
  let rangeKey = 'week'
  let boardKey = 'points'
  let grade = ''

  function rowsOf() {
    const range = RANGES.find((r) => r.key === rangeKey)
    const rows = store.leaderboard({ days: range.days, grade })
    if (boardKey === 'volume') {
      return rows.slice().sort((a, b) => b.total - a.total || b.correct - a.correct)
    }
    if (boardKey === 'accuracy') {
      return rows
        .filter((r) => r.total >= ACC_MIN)
        .sort((a, b) => b.accuracy - a.accuracy || b.total - a.total)
    }
    return rows.slice().sort((a, b) => b.points - a.points || b.correct - a.correct)
  }

  function metric(row) {
    if (boardKey === 'volume') return row.total
    if (boardKey === 'accuracy') return row.accuracy ?? 0
    return row.points
  }

  // 距离上一名还差多少（用当前榜单的指标算）
  function gapText(rows, index) {
    if (index <= 0) return '已经是第一名了，继续保持'
    const prev = rows[index - 1]
    const diff = metric(prev) - metric(rows[index])
    if (diff <= 0) return '和上一名打平了'
    const unit = BOARDS.find((b) => b.key === boardKey).unit
    if (boardKey === 'points') {
      const questions = Math.ceil(diff / store.POINT_RULES.perCorrect)
      return `再答对 ${questions} 题就能超过 ${esc(prev.profile.name)}`
    }
    if (boardKey === 'volume') return `再刷 ${diff} 题就能超过 ${esc(prev.profile.name)}`
    return `正确率再提高 ${diff}${unit} 就能超过 ${esc(prev.profile.name)}`
  }

  function badge(rank) {
    const cls = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : ''
    return `<div class="rank-no"><span class="rank-badge ${cls}">${rank}</span></div>`
  }

  function rowHtml(row, index) {
    const rank = index + 1
    const isMe = me && row.profile.id === me.id
    const board = BOARDS.find((b) => b.key === boardKey)
    return `
      <div class="rank-row ${isMe ? 'is-me' : ''} ${rank <= 3 ? 'is-top' : ''}">
        ${badge(rank)}
        <div class="rank-main">
          <div class="rank-name">
            ${esc(row.profile.name)}
            ${isMe ? '<span class="tag tag-amber">你</span>' : ''}
            <span class="tag">${esc(row.profile.grade)}</span>
            ${row.streak >= 2 ? `<span class="tag tag-ok">连续 ${row.streak} 天</span>` : ''}
            ${row.perfect ? `<span class="tag tag-dark">全对 ${row.perfect} 次</span>` : ''}
          </div>
          <div class="rank-sub">
            练习 ${row.sessions} 次 · 判题 ${row.total} 题 · 答对 ${row.correct} 题 · 正确率 ${row.accuracy === null ? '—' : `${row.accuracy}%`}
          </div>
        </div>
        <div class="rank-volume">
          <b>${metric(row)}</b>
          <span>${board.unit}</span>
        </div>
      </div>`
  }

  function meCard(rows) {
    if (!me) return ''
    if (me.role === 'teacher') {
      return `
        <div class="card card-pad rank-me">
          <div class="rank-me-main">
            <strong>你现在是老师身份</strong>
            <span>老师不参与排名。切换到学生身份再刷题，就能上榜和同学比一比。</span>
          </div>
          <button type="button" class="btn btn-sm" id="go-profile">切换身份</button>
        </div>`
    }
    const index = rows.findIndex((r) => r.profile.id === me.id)
    if (index === -1) {
      const mine = store.leaderboard({ days: null, grade }).find((r) => r.profile.id === me.id)
      const lack = boardKey === 'accuracy' ? `判满 ${ACC_MIN} 题才能上正确率榜` : '这个时间段还没有练习记录'
      return `
        <div class="card card-pad rank-me">
          <div class="rank-me-main">
            <strong>${esc(me.name)}，你还没上榜</strong>
            <span>${lack}${mine && mine.total ? `（累计已判 ${mine.total} 题）` : ''}。刷完一讲就能出现在榜单上。</span>
          </div>
          <button type="button" class="btn btn-dark btn-sm" id="go-catalog">去刷题</button>
        </div>`
    }
    const row = rows[index]
    return `
      <div class="card card-pad rank-me">
        <div class="rank-me-main">
          <strong>${esc(me.name)}，你排第 ${index + 1} 名 <span style="font-weight:500;color:var(--muted)">/ 共 ${rows.length} 人</span></strong>
          <span>${gapText(rows, index)}</span>
        </div>
        <button type="button" class="btn btn-dark btn-sm" id="go-catalog">再刷一讲</button>
      </div>`
  }

  function draw() {
    const rows = rowsOf()
    const board = BOARDS.find((b) => b.key === boardKey)
    const range = RANGES.find((r) => r.key === rangeKey)
    const hasStudents = store.listProfiles().some((p) => p.role !== 'teacher')
    const belowMin =
      boardKey === 'accuracy'
        ? store.leaderboard({ days: range.days, grade }).filter((r) => r.total > 0 && r.total < ACC_MIN)
        : []

    view.innerHTML = `
      <div class="card card-pad rank-head">
        <div>
          <h2 style="margin:0 0 4px;font-size:19px">排行榜</h2>
          <span>${board.hint}</span>
        </div>
        <div class="stage-tabs" style="margin:0">
          ${BOARDS.map(
            (b) => `<button type="button" class="stage-tab ${b.key === boardKey ? 'active' : ''}" data-board="${b.key}">${b.label}</button>`,
          ).join('')}
        </div>
      </div>

      <div class="card card-pad" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px">
        <div class="stage-tabs" style="margin:0">
          ${RANGES.map(
            (r) => `<button type="button" class="stage-tab ${r.key === rangeKey ? 'active' : ''}" data-range="${r.key}">${r.label}</button>`,
          ).join('')}
        </div>
        <span class="spacer" style="margin-left:auto"></span>
        <select class="select" id="grade-filter" style="width:auto;min-width:130px">
          <option value="" ${grade ? '' : 'selected'}>全部年级</option>
          ${GRADES.map((g) => `<option value="${esc(g)}" ${g === grade ? 'selected' : ''}>${esc(g)}</option>`).join('')}
        </select>
      </div>

      ${meCard(rows)}

      <div class="card rank-list">
        ${
          !hasStudents
            ? `<div class="empty"><strong>还没有学生身份</strong>到「身份」页新建一个学生身份，刷题后就会出现在这里。</div>`
            : rows.length
              ? rows.map(rowHtml).join('')
              : `<div class="empty"><strong>${boardKey === 'accuracy' ? '还没人判满 10 题' : '这个时间段还没人上榜'}</strong>第一名现在还是空的，去刷一讲就能抢到。</div>`
        }
      </div>

      ${
        belowMin.length
          ? `<div class="hint" style="margin-top:10px">还差一点就能上正确率榜：${belowMin
              .map((r) => `${esc(r.profile.name)}（已判 ${r.total} 题）`)
              .join('、')}</div>`
          : ''
      }

      <div class="card card-pad" style="margin-top:14px">
        <div style="font-weight:600;margin-bottom:6px">积分怎么算</div>
        <div class="hint" style="line-height:1.9">
          答对 1 题 +${store.POINT_RULES.perCorrect} 分 · 完成 1 次练习 +${store.POINT_RULES.perSession} 分 ·
          全对（至少 ${store.POINT_RULES.perfectMinQuestions} 题）再 +${store.POINT_RULES.perPerfect} 分 ·
          连续打卡每天 +${store.POINT_RULES.perStreakDay} 分（最多算 ${store.POINT_RULES.streakCap} 天）
        </div>
        <div class="hint" style="margin-top:6px">
          榜单只统计这台设备上的学生身份；换设备或清空浏览器数据后记录会丢。
        </div>
      </div>

      <div class="rank-tip">
        小提示：每天多刷 5 道题，一周就是 35 题；连续打卡还有额外加分，很容易超过前面的同学。
      </div>`

    view.querySelectorAll('[data-board]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (btn.dataset.board === boardKey) return
        boardKey = btn.dataset.board
        draw()
      }),
    )
    view.querySelectorAll('[data-range]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (btn.dataset.range === rangeKey) return
        rangeKey = btn.dataset.range
        draw()
      }),
    )
    view.querySelector('#grade-filter').addEventListener('change', (e) => {
      grade = e.target.value
      draw()
    })
    view.querySelector('#go-catalog')?.addEventListener('click', () => go('/catalog'))
    view.querySelector('#go-profile')?.addEventListener('click', () => go('/profile'))
  }

  draw()
}
