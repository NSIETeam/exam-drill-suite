// AI 拆题引擎（云端版）：上传页面图、取模型列表、分段调用大模型、归一化题目、去重、错误翻译。
// 提示词与试卷信息行由各 app 注入（济题按学段年级、密考按名校年份），其余逻辑只有一份。
import { dataUrlToBlob, extractJson } from '../core/pdf.js'

const QTYPES = ['单选', '多选', '判断', '填空', '解答', '作文']

export function createParser({ cloud, systemPrompt, metaLine }) {
  // 把页面图片传到存储，返回路径数组（第 n 项对应第 n+1 页）
  async function uploadPageImages(images, paperKey) {
    const paths = []
    for (const item of images) {
      const path = cloud.storage.sharedPath(
        paperKey,
        `pages/${crypto.randomUUID()}-p${item.page}.jpg`,
      )
      const result = await cloud.storage.upload(path, dataUrlToBlob(item.dataUrl), {
        contentType: 'image/jpeg',
        cacheControl: '31536000',
        upsert: false,
        metadata: { purpose: 'paper-page' },
      })
      if (result.error) throw result.error
      paths.push(path)
    }
    return paths
  }

  async function listModels() {
    const models = await cloud.llm.models.list()
    return (models || []).filter((m) => m.disabled !== true && m.enabled !== false)
  }

  async function parseChunk({ chunk, meta, model, index, total }) {
    const userPrompt = `${metaLine(meta)}
这是全文第 ${index + 1} / ${total} 段。请把这一段里的题目整理成 JSON。

注意：
- 每页开头有【第N页】标记，page 字段要填这道题起始的那一页
- 题干里出现"如图""下图""图中"这类字样，说明这题有配图，has_figure 填 true
- 一道题跨页时，page 填题目开始的那一页
- 不要把非题目内容（标题、注意事项、分数统计）当题输出
- 段落开头或结尾被切断的题目，能判断出完整意思就照样输出，无法判断就跳过

【试卷文字开始】
${chunk}
【试卷文字结束】`

    let raw = ''
    const stream = cloud.llm.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      stream: true,
      temperature: 0,
      response_format: { type: 'json_object' },
    })

    for await (const part of stream) {
      const delta = part.choices?.[0]?.delta?.content
      if (delta) raw += delta
    }

    const parsed = extractJson(raw)
    const list = Array.isArray(parsed.questions) ? parsed.questions : []
    return list
      .map((q) => ({
        seq: Number(q.seq) || 0,
        sourcePage: Number(q.page) || null,
        hasFigure: q.has_figure === true,
        qtype: QTYPES.includes(q.qtype) ? q.qtype : '解答',
        stem: String(q.stem || '').trim(),
        options: Array.isArray(q.options)
          ? q.options.map((o, i) =>
              o && typeof o === 'object'
                ? { k: String(o.k || String.fromCharCode(65 + i)), t: String(o.t ?? '') }
                : { k: String.fromCharCode(65 + i), t: String(o) },
            )
          : [],
        answer: String(q.answer ?? '').trim(),
        analysis: String(q.analysis ?? '').trim(),
        knowledgePoint: String(q.knowledge_point ?? '').trim(),
        score: q.score === null || q.score === undefined || q.score === '' ? null : Number(q.score),
        answerSource: 'ai',
      }))
      .filter((q) => q.stem.length > 1)
  }

  function dedupeQuestions(list) {
    const seen = new Set()
    const out = []
    for (const q of list) {
      // 跨段重复的题：题号相同且题干开头接近，视为同一题
      const key = `${q.seq}|${q.stem.slice(0, 24)}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push(q)
    }
    return out.sort((a, b) => a.seq - b.seq)
  }

  function describeLlmError(error) {
    const code = error?.error?.code || error?.code || ''
    if (code === 'capability_disabled') return '当前应用未开启 AI 能力，请联系管理员。'
    if (code === 'login_required') return '登录后才能使用 AI 拆题。'
    if (code === 'model_not_granted') return '所选模型未开通，请换一个模型。'
    if (code.startsWith('quota_')) return 'AI 调用额度受限，请稍后再试。'
    if (code.startsWith('gateway_') || code.startsWith('model_')) return '模型服务暂时不可用，请稍后重试。'
    return error?.error?.message || error?.message || 'AI 拆题失败，请重试。'
  }

  return { uploadPageImages, listModels, parseChunk, dedupeQuestions, describeLlmError }
}
