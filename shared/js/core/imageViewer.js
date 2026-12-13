// 轻量图片查看层：用于「看原卷这一页」，图形、表格都在原图里
let overlay = null

function ensure() {
  if (overlay) return overlay
  overlay = document.createElement('div')
  overlay.className = 'imgviewer'
  overlay.innerHTML = `
    <div class="imgviewer-bar">
      <span class="imgviewer-title"></span>
      <button type="button" class="imgviewer-close" aria-label="关闭">✕</button>
    </div>
    <div class="imgviewer-body"><img alt="" /></div>`
  document.body.appendChild(overlay)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('.imgviewer-close')) close()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close()
  })
  return overlay
}

export function close() {
  if (overlay) overlay.classList.remove('open')
}

export function showImage(src, title = '') {
  const el = ensure()
  el.querySelector('.imgviewer-title').textContent = title
  const img = el.querySelector('img')
  img.src = src
  el.classList.add('open')
  el.querySelector('.imgviewer-body').scrollTop = 0
}
