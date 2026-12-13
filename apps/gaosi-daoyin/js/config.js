// 全局配置。
// 云服务已开通：endpoint / oauthRelayBaseUrl / publishableKey 来自开通时返回的 publicConfig，
// 这三个值可以放在前端源码里（publishableKey 本身不带权限，服务端按 Origin 校验）。

export const cloudConfig = {
  endpoint: 'https://gaosi-daoyin-drill.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_yRCwmK33QsryTE7lt4pLRC_nypGreSBE1tbqGaDFwpJEeHQLjVucvPp',
}

export const APP_NAME = '导引刷题班'

export const QTYPES = ['填空', '解答', '单选', '多选', '判断']

// 一键自动拆题用的默认模型（留空则取可用列表里的第一个）
export const DEFAULT_MODEL = ''
