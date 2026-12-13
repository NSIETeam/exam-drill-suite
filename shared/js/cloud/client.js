// 云服务客户端工厂：把 app 的 publicConfig 注入进来，返回全局唯一的 client 与登录状态。
// 各 app 在自己的 js/cloud.js 里调用一次，页面其它模块只从 app 的 cloud.js 取 cloud / state，
// 保证整个应用拿到的是同一个实例。

export function createCloudClient(publicConfig) {
  const factory = window.WorkBuddyCloud?.createWorkBuddyCloud
  if (typeof factory !== 'function') {
    throw new Error('云服务 SDK 未加载，请检查网络后刷新页面。')
  }

  const cloud = factory({
    endpoint: publicConfig.endpoint,
    oauthRelayBaseUrl: publicConfig.oauthRelayBaseUrl,
    publishableKey: publicConfig.publishableKey,
  })

  // 当前登录用户（由 app.js 在会话恢复后写入）
  const state = {
    user: null,
    isAdmin: false,
  }

  return { cloud, state }
}
