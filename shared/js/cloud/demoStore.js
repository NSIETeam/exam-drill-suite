// 试玩模式：未登录时的本机存储（localStorage）。
// 只存「这台设备上的试玩数据」，登录后所有读写自动切回云端，两者互不混淆。
//
// 做成工厂：keyPrefix 由各 app 注入（济题 jn / 密考 mk），
// 避免同一台设备上两个 app 的试玩数据串在一起。

export function createDemoStore(keyPrefix) {
  const KEY_WRONG = `${keyPrefix}_demo_wrong_book`
  const KEY_SESSIONS = `${keyPrefix}_demo_sessions`

  function read(key) {
    try {
      const raw = localStorage.getItem(key)
      const list = raw ? JSON.parse(raw) : []
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  function write(key, list) {
    try {
      localStorage.setItem(key, JSON.stringify(list))
    } catch {
      /* 隐私模式等场景静默失败 */
    }
  }

  function nextId(list) {
    return list.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1
  }

  // ---------- 错题本 ----------
  function demoListWrong() {
    return read(KEY_WRONG)
  }

  function demoRecordWrong({ questionId, paperId, userAnswer }) {
    const list = read(KEY_WRONG)
    const found = list.find((r) => r.question_id === questionId)
    const now = new Date().toISOString()
    if (found) {
      found.wrong_count = (found.wrong_count || 1) + 1
      found.mastered = false
      found.user_answer = userAnswer ?? null
      found.last_wrong_at = now
    } else {
      list.push({
        id: nextId(list),
        question_id: questionId,
        paper_id: paperId,
        user_answer: userAnswer ?? null,
        wrong_count: 1,
        mastered: false,
        note: null,
        last_wrong_at: now,
        created_at: now,
      })
    }
    write(KEY_WRONG, list)
    return list
  }

  function demoRecordRight({ questionId }) {
    const list = read(KEY_WRONG)
    const found = list.find((r) => r.question_id === questionId)
    if (found) {
      found.last_wrong_at = new Date().toISOString()
      write(KEY_WRONG, list)
    }
    return list
  }

  function demoUpdateWrong(id, patch) {
    const list = read(KEY_WRONG)
    const found = list.find((r) => Number(r.id) === Number(id))
    if (found) {
      Object.assign(found, patch)
      write(KEY_WRONG, list)
    }
    return list
  }

  function demoRemoveWrong(id) {
    const list = read(KEY_WRONG).filter((r) => Number(r.id) !== Number(id))
    write(KEY_WRONG, list)
    return list
  }

  // ---------- 练习记录 ----------
  function demoListSessions() {
    return read(KEY_SESSIONS).slice().reverse()
  }

  function demoSaveSession({ paperId, mode, total, correct, answers, durationSec }) {
    const list = read(KEY_SESSIONS)
    const row = {
      id: nextId(list),
      paper_id: paperId,
      mode,
      total,
      correct,
      answers: answers || {},
      duration_sec: durationSec,
      created_at: new Date().toISOString(),
    }
    list.push(row)
    write(KEY_SESSIONS, list)
    return row
  }

  function demoUpdateSession(id, patch) {
    const list = read(KEY_SESSIONS)
    const found = list.find((r) => Number(r.id) === Number(id))
    if (found) {
      Object.assign(found, patch)
      write(KEY_SESSIONS, list)
    }
    return found || null
  }

  function demoClearAll() {
    try {
      localStorage.removeItem(KEY_WRONG)
      localStorage.removeItem(KEY_SESSIONS)
    } catch {
      /* 忽略 */
    }
  }

  return {
    demoListWrong,
    demoRecordWrong,
    demoRecordRight,
    demoUpdateWrong,
    demoRemoveWrong,
    demoListSessions,
    demoSaveSession,
    demoUpdateSession,
    demoClearAll,
  }
}
