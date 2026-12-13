// 登录逻辑统一在 shared/js/cloud/auth.js，这里注入本 app 的 client、状态与发布地址。
import { cloud, state } from './cloud.js'
import { PUBLISHED_URL } from './config.js'
import { createAuth } from '../../../shared/js/cloud/auth.js'

export const {
  isPublishedOrigin,
  goPublished,
  restoreAuth,
  isEmbedded,
  signInWithWechat,
  signInWithWorkbuddy,
  signOut,
  watchAuth,
} = createAuth({ cloud, state, publishedUrl: PUBLISHED_URL })
