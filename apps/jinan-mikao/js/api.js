// 数据访问层：所有数据库读写都走 cloud.database，owner_id 一律由数据库默认值填充。
// 未登录时（试玩模式）错题本与练习记录改存本机，登录后自动切回云端。
import { cloud, state } from './cloud.js'
import {
  demoListWrong,
  demoRecordWrong,
  demoRecordRight,
  demoUpdateWrong,
  demoRemoveWrong,
  demoListSessions,
  demoSaveSession,
  demoUpdateSession,
} from './demoStore.js'

function unwrap(result) {
  if (result.error) throw result.error
  return result.data
}

// 试玩模式：是否走本机存储
function isDemo() {
  return !state.user
}

// 把本机存的最小记录补上题目与试卷信息，形状与云端查询结果一致
async function hydrateDemoWrong(rows) {
  if (!rows.length) return []
  const qIds = [...new Set(rows.map((r) => r.question_id))]
  const pIds = [...new Set(rows.map((r) => r.paper_id).filter(Boolean))]
  const [questions, papers] = await Promise.all([
    unwrap(await cloud.database.from('questions').select('*').in('id', qIds)) || [],
    pIds.length
      ? unwrap(
          await cloud.database
            .from('papers')
            .select('id, title, school, subject, exam_year, exam_type')
            .in('id', pIds),
        ) || []
      : [],
  ])
  const qMap = new Map((questions || []).map((q) => [q.id, q]))
  const pMap = new Map((papers || []).map((p) => [p.id, p]))
  return rows
    .map((r) => ({ ...r, question: qMap.get(r.question_id) || null, paper: pMap.get(r.paper_id) || null }))
    .filter((r) => r.question)
    .sort((a, b) => String(b.last_wrong_at || '').localeCompare(String(a.last_wrong_at || '')))
}

// ---------- 密考真题 ----------
export async function fetchSchoolCounts() {
  const data = await unwrap(await cloud.database.rpc('paper_school_counts'))
  const map = {}
  for (const row of data || []) {
    map[row.school] = Number(row.cnt)
  }
  return map
}

export async function fetchFacets() {
  return unwrap(await cloud.database.rpc('paper_facets')) || []
}

export async function listPapers(filters = {}, page = 1, pageSize = 20) {
  const applyFilters = (query) => {
    if (filters.school) query = query.eq('school', filters.school)
    if (filters.subject) query = query.eq('subject', filters.subject)
    if (filters.examYear) query = query.eq('exam_year', filters.examYear)
    if (filters.examType) query = query.eq('exam_type', filters.examType)
    if (filters.keyword) query = query.ilike('title', `%${filters.keyword}%`)
    return query.eq('status', 'published')
  }

  const from = (page - 1) * pageSize
  const result = await applyFilters(cloud.database.from('papers').select('*'))
    .order('exam_year', { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + pageSize - 1)
  const rows = unwrap(result) || []

  // 网关不回传 Prefer 响应头，count 经常是 null；这时用一次只取 id 的轻量查询数总数
  let total = result.count
  if (total === null || total === undefined) {
    if (rows.length < pageSize && page === 1) {
      total = rows.length
    } else {
      const ids = unwrap(await applyFilters(cloud.database.from('papers').select('id')).limit(2000)) || []
      total = ids.length
    }
  }
  return { rows, total }
}

export async function getPaper(id) {
  const data = await unwrap(
    await cloud.database.from('papers').select('*').eq('id', id).maybeSingle(),
  )
  return data
}

export async function getQuestions(paperId) {
  const data = await unwrap(
    await cloud.database.from('questions').select('*').eq('paper_id', paperId).order('seq', { ascending: true }),
  )
  return data || []
}

export async function getSignedUrl(path, ttl = 3600) {
  const result = await cloud.storage.createSignedUrl(path, ttl)
  if (result.error) throw result.error
  return result.data?.signedUrl || result.data?.url || result.data
}

// ---------- 刷题记录 ----------
export async function saveSession({ paperId, mode, total, correct, answers, durationSec }) {
  if (isDemo()) return demoSaveSession({ paperId, mode, total, correct, answers, durationSec })
  const data = await unwrap(
    await cloud.database
      .from('practice_sessions')
      .insert({
        paper_id: paperId,
        mode,
        total,
        correct,
        answers,
        duration_sec: durationSec,
        owner_name: state.user?.name ?? null,
      })
      .select(),
  )
  return data?.[0]
}

export async function updateSession(id, patch) {
  if (isDemo()) return demoUpdateSession(id, patch)
  const data = await unwrap(
    await cloud.database.from('practice_sessions').update(patch).eq('id', id).select(),
  )
  return data?.[0] || null
}

export async function listSessions(limit = 30) {
  if (isDemo()) {
    const rows = demoListSessions().slice(0, limit)
    if (!rows.length) return []
    const pIds = [...new Set(rows.map((r) => r.paper_id).filter(Boolean))]
    let pMap = new Map()
    if (pIds.length) {
      const papers =
        unwrap(
          await cloud.database
            .from('papers')
            .select('id, title, school, subject, exam_year, exam_type')
            .in('id', pIds),
        ) || []
      pMap = new Map(papers.map((p) => [p.id, p]))
    }
    return rows.map((r) => ({ ...r, paper: pMap.get(r.paper_id) || null }))
  }
  const data = await unwrap(
    await cloud.database
      .from('practice_sessions')
      .select('*, paper:papers(id, title, school, subject, exam_year, exam_type)')
      .order('created_at', { ascending: false })
      .limit(limit),
  )
  return data || []
}

// ---------- 错题本 ----------
export async function listWrongBook({ subject, school, mastered } = {}) {
  if (isDemo()) {
    let rows = await hydrateDemoWrong(demoListWrong())
    if (mastered === true) rows = rows.filter((r) => r.mastered)
    if (mastered === false) rows = rows.filter((r) => !r.mastered)
    if (subject) rows = rows.filter((r) => r.paper?.subject === subject)
    if (school) rows = rows.filter((r) => r.paper?.school === school)
    return rows.slice(0, 500)
  }
  let query = cloud.database
    .from('wrong_book')
    .select(
      '*, question:questions(id, seq, qtype, stem, options, answer, analysis, knowledge_point, paper_id), paper:papers(id, title, school, subject, exam_year, exam_type)',
    )
  if (mastered === true) query = query.eq('mastered', true)
  if (mastered === false) query = query.eq('mastered', false)
  query = query.order('last_wrong_at', { ascending: false }).limit(500)
  const rows = unwrap(await query) || []
  if (subject) return rows.filter((r) => r.paper?.subject === subject)
  if (school) return rows.filter((r) => r.paper?.school === school)
  return rows
}

// 记录一次做错：已存在则错误次数 +1 并恢复为未掌握
export async function recordWrong({ questionId, paperId, userAnswer }) {
  if (isDemo()) {
    demoRecordWrong({ questionId, paperId, userAnswer })
    return null
  }
  const existing = await unwrap(
    await cloud.database
      .from('wrong_book')
      .select('id, wrong_count')
      .eq('question_id', questionId)
      .maybeSingle(),
  )
  if (existing) {
    const data = await unwrap(
      await cloud.database
        .from('wrong_book')
        .update({
          wrong_count: existing.wrong_count + 1,
          mastered: false,
          user_answer: userAnswer ?? null,
          last_wrong_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select(),
    )
    return data?.[0]
  }
  const data = await unwrap(
    await cloud.database
      .from('wrong_book')
      .insert({
        question_id: questionId,
        paper_id: paperId,
        user_answer: userAnswer ?? null,
      })
      .select(),
  )
  return data?.[0]
}

// 答对了：若在错题本里则错误次数不变，仅刷新最近一次作答
export async function recordRight({ questionId }) {
  if (isDemo()) {
    demoRecordRight({ questionId })
    return null
  }
  const existing = await unwrap(
    await cloud.database
      .from('wrong_book')
      .select('id')
      .eq('question_id', questionId)
      .maybeSingle(),
  )
  if (!existing) return null
  const data = await unwrap(
    await cloud.database
      .from('wrong_book')
      .update({ last_wrong_at: new Date().toISOString() })
      .eq('id', existing.id)
      .select(),
  )
  return data?.[0]
}

export async function updateWrong(id, patch) {
  if (isDemo()) {
    demoUpdateWrong(id, patch)
    return null
  }
  const data = await unwrap(
    await cloud.database.from('wrong_book').update(patch).eq('id', id).select(),
  )
  return data?.[0] || null
}

export async function removeWrong(id) {
  if (isDemo()) {
    demoRemoveWrong(id)
    return 1
  }
  const data = await unwrap(await cloud.database.from('wrong_book').delete().eq('id', id).select())
  return data?.length || 0
}

// ---------- 管理员 ----------
export async function refreshAdminFlag() {
  if (!state.user) {
    state.isAdmin = false
    return false
  }
  const row = await unwrap(
    await cloud.database.from('admins').select('id').eq('owner_id', state.user.id).maybeSingle(),
  )
  state.isAdmin = !!row
  return state.isAdmin
}

// ---------- 榜单 ----------
// 只返回聚合后的刷题量，不暴露别人的作答内容
export async function fetchLeaderboard(days = 30, limit = 20) {
  const { data, error } = await cloud.database.rpc('practice_leaderboard', {
    p_days: days ?? 3650,
    p_limit: limit,
  })
  if (error) throw error
  return data || []
}

export async function fetchMyRank(days = 30) {
  const { data, error } = await cloud.database.rpc('practice_my_rank', { p_days: days ?? 3650 })
  if (error) {
    if (String(error.message || '').includes('NOT_AUTHENTICATED')) return null
    throw error
  }
  return data?.[0] || null
}

// ---------- 后台配置（密码解锁后管理管理员名单） ----------
export async function adminCheck(password) {
  const { data, error } = await cloud.database.rpc('admin_check', { p_password: password })
  if (error) throw error
  return data === true
}

export async function listUsers(password) {
  const { data, error } = await cloud.database.rpc('admin_list_users', { p_password: password })
  if (error) throw error
  return data || []
}

export async function setAdminRole(password, ownerId, isAdmin) {
  const { data, error } = await cloud.database.rpc('admin_set_role', {
    p_password: password,
    p_owner_id: ownerId,
    p_is_admin: isAdmin,
  })
  if (error) {
    const msg = String(error.message || '')
    if (msg.includes('WRONG_PASSWORD')) throw new Error('密码不对，请重新解锁')
    throw error
  }
  return data
}

export async function setAdminPassword(oldPwd, newPwd) {
  const { data, error } = await cloud.database.rpc('admin_set_password', {
    p_old: oldPwd,
    p_new: newPwd,
  })
  if (error) {
    const msg = String(error.message || '')
    if (msg.includes('WRONG_PASSWORD')) throw new Error('原密码不对')
    if (msg.includes('BAD_PASSWORD')) throw new Error('新密码至少 6 位')
    throw error
  }
  return data
}

// ---------- 后台配置：按手机号邀请管理员 ----------
export async function createAdminInvite(password, phone, note) {
  const { data, error } = await cloud.database.rpc('admin_invite_create', {
    p_password: password,
    p_phone: phone,
    p_note: note ?? null,
  })
  if (error) {
    const msg = String(error.message || '')
    if (msg.includes('BAD_PHONE')) throw new Error('手机号要 11 位数字')
    if (msg.includes('WRONG_PASSWORD')) throw new Error('后台密码已失效，请重新输入')
    throw error
  }
  return data?.[0] || null
}

export async function listAdminInvites(password) {
  const { data, error } = await cloud.database.rpc('admin_invite_list', { p_password: password })
  if (error) throw error
  return data || []
}

export async function revokeAdminInvite(password, id) {
  const { data, error } = await cloud.database.rpc('admin_invite_revoke', {
    p_password: password,
    p_id: id,
  })
  if (error) throw error
  return data
}

export async function claimAdminInvite(phone, code) {
  if (!state.user) throw new Error('请先登录再认领')
  const { data, error } = await cloud.database.rpc('admin_claim_invite', {
    p_phone: phone,
    p_code: code,
  })
  if (error) {
    const msg = String(error.message || '')
    if (msg.includes('INVITE_INVALID')) throw new Error('手机号或邀请码不对，也可能已被用过')
    if (msg.includes('NOT_AUTHENTICATED')) throw new Error('请先登录再认领')
    throw error
  }
  await refreshAdminFlag()
  return data
}

// 记录登录用户，供后台配置里挑选账号
export async function touchProfile(name) {
  try {
    await cloud.database.rpc('auth_touch', { p_name: name ?? null })
  } catch {
    /* 静默失败，不影响使用 */
  }
}

export async function updateTargetSchool(school) {
  try {
    await cloud.database.rpc('auth_touch', { p_name: state.user?.name ?? null, p_target_school: school })
  } catch {
    /* 静默失败 */
  }
}

export async function fetchMyProfile() {
  if (!state.user) return null
  try {
    const row = await unwrap(
      await cloud.database.from('profiles').select('*').eq('owner_id', state.user.id).maybeSingle(),
    )
    return row
  } catch {
    return null
  }
}

// ---------- 后台：上传与入库 ----------
export async function uploadPaperFile(file) {
  if (!state.user) throw new Error('请先登录')
  if (!state.isAdmin) throw new Error('只有管理员可以上传真题')
  const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf'
  const path = cloud.storage.sharedPath(state.user.id, `papers/${crypto.randomUUID()}.${ext}`)
  const result = await cloud.storage.upload(path, file, {
    contentType: file.type || 'application/pdf',
    cacheControl: '3600',
    upsert: false,
    metadata: { purpose: 'exam-paper' },
  })
  if (result.error) throw result.error
  return path
}

export async function createPaper(paper, questions) {
  if (!state.user) throw new Error('请先登录')
  if (!state.isAdmin) throw new Error('只有管理员可以发布真题')
  const inserted = await unwrap(
    await cloud.database
      .from('papers')
      .insert({
        owner_name: state.user.name ?? null,
        title: paper.title,
        school: paper.school,
        subject: paper.subject,
        exam_year: paper.examYear,
        exam_type: paper.examType,
        duration_min: paper.durationMin ?? null,
        total_score: paper.totalScore ?? null,
        file_path: paper.filePath ?? null,
        file_name: paper.fileName ?? null,
        file_size: paper.fileSize ?? null,
        page_count: paper.pageCount ?? null,
        page_images: paper.pageImages ?? [],
        question_count: questions.length,
        status: 'published',
      })
      .select(),
  )
  const created = inserted?.[0]
  if (!created) throw new Error('试卷保存失败，可能没有管理员权限。')

  if (questions.length) {
    const rows = questions.map((q, index) => ({
      paper_id: created.id,
      seq: index + 1,
      qtype: q.qtype || '解答',
      stem: q.stem || '',
      options: q.options || [],
      answer: q.answer || '',
      analysis: q.analysis || '',
      knowledge_point: q.knowledgePoint || '',
      score: q.score ?? null,
      answer_source: q.answerSource || 'ai',
      source_page: q.sourcePage ?? null,
      has_figure: q.hasFigure === true,
    }))
    const { error } = await cloud.database.from('questions').insert(rows)
    if (error) throw error
  }
  return created
}

export async function updateQuestion(id, patch) {
  const data = await unwrap(
    await cloud.database.from('questions').update(patch).eq('id', id).select(),
  )
  return data?.[0] || null
}

export async function deleteQuestion(id) {
  const data = await unwrap(await cloud.database.from('questions').delete().eq('id', id).select())
  return data?.length || 0
}

export async function deletePaper(id) {
  const data = await unwrap(await cloud.database.from('papers').delete().eq('id', id).select())
  return data?.length || 0
}

export async function listAllPapersAdmin(limit = 200) {
  const data = await unwrap(
    await cloud.database.from('papers').select('*').order('id', { ascending: false }).limit(limit),
  )
  return data || []
}
