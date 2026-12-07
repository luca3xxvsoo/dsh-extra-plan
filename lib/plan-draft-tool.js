import { readFileSync, unlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { resolveWorkspacePath, assertAllowedPath, prepareWriteTarget, validateReadTarget } from './path-policy.js'
import { diagnosticContext } from './save-plan-validation-diagnostics.js'
import { readSpecDraftPair } from './save-contract.js'
import { normalizeSpec } from './save-plan-spec.js'
import { preparePlanDocuments, specDiagnosticsMessage, verifyPlanDocuments } from './save-tool-factories.js'
import { cwdOf, pathContextOf, unexploredMarkerOf } from './save-source-verification.js'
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

function diagnosticText(diagnostic) {
  const { document, subject, position } = diagnosticContext(diagnostic)
  return document + ' ' + subject + ' 字段「' + String(diagnostic.field || '') + '」：' + String(diagnostic.message || '') + position
}

function failureDiagnostics(failure) {
  return failure.contract?.diagnostics.map(diagnosticText) ?? failure.diagnostics ?? [failure.detail ?? failure.message]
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

// 三种操作：{ line, text } 替换、{ line, drop: true } 真删、{ line, insert } 行前插入。
// 以原稿行号为准，预审整批后再倒序应用；非法编辑或重复原行不会写入。
function applyEdits(lines, edits) {
  const seen = new Set()
  const planned = edits.map((edit, index) => {
    const refuse = '（整批不生效，未写入任何修改）'
    if (edit === null || typeof edit !== 'object' || Array.isArray(edit)) throw new Error('edit_plan_draft: edits[' + index + '] 必须是对象' + refuse)
    const line = edit.line
    if (!Number.isInteger(line) || line < 1) throw new Error('edit_plan_draft: edits[' + index + '].line 必须是从 1 开始的行号' + refuse)
    if (line > lines.length) throw new Error('edit_plan_draft: edits[' + index + '].line=' + line + ' 越界：草稿当前共 ' + lines.length + ' 行' + refuse)
    if (seen.has(line)) throw new Error('edit_plan_draft: 重复行号 ' + line + '，每个原行在同批只能编辑一次' + refuse)
    seen.add(line)
    if (edit.drop !== undefined) {
      if (edit.drop !== true) throw new Error('edit_plan_draft: edits[' + index + '].drop 只能为 true' + refuse)
      if (edit.text !== undefined || edit.insert !== undefined) throw new Error('edit_plan_draft: edits[' + index + '] 的 drop 不能与 text/insert 同时出现' + refuse)
      return { line, kind: 'drop' }
    }
    if (edit.insert !== undefined) {
      if (typeof edit.insert !== 'string') throw new Error('edit_plan_draft: edits[' + index + '].insert 必须是字符串' + refuse)
      if (edit.text !== undefined) throw new Error('edit_plan_draft: edits[' + index + '] 的 insert 不能与 text 同时出现' + refuse)
      if (LINE_BREAK.test(edit.insert)) throw new Error('edit_plan_draft: edits[' + index + '].insert 只能是单行文本，不能包含换行' + refuse)
      const eol = lines[line - 1].eol || lines[line - 2]?.eol || '\n'
      return { line, kind: 'insert', text: edit.insert, eol }
    }
    if (typeof edit.text === 'string') {
      if (LINE_BREAK.test(edit.text)) throw new Error('edit_plan_draft: edits[' + index + '].text 只能是单行文本，不能包含换行' + refuse)
      return { line, kind: 'replace', text: edit.text }
    }
    throw new Error('edit_plan_draft: edits[' + index + '] 缺少操作：需 text 替换、drop: true 真删或 insert 行前插入' + refuse)
  })
  const ordered = planned.slice().sort((left, right) => right.line - left.line)
  const next = lines.slice()
  for (const edit of ordered) {
    const index = edit.line - 1
    if (edit.kind === 'drop') next.splice(index, 1)
    else if (edit.kind === 'insert') next.splice(index, 0, { text: edit.text, eol: edit.eol })
    else next[index] = { text: edit.text, eol: next[index].eol }
  }
  return next
}

// 删除草稿前的授权：与 save-persistence 内部 authorizeFile 同形（resolveWorkspacePath + prepareWriteTarget）。
function authorizeDraftFile(pathContext, draftPath) {
  const target = resolveWorkspacePath(pathContext, draftPath, { purpose: PURPOSE })
  return prepareWriteTarget(pathContext, target, { expectedType: 'file', purpose: PURPOSE })
}

export function createPlanDraftToolFactories({ savePlanDir, atomicCommit, atomicReplace, getPathContext }) {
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
      description: '按行修复本次 save_plan 生成的草稿（含方案待修区），复验通过即转正。',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: '本次 save_plan 报错列出的 ' + draftDirLabel + '/*.md_mid',
          },
          edits: {
            type: 'array',
            description: '按当前行号替换、删除或在行前插入。同一行只操作一次，文字不含换行；[] 只复验。',
            items: {
              type: 'object',
              properties: {
                line: { type: 'integer', description: '从 1 开始的行号，以草稿当前内容为准；越界即整批不生效' },
                text: { type: 'string', description: '替换后的整行文本（与 drop/insert 互斥）' },
                drop: { type: 'boolean', description: '为 true 时真删该行（与 text/insert 互斥）' },
                insert: { type: 'string', description: '在该行之前插入的整行文本（与 text/drop 互斥）' },
              },
              required: ['line'],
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
            diagnostics: { type: 'array', items: { type: 'string' }, description: '逐条诊断，能定位时带「位置：第 N 行」；前置标记诊断会注明所在的候选或配对方案' },
            error: { type: 'string', description: '未通过校验或转正异常时的说明；promoted 且无异常时为空串，删草稿失败时说明残留' },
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
        if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('edit_plan_draft: 参数必须是对象（未写入任何修改）')
        if (typeof args.path !== 'string' || args.path.trim() === '') throw new Error('edit_plan_draft: 缺少 path 参数；path 必须是 save_plan 报错里给出的 ' + draftDirLabel + '/*.md_mid（未写入任何修改）')
        if (!Array.isArray(args.edits)) throw new Error('edit_plan_draft: edits 必须是数组（未写入任何修改）')
        const cwd = cwdOf(exec)
        if (cwd === '') throw new Error('edit_plan_draft: 会话缺少工作区路径，无法定位草稿（未写入任何修改）')
        const pathContext = pathContextOf(cwd, getPathContext)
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
            throw new Error('edit_plan_draft: 配对草稿无法读取：' + errorText(error), { cause: error })
          }
        }
        // 在应用编辑前识别待修区，避免删除提示或换卷后按普通正文绕过结构复验。
        const readPair = (current) => readSpecDraftPair(base, isPlanDraft ? current : pairedText, isPlanDraft ? pairedText : current)
        const state = readPair(originalText)
        const paths = [currentTarget.path]
        const reject = (message, diagnostics = []) => notSaved(paths, original.lines.length, diagnostics, 'edit_plan_draft: ' + message)
        if (state?.error) return reject(state.error)
        if (state !== null && !isPlanDraft) return reject('请编辑配对方案卷的待修区：' + pairedDeclared.path)
        const editedLines = applyEdits(original.lines, args.edits)
        const editedText = joinLines(editedLines, original.hasFinalNewline)
        const lineCount = splitLines(editedText).lines.length
        const nextState = readPair(editedText)
        if ((state === null) !== (nextState === null) || nextState?.error) return reject('不得增删或改写待修区封装；本次修改未写回草稿')
        function writeCurrent() {
          try {
            writeDraftFiles(dirname(currentTarget.path), [{ name: draftName, content: editedText }], pathContext)
          } catch (error) {
            throw new Error('edit_plan_draft: 草稿写回失败：' + errorText(error))
          }
        }
        function keepSpecEdits(message, diagnostics) {
          if (editedText === originalText) return reject(message, diagnostics)
          writeCurrent()
          return savedWithErrors(paths, lineCount, diagnostics, message + '（待修区已保存，未转正）')
        }
        function rejectMarker(plan, marker) {
          const prefix = splitLines(plan.slice(0, plan.indexOf(marker)))
          const markerLine = prefix.lines.length + (prefix.lines.length === 0 || prefix.hasFinalNewline ? 1 : 0)
          const source = isPlanDraft ? '本次候选方案（未写入）' : '配对方案草稿（已存在）：' + pairedDeclared.path
          const location = state === null ? '；位置：第 ' + markerLine + ' 行' : '；位置：待修区渲染候选正文第 ' + markerLine + ' 行'
          return reject('方案中包含方括号包裹的未探查/待确认标记。请先申请追加预算继续探查，确认所有项均已探查核实后再调用 save_plan（本次修改未写回草稿）', [source + location + ' 方案中含未探查/待确认标记「' + marker + '」'])
        }
        let planText = isPlanDraft ? editedText : pairedText
        let checklistText = isPlanDraft ? pairedText : editedText
        if (nextState !== null) {
          let spec
          try {
            spec = JSON.parse(nextState.json)
          } catch (error) {
            return keepSpecEdits('待修区 JSON 语法错误', [jsonErrorOf(error, nextState)])
          }
          const model = normalizeSpec(spec)
          if (model.draftKind === 'reject') return reject(specDiagnosticsMessage(model.diagnostics), model.diagnostics)
          if (model.diagnostics.length > 0) return keepSpecEdits(specDiagnosticsMessage(model.diagnostics), model.diagnostics)
          const prepared = preparePlanDocuments(model, { cwd, pathContext, toolLabel: 'edit_plan_draft' })
          planText = prepared.planText
          checklistText = prepared.checklistText
          if (prepared.marker !== null) return rejectMarker(planText, prepared.marker)
          const { failures } = prepared
          if (failures.length > 0) {
            const diagnostics = failures.flatMap((item) => failureDiagnostics(item))
            try {
              writeDraftFiles(dirname(currentTarget.path), [
                { name: draftName, content: planText }, { name: pairedName, content: checklistText },
              ], pathContext)
            } catch (error) {
              return reject('成对换写失败：' + errorText(error), diagnostics)
            }
            return savedWithErrors(paths, splitLines(planText).lines.length, diagnostics,
              failures.map((item) => item.message).join('\n') + '\n同一对草稿已原位换写为普通 Markdown，请重新读取并用 edit_plan_draft 按新行号继续。')
          }
          // 先保留已经通过复验的原值编辑；正式落盘失败时仍可在原路径重试。
          if (editedText !== originalText) writeCurrent()
        } else {
          const marker = unexploredMarkerOf(planText)
          if (marker !== null) return rejectMarker(planText, marker)
          writeCurrent()
          if (pairedTarget === null) {
            return savedWithErrors(paths, lineCount, [], 'edit_plan_draft: 修改已保存，但配对草稿不存在：' + pairedDeclared.path + '（可能已转正或已清理；请重新调用 save_plan 生成成对草稿）')
          }
          const failure = verifyPlanDocuments(planText, checklistText, { cwd, pathContext, toolLabel: 'edit_plan_draft' })
          if (failure !== null) {
            const message = failure.stage === 'contract'
              ? failure.message + (failure.contract.limitExceeded === true ? '\n（派遣摘要超限：请用 edit_plan_draft 缩短当前草稿后复验）' : '')
              : 'edit_plan_draft: 修改已保存，但' + (failure.stage === 'source' ? '源' : '证据') + '核实失败：' + failure.detail
            return savedWithErrors(paths, lineCount, failureDiagnostics(failure), message)
          }
        }
        const rootTarget = assertAllowedPath(pathContext, resolveWorkspacePath(pathContext, savePlanDir, { purpose: PURPOSE }))
        const planFile = join(rootTarget.path, PLAN_PREFIX + base + '.md')
        const checkFile = join(rootTarget.path, CHECK_PREFIX + base + '.md')
        // 转正：dir 是 savePlanDir 根，文件名 方案-<base>.md 与 验收-<base>.md。
        if (typeof atomicCommit !== 'function') return savedWithErrors([currentTarget.path], lineCount, [], '本次转正失败：缺少 atomicCommit 依赖。草稿已保留。')
        try {
          atomicCommit(rootTarget.path, base, [
            { name: PLAN_PREFIX + base + '.md', content: planText },
            { name: CHECK_PREFIX + base + '.md', content: checklistText },
          ], undefined, { pathContext, purpose: PURPOSE })
        } catch (error) {
          return savedWithErrors([currentTarget.path], lineCount, [errorText(error)], '本次转正失败：' + errorText(error) + '。草稿已保留。')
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
