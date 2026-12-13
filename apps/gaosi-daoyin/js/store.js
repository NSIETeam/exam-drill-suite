// 数据访问层（本机实现）。
// 所有数据都在这台设备的 IndexedDB 里；读写统一走这里，页面不直接碰存储。
// 之后若开通云服务，只需把本文件换成云端实现，页面调用保持不变。

import * as idb from './idb.js'
import { getLesson, lessonKey, GRADES } from './data/catalog.js'
import { uid } from './util.js'

const K = {
  profiles: 'profiles',
  current: 'currentProfileId',
  sessions: 'sessions',
  wrong: 'wrongbook',
  lessonMeta: 'lessonMeta', // lessonKey -> { pages: [{page, imgKey}], note }
}

const qKey = (lessonKey_) => `q:${lessonKey_}`

export async function init() {
  await idb.preloadAll()
  if (!idb.peek(K.profiles, null)) {
    const teacher = { id: uid('p'), name: '老师', role: 'teacher', grade: '三年级', createdAt: new Date().toISOString() }
    await idb.set(K.profiles, [teacher])
    await idb.set(K.current, teacher.id)
  }
  for (const key of [K.sessions, K.wrong, K.lessonMeta]) {
    if (!idb.peek(key, null)) await idb.set(key, [])
  }
}

function list(key) {
  const v = idb.peek(key, [])
  return Array.isArray(v) ? v : []
}

async function saveList(key, arr) {
  await idb.set(key, arr)
  return arr
}

// ---------- 身份（一台设备可切换多个身份，各自的记录和积分分开算） ----------
export function listProfiles() {
  return list(K.profiles)
}

export function currentProfile() {
  const id = idb.peek(K.current, null)
  return list(K.profiles).find((p) => p.id === id) || list(K.profiles)[0] || null
}

export async function setCurrentProfile(id) {
  await idb.set(K.current, id)
  return currentProfile()
}

export async function createProfile({ name, role = 'student', grade = '三年级' }) {
  const profile = {
    id: uid('p'),
    name: String(name || '').trim() || '同学',
    role: role === 'teacher' ? 'teacher' : 'student',
    grade,
    createdAt: new Date().toISOString(),
  }
  await saveList(K.profiles, [...list(K.profiles), profile])
  return profile
}

export async function updateProfile(id, patch) {
  const arr = list(K.profiles).map((p) => (p.id === id ? { ...p, ...patch } : p))
  await saveList(K.profiles, arr)
  return arr.find((p) => p.id === id) || null
}

export async function deleteProfile(id) {
  const arr = list(K.profiles).filter((p) => p.id !== id)
  if (!arr.length) throw new Error('至少保留一个身份')
  await saveList(K.profiles, arr)
  // 连带清掉这个身份的记录
  await saveList(K.sessions, list(K.sessions).filter((s) => s.profileId !== id))
  await saveList(K.wrong, list(K.wrong).filter((w) => w.profileId !== id))
  if (idb.peek(K.current, null) === id) await idb.set(K.current, arr[0].id)
  return arr
}

// ---------- 题库 ----------
export function getQuestions(grade, no) {
  const arr = idb.peek(qKey(lessonKey(grade, no)), [])
  return Array.isArray(arr) ? arr : []
}

export function getQuestionsByKey(key) {
  const arr = idb.peek(qKey(key), [])
  return Array.isArray(arr) ? arr : []
}

export function allQuestions() {
  return idb
    .keys('q:')
    .flatMap((k) => {
      const v = idb.peek(k, [])
      return Array.isArray(v) ? v : []
    })
}

export function getQuestionById(id) {
  return allQuestions().find((q) => q.id === id) || null
}

export async function saveQuestions(grade, no, questions) {
  const key = lessonKey(grade, no)
  const sorted = questions
    .slice()
    .sort((a, b) => {
      const order = { 兴趣篇: 0, 拓展篇: 1, 超越篇: 2 }
      const d = (order[a.section] ?? 9) - (order[b.section] ?? 9)
      return d !== 0 ? d : (a.seq || 0) - (b.seq || 0)
    })
  await idb.set(qKey(key), sorted)
  return sorted
}

export async function addQuestions(grade, no, items) {
  const key = lessonKey(grade, no)
  const existing = getQuestionsByKey(key)
  const nextSeq = (section) =>
    existing.filter((q) => q.section === section).reduce((m, q) => Math.max(m, q.seq || 0), 0)
  const counter = {}
  const rows = items.map((item) => {
    const section = item.section || '拓展篇'
    counter[section] = (counter[section] ?? nextSeq(section)) + 1
    return normalizeQuestion({
      ...item,
      id: item.id || uid('q'),
      grade,
      lessonNo: Number(no),
      section,
      seq: item.seq || counter[section],
      createdAt: new Date().toISOString(),
    })
  })
  await saveQuestions(grade, no, [...existing, ...rows])
  return rows
}

export async function updateQuestion(grade, no, id, patch) {
  const key = lessonKey(grade, no)
  const arr = getQuestionsByKey(key).map((q) => (q.id === id ? normalizeQuestion({ ...q, ...patch }) : q))
  await saveQuestions(grade, no, arr)
  return arr.find((q) => q.id === id) || null
}

export async function deleteQuestion(grade, no, id) {
  const key = lessonKey(grade, no)
  const arr = getQuestionsByKey(key).filter((q) => q.id !== id)
  await saveQuestions(grade, no, arr)
  return arr
}

export async function clearLesson(grade, no) {
  const key = lessonKey(grade, no)
  await idb.set(qKey(key), [])
  await idb.removeImages(`img:${key}:`)
  const meta = list(K.lessonMeta).filter((m) => m.key !== key)
  await saveList(K.lessonMeta, meta)
}

export function normalizeQuestion(q) {
  return {
    id: q.id || uid('q'),
    grade: q.grade,
    lessonNo: Number(q.lessonNo),
    section: ['兴趣篇', '拓展篇', '超越篇'].includes(q.section) ? q.section : '拓展篇',
    seq: Number(q.seq) || 0,
    qtype: q.qtype || '解答',
    stem: String(q.stem || '').trim(),
    options: Array.isArray(q.options) ? q.options : [],
    answer: String(q.answer ?? '').trim(),
    analysis: String(q.analysis ?? '').trim(),
    knowledgePoint: String(q.knowledgePoint ?? '').trim(),
    stars: q.stars ? Math.max(1, Math.min(5, Number(q.stars))) : null,
    hasFigure: q.hasFigure === true,
    sourcePage: q.sourcePage ? Number(q.sourcePage) : null,
    answerSource: q.answerSource || 'manual',
    createdAt: q.createdAt || new Date().toISOString(),
  }
}

// 每讲题目数量统计：{ [lessonKey]: { total, 兴趣篇, 拓展篇, 超越篇 } }
export function questionCounts() {
  const map = {}
  for (const key of idb.keys('q:')) {
    const lessonKey_ = key.slice(2)
    const arr = idb.peek(key, [])
    if (!Array.isArray(arr) || !arr.length) continue
    const row = { total: arr.length, 兴趣篇: 0, 拓展篇: 0, 超越篇: 0 }
    for (const q of arr) row[q.section] = (row[q.section] || 0) + 1
    map[lessonKey_] = row
  }
  return map
}

export function gradeTotals() {
  const counts = questionCounts()
  const out = Object.fromEntries(GRADES.map((g) => [g, { total: 0, lessons: 0 }]))
  for (const [key, row] of Object.entries(counts)) {
    const grade = key.split('-')[0]
    if (!out[grade]) continue
    out[grade].total += row.total
    out[grade].lessons += 1
  }
  return out
}

// ---------- 整页原图 ----------
export function lessonMeta(grade, no) {
  const key = lessonKey(grade, no)
  return list(K.lessonMeta).find((m) => m.key === key) || { key, pages: [], note: '' }
}

export async function savePageImages(grade, no, images) {
  const key = lessonKey(grade, no)
  await idb.removeImages(`img:${key}:`)
  const pages = []
  for (const item of images) {
    const imgKey = `img:${key}:${item.page}`
    await idb.setImage(imgKey, item.dataUrl)
    pages.push({ page: item.page, imgKey })
  }
  const all = list(K.lessonMeta).filter((m) => m.key !== key)
  all.push({ ...lessonMeta(grade, no), key, pages })
  await saveList(K.lessonMeta, all)
  return pages
}

export async function getPageImage(grade, no, page) {
  const meta = lessonMeta(grade, no)
  const hit = meta.pages.find((p) => p.page === Number(page))
  if (!hit) return null
  return idb.getImage(hit.imgKey)
}

export async function setLessonNote(grade, no, note) {
  const key = lessonKey(grade, no)
  const all = list(K.lessonMeta).filter((m) => m.key !== key)
  all.push({ ...lessonMeta(grade, no), key, note })
  await saveList(K.lessonMeta, all)
}

// ---------- 练习记录 ----------
export function listSessions(profileId, limit = 100) {
  return list(K.sessions)
    .filter((s) => !profileId || s.profileId === profileId)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit)
}

export function getSession(id) {
  return list(K.sessions).find((s) => s.id === id) || null
}

export async function saveSession(row) {
  const session = {
    id: uid('s'),
    profileId: row.profileId,
    lessonKey: row.lessonKey,
    grade: row.grade,
    lessonNo: Number(row.lessonNo),
    sections: row.sections || [],
    mode: row.mode || 'practice',
    total: row.total ?? 0,
    correct: row.correct ?? 0,
    answers: row.answers || {},
    results: row.results || {},
    durationSec: row.durationSec ?? 0,
    createdAt: new Date().toISOString(),
  }
  await saveList(K.sessions, [...list(K.sessions), session])
  return session
}

export async function updateSession(id, patch) {
  const arr = list(K.sessions).map((s) => (s.id === id ? { ...s, ...patch } : s))
  await saveList(K.sessions, arr)
  return arr.find((s) => s.id === id) || null
}

// ---------- 错题本 ----------
export function listWrong(profileId, { mastered, grade, section } = {}) {
  let rows = list(K.wrong).filter((w) => !profileId || w.profileId === profileId)
  if (mastered === true) rows = rows.filter((w) => w.mastered)
  if (mastered === false) rows = rows.filter((w) => !w.mastered)
  if (grade) rows = rows.filter((w) => w.grade === grade)
  if (section) rows = rows.filter((w) => w.section === section)
  return rows.sort((a, b) => String(b.lastWrongAt).localeCompare(String(a.lastWrongAt)))
}

export async function recordWrong({ profileId, question, userAnswer }) {
  const arr = list(K.wrong)
  const now = new Date().toISOString()
  const found = arr.find((w) => w.profileId === profileId && w.questionId === question.id)
  if (found) {
    found.wrongCount = (found.wrongCount || 1) + 1
    found.mastered = false
    found.userAnswer = userAnswer ?? null
    found.lastWrongAt = now
  } else {
    arr.push({
      id: uid('w'),
      profileId,
      questionId: question.id,
      lessonKey: lessonKey(question.grade, question.lessonNo),
      grade: question.grade,
      lessonNo: question.lessonNo,
      section: question.section,
      userAnswer: userAnswer ?? null,
      wrongCount: 1,
      mastered: false,
      note: '',
      lastWrongAt: now,
      createdAt: now,
    })
  }
  await saveList(K.wrong, arr)
  return found || arr[arr.length - 1]
}

export async function recordRight({ profileId, questionId }) {
  const arr = list(K.wrong)
  const found = arr.find((w) => w.profileId === profileId && w.questionId === questionId)
  if (!found) return null
  found.lastWrongAt = new Date().toISOString()
  await saveList(K.wrong, arr)
  return found
}

export async function updateWrong(id, patch) {
  const arr = list(K.wrong).map((w) => (w.id === id ? { ...w, ...patch } : w))
  await saveList(K.wrong, arr)
  return arr.find((w) => w.id === id) || null
}

export async function removeWrong(id) {
  await saveList(K.wrong, list(K.wrong).filter((w) => w.id !== id))
}

// 错题本里带上题目本体（题目可能被删，删了就过滤掉）
export function hydrateWrong(rows) {
  const qmap = new Map(allQuestions().map((q) => [q.id, q]))
  return rows
    .map((r) => ({ ...r, question: qmap.get(r.questionId) || null }))
    .filter((r) => r.question)
}

// ---------- 统计 ----------
export function profileStats(profileId) {
  const sessions = listSessions(profileId, 1000)
  const total = sessions.reduce((a, s) => a + (s.total || 0), 0)
  const correct = sessions.reduce((a, s) => a + (s.correct || 0), 0)
  const duration = sessions.reduce((a, s) => a + (s.durationSec || 0), 0)
  const wrong = listWrong(profileId, { mastered: false })
  return {
    sessions: sessions.length,
    total,
    correct,
    accuracy: total ? Math.round((correct / total) * 100) : null,
    duration,
    wrong: wrong.length,
    last: sessions[0] || null,
  }
}

// 某讲各篇的完成情况（最近一次练习）
export function lessonProgress(profileId, grade, no) {
  const sessions = listSessions(profileId, 1000).filter(
    (s) => s.lessonKey === lessonKey(grade, no) && s.mode !== 'retry',
  )
  const done = new Set()
  for (const s of sessions) for (const sec of s.sections || []) done.add(sec)
  return done
}

// ---------- 排行榜 ----------
const dayKeyOf = (date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`

// 连续打卡天数：从今天（或昨天）往前数，连续有练习记录的天数
export function streakDays(profileId) {
  const days = new Set(
    list(K.sessions)
      .filter((s) => s.profileId === profileId)
      .map((s) => dayKeyOf(new Date(s.createdAt))),
  )
  if (!days.size) return 0
  const cursor = new Date()
  cursor.setHours(0, 0, 0, 0)
  if (!days.has(dayKeyOf(cursor))) {
    cursor.setDate(cursor.getDate() - 1)
    if (!days.has(dayKeyOf(cursor))) return 0
  }
  let n = 0
  while (days.has(dayKeyOf(cursor))) {
    n += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return n
}

export const POINT_RULES = {
  perCorrect: 10, // 每答对 1 题
  perSession: 5, // 每完成 1 次练习
  perPerfect: 20, // 全对（至少 3 题）额外奖励
  perStreakDay: 10, // 连续打卡每天
  streakCap: 10, // 连续打卡计分最多算 10 天
  perfectMinQuestions: 3,
}

export function pointsOf({ correct, sessions, perfect, streak }) {
  const R = POINT_RULES
  return (
    correct * R.perCorrect +
    sessions * R.perSession +
    perfect * R.perPerfect +
    Math.min(streak, R.streakCap) * R.perStreakDay
  )
}

// 榜单：只统计学生身份（老师不参与排名）。days 为 null 表示全部时间。
export function leaderboard({ days = null, grade = '' } = {}) {
  const cutoff = days ? Date.now() - days * 86400000 : 0
  return list(K.profiles)
    .filter((p) => p.role !== 'teacher' && (!grade || p.grade === grade))
    .map((p) => {
      const sessions = list(K.sessions).filter(
        (s) => s.profileId === p.id && (!cutoff || new Date(s.createdAt).getTime() >= cutoff),
      )
      const done = sessions.filter((s) => (s.total || 0) > 0)
      const total = done.reduce((a, s) => a + (s.total || 0), 0)
      const correct = done.reduce((a, s) => a + (s.correct || 0), 0)
      const perfect = done.filter(
        (s) => s.total >= POINT_RULES.perfectMinQuestions && s.correct === s.total,
      ).length
      const streak = streakDays(p.id)
      const accuracy = total ? Math.round((correct / total) * 100) : null
      return {
        profile: p,
        sessions: done.length,
        total,
        correct,
        perfect,
        streak,
        accuracy,
        points: pointsOf({ correct, sessions: done.length, perfect, streak }),
      }
    })
}

// ---------- 备份 ----------
export async function exportBackup() {
  return idb.exportAll()
}

export async function importBackup(payload, opts) {
  await idb.importAll(payload, opts)
  await init()
}

export async function resetAll() {
  await idb.clearAll()
  await init()
}

export { idb }
