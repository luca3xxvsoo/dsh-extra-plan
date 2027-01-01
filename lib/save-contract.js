// 任务短名净化：保留 ASCII 字母/数字/下划线/连字符及 U+4E00–U+9FFF 的汉字。
// 其余每个码点折为一个连字符；先限长至 PROBE_LIMITS.maxTaskNameLen，再去首尾连字符。
// 净化失败或空串返回 ''；工件 base 仅省略短名，仍保留可选会话标记及毫秒时间、PID、序号。
export function sanitizeTaskName(name) {
  if (typeof name !== 'string') return ''
  let out = ''
  for (const ch of name) {
    if (out.length >= PROBE_LIMITS.maxTaskNameLen) break
    out += /[A-Za-z0-9_\-\u4e00-\u9fff]/.test(ch) ? ch : '-'
  }
  return out.replace(/^-+|-+$/g, '')
}

// 本地时间戳 yyyyMMddHHmmss（保留既有公共格式合同）。
function timestampOf(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

export function timestamp() {
  return timestampOf(new Date())
}

// 备份目录时间戳补齐：只在调用方（转正落盘）补时间，spec 层与渲染函数一律不读当前时间。
// 幂等：stamp 已非空即视为已补，重复调用不再改动 dir；backup 非对象或 dir 为空串时原样返回不抛错。
export function stampBackupDir(backup) {
  if (backup === null || typeof backup !== 'object') return ''
  const dir = typeof backup.dir === 'string' ? backup.dir : ''
  if (dir === '') return dir
  if (typeof backup.stamp === 'string' && backup.stamp !== '') return dir
  const stamp = timestamp()
  backup.stamp = stamp
  backup.dir = dir + '-' + stamp
  return backup.dir
}

// 会话标识段：session header id 去除分隔符后前 8 位字母数字。单段、无连字符，
// 便于按「时间戳前一段」识别；取不到 id（测试夹具/异常会话）→ ''。
export function sessionTagOf(sessionId) {
  return typeof sessionId === 'string' ? sessionId.replace(/[^A-Za-z0-9]/g, '').slice(0, 8) : ''
}

// 工件 base 唯一真源：任务短名 + sessionTag + 本地毫秒时间 + process.pid + 进程内递增序号。
// 同一 task/session 在同一毫秒内连续调用也不会碰撞；save_plan/save_probe 共用此合同。
let artifactLastMillis = -1
let artifactSequence = 0
export function saveArtifactBase(nameSeg, sessionId) {
  const now = new Date()
  const millis = now.getTime()
  if (millis === artifactLastMillis) artifactSequence += 1
  else {
    artifactLastMillis = millis
    artifactSequence = 0
  }
  const tag = sessionTagOf(sessionId)
  const stamp = timestampOf(now) + String(now.getMilliseconds()).padStart(3, '0')
  const parts = []
  if (nameSeg !== '') parts.push(nameSeg)
  if (tag !== '') parts.push(tag)
  parts.push(stamp, String(process.pid), String(artifactSequence))
  return parts.join('-')
}

export const SAVE_PLAN_LIMITS = Object.freeze({
  maxTasks: 20,
  maxSummaryChars: 24000,
  maxModificationSpan: 120
})

// spec 结构层限制唯一真源：检查 id 合法长度上限与代码侧 checkIdPattern
// （^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$）同源；save-plan-spec.js 只消费不复制，避免两个真源。
// SAVE_PLAN_LIMITS 与其它导出（formatSavePlanSummary/renderSavePlan/sanitizeTaskName/extractProbeEvidenceRefs）保持不变。
// maxBackupFolderNameLen：备份文件夹名长度上限。其净化复用 sanitizeTaskName（同一码点白名单），
// 故与 PROBE_LIMITS.maxTaskNameLen 对齐，避免两处上限漂移。
export const SAVE_PLAN_SPEC_LIMITS = Object.freeze({
  maxCheckIdLen: 64,
  maxBackupFolderNameLen: 32
})

// 待修区只存在于 .md_mid。标记绑定共同 base 及卷别；JSON 与正文不能混用。
const SPEC_DRAFT_TAG = '<!-- extra-plan:spec-draft:'
const SPEC_DRAFT_END = SPEC_DRAFT_TAG + 'end -->'
const SPEC_DRAFT_INSTRUCTION = '> 本对草稿以方案卷待修区的 JSON 为准。请用 edit_plan_draft 按 JSON 路径（jsonPath + value）修改其中的字段；保留封装，验收卷将随方案重新生成。'
const SPEC_DRAFT_FENCE = '```'

function specDraftHeader(base, volume) {
  return SPEC_DRAFT_TAG + volume + ':' + base + ' -->'
}

export function encodeSpecDraft(base, spec) {
  const json = JSON.stringify(spec, null, 2)
  if (json === undefined) throw new Error('spec 无法序列化为 JSON')
  return {
    planText: [specDraftHeader(base, 'plan'), SPEC_DRAFT_INSTRUCTION, SPEC_DRAFT_FENCE + 'json', json, SPEC_DRAFT_FENCE, SPEC_DRAFT_END, ''].join('\n'),
    checklistText: [specDraftHeader(base, 'checklist'), SPEC_DRAFT_INSTRUCTION, ''].join('\n'),
  }
}

// null 表示普通正文；error 表示损坏或错配，绝不回退为正文。语法校验由编辑工具执行。
export function readSpecDraftPair(base, planText, checklistText) {
  const plan = planText.split(/\r\n|\n|\r/)
  const checklist = checklistText.split(/\r\n|\n|\r/)
  const isTag = (line) => line.trimStart().startsWith(SPEC_DRAFT_TAG)
  if (!plan.some(isTag) && !checklist.some(isTag)) return null
  const body = plan.slice(3, -3)
  if (plan[0] !== specDraftHeader(base, 'plan') || plan[1] !== SPEC_DRAFT_INSTRUCTION
    || plan[2] !== SPEC_DRAFT_FENCE + 'json' || plan.at(-3) !== SPEC_DRAFT_FENCE
    || plan.at(-2) !== SPEC_DRAFT_END || plan.at(-1) !== '' || plan.length < 6
    || body.some((line) => isTag(line) || line.trimStart().startsWith(SPEC_DRAFT_FENCE))
    || checklist.length !== 3 || checklist[0] !== specDraftHeader(base, 'checklist')
    || checklist[1] !== SPEC_DRAFT_INSTRUCTION || checklist[2] !== '') {
    return { error: '待修区封装损坏、缺卷或两卷不匹配，不能写回或转正' }
  }
  return { json: body.join('\n'), startLine: 4, endLine: Math.max(4, plan.length - 3) }
}

function summaryList(value) {
  return Array.isArray(value) ? value.map((item) => String(item)).join('、') : ''
}

function summaryBool(value) {
  return value === true ? '是' : '否'
}

// 只格式化确定性派遣正文；不包含本次落盘生成的方案/验收路径。
export function formatSavePlanSummary(summary) {
  const value = summary !== null && typeof summary === 'object' ? summary : {}
  const lines = []
  lines.push('任务数=' + String(value.taskCount || 0) + '；任务文件数=' + String(value.taskFileCount || 0) + '；收尾文件数=' + String(value.closureFileCount || 0) + '；文件总数=' + String(value.fileCount || 0))
  lines.push('执行组数=' + String(value.groupCount || 0) + '；验收组数=' + String(value.reviewGroupCount || 0) + '；检查数=' + String(value.checkCount || 0) + '；有收尾=' + summaryBool(value.hasClosure) + '；有全局验收=' + summaryBool(value.hasGlobalAcceptance))
  for (const task of Array.isArray(value.tasks) ? value.tasks : []) {
    lines.push('任务' + String(task.id) + '「' + String(task.title || '') + '」：主文件=' + summaryList(task.mainFiles) + '；关联文件=' + summaryList(task.relatedFiles) + '；执行组=' + String(task.executionGroup || task.group || '') + '；依赖=' + summaryList(task.dependencies) + '；依赖理由=' + String(task.dependencyReason || '') + '；分组理由=' + String(task.groupReason || '') + '；独占资源=' + summaryList(task.resources))
    lines.push('任务' + String(task.id) + '修改=' + summaryList(task.modifications) + '；自检=' + summaryList(task.selfChecks))
    for (const fileRecord of Array.isArray(task.fileRecords) ? task.fileRecords : []) {
      lines.push('任务' + String(task.id) + '文件=' + String(fileRecord.path || '') + '；操作=' + String(fileRecord.operation || '') + '；角色=' + String(fileRecord.role || ''))
      for (const point of Array.isArray(fileRecord.points) ? fileRecord.points : []) {
        lines.push('任务' + String(task.id) + '文件点=' + String(fileRecord.path || '') + '#' + String(point.id || '') + '；操作=' + String(fileRecord.operation || '') + '；修改位置=' + String(point.modificationLocation || '') + '；锚点=' + String(point.anchor || ''))
      }
    }
    for (const fileRecord of Array.isArray(task.acceptanceFileRecords) ? task.acceptanceFileRecords : []) {
      for (const point of Array.isArray(fileRecord.points) ? fileRecord.points : []) {
        lines.push('任务' + String(task.id) + '验收点=' + String(fileRecord.path || '') + '#' + String(point.id || '') + '；验收定位=' + String(point.acceptanceLocation || '') + '；客观期望=' + summaryList(point.expectations))
      }
    }
  }
  for (const group of Array.isArray(value.groups) ? value.groups : []) {
    lines.push('执行组' + String(group.id || group.group || '') + '：成员=' + summaryList(group.members) + '；内部顺序=' + summaryList(group.internalOrder) + '；组外依赖=' + summaryList(group.groupDependsOn || group.externalDependencies) + '；initialState=' + String(group.initialState || '') + '；静态资格=' + String(group.staticEligibility || ''))
  }
  for (const check of Array.isArray(value.checks) ? value.checks : []) {
    const coverage = check.coverage || {}
    lines.push('检查' + String(check.id) + '「' + String(check.title || '') + '」：验收组=' + String(check.reviewGroup || '') + '；取证=' + String(check.evidenceMode || '') + '；目录=' + String(check.workdir || '') + '；覆盖任务=' + summaryList(coverage.tasks) + '；覆盖收尾=' + summaryBool(coverage.closure) + '；覆盖全局=' + summaryBool(coverage.global) + '；独占资源=' + summaryList(check.resources))
    lines.push('检查' + String(check.id) + '动作=' + summaryList(check.checks) + '；证据=' + summaryList(check.evidence))
  }
  for (const group of Array.isArray(value.reviewGroups) ? value.reviewGroups : []) {
    const coverage = group.coverage || {}
    lines.push('验收组' + String(group.id || group.reviewGroup || '') + '：检查顺序=' + summaryList(group.checks) + '；覆盖任务=' + summaryList(coverage.tasks) + '；覆盖收尾=' + summaryBool(coverage.closure) + '；覆盖全局=' + summaryBool(coverage.global))
  }
  if (value.closure !== null && value.closure !== undefined) {
    lines.push('收尾：文件=' + summaryList(value.closure.files) + '；依赖=' + summaryList(value.closure.dependencies) + '；正式验收=' + summaryList(value.closure.checkRefs) + '；coverageKey=' + String(value.closure.coverageKey || 'closure'))
    for (const fileRecord of Array.isArray(value.closure.fileRecords) ? value.closure.fileRecords : []) {
      lines.push('收尾文件点=' + String(fileRecord.path || '') + '；操作=' + String(fileRecord.operation || '') + '；角色=' + String(fileRecord.role || ''))
      for (const point of Array.isArray(fileRecord.points) ? fileRecord.points : []) {
        lines.push('收尾文件点=' + String(fileRecord.path || '') + '#' + String(point.id || '') + '；操作=' + String(fileRecord.operation || '') + '；修改位置=' + String(point.modificationLocation || '') + '；锚点=' + String(point.anchor || ''))
      }
    }
    for (const fileRecord of Array.isArray(value.closure.acceptanceFileRecords) ? value.closure.acceptanceFileRecords : []) {
      for (const point of Array.isArray(fileRecord.points) ? fileRecord.points : []) {
        lines.push('收尾验收点=' + String(fileRecord.path || '') + '#' + String(point.id || '') + '；验收定位=' + String(point.acceptanceLocation || '') + '；客观期望=' + summaryList(point.expectations))
      }
    }
  } else {
    lines.push('收尾：无')
  }
  if (value.globalAcceptance !== null && value.globalAcceptance !== undefined) {
    lines.push('全局验收：正式验收=' + summaryList(value.globalAcceptance.checkRefs) + '；coverageKey=' + String(value.globalAcceptance.coverageKey || 'global'))
  } else {
    lines.push('全局验收：无')
  }
  lines.push('职责：工具只校验并在单次调用内写入/发布；失败由本次调用有限清理并报错，主会话负责派遣、冻结与正式验收，工具不启动代理、不执行检查命令、不维护运行状态机。')
  return lines.join('\n')
}

// save_plan 结果的模型可见内容（v0.1.3 修复）：output.render 契约必须返回
// ContentBlock[]（宿主第一方工具均如此，见 dsh-tool-pwsh L355），不能返回裸
// 字符串——否则 DeepSeek 适配器 serializeMessages 的 flattenText 会对字符串调
// .filter 抛 TypeError，被外层包装成 TRANSPORT、重试 3 连败（毫秒级），表现为
// "save_plan 后子代理必死"。此函数导出供场景测试锁死契约。
export function renderSavePlan(value) {
  const paths = value !== null && typeof value === 'object' && Array.isArray(value.paths) ? value.paths : []
  return [{ type: 'text', text: paths.map((path) => String(path)).join('\n') }]
}

// save_probe 数值限制的唯一现行来源；测试通过导出对象断言，文档只链接此符号，不复制运行时限制表。
// 条目数、单条长度与总量等限制均由 PROBE_LIMITS 统一提供，改动时保持实现、测试和文档同源。
export const PROBE_LIMITS = {
  maxEntries: { // 各类集合/数组的最大条目数配置
    fileMap: 50, // 文件映射表，例如 路径 -> 文件信息
    focusAreas: 50, // 重点关注区域/重点模块
    exclusions: 20, // 排除项，例如排除文件、目录、规则
    background: 20, // 背景信息/上下文条目
  },
  maxPathLen: 1024, // 文件路径或目录路径最大长度
  maxRangeLen: 20, // 范围字符串最大长度，例如 "L10-20"、"123-456"
  maxRelationLen: 400, // 关系描述最大长度，例如依赖、调用、关联关系
  maxNoteLen: 400, // 备注/注释最大长度
  maxTopicLen: 120, // 主题/标题最大长度
  maxDetailLen: 1000, // 详细说明最大长度
  maxTotalChars: 20000, // 四字段探测内容 JSON 序列化 .length 上限（不含 evidence）
  rangePattern: '^L?(0*[1-9]\\d*)(?:-(0*[1-9]\\d*))?$', // 保留两个端点以进行精确比较
  maxEvidenceEntries: 150, // 证据条目最大数量
  maxEvidenceLineLen: 20, // 证据行号字符串最大长度，例如 "L123"
  maxEvidenceValueLen: 240, // 证据 value 字段最大长度
  maxEvidenceTextLen: 1000, // 证据正文/文本内容最大长度
  maxEvidenceNoteLen: 400, // 证据备注最大长度
  maxEvidenceTotalChars: 32000, // 所有证据内容总字符数上限
  evidenceLinePattern: '^L?0*[1-9]\\d*$', // 证据行号格式正则：端点从 1 开始，匹配 123 或 L123，不支持范围
  maxTaskNameLen: 32, // 任务名称最大长度
}

// line/range 格式提示统一文案（描述与报错共用；格式正则本体见 PROBE_LIMITS）。
export const LINE_FORMAT_HINT = '仅接受从 1 开始的单个行号（12 或 L12），禁止区间（如 L158-162），区间信息请写入 evidence.text 并取代表性行号'
export const RANGE_FORMAT_HINT = '仅 focusAreas.range 允许从 1 开始的区间（12 或 L12-34，结束行不早于起始行）'

export const PROBE_EVIDENCE_TITLE = '探查证据报告'

// 线索/证据报告 Markdown 渲染（模板固定）：标题 + 卷首声明 + 四节；evidence 非空时
// 标题/卷首切换为证据报告语义并追加「## 五、证据」节。导出供测试核对内容契约。
export function renderProbeMarkdown(args) {
  const hasEvidence = Array.isArray(args.evidence) && args.evidence.length > 0
  const lines = []
  lines.push(hasEvidence ? '# ' + PROBE_EVIDENCE_TITLE + '（探查者 save_probe 落盘）' : '# 探查线索（save_probe 落盘，非结论）')
  lines.push('')
  if (hasEvidence) {
    lines.push('> 本文件为探查者已核实的证据报告：行号/数值/文案照实记录，可被规划子代理作为【探查者已核实】证据引用（在方案中单独一行注明「证据来源：本文件路径」；无空格时裸写，含空格时用一对单反引号包裹完整路径）')
  } else {
    lines.push('> 本文件只有定位线索、没有证据；不得引用本文件的行号/数值/文案作为【已探查核实】证据——证据须由规划子代理自行 read/glob/grep 核实')
  }
  lines.push('')
  lines.push('## 一、文件地图')
  for (const item of args.fileMap) lines.push(`- ${item.path}：${item.relation}`)
  lines.push('')
  lines.push('## 二、重点区域')
  for (const item of args.focusAreas) {
    lines.push(item.range !== undefined && item.range !== null && item.range !== '' ? `- ${item.path}（${item.range}）：${item.note}` : `- ${item.path}：${item.note}`)
  }
  lines.push('')
  lines.push('## 三、排除项')
  for (const item of args.exclusions) {
    lines.push(item.scope !== undefined && item.scope !== null && item.scope !== '' ? `- ${item.scope}：${item.note}` : `- （未指明范围）：${item.note}`)
  }
  lines.push('')
  lines.push('## 四、背景与意图')
  for (const item of args.background) lines.push(`- ${item.topic}：${item.detail}`)
  lines.push('')
  if (hasEvidence) {
    lines.push('## 五、证据')
    for (const item of args.evidence) {
      let line = `- ${item.path}`
      if (item.line !== undefined && item.line !== null && item.line !== '') line += `（${item.line}）`
      line += '：'
      if (item.value !== undefined && item.value !== null && item.value !== '') line += item.value
      if (item.text !== undefined && item.text !== null && item.text !== '') line += `｜${item.text}`
      if (item.note !== undefined && item.note !== null && item.note !== '') line += `｜${item.note}`
      lines.push(line)
    }
    lines.push('')
  }
  return lines.join('\n')
}

// 从【探查者已核实】标记提取证据文件路径；调用方与测试共用这个纯 helper。
// 第一分支在同一行捕获一条单反引号包住的含空格路径，不跨后一个证据标记。
// 其余文本按裸路径、成对装饰和列表的捕获规则。
const PROBE_EVIDENCE_RE = /【探查者已核实】[^\n]*?证据(?:来源)?[：:](?:[^\S\r\n\u2028\u2029]*\x60(?=[^\x60\r\n\u2028\u2029]*\x20)((?:(?!【探查者已核实】)[^\x60\r\n\u2028\u2029])+)\x60(?=$|[\s，。；）】]|【探查者已核实】)|\s*([^\s，。；）】\n]+))/g
// 列表只按 、 ; ； | 拆分；半角逗号仍属于合法路径而不是分隔符。
// 后续 trimProbeEvidenceDecor 只清洗成对外层装饰，单侧装饰保留，避免误改文件名。
const PROBE_EVIDENCE_SPLIT_RE = /[、;；|]+/
// 成对装饰映射：开字符 → 对应闭字符（自配对字符首尾相同）。与上方一致**不含** `.` 与 `/`。
const PROBE_EVIDENCE_DECOR_PAIRS = {
  '`': '`',
  '*': '*',
  _: '_',
  '"': '"',
  "'": "'",
  '(': ')',
  '[': ']',
  '<': '>',
  '（': '）',
  '「': '」',
  '『': '』',
  '【': '】',
  '《': '》',
}
// 反复剥除成对的外层装饰；必须匹配对应闭字符，且内部不能再出现该闭字符。
// 单侧装饰保留，仅 trim 外围空白；这样路径自身的首尾字符不会被误删。
function trimProbeEvidenceDecor(segment) {
  let s = segment.trim()
  for (;;) {
    if (s.length < 2) break
    const close = PROBE_EVIDENCE_DECOR_PAIRS[s[0]]
    if (close === undefined || s[s.length - 1] !== close) break
    const inner = s.slice(1, -1)
    if (inner.includes(close)) break
    s = inner.trim()
  }
  return s
}
export function extractProbeEvidenceRefs(plan) {
  if (typeof plan !== 'string' || plan === '') return []
  const refs = []
  for (const m of plan.matchAll(PROBE_EVIDENCE_RE)) {
    if (m[1] !== undefined) {
      if (!refs.includes(m[1])) refs.push(m[1])
      continue
    }
    // 列表仍先整体剥装饰，再拆分、逐段剥装饰并顺序去重。
    const wrapped = trimProbeEvidenceDecor(m[2])
    for (const segment of wrapped.split(PROBE_EVIDENCE_SPLIT_RE)) {
      const p = trimProbeEvidenceDecor(segment)
      if (p !== '' && !refs.includes(p)) refs.push(p)
    }
  }
  return refs
}

// save_probe 结果的模型可见内容（与 renderSavePlan 同契约：ContentBlock[]）。
// hasEvidence 二参由 output.render 传入（args.evidence 非空）；缺省走线索文案。
export function renderSaveProbe(value, hasEvidence) {
  const quote = hasEvidence === true && typeof value.path === 'string' && value.path.includes(' ')
    && !/[\x60\r\n\u2028\u2029]|【探查者已核实】/.test(value.path)
  const path = quote ? '`' + value.path + '`' : value.path
  return [{ type: 'text', text: (hasEvidence === true ? '探查证据报告已落盘：\n- ' : '探查线索已落盘：\n- ') + path }]
}
