import { readFileSync, unlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { resolveWorkspacePath, assertAllowedPath, prepareWriteTarget, validateReadTarget } from './path-policy.js'
import { readSpecDraftPair, encodeSpecDraft, stampBackupDir } from './save-contract.js'
import { normalizeSpec, specToolParameters } from './save-plan-spec.js'
import { preparePlanDocuments, specDiagnosticsMessage } from './save-tool-factories.js'
import { cwdOf, pathContextOf } from './save-source-verification.js'
import { toolExecutionOf } from './host/tool-execution.js'
import { errorCodeOf, errorText } from './runtime-static.js'

// 草稿白名单：save_plan 失败草稿只落在 <savePlanDir>/draft 下的 方案-/验收- 前缀 .md_mid。
// 判定只看 resolveWorkspacePath 归一化后的绝对 target.path：父目录必须等于由 savePlanDir 推导出的
// 期望草稿目录（配置改成别的落盘目录时白名单随之改变，不硬编码任何目录字面量）、文件名后缀恰为
// .md_mid；链接与真实路径逃逸仍由 prepareWriteTarget/validateReadTarget 兜底。
// 配对草稿路径由 base 经 resolveWorkspacePath 重建，禁止用字符串拼接出落盘路径。
const DRAFT_SUFFIX = '.md_mid'
const PLAN_PREFIX = '方案-'
const CHECK_PREFIX = '验收-'
const PURPOSE = 'save-artifacts'
const STATUS_PROMOTED = 'promoted'
const STATUS_SAVED_WITH_ERRORS = 'saved-with-errors'
const STATUS_NOT_SAVED = 'not-saved'
const LINE_BREAK = /(\r\n|\n|\r)/

// 仅用于白名单比较的平台归一化 key；落盘路径一律取 resolveWorkspacePath 的 target.path。
function pathKey(value) {
  const normalized = String(value).replace(/\\/g, '/')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

// 归一化绝对路径 → 草稿 base；父目录不是期望草稿目录、后缀不符或缺 方案-/验收- 前缀时返回 null（调用方一律拒绝）。
function draftBaseOf(targetPath, expectedDraftDir) {
  if (typeof expectedDraftDir !== 'string' || expectedDraftDir === '') return null
  const name = basename(targetPath)
  if (!pathKey(name).endsWith(DRAFT_SUFFIX)) return null
  if (pathKey(dirname(targetPath)) !== pathKey(expectedDraftDir)) return null
  const stem = name.slice(0, name.length - DRAFT_SUFFIX.length)
  if (stem.startsWith(PLAN_PREFIX)) return stem.length === PLAN_PREFIX.length ? null : stem.slice(PLAN_PREFIX.length)
  if (stem.startsWith(CHECK_PREFIX)) return stem.length === CHECK_PREFIX.length ? null : stem.slice(CHECK_PREFIX.length)
  return null
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    throw new Error('edit_plan_draft: 文件读取失败：' + errorText(error))
  }
}

// 和正式校验识别相同的换行；编辑另外保留每行的原始分隔符。
function splitLines(text) {
  const parts = text.split(LINE_BREAK)
  const lines = []
  for (let i = 0; i < parts.length - 1; i += 2) {
    lines.push({ text: parts[i], eol: parts[i + 1] })
  }
  const tail = parts[parts.length - 1]
  if (tail !== '') lines.push({ text: tail, eol: '' })
  return { lines, hasFinalNewline: Boolean(lines.at(-1)?.eol) }
}

function joinLines(lines, hasFinalNewline) {
  return lines.map(({ text, eol }, index) => text + (index === lines.length - 1 && !hasFinalNewline ? '' : eol)).join('')
}

function jsonErrorOf(error, envelope) {
  const detail = errorText(error)
  const match = /\bline (\d+) column (\d+)\b/.exec(detail)
  const line = match === null ? (/end of JSON/.test(detail) ? envelope.endLine : envelope.startLine)
    : Math.min(envelope.endLine, envelope.startLine + Number(match[1]) - 1)
  return '方案待修区 JSON 语法错误；位置：第 ' + line + ' 行：' + detail
}

function savedWithErrors(paths, lineCount, diagnostics, error) {
  return { status: STATUS_SAVED_WITH_ERRORS, paths, lineCount, diagnostics, error }
}

function notSaved(paths, lineCount, diagnostics, error) {
  return { status: STATUS_NOT_SAVED, paths, lineCount, diagnostics, error }
}

// edits 按 spec 字段路径（jsonPath + value）修复叶子字段；缺失的末段键若已在 spec schema 声明，允许按白名单补写（见 declaredFieldAt）
// 路径由「键名 + 可选 .键名 或 [下标]」构成；spec. 前缀只为方便照抄诊断里的 spec 字段路径。
const JSON_PATH_REFUSE = '（整批不生效，未写入任何修改）'
const JSON_PATH_WORD = /^[A-Za-z0-9_$]/
const JSON_PATH_WORD_CHAR = /[A-Za-z0-9_$]/
const JSON_PATH_INDEX = /^(?:0|[1-9][0-9]*)$/
const JSON_PATH_REJECTED = ['text', 'drop', 'insert'] // 当前行为：行级键只接受 jsonPath + value，下列键一旦出现即整批不生效（拒绝分支见 applyJsonPathEdits）

function jsonPathSegmentsOf(text) {
  const body = text.startsWith('spec.') ? text.slice('spec.'.length) : text
  const isWordStart = (word) => word !== '' && JSON_PATH_WORD.test(word) && !/^[0-9]/.test(word)
  const segments = []
  let index = 0
  const readWord = () => {
    const start = index
    while (index < body.length && JSON_PATH_WORD_CHAR.test(body[index])) index += 1
    return body.slice(start, index)
  }
  const head = readWord()
  if (!isWordStart(head)) return null
  segments.push({ key: head })
  while (index < body.length) {
    const ch = body[index]
    if (ch === '.') {
      index += 1
      const key = readWord()
      if (!isWordStart(key)) return null
      segments.push({ key })
      continue
    }
    if (ch === '[') {
      index += 1
      const digits = readWord()
      if (!JSON_PATH_INDEX.test(digits) || body[index] !== ']') return null
      index += 1
      segments.push({ index: Number(digits) })
      continue
    }
    return null
  }
  return segments
}

// 中间段每一段都必须是已存在的键或数组下标：拼写错误按拒绝处理。
// 末段键缺失时按 spec JSON schema 白名单（declaredFieldAt）决定能否补写，未声明字段仍拒绝。
function jsonPathChild(container, segment, label) {
  if (segment.key !== undefined) {
    if (container === null || typeof container !== 'object' || Array.isArray(container)) throw new Error(label + ' 的父级不是对象，无法取字段 ' + segment.key + JSON_PATH_REFUSE)
    if (!Object.prototype.hasOwnProperty.call(container, segment.key)) throw new Error(label + ' 不存在字段 ' + segment.key + JSON_PATH_REFUSE)
    return container[segment.key]
  }
  if (!Array.isArray(container)) throw new Error(label + ' 的父级不是数组，无法取下标 [' + segment.index + ']' + JSON_PATH_REFUSE)
  if (segment.index >= container.length) throw new Error(label + ' 的下标 [' + segment.index + '] 越界：草稿待修区该数组只有 ' + container.length + ' 项' + JSON_PATH_REFUSE)
  return container[segment.index]
}

// 末段白名单：schema 已声明但草稿 spec 缺失的叶子字段允许补写；沿 properties（键段）与 items（下标段）下降。
function declaredFieldAt(segments) {
  let node = specToolParameters.properties.spec
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i]
    if (segment.key !== undefined) {
      if (node === undefined || node.properties === undefined || !Object.prototype.hasOwnProperty.call(node.properties, segment.key)) return false
      node = node.properties[segment.key]
      continue
    }
    if (node === undefined || node.items === undefined) return false
    node = node.items
  }
  const last = segments[segments.length - 1]
  if (last === undefined || last.key === undefined) return false
  if (node === undefined || node.properties === undefined) return false
  return Object.prototype.hasOwnProperty.call(node.properties, last.key)
}

// 先解析并规范化整批 jsonPath，检查重复与父子冲突；再解析全部写入目标，最后赋值。
// 预审任一步失败即整批不生效，调用方不写回任何字节；转义与序列化一律交给 JSON.stringify。
function applyJsonPathEdits(spec, edits) {
  if (edits.length === 0) return
  const seen = new Map()
  const parsedEdits = edits.map((edit, index) => {
    const label = 'edits[' + index + ']'
    if (edit === null || typeof edit !== 'object' || Array.isArray(edit)) throw new Error(label + ' 必须是对象' + JSON_PATH_REFUSE)
    if (Object.prototype.hasOwnProperty.call(edit, 'line')) throw new Error(label + '.line 编辑不支持：请改用 jsonPath 与 value' + JSON_PATH_REFUSE)
    for (const rejected of JSON_PATH_REJECTED) {
      if (edit[rejected] !== undefined) throw new Error(label + '.' + rejected + ' 该键不支持：请改用 jsonPath 与 value' + JSON_PATH_REFUSE)
    }
    if (typeof edit.jsonPath !== 'string' || edit.jsonPath.trim() === '') throw new Error(label + ' 缺少 jsonPath：必须给出形如 tasks[0].files[0].points[0].anchor 的字段路径' + JSON_PATH_REFUSE)
    if (!Object.prototype.hasOwnProperty.call(edit, 'value') || edit.value === undefined) throw new Error(label + ' 缺少 value：按 jsonPath 写入该字段的新值' + JSON_PATH_REFUSE)
    const jsonPath = edit.jsonPath.trim()
    const segments = jsonPathSegmentsOf(jsonPath)
    if (segments === null) throw new Error(label + '.jsonPath 不是合法的字段路径：' + jsonPath + '（应形如 tasks[0].files[0].points[0].anchor）' + JSON_PATH_REFUSE)
    const key = JSON.stringify(segments)
    if (seen.has(key)) throw new Error(label + '.jsonPath 重复：' + jsonPath + '，同一字段在同批只能编辑一次' + JSON_PATH_REFUSE)
    seen.set(key, jsonPath)
    return { segments, value: edit.value, jsonPath }
  })
  for (const { segments, jsonPath } of parsedEdits) {
    for (let length = 1; length < segments.length; length += 1) {
      const ancestor = seen.get(JSON.stringify(segments.slice(0, length)))
      if (ancestor !== undefined) throw new Error('字段路径冲突：' + ancestor + ' 与 ' + jsonPath + ' 不能同批修改' + JSON_PATH_REFUSE)
    }
  }
  const writeTargets = parsedEdits.map(({ segments, value, jsonPath }) => {
    const label = '待修区字段路径 ' + jsonPath
    let container = spec
    for (let i = 0; i < segments.length - 1; i += 1) container = jsonPathChild(container, segments[i], label)
    const last = segments[segments.length - 1]
    if (last.key !== undefined) {
      if (container === null || typeof container !== 'object' || Array.isArray(container)) throw new Error(label + ' 的父级不是对象' + JSON_PATH_REFUSE)
      if (!Object.prototype.hasOwnProperty.call(container, last.key)) {
        if (!declaredFieldAt(segments)) throw new Error(label + ' 不存在字段 ' + last.key + '（未在 spec schema 声明，不能新增）' + JSON_PATH_REFUSE)
      }
    } else {
      if (!Array.isArray(container)) throw new Error(label + ' 的父级不是数组' + JSON_PATH_REFUSE)
      if (last.index >= container.length) throw new Error(label + ' 的下标 [' + last.index + '] 越界：草稿待修区该数组只有 ' + container.length + ' 项' + JSON_PATH_REFUSE)
    }
    return { container, last, value }
  })
  for (const { container, last, value } of writeTargets) {
    if (last.key !== undefined) container[last.key] = value
    else container[last.index] = value
  }
}

// 删除草稿前的授权：与 save-persistence 内部 authorizeFile 同形（resolveWorkspacePath + prepareWriteTarget）。
function authorizeDraftFile(pathContext, draftPath) {
  const target = resolveWorkspacePath(pathContext, draftPath, { purpose: PURPOSE })
  return prepareWriteTarget(pathContext, target, { expectedType: 'file', purpose: PURPOSE })
}

export function createPlanDraftToolFactories({ savePlanDir, atomicCommit, atomicReplace, getPathContext, getAdditionalWorkspaceRoots }) {
  // 期望草稿目录：与 save_plan 落草稿的 <dir>/draft 同源，由可配置的 savePlanDir 推导成归一化绝对路径。
  // 推导失败（例如 savePlanDir 越出工作区）返回 null，调用方按非白名单一律拒绝，绝不回退硬编码目录。
  function expectedDraftDirOf(pathContext) {
    try {
      return resolveWorkspacePath(pathContext, join(savePlanDir, 'draft'), { purpose: PURPOSE }).path
    } catch (error) {
      return null
    }
  }

  // 报文里的草稿目录：与 save_plan 报错里给出的相对路径同形，只用于提示文案，不参与白名单判定。
  const draftDirLabel = join(savePlanDir, 'draft').replace(/\\/g, '/')

  // 写回草稿用覆盖语义 atomicReplace(dir, files, …)；转正用 atomicCommit(dir, base, files, …)。
  // 两者签名不同、不得互替；转正的 dir 必须是 savePlanDir 根，绝不能是 draft 子目录。
  function writeDraftFiles(dir, files, pathContext) {
    if (typeof atomicReplace !== 'function') throw new Error('edit_plan_draft: 缺少 atomicReplace 依赖，无法写回草稿（未写入任何修改）')
    atomicReplace(dir, files, undefined, { pathContext, purpose: PURPOSE })
  }

  function defineEditPlanDraft() {
    return {
      name: 'edit_plan_draft',
      description: '按 jsonPath+value 修复 save_plan 的草稿待修区，复验通过即转正。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '本次 save_plan 报错列出的 ' + draftDirLabel + '/*.md_mid',
          },
          edits: {
            type: 'array',
            description: '按 spec 路径逐项修复，每项只改一个叶子字段；仅接受 jsonPath+value，带其它键整批失效；[] 只复验。',
            items: {
              type: 'object',
              properties: {
                jsonPath: { type: 'string', description: '待修区 spec 的叶子路径，如 tasks[0].files[0].points[0].anchor（可带 spec. 前缀）；路径须已存在；schema 已声明的缺失末段可补写；未声明或越界整批失效' },
                value: { description: '字段新值：字符串、数字、布尔、null、数组或对象；引号/反斜杠由插件转义，缩进/逗号由序列化器重建；不接受整行文本' },
              },
              required: ['jsonPath', 'value'],
              additionalProperties: false,
            },
          },
        },
        required: ['path', 'edits'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: [STATUS_PROMOTED, STATUS_SAVED_WITH_ERRORS, STATUS_NOT_SAVED], description: 'promoted=已转正为正式 .md；saved-with-errors=草稿已写回但未转正；not-saved=本次未写入' },
            paths: { type: 'array', items: { type: 'string' }, description: 'promoted 时为成对正式工件的绝对路径；其它状态为本次请求的草稿路径（可能不存在）' },
            lineCount: { type: 'integer', description: '当前草稿在磁盘上的行数，缺稿为 0；转正时为本次写回草稿的行数' },
            diagnostics: { type: 'array', items: { type: 'string' }, description: '仅放 error 未包含的独有明细，例如待修区 JSON 语法错误位置、未探查标记命中等；其余失败为空数组。error 是完整权威的失败说明，可含多行' },
            error: { type: 'string', description: '校验失败/转正异常说明；promoted 且无异常为空串；删草稿失败说明残留' },
          },
          required: ['status', 'paths', 'lineCount', 'diagnostics', 'error'],
          additionalProperties: false,
        },
        // 结果 content 必须恰为一个 text ContentBlock、正文是返回值整体 JSON（裸字符串会崩宿主）。
        render(_args, value) {
          return [{ type: 'text', text: JSON.stringify(value) }]
        },
      },
      timeoutMs: 60000,
      async execute(args, exec) {
        const { signal } = toolExecutionOf(exec)
        signal?.throwIfAborted()
        // 失败明细可能自带一层工具名前缀；拼接回执前只剥这一层，避免外层统一加前缀时出现双前缀。
        const stripToolLabel = (text) => String(text).replace(/^(?:edit_plan_draft|save_plan): ?/, '')
        if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('edit_plan_draft: 参数必须是对象（未写入任何修改）')
        if (typeof args.path !== 'string' || args.path.trim() === '') throw new Error('edit_plan_draft: 缺少 path 参数；path 必须是 save_plan 报错里给出的 ' + draftDirLabel + '/*.md_mid（未写入任何修改）')
        if (!Array.isArray(args.edits)) throw new Error('edit_plan_draft: edits 必须是数组（未写入任何修改）')
        const cwd = cwdOf(exec)
        if (cwd === '') throw new Error('edit_plan_draft: 会话缺少工作区路径，无法定位草稿（未写入任何修改）')
        // 与 save_plan 同口径：本次 execute 现取一次额外工作区根，固化进本次路径上下文；未接线时不取。
        let fetchedRoots
        try {
          fetchedRoots = typeof getAdditionalWorkspaceRoots === 'function' ? await getAdditionalWorkspaceRoots(exec) : []
        } finally {
          signal?.throwIfAborted()
        }
        const pathContext = pathContextOf(cwd, getPathContext, Array.isArray(fetchedRoots) ? fetchedRoots : [])
        // 白名单判定基于归一化后的 target.path；其它路径一律拒绝且不会创建草稿。
        const requested = resolveWorkspacePath(pathContext, args.path.trim(), { purpose: PURPOSE })
        const expectedDraftDir = expectedDraftDirOf(pathContext)
        const base = draftBaseOf(requested.path, expectedDraftDir)
        if (base === null) throw new Error('edit_plan_draft: path 必须是 save_plan 报错里给出的 ' + draftDirLabel + '/ 下的 方案-<base>.md_mid 或 验收-<base>.md_mid（收到 ' + requested.path + '）；其它路径一律拒绝且不会创建草稿')
        let currentTarget
        try {
          currentTarget = validateReadTarget(pathContext, requested, { expectedType: 'file', purpose: PURPOSE })
        } catch (error) {
          if (errorCodeOf(error) === 'TARGET_MISSING') return notSaved([requested.path], 0, [], 'edit_plan_draft: 草稿不存在：' + requested.path + '（可能已转正为正式工件，或已被清理；如需重建请重新调用 save_plan）')
          throw new Error('edit_plan_draft: 草稿无法读取：' + errorText(error))
        }
        const draftName = basename(currentTarget.path)
        const isPlanDraft = draftName.startsWith(PLAN_PREFIX)
        const originalText = readText(currentTarget.realPath)
        const original = splitLines(originalText)
        const pairedName = isPlanDraft ? CHECK_PREFIX + base + DRAFT_SUFFIX : PLAN_PREFIX + base + DRAFT_SUFFIX
        // 配对草稿路径按 base 经 resolveWorkspacePath 重建并重新授权，不做字符串拼接。
        const pairedDeclared = resolveWorkspacePath(pathContext, join(savePlanDir, 'draft', pairedName), { purpose: PURPOSE })
        if (draftBaseOf(pairedDeclared.path, expectedDraftDir) === null) throw new Error('edit_plan_draft: 无法重建配对草稿路径：' + pairedDeclared.path + '（应为 ' + draftDirLabel + '/ 下的 .md_mid）')
        let pairedTarget = null
        let pairedText = ''
        try {
          pairedTarget = validateReadTarget(pathContext, pairedDeclared, { expectedType: 'file', purpose: PURPOSE })
        } catch (error) {
          if (errorCodeOf(error) !== 'TARGET_MISSING') throw new Error('edit_plan_draft: 配对草稿无法读取：' + errorText(error), { cause: error })
        }
        if (pairedTarget !== null) {
          try {
            pairedText = readText(pairedTarget.realPath)
          } catch (error) {
            throw new Error('edit_plan_draft: 配对草稿无法读取：' + stripToolLabel(errorText(error)), { cause: error })
          }
        }
        // 在应用编辑前识别待修区，避免删除提示或换卷后按普通正文绕过结构复验。
        const readPair = (current) => readSpecDraftPair(base, isPlanDraft ? current : pairedText, isPlanDraft ? pairedText : current)
        const state = readPair(originalText)
        const paths = [currentTarget.path]
        const reject = (message, diagnostics = []) => notSaved(paths, original.lines.length, diagnostics, 'edit_plan_draft: ' + message)
        if (state?.error) return reject(state.error)
        if (state !== null && !isPlanDraft) return reject('请编辑配对方案卷的待修区：' + pairedDeclared.path)
        // 旧格式（无 spec-draft 封装）草稿一律拒绝写回：不写任何字节，直接要求重新 save_plan。
        if (state === null) return reject('草稿不是 spec 待修区格式（只接受 jsonPath 与 value）；请重新调用 save_plan 生成新的待修区草稿（本次未写入任何字节）')
        let spec
        try {
          spec = JSON.parse(state.json)
        } catch (error) {
          return reject('待修区 JSON 语法错误，无法按 jsonPath 修复；请重新调用 save_plan 生成新的待修区草稿（本次未写入任何字节）', [jsonErrorOf(error, state)])
        }
        const beforeEdits = JSON.stringify(spec)
        try {
          applyJsonPathEdits(spec, args.edits)
        } catch (error) {
          return reject(errorText(error))
        }
        const changed = JSON.stringify(spec) !== beforeEdits
        // 转义、缩进与逗号全部由序列化器负责；封装按 base 重组，两卷成对写回。
        const rebuilt = encodeSpecDraft(base, spec)
        const draftText = isPlanDraft ? rebuilt.planText : rebuilt.checklistText
        const pairedDraftText = isPlanDraft ? rebuilt.checklistText : rebuilt.planText
        const lineCount = splitLines(draftText).lines.length
        const rebuiltState = isPlanDraft
          ? readSpecDraftPair(base, draftText, pairedDraftText)
          : readSpecDraftPair(base, pairedDraftText, draftText)
        if (rebuiltState === null || rebuiltState.error || rebuiltState.json !== JSON.stringify(spec, null, 2)) {
          const detail = rebuiltState === null ? '封装无法识别' : (rebuiltState.error || '重组结果与序列化结果不一致')
          return reject('待修区封装重组失败（插件内部缺陷，请勿反复重试）：' + detail + '（本次未写入任何字节）')
        }
        function writeSpecPair() {
          signal?.throwIfAborted()
          try {
            writeDraftFiles(dirname(currentTarget.path), [
              { name: draftName, content: draftText }, { name: pairedName, content: pairedDraftText },
            ], pathContext)
          } catch (error) {
            throw new Error('edit_plan_draft: 草稿写回失败：' + stripToolLabel(errorText(error)))
          }
        }
        function keepSpecEdits(message, diagnostics) {
          if (!changed) return reject(message, diagnostics)
          writeSpecPair()
          return savedWithErrors(paths, lineCount, diagnostics, message + '（待修区已保存为 JSON 封装，未转正）')
        }
        // 未探查标记按 spec 字段路径定位：preparePlanDocuments 的 unexplored 失败自带命中路径，不再用渲染行号。
        function rejectMarker(failure) {
          const hit = Array.isArray(failure.markers) && failure.markers.length > 0 ? failure.markers[0] : null
          const marker = hit === null ? '' : String(hit.marker)
          const location = hit === null ? 'spec 字段路径未知' : String(hit.path)
          const source = isPlanDraft ? '本次候选方案（未写入）' : '配对方案草稿（已存在）：' + pairedDeclared.path
          return reject('方案中包含方括号包裹的未探查/待确认标记。请先申请追加预算继续探查，确认所有项均已探查核实后再调用 save_plan（本次修改未写回草稿）', [source + '；位置：' + location + ' 方案中含未探查/待确认标记「' + marker + '」'])
        }
        const model = normalizeSpec(spec)
        if (model.draftKind === 'reject') return reject(specDiagnosticsMessage(model.diagnostics))
        if (model.diagnostics.length > 0) return keepSpecEdits(specDiagnosticsMessage(model.diagnostics), [])
        // 备份目录时间戳只在转正落盘前补一次：渲染读 model.backup，草稿写回仍用不含时间戳的 spec。
        if (model.backup !== null && typeof model.backup === 'object') model.backup.dir = stampBackupDir(model.backup)
        const prepared = preparePlanDocuments(model, { pathContext, toolLabel: 'edit_plan_draft' })
        const failures = prepared.failures
        const unexplored = failures.find((item) => item.stage === 'unexplored')
        if (unexplored !== undefined) return rejectMarker(unexplored)
        if (failures.length > 0) {
          return keepSpecEdits(failures.map((item) => stripToolLabel(item.message)).join('\n')
            + '\n待修区已保留为 JSON 封装，请继续用 edit_plan_draft 按 jsonPath 修复后复验。', [])
        }
        const planText = prepared.planText
        const checklistText = prepared.checklistText
        // 先保留已经通过复验的字段编辑；正式落盘失败时仍可在原路径重试。
        if (changed) writeSpecPair()
        const rootTarget = assertAllowedPath(pathContext, resolveWorkspacePath(pathContext, savePlanDir, { purpose: PURPOSE }))
        const planFile = join(rootTarget.path, PLAN_PREFIX + base + '.md')
        const checkFile = join(rootTarget.path, CHECK_PREFIX + base + '.md')
        // 转正：dir 是 savePlanDir 根，文件名 方案-<base>.md 与 验收-<base>.md。
        if (typeof atomicCommit !== 'function') return savedWithErrors([currentTarget.path], lineCount, [], '本次转正失败：缺少 atomicCommit 依赖。草稿已保留。')
        signal?.throwIfAborted()
        try {
          atomicCommit(rootTarget.path, base, [
            { name: PLAN_PREFIX + base + '.md', content: planText },
            { name: CHECK_PREFIX + base + '.md', content: checklistText },
          ], undefined, { pathContext, purpose: PURPOSE })
        } catch (error) {
          return savedWithErrors([currentTarget.path], lineCount, [], '本次转正失败：' + errorText(error) + '。草稿已保留。')
        }
        // 删除草稿：先 authorizeFile 授权再 unlink；删失败不回滚已转正工件，只在返回值说明残留。
        const residues = []
        for (const draftPath of [currentTarget.path, pairedTarget.path]) {
          try {
            authorizeDraftFile(pathContext, draftPath)
            unlinkSync(draftPath)
          } catch (error) {
            const code = errorCodeOf(error)
            if (code !== 'TARGET_MISSING' && code !== 'ENOENT') residues.push(draftPath + '（' + errorText(error) + '）')
          }
        }
        return {
          status: STATUS_PROMOTED,
          paths: [planFile, checkFile],
          lineCount,
          diagnostics: [],
          error: residues.length === 0 ? '' : 'edit_plan_draft: 已转正，但草稿删除失败（残留：' + residues.join('；') + '；可手动删除残留 .md_mid）',
        }
      },
    }
  }

  return { defineEditPlanDraft }
}
