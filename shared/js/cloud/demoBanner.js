// 试玩模式提示条：未登录时说明数据只存在本机
export function demoBanner(user) {
  if (user) return ''
  return `
    <div class="card card-pad demo-banner no-print">
      <div>
        <strong>试玩模式</strong>
        <span>不登录也能刷题、看错题本和打印。数据只存在这台设备上，换设备或清缓存会丢。</span>
      </div>
      <a class="btn btn-sm btn-dark" href="#/login">登录后同步</a>
    </div>`
}
