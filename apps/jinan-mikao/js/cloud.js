// 云服务客户端：配置来自本 app 的 config.js，实例创建逻辑在 shared/js/cloud/client.js。
import { publicConfig } from './config.js'
import { createCloudClient } from '../../../shared/js/cloud/client.js'

export const { cloud, state } = createCloudClient(publicConfig)
