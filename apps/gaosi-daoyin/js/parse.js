// 拆题入口：PDF 取文字 / 整页转图 / 分段统一走 shared/js/core/pdf.js。
// 本文件只保留导引专属的东西：提示词、题目归一化（带 section / stars）、云端一键拆题。
// 拆题有两条路：AI 一键拆题（免登录，直接调用云端大模型），
// 或「复制提示词 → 粘贴到任意 AI → 把 JSON 贴回来」（扫描件用这条）。

import { cloudConfig } from './config.js'
import { getCloud, sdkLoaded } from './cloud.js'
import {
  extractTextFromPdf as extractText,
  renderPageImages as renderPages,
  splitIntoChunks as splitChunks,
  extractJson as extractJsonRaw,
} from '../../../shared/js/core/pdf.js'

export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024

// ---------- PDF（共享实现 + 导引自己的默认参数） ----------
export const extractTextFromPdf = extractText

// 导引的页面图默认 1.5 倍、jpeg 0.8，比通用默认（1.6 / 0.82）略小，省内存
export function renderPageImages(file, onProgress, scale = 1.5) {
  return renderPages(file, onProgress, scale, 0.8)
}

export function splitIntoChunks(text, size = 3200) {
  return splitChunks(text, size)
}

// 直接上传图片（扫描件、拍照）
export async function readImageFiles(files) {
  const list = Array.from(files)
  const out = []
  for (let i = 0; i < list.length; i += 1) {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(list[i])
    })
    out.push({ page: i + 1, dataUrl, name: list[i].name })
  }
  return out
}

// ---------- 解析 AI 返回 ----------
function extractJson(raw) {
  return extractJsonRaw(raw, '没找到 JSON，请确认粘贴的是完整的返回内容')
}

// ---------- 提示词 ----------
export const SYSTEM_PROMPT = `你是《高思学校竞赛数学导引》的拆题助手。这套书每年级一册、每册 24 讲，每讲分为「兴趣篇」「拓展篇」「超越篇」三部分，题目从易到难排列。

严格规则：
1. 只输出一个 JSON 对象，形如 {"questions": [...]}，不要输出任何解释或代码块标记。
2. 每道题的字段：
   - section：这道题属于哪一篇，只能是 "兴趣篇" / "拓展篇" / "超越篇" 之一。看原文里的小标题或题号范围判断；判断不了就按难度猜（最简单的一批是兴趣篇，中等是拓展篇，最难是超越篇）
   - seq：题号（数字）。照原书题号写，不要重新编号
   - page：这道题所在的页码（数字）。文字里每页开头都有【第N页】标记，按题目起始位置取页码
   - has_figure：是否配有图形、表格、示意图（题干出现"如图""下图""图中"等）。没有就是 false
   - qtype：只能是 填空 / 解答 / 单选 / 多选 / 判断 之一。导引里绝大多数是填空和解答
   - stem：题干原文，不要改写、不要省略，保留换行。出现"（如图）"这类字样必须原样保留
   - options：选择题的选项数组，每项 {"k":"A","t":"选项文字"}；非选择题给空数组 []
   - answer：标准答案。填空/解答写答案原文（多个空用分号隔开）；选择题写字母
   - analysis：解析。原文有解析就原样保留；没有就用两三句话写出关键步骤
   - knowledge_point：知识点，8 字以内，例如"鸡兔同笼""等差数列求和"
   - stars：难度星级，1 到 5 的整数。原文标了星级就照抄，没标就按难度估一个，实在判断不了给 null
3. 原书自带答案或解析时必须原样保留，不要改写。
4. 原文没有答案时，你必须自行推导，并在 analysis 里写明关键步骤。
5. 拆分要准：每道独立编号的题单独一条；一道题下的 (1)(2)(3) 小问合并成一道，写进 stem。
6. 只有半个题干、明显被截断的片段，跳过，不要猜测补全。
7. 讲次标题、内容概述、小标题（如"兴趣篇"）、页眉页脚、版权信息等非题目内容，一律不要当成题目输出。
8. 文字里提取不出图形本身，你只需要用 has_figure 标记出来，不要用文字描述图形。`

export function buildUserPrompt({ grade, lesson, chunk, index, total, imageMode }) {
  const head = `年级：${grade}；讲次：${lesson.fullTitle}（专题：${lesson.topic}）。`
  const mid = imageMode
    ? `这是这一讲的扫描页图片，请把图片里的题目整理成 JSON。图片里没有页码标记时，page 按图片顺序从 1 开始填。`
    : `这是全文第 ${index + 1} / ${total} 段。`
  return `${head}
${mid}
请把这一段里的题目整理成 JSON。

注意：
- 每道题都要判断它属于 兴趣篇 / 拓展篇 / 超越篇
- 每页开头有【第N页】标记，page 填这道题起始的那一页
- 题干里出现"如图""下图""图中"说明有配图，has_figure 填 true
- 不要把讲次概述、小标题当题输出
- 段落开头或结尾被切断的题目，能判断出完整意思就照样输出，判断不了就跳过

${imageMode ? '【图片见附件】' : `【文字开始】\n${chunk}\n【文字结束】`}`
}

// 一次性导出：把 system + user 拼成一段，方便直接粘到 AI 对话里
export function buildClipboardPrompt({ grade, lesson, chunk, index, total, imageMode }) {
  return `${SYSTEM_PROMPT}

———
${buildUserPrompt({ grade, lesson, chunk, index, total, imageMode })}`
}

// ---------- 解析 AI 返回 ----------

const SECTIONS = ['兴趣篇', '拓展篇', '超越篇']
const QTYPES = ['填空', '解答', '单选', '多选', '判断']

export function parseQuestionsJson(raw) {
  const parsed = extractJson(raw)
  const list = Array.isArray(parsed.questions) ? parsed.questions : Array.isArray(parsed) ? parsed : []
  if (!list.length) throw new Error('没有解析出题目，检查返回内容是否完整')
  return list
    .map((q, i) => ({
      section: SECTIONS.includes(q.section) ? q.section : '拓展篇',
      seq: Number(q.seq) || i + 1,
      sourcePage: Number(q.page) || null,
      hasFigure: q.has_figure === true || q.hasFigure === true,
      qtype: QTYPES.includes(q.qtype) ? q.qtype : '解答',
      stem: String(q.stem || '').trim(),
      options: Array.isArray(q.options)
        ? q.options.map((o, idx) =>
            o && typeof o === 'object'
              ? { k: String(o.k || String.fromCharCode(65 + idx)), t: String(o.t ?? '') }
              : { k: String.fromCharCode(65 + idx), t: String(o) },
          )
        : [],
      answer: String(q.answer ?? '').trim(),
      analysis: String(q.analysis ?? '').trim(),
      knowledgePoint: String(q.knowledge_point ?? q.knowledgePoint ?? '').trim(),
      stars: q.stars === null || q.stars === undefined || q.stars === '' ? null : Number(q.stars),
      answerSource: 'ai',
    }))
    .filter((q) => q.stem.length > 1)
}

export function dedupeQuestions(list) {
  const seen = new Set()
  const out = []
  for (const q of list) {
    const key = `${q.section}|${q.seq}|${q.stem.slice(0, 24)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(q)
  }
  const order = { 兴趣篇: 0, 拓展篇: 1, 超越篇: 2 }
  return out.sort((a, b) => (order[a.section] - order[b.section]) || (a.seq - b.seq))
}

// ---------- 云端自动拆题 ----------
// 云端组件没加载出来（断网、被拦截）时返回 false，页面自动退回「复制提示词」的手动拆题流程。
export function cloudReady() {
  return !!(cloudConfig && cloudConfig.endpoint && cloudConfig.publishableKey && sdkLoaded())
}

export async function listModels() {
  const models = await getCloud().llm.models.list()
  return (models || []).filter((m) => m.disabled !== true && m.enabled !== false)
}

export async function parseChunkWithCloud({ grade, lesson, chunk, index, total, model }) {
  const cloud = getCloud()
  let raw = ''
  const stream = cloud.llm.chat.completions.create({
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt({ grade, lesson, chunk, index, total }) },
    ],
    stream: true,
    temperature: 0,
    response_format: { type: 'json_object' },
  })
  for await (const part of stream) {
    const delta = part.choices?.[0]?.delta?.content
    if (delta) raw += delta
  }
  return parseQuestionsJson(raw)
}

export function describeLlmError(error) {
  const code = error?.error?.code || error?.code || ''
  if (code === 'capability_disabled') return '当前应用没有开启 AI 能力。'
  if (code === 'login_required') return '登录后才能使用 AI 拆题。'
  if (code === 'model_not_granted') return '所选模型没有开通，请换一个模型。'
  if (code.startsWith('quota_')) return 'AI 调用额度受限，请稍后再试。'
  if (code.startsWith('request_')) return '拆题请求参数有问题，请重试。'
  if (code.startsWith('gateway_') || code.startsWith('model_')) return '模型服务暂时不可用，请稍后重试。'
  return error?.error?.message || error?.message || 'AI 拆题失败，请重试。'
}
