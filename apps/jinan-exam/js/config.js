// 云服务公开配置 —— 由 workbuddy_cloud_service 激活后返回，仅含可公开字段。
export const publicConfig = {
  endpoint: 'https://jinan-exam-drill.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_e3ewoX0v8aK1KBkwVh7gLm_AS1nnw7iagSLs5a9N6jOVMNPGbq5xbPc',
}

// 学段 / 年级 / 学科 / 区域 —— 济南口径
export const STAGES = ['小学', '初中', '高中']

export const GRADES = {
  小学: ['三年级', '四年级', '五年级', '六年级', '小升初密考'],
  初中: ['初一年级', '初二年级', '初三年级', '中考真题'],
  高中: ['高一年级', '高二年级', '高三年级', '高考真题'],
}

export const SUBJECTS = {
  小学: ['语文', '数学', '英语', '科学', '道德与法治'],
  初中: ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '道德与法治'],
  高中: ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '政治'],
}

// 济南市辖区县（功能区单列）
export const REGIONS = [
  '历下区', '市中区', '槐荫区', '天桥区', '历城区', '长清区',
  '章丘区', '济阳区', '莱芜区', '钢城区', '平阴县', '商河县',
  '高新区', '南部山区', '市直属',
]

export const TERMS = ['上学期', '下学期']

export const QTYPES = ['单选', '多选', '判断', '填空', '解答', '作文']

// 可自动批改的题型
export const AUTO_TYPES = ['单选', '多选', '判断']

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024

// 已发布地址。微信登录只认发布地址（本地/预览地址会被登录服务直接拒绝），
// 所以非发布地址打开时，登录按钮要先把人送到这里。
// 重新发布会拿到新的 sharecode，届时更新这一行即可。
export const PUBLISHED_URL = 'https://jinan-exam-drill.app.workbuddy.host/?sharecode=TFPBWC444H'
