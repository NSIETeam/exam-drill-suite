// 身份：一台设备上可以建多个身份（老师 / 学生），用于一家人或几个同学共用一台设备；另含备份与恢复
import * as store from '../store.js'
import { GRADES } from '../data/catalog.js'
import { esc, toast, formatSize } from '../util.js'
import { go, refreshShell, confirmDialog } from '../app.js'

export async function renderProfile(view) {
  function draw() {
    const profiles = store.listProfiles()
    const current = store.currentProfile()

    view.innerHTML = `
      <div class="notice">
        <strong>关于身份。</strong>不用登录，数据只存在这台设备的浏览器里。同一台设备可以建多个身份，
        切换身份后各自的练习记录、错题本和排行榜积分都是分开的。换电脑或清空浏览器数据后记录会丢，
        重要数据请用下面的「导出备份」保存。
      </div>

      <div class="list-head">
        <span>身份 ${profiles.length} 个</span>
        <button type="button" class="btn btn-sm btn-dark" id="add-profile">新建身份</button>
      </div>

      <div class="profile-list">
        ${profiles
          .map(
            (p) => `
          <div class="profile-row ${p.id === current?.id ? 'current' : ''}" data-p="${p.id}">
            <div class="avatar">${esc(p.name.slice(0, 1))}</div>
            <div class="meta">
              <strong>${esc(p.name)}</strong>
              <span>${p.role === 'teacher' ? '老师' : '学生'} · ${esc(p.grade)}</span>
            </div>
            ${p.id === current?.id ? '<span class="tag tag-amber">当前</span>' : ''}
            <button type="button" class="btn btn-sm" data-edit="${p.id}">改名</button>
            ${profiles.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-del="${p.id}">删除</button>` : ''}
          </div>`,
          )
          .join('')}
      </div>

      <div class="card card-pad" style="margin-top:14px;display:grid;gap:10px">
        <div style="font-weight:600">新增身份</div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr auto;gap:10px;align-items:end">
          <div class="field"><label>姓名</label><input class="input" id="n-name" placeholder="例如：小宇" /></div>
          <div class="field"><label>角色</label>
            <select class="select" id="n-role"><option value="student">学生</option><option value="teacher">老师</option></select>
          </div>
          <div class="field"><label>年级</label>
            <select class="select" id="n-grade">${GRADES.map((g) => `<option value="${g}">${g}</option>`).join('')}</select>
          </div>
          <button type="button" class="btn btn-dark" id="n-add">添加</button>
        </div>
      </div>

      <h2 class="section-title">数据备份</h2>
      <div class="card card-pad" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn" id="export">导出备份文件</button>
        <button type="button" class="btn" id="import">从备份恢复</button>
        <input type="file" id="import-file" accept="application/json" hidden />
        <button type="button" class="btn btn-danger" id="reset">清空本机数据</button>
        <span class="hint" style="flex:1;min-width:220px">题库、练习记录、错题本和页面原图都保存在浏览器里。换电脑或清缓存前先导出备份。</span>
      </div>`

    wire()
  }

  function wire() {
    view.querySelectorAll('.profile-row').forEach((row) =>
      row.addEventListener('click', async (e) => {
        if (e.target.closest('button')) return
        await store.setCurrentProfile(row.dataset.p)
        refreshShell()
        toast('已切换身份')
        draw()
      }),
    )

    view.querySelector('#add-profile').addEventListener('click', () => {
      view.querySelector('#n-name').focus()
    })

    view.querySelector('#n-add').addEventListener('click', async () => {
      const name = view.querySelector('#n-name').value.trim()
      if (!name) {
        toast('先填姓名', 'error')
        return
      }
      const p = await store.createProfile({
        name,
        role: view.querySelector('#n-role').value,
        grade: view.querySelector('#n-grade').value,
      })
      await store.setCurrentProfile(p.id)
      refreshShell()
      toast(`已创建并切换到「${p.name}」`)
      draw()
    })

    view.querySelectorAll('[data-edit]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const p = store.listProfiles().find((x) => x.id === btn.dataset.edit)
        const name = window.prompt('改成什么名字？', p.name)
        if (name === null || !name.trim()) return
        await store.updateProfile(p.id, { name: name.trim() })
        refreshShell()
        draw()
      }),
    )

    view.querySelectorAll('[data-del]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const p = store.listProfiles().find((x) => x.id === btn.dataset.del)
        const ok = await confirmDialog({
          title: `删除身份「${p.name}」`,
          message: '这个身份的练习记录和错题本都会一起删除，无法恢复。',
          confirmText: '删除',
          danger: true,
        })
        if (!ok) return
        await store.deleteProfile(p.id)
        refreshShell()
        toast('已删除')
        draw()
      }),
    )

    view.querySelector('#export').addEventListener('click', async () => {
      const data = await store.exportBackup()
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `导引刷题班备份-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast(`已导出（${formatSize(blob.size)}）`)
    })

    const fileInput = view.querySelector('#import-file')
    view.querySelector('#import').addEventListener('click', () => fileInput.click())
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0]
      if (!file) return
      try {
        const payload = JSON.parse(await file.text())
        const ok = await confirmDialog({
          title: '从备份恢复',
          message: '备份里的数据会覆盖本机现有的同名数据（题库、记录、错题本）。',
          confirmText: '恢复',
        })
        if (!ok) return
        await store.importBackup(payload)
        refreshShell()
        toast('恢复完成')
        draw()
      } catch (error) {
        toast(error.message || '备份文件读取失败', 'error')
      } finally {
        fileInput.value = ''
      }
    })

    view.querySelector('#reset').addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '清空本机数据',
        message: '题库、练习记录、错题本和页面原图全部删除，<b>无法恢复</b>。建议先导出备份。',
        confirmText: '全部清空',
        danger: true,
      })
      if (!ok) return
      await store.resetAll()
      refreshShell()
      toast('已清空')
      go('/')
    })
  }

  draw()
}
