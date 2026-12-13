// 云服务公开配置 —— 由 workbuddy_cloud_service 激活后返回，仅含可公开字段。
export const publicConfig = {
  endpoint: 'https://jinan-mikao-drill.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_R9tjmkWOY6iVdNhFDbCwiR_nQGgh98ZH8QMQDMmVze7mhaNX6bWCyl5',
}

// 四大目标名校
export const SCHOOLS = ['稼轩学校', '海川中学', '济南外国语', '振声中学']

export const SCHOOL_BRIEF = {
  稼轩学校: '数学思维题占比高，重计算与行程、工程类综合应用',
  海川中学: '基础题扎实，侧重工程、分数与百分数综合运用',
  济南外国语: '英语与语文权重高，语感、阅读与表达并重',
  振声中学: '计算与几何并重，和差倍、立体图形题常考',
}

export const SUBJECTS = ['数学', '语文', '英语']

export const EXAM_YEARS = ['2025', '2024', '2023', '2022']

export const EXAM_TYPES = ['密考真题', '模拟卷', '专项训练']

export const QTYPES = ['单选', '多选', '判断', '填空', '解答', '作文']

// 可自动批改的题型
export const AUTO_TYPES = ['单选', '多选', '判断']

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024

// 已发布地址。微信登录只认发布地址（本地/预览地址会被登录服务直接拒绝），
// 所以非发布地址打开时，登录按钮要先把人送到这里。
// 重新发布会拿到新的 sharecode，届时更新这一行即可。
export const PUBLISHED_URL = 'https://jinan-mikao-drill.app.workbuddy.host/?sharecode=YERY5QUJPO'
