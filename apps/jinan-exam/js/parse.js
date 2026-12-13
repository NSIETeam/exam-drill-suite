// 试卷拆题入口：PDF 处理走 shared/js/core/pdf.js，AI 拆题走 shared/js/cloud/parse.js。
// 本文件只负责这个 app 自己的拆题提示词和试卷信息行（字段口径各 app 不同）。
import { cloud } from './cloud.js'
import { createParser } from '../../../shared/js/cloud/parse.js'
export {
  extractTextFromPdf,
  renderPageImages,
  splitIntoChunks,
} from '../../../shared/js/core/pdf.js'

const SYSTEM_PROMPT = `你是一名中小学试卷结构化助手。你要把试卷文字整理成结构化题目列表。
严格规则：
1. 只输出一个 JSON 对象，形如 {"questions": [...]}，不要输出任何解释或代码块标记。
2. 每道题的字段：
   - seq：题号（数字），照原卷题号写，不要重新编号
   - page：这道题所在的页码（数字）。文字里每页开头都有【第N页】标记，按题目起始位置取页码
   - has_figure：这道题是否配有图形、表格、图片、示意图（看题干是否出现"如图""下图""图中"，
     或选项/解析里提到图）。没有就是 false
   - qtype：只能是 单选 / 多选 / 判断 / 填空 / 解答 / 作文 之一
   - stem：题干原文，不要改写、不要省略，保留换行。题干里出现"（如图）"这类字样必须原样保留，不要删
   - options：选择题的选项数组，每项 {"k":"A","t":"选项文字"}；非选择题给空数组 []
   - answer：标准答案。单选写字母如 "A"；多选写字母串如 "ABC"；判断写 "对" 或 "错"；填空/解答/作文写参考答案原文
   - analysis：解析；原卷没有解析时，用一两句话给出解题思路
   - knowledge_point：这道题考查的知识点，6 字以内，例如 "二次函数图像"
   - score：分值，数字；文中没有则给 null
3. 原卷自带答案或解析时必须原样保留，不要改写。
4. 原卷没有答案时，你必须自行推导出正确答案，并在 analysis 里说明关键步骤。
5. 拆分要准，宁可多拆不要漏拆、也不要把两道题并成一道：
   - 每道独立编号的题单独一条记录；大题下的 (1)(2)(3) 小问合并在同一道题里，写进 stem
   - 完形填空、阅读理解、材料题等题组，整组作为一道题，把各小问和空都写进 stem
   - 题号连续但内容明显另起一题的，必须拆开
   - 只有半个题干、明显被截断的片段，跳过，不要猜测补全
6. 文字里没有图形本身（图形是图片，提取不出来），所以你只需要按 has_figure 标记出来，
   不要试图用文字描述图形，也不要把"如图"改成具体数值。
7. 试卷标题、姓名栏、注意事项、评分标准、总分统计等非题目内容，一律不要当成题目输出。`

const { uploadPageImages, listModels, parseChunk, dedupeQuestions, describeLlmError } = createParser({
  cloud,
  systemPrompt: SYSTEM_PROMPT,
  metaLine: (meta) => `试卷信息：${meta.stage}${meta.grade}${meta.subject}，${meta.region}，${meta.schoolYear}${meta.term}。`,
})

export { uploadPageImages, listModels, parseChunk, dedupeQuestions, describeLlmError }
