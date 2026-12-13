// 云端大模型接入：SDK 客户端（全局唯一）。
// SDK 以 CDN <script> 形式加载（index.html），全局名 WorkBuddyCloud；
// 这里只用来做「AI 一键拆题」，题库、记录等数据全部存在本机浏览器里，不需要登录。

import { cloudConfig } from './config.js'

let client = null

export function sdkLoaded() {
  return typeof window !== 'undefined' && !!window.WorkBuddyCloud
}

export function getCloud() {
  if (client) return client
  const WB = window.WorkBuddyCloud
  if (!WB) throw new Error('云端组件没有加载成功，请检查网络后刷新页面。')
  client = WB.createWorkBuddyCloud({
    endpoint: cloudConfig.endpoint,
    oauthRelayBaseUrl: cloudConfig.oauthRelayBaseUrl,
    publishableKey: cloudConfig.publishableKey,
  })
  return client
}

// 兼容 `import { cloud } from './cloud.js'` 的写法；真正创建发生在第一次访问时。
export const cloud = new Proxy(
  {},
  {
    get(_target, prop) {
      return getCloud()[prop]
    },
  },
)
