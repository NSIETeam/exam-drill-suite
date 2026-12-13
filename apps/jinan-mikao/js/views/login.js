// 登录页：微信网站授权（扫码 / 快捷登录由微信端自动选择）+ WorkBuddy 账号登录
import {
  signInWithWechat,
  signInWithWorkbuddy,
  isEmbedded,
  isPublishedOrigin,
  goPublished,
} from '../auth.js'
import { state } from '../cloud.js'
import { PUBLISHED_URL } from '../config.js'
import { esc, toast } from '../util.js'
import { go } from '../app.js'

export async function renderLogin(view, params = {}) {
  if (state.user) {
    go(params.redirect || '/')
    return
  }

  const embedded = isEmbedded()
  const published = isPublishedOrigin()
  const here = location.href

  let notice = ''
  if (!published) {
    notice = `<div class="login-embed">
      <strong>当前地址不支持微信登录</strong>
      <p>微信登录只能在发布地址上使用，本地预览地址会被登录服务拒绝。点下面的按钮跳到发布地址再登录。</p>
      <button type="button" class="btn btn-dark btn-lg" id="go-published">去发布地址登录</button>
    </div>`
  } else if (embedded) {
    notice = `<div class="login-embed">
      <strong>当前在预览窗口里，扫码登录会失败</strong>
      <p>点下面的按钮，在独立的浏览器标签页里打开，再扫码。</p>
      <button type="button" class="btn btn-dark btn-lg" id="open-new">在浏览器中打开</button>
    </div>`
  }

  view.innerHTML = `
    <div class="login-wrap">
      <div class="card login-card">
        <h2>登录密考刷题班</h2>
        <p>登录后可以线上刷题、存错题本、查看练习记录，跨设备同步不丢失。</p>
        ${notice}
        <button type="button" class="login-btn" id="wx-login">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M9.5 3C5.4 3 2 5.9 2 9.5c0 2 1.1 3.8 2.8 5L4 17l2.6-1.3c.9.2 1.9.3 2.9.3h.6a5.6 5.6 0 0 1-.2-1.5c0-3.3 3.1-6 7-6h.6C17.1 5.3 13.7 3 9.5 3zM7 8.4a1 1 0 1 1 0-2 1 1 0 0 1 0 2zm5 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/><path d="M16.5 9.5c-3.3 0-6 2.3-6 5.1s2.7 5.1 6 5.1c.7 0 1.4-.1 2-.3l2.1 1.1-.6-2.1c1.4-.9 2.5-2.4 2.5-3.8 0-2.8-2.7-5.1-6-5.1zm-2 4a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8zm4 0a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8z"/></svg>
          <span>微信登录</span>
        </button>
        <button type="button" class="login-btn login-btn-alt" id="wb-login">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v5c0 5-3.4 8.4-8 9-4.6-.6-8-4-8-9V7l8-4z"/><path d="M9 12l2 2 4-4"/></svg>
          <span>使用 WorkBuddy 登录</span>
        </button>
        <div id="login-error"></div>
        <p class="login-note">首次登录即自动创建账号。微信登录：电脑端扫码，手机端在微信内一键授权。</p>
        <details class="login-help">
          <summary>扫码怎么扫？点这里看步骤</summary>
          <ol>
            <li>先确认地址栏是发布地址（不是 localhost 或预览地址）。</li>
            <li>点「微信登录」，页面会跳到微信的扫码页，中间出现二维码。</li>
            <li>打开手机微信 → 右上角「+」→「扫一扫」，对准电脑屏幕上的二维码。</li>
            <li>手机上会弹出「WorkBuddy」申请登录，点<b>允许</b>（只扫不点不算数）。</li>
            <li>电脑上的页面会自动跳回来，左下角显示你的微信昵称就成功了。</li>
            <li>二维码过期就刷新页面重新点一次。</li>
          </ol>
          <p>手机在微信里打开本站时不用扫码，点「微信登录」会直接一键授权。</p>
          <p>发布地址：<br /><code style="word-break:break-all;font-size:11.5px">${esc(PUBLISHED_URL)}</code></p>
        </details>
      </div>
    </div>`

  const errBox = view.querySelector('#login-error')

  // 非发布地址：点了就送去发布地址，不在本地白费功夫
  view.querySelector('#go-published')?.addEventListener('click', () => goPublished())

  view.querySelector('#open-new')?.addEventListener('click', () => {
    const url = here
    const win = window.open(url, '_blank')
    if (!win) {
      navigator.clipboard?.writeText(url).then(
        () => toast('链接已复制，粘贴到浏览器地址栏打开'),
        () => toast('请手动复制地址栏里的链接到浏览器打开'),
      )
    }
  })

  function wire(id, start) {
    const btn = view.querySelector(id)
    btn.addEventListener('click', async () => {
      btn.disabled = true
      errBox.innerHTML = ''
      try {
        await start()
        if (embedded && published) {
          errBox.innerHTML = `<div class="login-error">已在新标签页打开授权页，请到那个标签页里扫码。</div>`
        }
      } catch (error) {
        btn.disabled = false
        errBox.innerHTML = `<div class="login-error">${esc(error?.message || '登录未开启，请联系管理员。')}</div>`
      }
    })
  }

  wire('#wx-login', signInWithWechat)
  wire('#wb-login', signInWithWorkbuddy)
}
