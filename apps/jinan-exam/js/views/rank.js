// 刷题量排行榜：按已判定的题量排名，激励多刷题
import { state } from '../cloud.js'
import { fetchLeaderboard, fetchMyRank, listSessions } from '../api.js'
import { esc } from '../util.js'
import { go } from '../app.js'

const RANGES = [
  { key: 'week', label: '本周', days: 7 },
  { key: 'month', label: '本月', days: 30 },
  { key: 'all', label: '全部', days: null },
]

const MEDALS = ['🥇', '🥈', '🥉']

export async function renderRank(view) {
  let rangeKey = 'week'
  let rows = []
  let me = null
  let localAnswered = 0
  let loading = true
  let error = ''

  async function load() {
    const range = RANGES.find((r) => r.key === rangeKey)
    rows = []
    me = null
    loading = true
    error = ''
    render()
    try {
      rows = await fetchLeaderboard(range.days, 20)
      if (state.user) {
        me = await fetchMyRank(range.days)
      } else {
        // 试玩模式数据在本机，按已判题数只算自己的
        const sessions = await listSessions(200)
        localAnswered = sessions.reduce((a, s) => a + (s.total || 0), 0)
      }
    } catch (e) {
      console.error('[rank]', e)
      error = e?.message || '榜单读取失败'
    }
    loading = false
    render()
  }

  function accuracy(correct, answered) {
    if (!answered) return '—'
    return `${Math.round((correct / answered) * 100)}%`
  }

  function rowHtml(r, i) {
    const isMe = state.user && r.owner_id === state.user.id
    const rank = i + 1
    const medal = MEDALS[i] || ''
    return `
      <div class="rank-row ${isMe ? 'is-me' : ''} ${rank <= 3 ? 'is-top' : ''}">
        <div class="rank-no">${medal || `<b>${rank}</b>`}</div>
        <div class="rank-main">
          <div class="rank-name">${esc(r.name || '匿名同学')}${isMe ? '<span class="tag tag-amber">你</span>' : ''}</div>
          <div class="rank-sub">练习 ${Number(r.sessions) || 0} 次 · 正确率 ${accuracy(Number(r.correct) || 0, Number(r.answered) || 0)}</div>
        </div>
        <div class="rank-volume">
          <b>${Number(r.answered) || 0}</b>
          <span>题</span>
        </div>
      </div>`
  }

  function meCard() {
    if (!state.user) {
      return `
        <div class="card card-pad rank-me">
          <div class="rank-me-main">
            <strong>你现在是试玩状态</strong>
            <span>本机已刷 ${localAnswered} 题。登录后才会记入排行榜，和同学比一比。</span>
          </div>
          <a class="btn btn-dark btn-sm" href="#/login">登录上榜</a>
        </div>`
    }
    if (!me) return ''
    const gap = Number(me.gap) || 0
    const answered = Number(me.answered) || 0
    const rank = Number(me.rank) || 0
    const players = Number(me.players) || 0
    return `
      <div class="card card-pad rank-me">
        <div class="rank-me-main">
          <strong>你排第 ${rank} 名 ${players > 1 ? `<span style="font-weight:500;color:var(--muted)">/ 共 ${players} 人</span>` : ''}</strong>
          <span>
            ${answered ? `已刷 ${answered} 题 · 正确率 ${accuracy(Number(me.correct) || 0, answered)}` : '还没有刷题记录'}
            ${gap > 0 ? ` · 再刷 <b>${gap} 题</b> 就能超过上一名` : answered ? ' · 已经是第一名了' : ''}
          </span>
        </div>
        <a class="btn btn-dark btn-sm" href="#/papers">去刷题</a>
      </div>`
  }

  function render() {
    view.innerHTML = `
      <div class="card card-pad rank-head">
        <div>
          <h2 style="margin:0 0 4px;font-size:19px">刷题量排行榜</h2>
          <span>按「已判定的题量」排名。客观题提交自动判定，填空解答自评后计入。</span>
        </div>
        <div class="stage-tabs" style="margin:0">
          ${RANGES.map(
            (r) =>
              `<button type="button" class="stage-tab ${r.key === rangeKey ? 'active' : ''}" data-range="${r.key}">${r.label}</button>`,
          ).join('')}
        </div>
      </div>

      ${meCard()}

      <div class="card rank-list">
        ${
          loading
            ? `<div class="skeleton sk-row"></div><div class="skeleton sk-row"></div>`
            : error
              ? `<div class="empty"><strong>读取失败</strong>${esc(error)}</div>`
              : rows.length
                ? rows.map(rowHtml).join('')
                : `<div class="empty"><strong>这个时间段还没人上榜</strong>刷完一套卷子就能出现在这里，第一名现在还是空的。</div>`
        }
      </div>

      <div class="rank-tip">
        小提示：每天多刷 5 道题，一周就是 35 题，很容易超过前面的同学。
      </div>`

    view.querySelectorAll('[data-range]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (btn.dataset.range === rangeKey) return
        rangeKey = btn.dataset.range
        load()
      }),
    )
  }

  render()
  await load()
}
