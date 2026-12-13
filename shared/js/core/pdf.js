// PDF 解析公共层：取文字 + 整页转图 + 分段。
// 三个 app 共用；只依赖全局 pdf.js（window.pdfjsLib）与 shared/vendor 里的 worker。
// 不碰云服务、不碰业务字段，所以任何试卷类项目都能直接用。

const PDF_WORKER = new URL('../../vendor/pdf.worker.min.js', import.meta.url).href

export function ensurePdfJs() {
  const lib = window.pdfjsLib
  if (!lib) throw new Error('PDF 解析组件未加载，请刷新页面重试。')
  lib.GlobalWorkerOptions.workerSrc = PDF_WORKER
  return lib
}

// 逐页取文字。每页开头打上【第N页】标记，模型才知道一道题来自哪一页（图形、表格靠页码回查原图）。
// 返回 { pageCount, pages: [{ page, text }], text }。
export async function extractTextFromPdf(file, onProgress) {
  const lib = ensurePdfJs()
  const buffer = await file.arrayBuffer()
  const doc = await lib.getDocument({ data: buffer }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    let line = ''
    let lastY = null
    const parts = []
    for (const item of content.items) {
      const y = item.transform ? item.transform[5] : null
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        parts.push(line)
        line = ''
      }
      line += item.str
      lastY = y
    }
    if (line) parts.push(line)
    pages.push({ page: i, text: parts.join('\n') })
    onProgress?.(i, doc.numPages)
  }
  return {
    pageCount: doc.numPages,
    pages,
    text: pages.map((p) => `【第${p.page}页】\n${p.text}`).join('\n\n'),
  }
}

// 把每一页渲染成图片，供「看图」回查原卷版面（图形、表格、电路图都在里面）。
export async function renderPageImages(file, onProgress, scale = 1.6, quality = 0.82) {
  const lib = ensurePdfJs()
  const buffer = await file.arrayBuffer()
  const doc = await lib.getDocument({ data: buffer }).promise
  const out = []
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    out.push({ page: i, dataUrl: canvas.toDataURL('image/jpeg', quality) })
    canvas.width = 0
    canvas.height = 0
    onProgress?.(i, doc.numPages)
  }
  return out
}

// 按字数切段，优先在换行处断开，避免把一道题劈成两半。
export function splitIntoChunks(text, size = 3600) {
  const clean = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  const chunks = []
  let start = 0
  while (start < clean.length) {
    let end = Math.min(start + size, clean.length)
    if (end < clean.length) {
      const cut = clean.lastIndexOf('\n', end)
      if (cut > start + size * 0.5) end = cut
    }
    chunks.push(clean.slice(start, end))
    start = end
  }
  return chunks
}

export function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',')
  const mime = /:(.*?);/.exec(head)?.[1] || 'image/jpeg'
  const binary = atob(body)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

// 从模型返回里抠出 JSON（模型爱加代码块标记和解释文字）。
export function extractJson(raw, errorMessage = '模型返回内容不是 JSON') {
  const text = String(raw || '').trim()
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first === -1 || last === -1 || last <= first) throw new Error(errorMessage)
  return JSON.parse(text.slice(first, last + 1))
}
