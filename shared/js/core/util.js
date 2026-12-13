// 通用工具：转义、提示、格式化、判分

export function esc(value) {
  if (value === null || value === undefined) return ''
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// 保留换行的安全文本
export function escLines(value) {
  return esc(value).replace(/\n/g, '<br>')
}

export function $(selector, root = document) {
  return root.querySelector(selector)
}

export function $$(selector, root = document) {
  return Array.from(root.querySelectorAll(selector))
}

let toastTimer = null
export function toast(message, type = 'info') {
  let box = $('#toast')
  if (!box) {
    box = document.createElement('div')
    box.id = 'toast'
    box.className = 'toast'
    document.body.appendChild(box)
  }
  box.textContent = message
  box.className = `toast show toast-${type}`
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    box.className = 'toast'
  }, 3200)
}

export function formatSize(bytes) {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds || 0))
  const m = Math.floor(s / 60)
  const rest = s % 60
  return m > 0 ? `${m} 分 ${rest} 秒` : `${rest} 秒`
}

export function formatDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function formatDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function uniq(list) {
  return Array.from(new Set(list.filter(Boolean)))
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function pct(a, b) {
  return b ? Math.round((a / b) * 100) : 0
}

// ---------- 判分 ----------
// 单选：'A'；多选：'ABC'；判断：'对'/'错'；其余题型需要自评
function normalizeAnswer(raw) {
  if (!raw) return ''
  return String(raw)
    .toUpperCase()
    .replace(/[^A-Z对错√×]/g, '')
    .trim()
}

export function normalizeChoice(raw) {
  const s = normalizeAnswer(raw)
  if (s.includes('对') || s.includes('√')) return '对'
  if (s.includes('错') || s.includes('×')) return '错'
  return Array.from(new Set(s.split(''))).sort().join('')
}

export const AUTO_TYPES = ['单选', '多选', '判断']

// 自动批改：返回 true / false / null（null = 需要自评）
export function judge(question, userAnswer) {
  const type = question.qtype
  if (type === '单选' || type === '多选' || type === '判断') {
    if (!userAnswer) return false
    return normalizeChoice(userAnswer) === normalizeChoice(question.answer)
  }
  return null
}

export function optionsOf(question) {
  const opts = question?.options
  if (Array.isArray(opts)) {
    return opts.map((o, i) => {
      if (o && typeof o === 'object') {
        return { k: String(o.k || String.fromCharCode(65 + i)), t: String(o.t ?? '') }
      }
      return { k: String.fromCharCode(65 + i), t: String(o) }
    })
  }
  return []
}

export function stars(n) {
  const v = Math.max(0, Math.min(5, Number(n) || 0))
  return '★'.repeat(v) + '☆'.repeat(5 - v)
}

// 复制到剪贴板（带降级）
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    area.remove()
    return ok
  }
}
