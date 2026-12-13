// 试卷下载：签发临时链接后在新标签页打开（浏览器可直接打印 / 另存）
import { state } from './cloud.js'
import { getSignedUrl } from './api.js'
import { go } from './app.js'
import { toast } from './util.js'

export async function downloadPaper(paper) {
  if (!paper?.file_path) {
    toast('这份试卷没有上传原卷文件', 'error')
    return
  }
  if (!state.user) {
    toast('登录后才能下载原卷')
    go('/login')
    return
  }
  try {
    const url = await getSignedUrl(paper.file_path, 1800)
    const link = document.createElement('a')
    link.href = url
    link.target = '_blank'
    link.rel = 'noopener'
    link.download = paper.file_name || `${paper.title}.pdf`
    document.body.appendChild(link)
    link.click()
    link.remove()
  } catch (error) {
    console.error('[download]', error)
    toast(error?.message || '下载失败，请稍后重试', 'error')
  }
}

export function paperMeta(paper) {
  const parts = [paper.school, paper.subject]
  if (paper.exam_type) parts.push(paper.exam_type)
  if (paper.question_count) parts.push(`${paper.question_count} 题`)
  if (paper.duration_min) parts.push(`${paper.duration_min} 分钟`)
  if (paper.file_size) parts.push(`${(paper.file_size / 1024 / 1024).toFixed(1)} MB`)
  return parts.filter(Boolean)
}
