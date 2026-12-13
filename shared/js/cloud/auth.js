// 登录：微信网站授权（扫码 / 快捷登录）与 WorkBuddy 账号登录。
// 回调必须在路由守卫之前处理，redirectTo 必须是站点根路径（静态站点没有 history fallback）。
//
// 做成工厂：cloud / state / publishedUrl 由各 app 注入，逻辑只有一份。

export function createAuth({ cloud, state, publishedUrl }) {
  const CALLBACK_KEYS = ['code', 'state', 'provider']
  const RETURN_KEY = 'wb_return_url'

  // 当前是否就是已发布地址。微信登录只接受发布域名，localhost / 预览地址会被拒绝。
  function isPublishedOrigin() {
    try {
      return location.origin === new URL(publishedUrl).origin
    } catch {
      return true
    }
  }

  // 非发布地址时，把人带到发布地址（保留原 hash，比如 #/admin）
  function goPublished() {
    const target = new URL(publishedUrl)
    const hash = location.hash && location.hash !== '#/' ? location.hash : ''
    if (hash) target.hash = hash
    location.replace(target.toString())
  }

  function rootUrl() {
    const url = new URL(location.href)
    url.pathname = '/'
    for (const key of CALLBACK_KEYS) url.searchParams.delete(key)
    return url
  }

  // 离开页面前记下完整地址（含 ?sharecode= 与 #/admin），防止 Relay 丢参数后回不来
  function rememberReturnUrl() {
    try {
      const url = rootUrl()
      sessionStorage.setItem(RETURN_KEY, `${url.pathname}${url.search}${url.hash}`)
    } catch {
      /* sessionStorage 不可用时忽略 */
    }
  }

  // 回调成功后，如果 Relay 丢掉了分享码或路由，用记下的地址补回
  function applyReturnUrl() {
    try {
      const saved = sessionStorage.getItem(RETURN_KEY)
      sessionStorage.removeItem(RETURN_KEY)
      if (!saved) return
      const cur = new URL(location.href)
      if (cur.searchParams.has('sharecode') && cur.hash) return
      history.replaceState(null, '', saved)
    } catch {
      /* 忽略 */
    }
  }

  async function continueNormalStartup() {
    const { data: session, error } = await cloud.auth.getSession()
    return { session: session || null, error: error || null }
  }

  async function restoreAuth() {
    const url = new URL(location.href)
    const hasCallback = url.searchParams.has('code') || url.searchParams.has('error')

    if (!hasCallback) {
      return continueNormalStartup()
    }

    const provider = url.searchParams.get('provider')
    if (provider !== 'wechat' && provider !== 'workbuddy') {
      return { session: null, error: { message: '授权回调缺少有效的登录方式，请重新登录。' } }
    }

    // 两个 handler 不能同时调用：handleWechatWebCallback 遇到 workbuddy 回调会直接报错
    const handleCallback =
      provider === 'workbuddy' ? cloud.auth.handleWorkBuddyCallback : cloud.auth.handleWechatWebCallback
    if (typeof handleCallback !== 'function') {
      return { session: null, error: { message: '暂时无法使用此方式登录，请联系应用管理员。' } }
    }

    const { data: session, error } = await handleCallback.call(cloud.auth)
    if (error) {
      return { session: null, error }
    }
    if (session) {
      for (const key of CALLBACK_KEYS) url.searchParams.delete(key)
      history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
      applyReturnUrl()
      return { session, error: null }
    }
    return continueNormalStartup()
  }

  async function startOAuth(provider) {
    // 非发布地址（本地预览 / 127.0.0.1）一律先送到发布地址，否则登录服务会直接拒绝
    if (!isPublishedOrigin()) {
      goPublished()
      return
    }

    rememberReturnUrl()
    // 在 iframe（如预览面板）里做 OAuth 很容易失败：授权页被塞在小方框里、
    // 回调后的登录态也可能被第三方 Cookie 限制拦住。改为在顶层新标签页打开。
    if (window.self !== window.top) {
      const { data, error } = await cloud.auth.signInWithOAuth({
        provider,
        redirectTo: rootUrl().toString(),
      })
      if (error) throw error
      const opened = window.open(data.url, '_blank', 'noopener')
      if (!opened) {
        throw new Error('浏览器拦截了新窗口，请复制上方链接到浏览器打开后再登录')
      }
      return
    }

    const { data, error } = await cloud.auth.signInWithOAuth({
      provider,
      redirectTo: rootUrl().toString(),
    })
    if (error) throw error
    location.assign(data.url)
  }

  // 是否被嵌在 iframe 里（WorkBuddy 预览面板、内嵌浏览器等）
  function isEmbedded() {
    try {
      return window.self !== window.top
    } catch {
      return true
    }
  }

  function signInWithWechat() {
    return startOAuth('wechat')
  }

  function signInWithWorkbuddy() {
    return startOAuth('workbuddy')
  }

  async function signOut() {
    await cloud.auth.signOut()
    state.user = null
    state.isAdmin = false
  }

  function watchAuth(onChange) {
    return cloud.auth.onAuthStateChange((event, session) => {
      state.user = session?.user ?? null
      onChange(event, session)
    })
  }

  return {
    isPublishedOrigin,
    goPublished,
    restoreAuth,
    isEmbedded,
    signInWithWechat,
    signInWithWorkbuddy,
    signOut,
    watchAuth,
  }
}
