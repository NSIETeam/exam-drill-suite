// 试玩模式本机存储：逻辑在 shared/js/cloud/demoStore.js，key 前缀 'jn' 避免与别的 app 串数据。
import { createDemoStore } from '../../../shared/js/cloud/demoStore.js'

export const {
  demoListWrong,
  demoRecordWrong,
  demoRecordRight,
  demoUpdateWrong,
  demoRemoveWrong,
  demoListSessions,
  demoSaveSession,
  demoUpdateSession,
  demoClearAll,
} = createDemoStore('jn')
