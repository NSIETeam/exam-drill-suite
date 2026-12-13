// 题库管理：上传密考原卷 → AI 拆题 → 人工校对 → 发布
import { state } from '../cloud.js'
import { SCHOOLS, SUBJECTS, EXAM_YEARS, EXAM_TYPES, QTYPES, MAX_UPLOAD_BYTES } from '../config.js'
import {
  adminCheck,
  listUsers,
  setAdminRole,
  refreshAdminFlag,
  createAdminInvite,
  listAdminInvites,
  revokeAdminInvite,
  claimAdminInvite,
  uploadPaperFile,
  createPaper,
  listAllPapersAdmin,
  deletePaper,
} from '../api.js'
import {
  extractTextFromPdf,
  renderPageImages,
  uploadPageImages,
  splitIntoChunks,
  parseChunk,
  dedupeQuestions,
  listModels,
  describeLlmError,
} from '../parse.js'
import { showImage } from '../imageViewer.js'
import { esc, formatSize, toast, formatDate } from '../util.js'
import { go } from '../app.js'

// 后台密码解锁后只存在内存里，刷新即失效，不落 localStorage
const pwdStore = { value: '' }

// 分享给学生 / 家长的完整地址：保留当前地址上的分享参数（?sharecode=）
function shareUrl() {
  const url = new URL(location.href)
  url.hash = ''
  return url.toString()
}

// 未获得管理权限、但已经用后台密码解锁的账号：只显示管理员名单，能授权但进不了题库管理
async function renderConfigOnly(view) {
  let rows = []
  let error = ''
  try {
    rows = await listUsers(pwdStore.value)
  } catch (e) {
    error = e?.message || '读取失败'
  }

  const rowHtml = (u) => `
    <div class="paper-row" style="align-items:center">
      <div class="paper-main">
        <div class="paper-title">${esc(u.name || '未命名账号')} ${u.is_admin ? '<span class="tag tag-ok">管理员</span>' : '<span class="tag">学生</span>'}</div>
        <div class="paper-meta">
          <span>账号 ${esc(String(u.owner_id || '').slice(0, 10))}…</span>
          ${u.target_school ? `<span>目标 ${esc(u.target_school)}</span>` : ''}
          ${u.last_seen ? `<span>最近登录 ${formatDate(u.last_seen)}</span>` : ''}
          ${u.owner_id === state.user?.id ? '<span>（就是你）</span>' : ''}
        </div>
      </div>
      <div class="paper-actions">
        <button type="button" class="btn btn-sm ${u.is_admin ? 'btn-danger' : 'btn-dark'}" data-role="${esc(u.owner_id)}" data-val="${u.is_admin ? '0' : '1'}">
          ${u.is_admin ? '取消管理员' : '设为管理员'}
        </button>
      </div>
    </div>`

  view.innerHTML = `
    <div class="card card-pad" style="max-width:720px">
      <h3 style="margin:0 0 6px;font-size:17px">后台配置 · 管理员名单</h3>
      <p style="margin:0 0 16px;color:var(--muted);font-size:13.5px;line-height:1.7">
        你还没有题库管理权限，但可以在这里给账号授权。把自己设为管理员后刷新页面，就能上传真题了。
      </p>
      <div id="user-list">
        ${
          error
            ? `<div class="empty"><strong>读取失败</strong>${esc(error)}</div>`
            : rows.length
              ? rows.map(rowHtml).join('')
              : `<div class="empty"><strong>还没有人登录过</strong>让老师先登录一次再回来授权。</div>`
        }
      </div>
    </div>`

  view.querySelectorAll('[data-role]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const target = btn.dataset.role
      const makeAdmin = btn.dataset.val === '1'
      btn.disabled = true
      try {
        await setAdminRole(pwdStore.value, target, makeAdmin)
        toast(makeAdmin ? '已设为管理员' : '已取消管理员')
        if (makeAdmin) {
          await refreshAdminFlag()
          if (state.isAdmin) {
            renderAdmin(view)
            return
          }
        }
        renderConfigOnly(view)
      } catch (e) {
        toast(e?.message || '操作失败', 'error')
        btn.disabled = false
      }
    }),
  )
}

export async function renderAdmin(view) {
  // 未登录：先登录
  if (!state.user) {
    view.innerHTML = `
      <div class="card card-pad" style="max-width:460px;margin:40px auto;text-align:center">
        <h2 style="margin:0 0 8px;font-size:19px">需要先登录</h2>
        <p style="color:var(--muted);font-size:14px;margin:0 0 18px">题库管理只对老师开放，请先登录。</p>
        <button type="button" class="btn btn-dark btn-lg" id="go-login">去登录</button>
      </div>`
    view.querySelector('#go-login')?.addEventListener('click', () => go('/login'))
    return
  }

  // 已登录但没有管理权限：解锁后可以进「后台配置」把自己或别人加进管理员名单
  if (!state.isAdmin) {
    if (pwdStore.value) {
      await renderConfigOnly(view)
      return
    }
    view.innerHTML = `
      <div class="card card-pad" style="max-width:520px;margin:40px auto 0;text-align:center">
        <h2 style="margin:0 0 8px;font-size:19px">没有管理权限</h2>
        <p style="color:var(--muted);font-size:14px;margin:0 0 18px">
          题库管理只对有权限的老师开放。如果你拿到了管理员给的邀请码，在下面输入手机号和邀请码即可开通。
        </p>
        <div class="field" style="text-align:left">
          <label>手机号</label>
          <input class="input" id="claim-phone" inputmode="numeric" maxlength="11" placeholder="11 位手机号" />
        </div>
        <div class="field" style="text-align:left">
          <label>邀请码</label>
          <input class="input" id="claim-code" inputmode="numeric" maxlength="6" placeholder="6 位数字" />
        </div>
        <button type="button" class="btn btn-amber btn-lg" id="claim-btn" style="width:100%">开通管理员</button>
        <div id="claim-msg"></div>
        <details class="login-help" style="margin-top:16px">
          <summary>没有邀请码？我有后台密码</summary>
          <div class="field" style="margin-top:10px;text-align:left">
            <input class="input" id="pwd" type="password" placeholder="后台密码" />
          </div>
          <button type="button" class="btn" id="unlock" style="width:100%;margin-top:10px">解锁后台配置</button>
          <p style="margin-top:8px;font-size:12.5px">解锁后可以在名单里给账号授权。</p>
        </details>
      </div>`

    const phoneEl = view.querySelector('#claim-phone')
    const codeEl = view.querySelector('#claim-code')
    const msgBox = view.querySelector('#claim-msg')
    phoneEl.addEventListener('input', () => {
      phoneEl.value = phoneEl.value.replace(/\D/g, '').slice(0, 11)
    })
    codeEl.addEventListener('input', () => {
      codeEl.value = codeEl.value.replace(/\D/g, '').slice(0, 6)
    })

    const doClaim = async () => {
      const phone = phoneEl.value.replace(/\D/g, '')
      const code = codeEl.value.replace(/\D/g, '')
      if (phone.length !== 11) {
        toast('手机号要 11 位数字', 'error')
        return
      }
      if (code.length !== 6) {
        toast('邀请码是 6 位数字', 'error')
        return
      }
      const btn = view.querySelector('#claim-btn')
      btn.disabled = true
      msgBox.innerHTML = ''
      try {
        await claimAdminInvite(phone, code)
        toast('已开通管理员权限', 'ok')
        renderAdmin(view)
      } catch (error) {
        btn.disabled = false
        msgBox.innerHTML = `<div class="login-error">${esc(error?.message || '开通失败')}</div>`
      }
    }
    view.querySelector('#claim-btn').addEventListener('click', doClaim)
    codeEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doClaim()
    })

    const input = view.querySelector('#pwd')
    const doUnlock = async () => {
      const pwd = input.value.trim()
      if (!pwd) {
        toast('先输入后台密码', 'error')
        return
      }
      try {
        const ok = await adminCheck(pwd)
        if (!ok) {
          toast('密码不对', 'error')
          return
        }
        pwdStore.value = pwd
        toast('已解锁后台配置', 'ok')
        renderAdmin(view)
      } catch (error) {
        toast(error?.message || '解锁失败', 'error')
      }
    }
    view.querySelector('#unlock').addEventListener('click', doUnlock)
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doUnlock()
    })
    return
  }

  const tab = { current: 'upload' }
  const draft = {
    file: null,
    filePath: null,
    fileName: '',
    fileSize: 0,
    pageCount: null,
    text: '',
    pageImages: [],
    manual: false,
    meta: {
      title: '',
      school: SCHOOLS[0],
      subject: SUBJECTS[0],
      examYear: EXAM_YEARS[0],
      examType: EXAM_TYPES[0],
      durationMin: '',
      totalScore: '',
    },
    questions: [],
    model: '',
    models: [],
    progress: null,
    busy: false,
    error: '',
  }
  let step = 1
  let papers = []
  let users = []
  let usersError = ''
  let invites = []

  function setStep(n) {
    step = n
    render()
  }

  async function loadPapers() {
    try {
      papers = await listAllPapersAdmin(200)
    } catch (error) {
      console.error('[admin]', error)
      papers = []
    }
  }

  function stepsHtml() {
    const labels = ['上传原卷', '填写信息', 'AI 拆题', '校对发布']
    return `<div class="steps">
      ${labels
        .map((l, i) => {
          const n = i + 1
          const cls = n === step ? 'active' : n < step ? 'done' : ''
          return `<div class="step ${cls}"><i>${n}</i>${l}</div>`
        })
        .join('')}
    </div>`
  }

  function render() {
    view.innerHTML = `
      <div class="stage-tabs" style="margin-bottom:16px">
        <button type="button" class="stage-tab ${tab.current === 'upload' ? 'active' : ''}" data-tab="upload">上传新真题</button>
        <button type="button" class="stage-tab ${tab.current === 'list' ? 'active' : ''}" data-tab="list">已有试卷</button>
        <button type="button" class="stage-tab ${tab.current === 'share' ? 'active' : ''}" data-tab="share">分享给学生</button>
        <button type="button" class="stage-tab ${tab.current === 'config' ? 'active' : ''}" data-tab="config">后台配置</button>
      </div>
      ${
        tab.current === 'upload'
          ? uploadHtml()
          : tab.current === 'list'
            ? listHtml()
            : tab.current === 'share'
              ? shareHtml()
              : `<div id="config-box">${configHtml()}</div>`
      }`

    view.querySelectorAll('[data-tab]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        tab.current = btn.dataset.tab
        if (tab.current === 'list') await loadPapers()
        if (tab.current === 'config') await loadUsers()
        render()
      }),
    )

    if (tab.current === 'upload') wireUpload()
    else if (tab.current === 'list') wireList()
    else if (tab.current === 'share') wireShare()
    else {
      wireConfig()
      wireInvites()
    }
  }

  // ---------- 后台配置：管理员名单 ----------
  function configHtml() {
    // 没解锁过就先要密码，否则接口会拒绝
    if (!pwdStore.value) {
      return `
        <div class="card card-pad" style="max-width:520px">
          <h3 style="margin:0 0 6px;font-size:17px">后台配置</h3>
          <p style="margin:0 0 14px;color:var(--muted);font-size:13.5px;line-height:1.7">
            输入后台密码后，可以管理谁有题库管理权限。
          </p>
          <div class="field">
            <input class="input" id="cfg-pwd" type="password" placeholder="后台密码" />
          </div>
          <div style="margin-top:12px"><button type="button" class="btn btn-dark" id="cfg-unlock">解锁</button></div>
        </div>`
    }
    return `
      <div class="card card-pad" style="max-width:720px;margin-bottom:16px">
        <h3 style="margin:0 0 6px;font-size:17px">按手机号添加管理员</h3>
        <p style="margin:0 0 14px;color:var(--muted);font-size:13.5px;line-height:1.7">
          填老师的手机号，会生成一个邀请码。把「手机号 + 邀请码」告诉他，他登录后凭码认领就自动成为管理员，
          不用等他从名单里出现。
        </p>
        <div class="phone-row">
          <input class="input" id="inv-phone" inputmode="numeric" maxlength="11" placeholder="11 位手机号" />
          <input class="input" id="inv-note" placeholder="备注（选填，如 王老师）" />
          <button type="button" class="btn btn-dark" id="inv-create">生成邀请码</button>
        </div>
        <div id="inv-result"></div>
        <div id="inv-list" style="margin-top:16px"></div>
      </div>

      <div class="card card-pad" style="max-width:720px">
        <h3 style="margin:0 0 6px;font-size:17px">已登录的账号</h3>
        <p style="margin:0 0 16px;color:var(--muted);font-size:13.5px;line-height:1.7">
          这里列的是登录过本站的账号，可以直接点按钮授权或收回。学生账号不用管。
        </p>
        <div id="user-list"><div class="skeleton sk-row"></div></div>
      </div>`
  }

  async function loadUsers() {
    users = []
    usersError = ''
    if (!pwdStore.value) return
    try {
      const [u, inv] = await Promise.all([
        listUsers(pwdStore.value),
        listAdminInvites(pwdStore.value).catch(() => []),
      ])
      users = u
      invites = inv
    } catch (error) {
      console.error('[users]', error)
      users = []
      usersError = String(error?.message || '').includes('WRONG_PASSWORD')
        ? '后台密码已失效，请重新输入'
        : error?.message || '读取失败'
    }
  }

  function inviteRow(v) {
    const used = !!v.claimed_at
    const dead = v.revoked || used
    const status = used
      ? `<span class="tag tag-ok">已被认领</span>`
      : v.revoked
        ? `<span class="tag">已撤销</span>`
        : `<span class="tag tag-amber">待认领</span>`
    return `
      <div class="paper-row" style="align-items:center">
        <div class="paper-main">
          <div class="paper-title" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span>${esc(v.phone)}</span>
            ${v.note ? `<span style="font-weight:500;color:var(--muted);font-size:13px">${esc(v.note)}</span>` : ''}
            ${status}
          </div>
          <div class="paper-meta">
            ${used ? `<span>认领账号 ${esc(v.claimed_name || String(v.claimed_by || '').slice(0, 10))}</span>` : `<span>邀请码 <b style="letter-spacing:1px">${esc(v.code)}</b></span>`}
            <span>创建于 ${formatDate(v.created_at)}</span>
          </div>
        </div>
        <div class="paper-actions">
          ${
            dead
              ? ''
              : `<button type="button" class="btn btn-sm" data-copy-inv="${esc(v.phone)}|${esc(v.code)}">复制</button>
                 <button type="button" class="btn btn-sm btn-danger" data-revoke="${v.id}">撤销</button>`
          }
        </div>
      </div>`
  }

  function userRow(u) {
    const name = u.name || '未命名账号'
    const shortId = String(u.owner_id || '').slice(0, 10)
    return `
      <div class="paper-row" style="align-items:center">
        <div class="paper-main">
          <div class="paper-title">${esc(name)} ${u.is_admin ? '<span class="tag tag-ok">管理员</span>' : '<span class="tag">学生</span>'}</div>
          <div class="paper-meta">
            <span>账号 ${esc(shortId)}…</span>
            ${u.target_school ? `<span>目标 ${esc(u.target_school)}</span>` : ''}
            ${u.last_seen ? `<span>最近登录 ${formatDate(u.last_seen)}</span>` : ''}
            ${u.owner_id === state.user?.id ? '<span>（就是你）</span>' : ''}
          </div>
        </div>
        <div class="paper-actions">
          <button type="button" class="btn btn-sm ${u.is_admin ? 'btn-danger' : 'btn-dark'}" data-role="${esc(u.owner_id)}" data-val="${u.is_admin ? '0' : '1'}">
            ${u.is_admin ? '取消管理员' : '设为管理员'}
          </button>
        </div>
      </div>`
  }

  function wireConfig() {
    const pwdInput = view.querySelector('#cfg-pwd')
    if (pwdInput) {
      const unlock = async () => {
        const pwd = pwdInput.value.trim()
        if (!pwd) {
          toast('先输入后台密码', 'error')
          return
        }
        try {
          const ok = await adminCheck(pwd)
          if (!ok) {
            toast('密码不对', 'error')
            return
          }
          pwdStore.value = pwd
          await loadUsers()
          render()
        } catch (error) {
          toast(error?.message || '解锁失败', 'error')
        }
      }
      view.querySelector('#cfg-unlock')?.addEventListener('click', unlock)
      pwdInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') unlock()
      })
      pwdInput.focus()
      return
    }

    const box = view.querySelector('#user-list')
    if (!box) return
    if (usersError) {
      box.innerHTML = `<div class="empty"><strong>读取失败</strong>${esc(usersError)}</div>`
      return
    }
    if (!users.length) {
      box.innerHTML = `<div class="empty"><strong>还没有人登录过</strong>让老师先用自己的微信登录一次，再回到这里授权。</div>`
      return
    }
    box.innerHTML = users.map(userRow).join('')
    box.querySelectorAll('[data-role]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const target = btn.dataset.role
        const makeAdmin = btn.dataset.val === '1'
        btn.disabled = true
        try {
          await setAdminRole(pwdStore.value, target, makeAdmin)
          toast(makeAdmin ? '已设为管理员' : '已取消管理员')
          if (makeAdmin) await refreshAdminFlag()
          await loadUsers()
          render()
        } catch (error) {
          toast(error?.message || '操作失败', 'error')
          btn.disabled = false
        }
      }),
    )
  }

  // 按手机号生成邀请码 + 邀请列表
  function wireInvites() {
    const phoneInput = view.querySelector('#inv-phone')
    const noteInput = view.querySelector('#inv-note')
    const listBox = view.querySelector('#inv-list')
    if (!phoneInput || !listBox) return

    function paintInvites() {
      if (!invites.length) {
        listBox.innerHTML = ''
        return
      }
      const pending = invites.filter((v) => !v.claimed_at && !v.revoked).length
      listBox.innerHTML = `
        <div style="font-size:13px;color:var(--muted);margin-bottom:8px">邀请记录（待认领 ${pending} 条）</div>
        <div class="card" style="border:1px solid var(--line)">${invites.map(inviteRow).join('')}</div>`
      listBox.querySelectorAll('[data-copy-inv]').forEach((btn) =>
        btn.addEventListener('click', async () => {
          const [phone, code] = btn.dataset.copyInv.split('|')
          const text = `管理员邀请：打开站点登录后，在「题库管理」页输入手机号 ${phone}、邀请码 ${code}，即可成为管理员。`
          try {
            await navigator.clipboard.writeText(text)
            toast('邀请信息已复制，发给对方即可', 'ok')
          } catch {
            toast('复制失败，请手动记下：' + phone + ' / ' + code)
          }
        }),
      )
      listBox.querySelectorAll('[data-revoke]').forEach((btn) =>
        btn.addEventListener('click', async () => {
          if (!window.confirm('撤销后这个邀请码就失效了，确定？')) return
          btn.disabled = true
          try {
            await revokeAdminInvite(pwdStore.value, Number(btn.dataset.revoke))
            toast('已撤销')
            await loadUsers()
            render()
          } catch (error) {
            toast(error?.message || '撤销失败', 'error')
            btn.disabled = false
          }
        }),
      )
    }
    paintInvites()

    const create = async () => {
      const phone = phoneInput.value.replace(/\D/g, '')
      if (phone.length !== 11) {
        toast('手机号要 11 位数字', 'error')
        return
      }
      const btn = view.querySelector('#inv-create')
      btn.disabled = true
      try {
        const row = await createAdminInvite(pwdStore.value, phone, noteInput?.value.trim())
        phoneInput.value = ''
        if (noteInput) noteInput.value = ''
        await loadUsers()
        render()
        // render 重建了整页，重新填回刚生成的邀请码
        const again = view.querySelector('#inv-result')
        if (again) {
          again.innerHTML = `
            <div class="inv-created">
              <div>把这个发给对方：</div>
              <div class="inv-created-line"><b>手机号</b> ${esc(row?.phone || phone)} &nbsp;·&nbsp; <b>邀请码</b> <span class="inv-code">${esc(row?.code || '')}</span></div>
              <div class="inv-created-tip">他登录后进「题库管理」，输入手机号和邀请码就能成为管理员。</div>
            </div>`
        }
      } catch (error) {
        toast(error?.message || '生成失败', 'error')
      } finally {
        const b = view.querySelector('#inv-create')
        if (b) b.disabled = false
      }
    }

    view.querySelector('#inv-create')?.addEventListener('click', create)
    phoneInput.addEventListener('input', () => {
      phoneInput.value = phoneInput.value.replace(/\D/g, '').slice(0, 11)
    })
    phoneInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') create()
    })
  }

  // ---------- 分享 ----------
  function shareHtml() {
    const url = shareUrl()
    return `
      <div class="card card-pad" style="max-width:640px">
        <h3 style="margin:0 0 6px;font-size:17px">把这个链接发出去，学生就能刷题</h3>
        <p style="margin:0 0 16px;color:var(--muted);font-size:13.5px;line-height:1.7">
          学生或家长打开后可以浏览题库、线上刷题，用微信登录就能存错题本、看练习记录。
        </p>

        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:18px">
          <input class="input" id="share-link" value="${esc(url)}" readonly style="flex:1;min-width:240px;font-size:13px" />
          <button type="button" class="btn btn-dark" id="copy-link">复制链接</button>
        </div>

        <div id="qr-box" style="text-align:center;padding:16px 0;border-top:1px solid var(--line)">
          <div style="font-size:13px;color:var(--muted);margin-bottom:10px">手机扫码直接打开</div>
          <div id="qr" style="display:inline-block;padding:10px;background:#fff;border:1px solid var(--line);border-radius:12px"></div>
        </div>

        <div style="margin-top:18px;padding:14px;border-radius:12px;background:#f7f8fa;font-size:13px;line-height:1.8;color:var(--ink-2)">
          <b>别人能做什么、不能做什么</b>
          <div>· 不用登录：浏览真题库、看试卷和题目、刷题（记录只存本机）。</div>
          <div>· 登录后：错题本、练习记录（各自独立，互相看不到）。</div>
          <div>· 只有管理员：上传真题、AI 拆题、删除试卷。学生在后台只会看到「没有管理权限」。</div>
        </div>
      </div>`
  }

  function wireShare() {
    view.querySelector('#copy-link')?.addEventListener('click', async () => {
      const input = view.querySelector('#share-link')
      try {
        await navigator.clipboard.writeText(input.value)
        toast('链接已复制', 'ok')
      } catch {
        input.select()
        toast('已选中，按 Ctrl/⌘ + C 复制')
      }
    })

    const box = view.querySelector('#qr')
    if (!box) return
    try {
      const qr = window.qrcode(0, 'M')
      qr.addData(shareUrl())
      qr.make()
      box.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 0, scalable: true })
      const svg = box.querySelector('svg')
      if (svg) {
        svg.setAttribute('width', '196')
        svg.setAttribute('height', '196')
      }
    } catch (error) {
      console.error('[qr]', error)
      box.innerHTML = '<span style="font-size:13px;color:var(--muted)">二维码生成失败，用上面的链接即可</span>'
    }
  }

  // ---------- 上传流程 ----------
  function uploadHtml() {
    return `${stepsHtml()}
      ${draft.error ? `<div class="card card-pad" style="margin-bottom:14px;border-color:#f3c9c9;background:var(--bad-soft);color:var(--bad)">${esc(draft.error)}</div>` : ''}
      ${step === 1 ? step1Html() : step === 2 ? step2Html() : step === 3 ? step3Html() : step4Html()}`
  }

  function step1Html() {
    return `
      <div class="card card-pad">
        <input type="file" id="file" accept="application/pdf,.pdf,.txt" hidden />
        <div class="dropzone" id="drop">
          <strong>点击选择或拖入密考真题 PDF</strong>
          <span>支持文字版 PDF（可直接提取题目）；扫描件需要手动补录文本。单个文件不超过 ${MAX_UPLOAD_BYTES / 1024 / 1024} MB</span>
        </div>
        ${
          draft.file
            ? `<div style="margin-top:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
                 <span class="tag tag-amber">${esc(draft.fileName)}</span>
                 <span style="font-size:13px;color:var(--muted)">${formatSize(draft.fileSize)}</span>
                 <span class="spacer" style="margin-left:auto"></span>
                 <button type="button" class="btn btn-dark" id="to-step2">下一步：填写信息</button>
               </div>`
            : ''
        }
      </div>`
  }

  function step2Html() {
    const m = draft.meta
    return `
      <div class="card card-pad">
        <div class="form-grid">
          <div class="field" style="grid-column:1 / -1">
            <label>试卷标题</label>
            <input class="input" id="m-title" value="${esc(m.title)}" placeholder="例如：2025年稼轩学校小升初密考数学真题" />
          </div>
          <div class="field"><label>目标名校</label>
            <select class="select" id="m-school">${SCHOOLS.map((s) => `<option ${s === m.school ? 'selected' : ''}>${s}</option>`).join('')}</select>
          </div>
          <div class="field"><label>学科</label>
            <select class="select" id="m-subject">${SUBJECTS.map((s) => `<option ${s === m.subject ? 'selected' : ''}>${s}</option>`).join('')}</select>
          </div>
          <div class="field"><label>考试年份</label>
            <select class="select" id="m-year">${EXAM_YEARS.map((y) => `<option ${y === m.examYear ? 'selected' : ''}>${y}</option>`).join('')}</select>
          </div>
          <div class="field"><label>类型</label>
            <select class="select" id="m-type">${EXAM_TYPES.map((t) => `<option ${t === m.examType ? 'selected' : ''}>${t}</option>`).join('')}</select>
          </div>
          <div class="field"><label>限时（分钟）</label>
            <input class="input" id="m-duration" inputmode="numeric" value="${esc(m.durationMin)}" placeholder="例如 60" />
          </div>
          <div class="field"><label>满分</label>
            <input class="input" id="m-total" inputmode="numeric" value="${esc(m.totalScore)}" placeholder="例如 100" />
          </div>
        </div>

        <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">
          <button type="button" class="btn" id="back1">上一步</button>
          <button type="button" class="btn btn-dark" id="do-upload" ${draft.busy ? 'disabled' : ''}>
            ${draft.busy ? '处理中…' : '上传原卷并提取文字'}
          </button>
        </div>
        ${draft.progress ? `<div style="margin-top:14px"><div class="progress"><i style="width:${draft.progress.percent}%"></i></div><div style="font-size:13px;color:var(--muted);margin-top:6px">${esc(draft.progress.label)}</div></div>` : ''}
      </div>

      ${
        draft.manual
          ? `<div class="card card-pad" style="margin-top:14px">
               <div class="field">
                 <label>这份 PDF 提取不到文字（多为扫描件）。把题目文字粘贴到这里，或直接粘贴整份试卷内容：</label>
                 <textarea class="textarea" id="manual-text" style="min-height:220px">${esc(draft.text)}</textarea>
               </div>
               <div style="margin-top:12px"><button type="button" class="btn btn-dark" id="use-manual">用这段文字拆题</button></div>
             </div>`
          : ''
      }`
  }

  function step3Html() {
    return `
      <div class="card card-pad">
        <div class="field" style="max-width:320px">
          <label>拆题模型</label>
          <select class="select" id="model">
            ${draft.models.map((m) => `<option value="${esc(m.id)}" ${m.id === draft.model ? 'selected' : ''}>${esc(m.name || m.id)}</option>`).join('')}
          </select>
        </div>
        <div style="margin-top:12px;font-size:13.5px;color:var(--muted)">
          共提取到 ${draft.text.length} 字，将分 ${splitIntoChunks(draft.text).length} 段交给模型拆分。客观题会自动补全答案与解析，提交前你可以逐题校对。
        </div>
        ${draft.progress ? `<div style="margin-top:14px"><div class="progress"><i style="width:${draft.progress.percent}%"></i></div><div style="font-size:13px;color:var(--muted);margin-top:6px">${esc(draft.progress.label)}</div></div>` : ''}
        <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">
          <button type="button" class="btn" id="back2">上一步</button>
          <button type="button" class="btn btn-amber" id="do-parse" ${draft.busy ? 'disabled' : ''}>${draft.busy ? '拆题中…' : '开始 AI 拆题'}</button>
          <button type="button" class="btn btn-ghost" id="skip-parse">跳过，手动录题</button>
        </div>
      </div>`
  }

  function optionsToText(options) {
    return (options || []).map((o) => `${o.k}. ${o.t}`).join('\n')
  }

  function step4Html() {
    return `
      <div class="card card-pad" style="margin-bottom:14px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <div style="flex:1;min-width:220px">
          <div style="font-weight:700">${esc(draft.meta.title || '未命名试卷')}</div>
          <div style="font-size:13px;color:var(--muted)">
            ${esc(draft.meta.school)} · ${esc(draft.meta.subject)} · ${esc(draft.meta.examYear)}年 · 共 ${draft.questions.length} 道题 · 发布后学生即可刷题和下载
          </div>
        </div>
        <button type="button" class="btn" id="add-q">+ 加一道题</button>
        <button type="button" class="btn btn-amber btn-lg" id="publish" ${draft.busy ? 'disabled' : ''}>${draft.busy ? '保存中…' : '保存并发布'}</button>
      </div>
      <div class="card" id="review">
        ${
          draft.questions.length
            ? draft.questions.map(reviewItem).join('')
            : `<div class="empty"><strong>还没有题目</strong>点「加一道题」手动录入。</div>`
        }
      </div>`
  }

  function reviewItem(q, i) {
    const figBadge = q.hasFigure
      ? `<button type="button" class="tag tag-amber fig-badge" data-fig="${i}">有图 · 看第 ${q.sourcePage || '?'} 页</button>`
      : ''
    return `
      <div class="review-item" data-idx="${i}">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="tag tag-dark">第 ${i + 1} 题</span>
          <span style="font-size:12.5px;color:var(--muted)">原题号 ${q.seq || '—'}${q.sourcePage ? ` · 第 ${q.sourcePage} 页` : ''}</span>
          ${figBadge}
          <span class="spacer" style="margin-left:auto"></span>
          <button type="button" class="btn btn-sm btn-danger" data-del="${i}">删除</button>
        </div>
        <div class="grid">
          <div class="two">
            <div class="field"><label>题型</label>
              <select class="select" data-f="qtype">${QTYPES.map((t) => `<option ${t === q.qtype ? 'selected' : ''}>${t}</option>`).join('')}</select>
            </div>
            <div class="field"><label>考点</label>
              <input class="input" data-f="knowledgePoint" value="${esc(q.knowledgePoint || '')}" placeholder="例如：行程问题" />
            </div>
          </div>
          <div class="field"><label>题干</label>
            <textarea class="textarea" data-f="stem">${esc(q.stem || '')}</textarea>
          </div>
          <div class="field"><label>选项（每行一个，格式 A. 内容；非选择题留空）</label>
            <textarea class="textarea" data-f="options" style="min-height:70px">${esc(optionsToText(q.options))}</textarea>
          </div>
          <div class="two">
            <div class="field"><label>答案</label>
              <textarea class="textarea" data-f="answer" style="min-height:70px">${esc(q.answer || '')}</textarea>
            </div>
            <div class="field"><label>解析</label>
              <textarea class="textarea" data-f="analysis" style="min-height:70px">${esc(q.analysis || '')}</textarea>
            </div>
          </div>
          <div class="two">
            <div class="field"><label>分值</label>
              <input class="input" data-f="score" value="${q.score ?? ''}" placeholder="可留空" />
            </div>
            <div class="field"><label>答案来源</label>
              <select class="select" data-f="answerSource">
                <option value="ai" ${q.answerSource === 'ai' ? 'selected' : ''}>AI 生成（学生端会提示）</option>
                <option value="manual" ${q.answerSource === 'manual' ? 'selected' : ''}>人工校对</option>
              </select>
            </div>
          </div>
        </div>
      </div>`
  }

  function readReview() {
    const items = Array.from(view.querySelectorAll('.review-item'))
    return items.map((el, i) => {
      const prev = draft.questions[i] || {}
      const get = (f) => el.querySelector(`[data-f="${f}"]`)?.value ?? ''
      const options = get('options')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const m = line.match(/^([A-Za-z])[.、．)\s]\s*(.*)$/)
          return m ? { k: m[1].toUpperCase(), t: m[2] } : { k: String.fromCharCode(65 + idx), t: line }
        })
      const score = get('score').trim()
      return {
        ...prev,
        qtype: get('qtype'),
        knowledgePoint: get('knowledgePoint').trim(),
        stem: get('stem').trim(),
        options,
        answer: get('answer').trim(),
        analysis: get('analysis').trim(),
        score: score === '' ? null : Number(score),
        answerSource: get('answerSource'),
      }
    })
  }

  function wireUpload() {
    const drop = view.querySelector('#drop')
    const input = view.querySelector('#file')

    if (drop && input) {
      drop.addEventListener('click', () => input.click())
      drop.addEventListener('dragover', (e) => {
        e.preventDefault()
        drop.classList.add('drag')
      })
      drop.addEventListener('dragleave', () => drop.classList.remove('drag'))
      drop.addEventListener('drop', (e) => {
        e.preventDefault()
        drop.classList.remove('drag')
        if (e.dataTransfer?.files?.[0]) pickFile(e.dataTransfer.files[0])
      })
      input.addEventListener('change', () => {
        if (input.files?.[0]) pickFile(input.files[0])
      })
    }

    view.querySelector('#to-step2')?.addEventListener('click', () => {
      draft.error = ''
      setStep(2)
    })

    view.querySelector('#back1')?.addEventListener('click', () => setStep(1))
    view.querySelector('#back2')?.addEventListener('click', () => setStep(2))

    view.querySelector('#do-upload')?.addEventListener('click', doUpload)
    view.querySelector('#use-manual')?.addEventListener('click', () => {
      const text = view.querySelector('#manual-text').value.trim()
      if (text.length < 50) {
        toast('文字太少了，粘贴完整题目后再试', 'error')
        return
      }
      draft.text = text
      draft.manual = false
      draft.error = ''
      setStep(3)
      ensureModels()
    })

    view.querySelector('#model')?.addEventListener('change', (e) => {
      draft.model = e.target.value
    })
    view.querySelector('#do-parse')?.addEventListener('click', doParse)
    view.querySelector('#skip-parse')?.addEventListener('click', () => {
      draft.questions = []
      setStep(4)
    })

    view.querySelector('#add-q')?.addEventListener('click', () => {
      draft.questions = readReview()
      draft.questions.push({
        seq: draft.questions.length + 1,
        qtype: '解答',
        stem: '',
        options: [],
        answer: '',
        analysis: '',
        knowledgePoint: '',
        score: null,
        answerSource: 'manual',
      })
      render()
    })

    view.querySelectorAll('[data-del]').forEach((btn) =>
      btn.addEventListener('click', () => {
        draft.questions = readReview()
        draft.questions.splice(Number(btn.dataset.del), 1)
        render()
      }),
    )

    view.querySelector('#publish')?.addEventListener('click', doPublish)

    // 「有图」标记：点开看原卷这一页
    view.querySelectorAll('[data-fig]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const q = draft.questions[Number(btn.dataset.fig)]
        const page = Number(q?.sourcePage) || 0
        const img = draft.pageImages.find((p) => p.page === page)
        if (!img) {
          toast('没有这一页的图片，可能这份 PDF 是扫描件或图片生成失败')
          return
        }
        showImage(img.dataUrl, `原卷第 ${page} 页 · 第 ${btn.dataset.fig} 题（原题号 ${q?.seq || '—'}）`)
      }),
    )
  }

  function syncMeta() {
    const m = draft.meta
    m.title = view.querySelector('#m-title')?.value.trim() ?? m.title
    m.school = view.querySelector('#m-school')?.value ?? m.school
    m.subject = view.querySelector('#m-subject')?.value ?? m.subject
    m.examYear = view.querySelector('#m-year')?.value ?? m.examYear
    m.examType = view.querySelector('#m-type')?.value ?? m.examType
    m.durationMin = view.querySelector('#m-duration')?.value.trim() ?? m.durationMin
    m.totalScore = view.querySelector('#m-total')?.value.trim() ?? m.totalScore
  }

  function pickFile(file) {
    draft.error = ''
    const isOk =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf') ||
      file.name.toLowerCase().endsWith('.txt')
    if (!isOk) {
      toast('只支持 PDF 或 TXT 文件', 'error')
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast(`文件超过 ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`, 'error')
      return
    }
    draft.file = file
    draft.fileName = file.name
    draft.fileSize = file.size
    draft.meta.title = file.name.replace(/\.(pdf|txt)$/i, '')
    render()
  }

  async function doUpload() {
    syncMeta()
    if (!draft.meta.title) {
      toast('先填试卷标题', 'error')
      return
    }
    draft.busy = true
    draft.error = ''
    draft.progress = { percent: 5, label: '正在上传原卷…' }
    render()
    try {
      if (draft.file && draft.file.name.toLowerCase().endsWith('.pdf')) {
        draft.filePath = await uploadPaperFile(draft.file)
      }
      draft.progress = { percent: 40, label: '正在提取文字…' }
      render()

      if (draft.file.name.toLowerCase().endsWith('.txt')) {
        draft.text = (await draft.file.text()).trim()
      } else {
        const { text, pageCount } = await extractTextFromPdf(draft.file, (i, total) => {
          draft.progress = { percent: 30 + Math.round((i / total) * 30), label: `正在提取文字 第 ${i}/${total} 页` }
          const bar = view.querySelector('.progress i')
          const label = view.querySelector('.progress + div')
          if (bar) bar.style.width = `${draft.progress.percent}%`
          if (label) label.textContent = draft.progress.label
        })
        draft.text = text.trim()
        draft.pageCount = pageCount

        // 顺手把每页渲染成图片：图形、表格 AI 读不到，但学生和老师可以「看原图」回查
        draft.progress = { percent: 62, label: '正在生成整页图片…' }
        render()
        if (pageCount > 60) {
          // 页数太多会拖慢上传并吃掉大量内存，这种情况只拆题不留图
          draft.pageImages = []
          toast(`这份 PDF 有 ${pageCount} 页，已跳过整页图片（只拆题）`, 'error')
        } else {
          try {
            draft.pageImages = await renderPageImages(draft.file, (i, total) => {
              draft.progress = {
                percent: 62 + Math.round((i / total) * 33),
                label: `正在生成整页图片 第 ${i}/${total} 页`,
              }
              const bar = view.querySelector('.progress i')
              const label = view.querySelector('.progress + div')
              if (bar) bar.style.width = `${draft.progress.percent}%`
              if (label) label.textContent = draft.progress.label
            })
          } catch (error) {
            console.error('[pages]', error)
            draft.pageImages = []
          }
        }
      }

      draft.busy = false
      draft.progress = null

      if (draft.text.replace(/\s/g, '').length < 120) {
        draft.manual = true
        draft.error = ''
        render()
        toast('这份 PDF 提取不到文字，请手动粘贴题目文字')
        return
      }
      setStep(3)
      ensureModels()
    } catch (error) {
      console.error('[upload]', error)
      draft.busy = false
      draft.progress = null
      draft.error = error?.message || '上传失败'
      render()
    }
  }

  async function ensureModels() {
    if (draft.models.length) return
    try {
      const models = await listModels()
      draft.models = models
      draft.model = models[0]?.id || ''
      if (!models.length) draft.error = '当前没有可用的 AI 模型，请稍后再试。'
      render()
    } catch (error) {
      console.error('[models]', error)
      draft.error = describeLlmError(error)
      render()
    }
  }

  async function doParse() {
    if (!draft.model) {
      toast('先选一个模型', 'error')
      return
    }
    draft.busy = true
    draft.error = ''
    const chunks = splitIntoChunks(draft.text)
    const collected = []
    render()
    try {
      for (let i = 0; i < chunks.length; i += 1) {
        draft.progress = {
          percent: Math.round((i / chunks.length) * 100),
          label: `正在拆第 ${i + 1} / ${chunks.length} 段…`,
        }
        const bar = view.querySelector('.progress i')
        const label = view.querySelector('.progress + div')
        if (bar) bar.style.width = `${draft.progress.percent}%`
        if (label) label.textContent = draft.progress.label

        const list = await parseChunk({
          chunk: chunks[i],
          meta: draft.meta,
          model: draft.model,
          index: i,
          total: chunks.length,
        })
        collected.push(...list)
      }
      draft.questions = dedupeQuestions(collected)
      draft.busy = false
      draft.progress = null
      if (!draft.questions.length) {
        draft.error = '没有拆出题目，可以换一段文字手动录入。'
        render()
        return
      }
      toast(`拆出 ${draft.questions.length} 道题，请校对`, 'ok')
      setStep(4)
    } catch (error) {
      console.error('[parse]', error)
      draft.busy = false
      draft.progress = null
      draft.error = describeLlmError(error)
      render()
    }
  }

  async function doPublish() {
    draft.questions = readReview().filter((q) => q.stem)
    if (!draft.questions.length) {
      toast('至少要有一道题', 'error')
      return
    }
    draft.busy = true
    draft.error = ''
    render()
    try {
      // 整页图片先传存储，题目靠 source_page 指回来
      let pageImagePaths = []
      if (draft.pageImages.length) {
        try {
          pageImagePaths = await uploadPageImages(draft.pageImages, state.user?.id || 'shared')
        } catch (error) {
          console.error('[page-images]', error)
          toast('整页图片上传失败，题目仍会发布，但无法看图核对', 'error')
        }
      }
      const toInt = (v) => (v === '' || v === null || v === undefined ? null : Number(v))
      const paper = await createPaper(
        {
          title: draft.meta.title,
          school: draft.meta.school,
          subject: draft.meta.subject,
          examYear: draft.meta.examYear,
          examType: draft.meta.examType,
          durationMin: toInt(draft.meta.durationMin),
          totalScore: toInt(draft.meta.totalScore),
          filePath: draft.filePath,
          fileName: draft.fileName,
          fileSize: draft.fileSize,
          pageCount: draft.pageCount,
          pageImages: pageImagePaths,
        },
        draft.questions,
      )
      toast('已发布', 'ok')
      go(`/paper/${paper.id}`)
    } catch (error) {
      console.error('[publish]', error)
      draft.busy = false
      draft.error = error?.message || '保存失败'
      render()
    }
  }

  // ---------- 已有试卷 ----------
  function listHtml() {
    return `
      <div class="card">
        ${
          papers.length
            ? papers
                .map(
                  (p) => `
                  <div class="paper-row">
                    <div class="paper-year"><strong>${esc(p.exam_year || '—')}年</strong><span>${esc(p.subject || '')}</span></div>
                    <div class="paper-main">
                      <div class="paper-title">${esc(p.title)}${p.is_sample ? ' <span class="tag tag-amber">示例卷</span>' : ''}</div>
                      <div class="paper-meta">
                        <span>${esc(p.school)}</span>
                        <span>${esc(p.exam_type || '')}</span>
                        <span>${p.question_count} 题</span>
                        <span>${p.file_path ? '有原卷' : '无原卷'}</span>
                        <span>${formatDate(p.created_at)}</span>
                      </div>
                    </div>
                    <div class="paper-actions">
                      <button type="button" class="btn btn-sm" data-view="${p.id}">查看</button>
                      <button type="button" class="btn btn-sm btn-danger" data-remove="${p.id}">删除</button>
                    </div>
                  </div>`,
                )
                .join('')
            : `<div class="empty"><strong>还没有试卷</strong>切到「上传新真题」开始。</div>`
        }
      </div>`
  }

  function wireList() {
    view.querySelectorAll('[data-view]').forEach((btn) =>
      btn.addEventListener('click', () => go(`/paper/${btn.dataset.view}`)),
    )
    view.querySelectorAll('[data-remove]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.remove)
        if (!window.confirm('删除这份试卷及其全部题目？该操作不可撤销。')) return
        try {
          const n = await deletePaper(id)
          toast(n ? '已删除' : '没有删除成功，可能没有权限', n ? 'ok' : 'error')
          await loadPapers()
          render()
        } catch (error) {
          toast(error?.message || '删除失败', 'error')
        }
      }),
    )
  }

  await loadPapers()
  render()
}
