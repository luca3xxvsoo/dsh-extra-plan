import { join } from 'node:path'
import { PROBE_LIMITS, RANGE_FORMAT_HINT, LINE_FORMAT_HINT, sanitizeTaskName, sessionTagOf, saveArtifactBase, renderSavePlan, encodeSpecDraft, renderProbeMarkdown, renderSaveProbe, extractProbeEvidenceRefs } from './save-contract.js'
import { validateProbe } from './save-probe-validation.js'
import { resolveWorkspacePath, assertAllowedPath } from './path-policy.js'
import { validateSavePlanContract } from './save-plan-validation.js'
import { cwdOf, pathContextOf, unexploredMarkerOf, verifyPlanSources, verifyProbeEvidenceRef, anchorLookupPoint, createSourceEntryResolver } from './save-source-verification.js'
import { normalizeSpec, specToolParameters } from './save-plan-spec.js'
import { renderPlanMarkdown, renderChecklistMarkdown } from './save-plan-render.js'

export { cwdOf, pathContextOf, unexploredMarkerOf, verifyPlanSources, verifyProbeEvidenceRef }

export function specDiagnosticsMessage(diagnostics) {
  return 'spec 结构规范失败：\n' + diagnostics.map((item) => '- ' + item).join('\n')
}

export function verifyPlanDocuments(planText, checklistText, { cwd, pathContext, resolver, toolLabel = 'save_plan', skipEmptyLocation = false }) {
  const contract = validateSavePlanContract(planText, checklistText, skipEmptyLocation ? { skipEmptyLocation: true } : undefined)
  if (!contract.ok) return { stage: 'contract', message: contract.error, contract }
  if (pathContext === null) return null
  let sourceState
  try {
    sourceState = resolver ? resolver.verify(contract.summary) : verifyPlanSources(contract.summary, pathContext)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { stage: 'source', message: toolLabel + ': 源核实失败：' + detail, detail }
  }
  try {
    for (const ref of extractProbeEvidenceRefs(planText)) verifyProbeEvidenceRef(cwd, ref, sourceState, pathContext, toolLabel === 'save_plan' ? 'save_plan' : '')
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { stage: 'evidence', message: detail, detail }
  }
  return null
}

// 只准备和核实正文，不写文件；初次保存和待修区复验使用同一反查与渲染顺序。
export function preparePlanDocuments(model, { cwd, pathContext, contextError, toolLabel = 'save_plan' }) {
  const files = model.tasks.flatMap((task) => task.files).concat(model.closure?.files ?? [])
  const resolver = pathContext === null ? null : createSourceEntryResolver(pathContext)
  const lookupDiagnostics = []
  if (resolver !== null) {
    for (const file of files) {
      if (file.operation !== 'modify') continue
      let entry
      try {
        entry = resolver.resolve(file.path)
      } catch (error) {
        lookupDiagnostics.push('锚点未找到：' + file.path + '（' + (error instanceof Error ? error.message : String(error)) + '）')
        continue
      }
      for (const point of file.points) lookupDiagnostics.push(...anchorLookupPoint(entry, file.path, point))
    }
  }
  let planText
  let checklistText
  try {
    planText = renderPlanMarkdown(model)
    checklistText = renderChecklistMarkdown(model)
  } catch (error) {
    throw new Error(toolLabel + ': 渲染保真失败（插件内部缺陷，请勿用 edit_plan_draft 修复）：' + (error instanceof Error ? error.message : String(error)))
  }
  const marker = unexploredMarkerOf(planText)
  const failures = []
  if (lookupDiagnostics.length > 0) {
    failures.push({ stage: 'anchor', message: toolLabel + ': 锚点反查失败：\n' + lookupDiagnostics.map((item) => '- ' + item).join('\n'), diagnostics: lookupDiagnostics })
  }
  if (marker !== null) {
    failures.push({ stage: 'unexplored', message: toolLabel + ': 方案中包含方括号包裹的未探查/待确认标记。请先申请追加预算继续探查，确认所有项均已探查核实后再调用 save_plan' })
  }
  if (pathContext === null && files.some((file) => file.operation === 'modify' && file.points.some((point) => point.location === ''))) throw contextError
  const verifyFailure = verifyPlanDocuments(planText, checklistText, { cwd, pathContext, resolver, toolLabel, skipEmptyLocation: true })
  if (verifyFailure !== null) failures.push(verifyFailure)
  return { planText, checklistText, failures, marker }
}

// 两个工具共享会话/目录/base 构造，但各自保留参数校验与提交形状；失败只由本次调用处理。
function resolveSaveContext(args, exec, savePlanDir, knownCwd, getPathContext) {
  const session = exec !== undefined && exec !== null && exec.agent !== undefined && exec.agent !== null ? exec.agent.session : undefined
  const header = session !== undefined && session !== null && session.header !== undefined && session.header !== null ? session.header : undefined
  const cwd = typeof knownCwd === 'string' ? knownCwd : cwdOf(exec)
  const sessionId = header === undefined ? undefined : header.id
  const sessionTag = sessionTagOf(sessionId)
  const pathContext = cwd === '' ? null : pathContextOf(cwd, getPathContext)
  const directoryTarget = pathContext === null ? null : assertAllowedPath(pathContext, resolveWorkspacePath(pathContext, savePlanDir, { purpose: 'save-artifacts' }))
  const dir = directoryTarget === null ? '' : directoryTarget.path
  const nameSeg = sanitizeTaskName(args !== undefined && args !== null && typeof args === 'object' ? args.taskName : undefined)
  const base = saveArtifactBase(nameSeg, sessionId)
  return { cwd, sessionTag, dir, base, pathContext }
}

// save_plan/save_probe 工具定义只捕获显式目录与持久化依赖，不持有宿主会话状态。
export function createSaveToolFactories({ savePlanDir, atomicCommit, atomicReplace, getPathContext }) {
  // 草稿与正式工件同形落盘：优先 atomicReplace；未提供时回落 atomicCommit（同一套目录/文件授权）。
  // 两者签名不同（atomicReplace(dir, files, …) / atomicCommit(dir, base, files, …)），回落时按各自形状调用。
  function replaceFiles(dir, base, files, pathContext) {
    if (typeof atomicReplace === 'function') return atomicReplace(dir, files, undefined, { pathContext })
    return atomicCommit(dir, base, files, undefined, { pathContext })
  }

  // 失败草稿：仅当上下文可用（context 非 null 且 dir 非空串）时写 <dir>/draft 下的 .md_mid，
  // 供 edit_plan_draft 就地修复后重跑校验；上下文不可用时只降级为一句提示，禁止拼接落盘路径。
  // 草稿写失败只降级说明，绝不掩盖调用方原本要抛出的报错。
  function dumpDrafts(context, plan, checklist) {
    if (context === null || context === undefined || typeof context.dir !== 'string' || context.dir === '') {
      return '（草稿未写成：无可写目录）'
    }
    const draftDir = join(context.dir, 'draft')
    const planName = `方案-${context.base}.md_mid`
    const checkName = `验收-${context.base}.md_mid`
    try {
      replaceFiles(draftDir, context.base, [{ name: planName, content: plan }, { name: checkName, content: checklist }], context.pathContext)
    } catch (error) {
      return '（草稿未写成：' + (error instanceof Error ? error.message : String(error)) + '）'
    }
    const relativeOf = (name) => join(savePlanDir, 'draft', name).replace(/\\/g, '/')
    return '\n可用 edit_plan_draft 修改草稿，校验通过即转正。\n草稿：' + relativeOf(planName) + '、' + relativeOf(checkName)
  }

  function defineSavePlan() {
    return {
      name: 'save_plan',
      description: '用 spec 保存方案与验收，返回两条路径。',
      parameters: specToolParameters,
      output: {
        schema: {
          type: 'object',
          properties: { paths: { type: 'array', items: { type: 'string' } } },
          required: ['paths'],
          additionalProperties: false,
        },
        render(_args, value) {
          return renderSavePlan(value)
        },
      },
      timeoutMs: 30000,
      async execute(args, exec) {
        if (args === null || typeof args !== 'object' || args.spec === null || typeof args.spec !== 'object' || Array.isArray(args.spec)) {
          throw new Error('save_plan: spec 参数缺失或非对象，请传入 spec')
        }
        if (typeof args.taskName === 'string' && args.taskName.length > PROBE_LIMITS.maxTaskNameLen) {
          throw new Error('save_plan: taskName 超过 ' + PROBE_LIMITS.maxTaskNameLen + ' 字，请缩短后重试')
        }
        const model = normalizeSpec(args.spec)
        const specError = model.diagnostics.length === 0 ? '' : 'save_plan: ' + specDiagnosticsMessage(model.diagnostics)
        if (model.draftKind === 'reject') throw new Error(specError + '\n请修正 spec 后重新提交')
        // 渲染可独立完成时保留真实合同诊断；不可反查修改位置时报告原上下文错误。
        const cwd = cwdOf(exec)
        let contextError = null
        let context = null
        if (cwd === '') contextError = new Error('save_plan: 会话缺少工作区路径，无法落盘')
        else {
          try {
            const resolved = resolveSaveContext(args, exec, savePlanDir, cwd, getPathContext)
            if (resolved.sessionTag === '') contextError = new Error('save_plan: 会话缺少有效标识，无法隔离落盘事务')
            else if (resolved.pathContext === null || resolved.pathContext === undefined || resolved.dir === '') contextError = new Error('save_plan: 无法解析允许写入的落盘目录，无法落盘')
            else context = resolved
          } catch (error) {
            contextError = error
            context = null
          }
        }
        if (specError !== '' && context === null) {
          throw new Error(specError + '\n' + (contextError instanceof Error ? contextError.message : String(contextError)) + dumpDrafts(context))
        }
        if (model.draftKind === 'spec') {
          let draft
          try {
            draft = encodeSpecDraft(context.base, args.spec)
          } catch (error) {
            throw new Error(specError + '\n（草稿未写成：' + (error instanceof Error ? error.message : String(error)) + '）')
          }
          throw new Error(specError + dumpDrafts(context, draft.planText, draft.checklistText))
        }
        const { planText, checklistText, failures } = preparePlanDocuments(model, {
          cwd, pathContext: context === null ? null : context.pathContext, contextError,
        })
        if (failures.length > 0) throw new Error(failures.map((item) => item.message).join('\n') + dumpDrafts(context, planText, checklistText))
        // T3：base 内嵌调用方会话标识段（主会话与规划子代理同秒落盘不再撞名）。
        if (context === null) throw contextError !== null && contextError !== undefined ? contextError : new Error('save_plan: 会话缺少有效标识，无法隔离落盘事务')
        const { dir, base } = context
        const planFile = join(dir, '方案-' + base + '.md')
        const checkFile = join(dir, '验收-' + base + '.md')
        try {
          atomicCommit(dir, base, [
            { name: '方案-' + base + '.md', content: planText },
            { name: '验收-' + base + '.md', content: checklistText },
          ], undefined, { pathContext: context.pathContext })
        } catch (error) {
          throw new Error('save_plan: 落盘失败：' + (error instanceof Error ? error.message : String(error)))
        }
        return { paths: [planFile, checkFile] }
      },
    }
  }

  function defineSaveProbe() {
    return {
      name: 'save_probe',
       description: '写入只读探查结果。fileMap、focusAreas、exclusions、background 四个数组必填，按 JSON 序列化计总量最多 20000 字；evidence 可选，非空时正文按证据报告形态渲染（标题『探查证据报告』＋证据节），否则渲染线索形态；落盘文件名统一为『线索-』前缀。字段格式和单项上限见参数说明；返回文件路径。',
      parameters: {
        type: 'object',
        properties: {
          fileMap: {
            type: 'array',
             description: `相关文件列表（最多 ${PROBE_LIMITS.maxEntries.fileMap} 项）`,
            items: {
              type: 'object',
              properties: {
                 path: { type: 'string', description: `现有文件路径（相对路径按工作区解析，最多 ${PROBE_LIMITS.maxPathLen} 字）` },
                 relation: { type: 'string', description: `文件与任务的关系（最多 ${PROBE_LIMITS.maxRelationLen} 字）` },
              },
              required: ['path', 'relation'],
              additionalProperties: false,
            },
          },
          focusAreas: {
            type: 'array',
             description: `重点区域列表（最多 ${PROBE_LIMITS.maxEntries.focusAreas} 项）`,
            items: {
              type: 'object',
              properties: {
                 path: { type: 'string', description: `现有文件路径（相对路径按工作区解析，最多 ${PROBE_LIMITS.maxPathLen} 字）` },
                 range: { type: 'string', description: `可选行号范围（最多 ${PROBE_LIMITS.maxRangeLen} 字）${RANGE_FORMAT_HINT}` },
                 note: { type: 'string', description: `重点和补查方向（最多 ${PROBE_LIMITS.maxNoteLen} 字）` },
              },
              required: ['path', 'note'],
              additionalProperties: false,
            },
          },
          exclusions: {
            type: 'array',
             description: `排除项列表（最多 ${PROBE_LIMITS.maxEntries.exclusions} 项；scope 可为概念边界，无须对应现有路径）`,
            items: {
              type: 'object',
              properties: {
                 scope: { type: 'string', description: '可选排除范围' },
                 note: { type: 'string', description: `排除原因（最多 ${PROBE_LIMITS.maxNoteLen} 字）` },
              },
              required: ['note'],
              additionalProperties: false,
            },
          },
          background: {
            type: 'array',
             description: `背景与意图列表（最多 ${PROBE_LIMITS.maxEntries.background} 项）`,
            items: {
              type: 'object',
              properties: {
                 topic: { type: 'string', description: `背景主题（最多 ${PROBE_LIMITS.maxTopicLen} 字）` },
                 detail: { type: 'string', description: `背景或用户意图（最多 ${PROBE_LIMITS.maxDetailLen} 字）` },
              },
              required: ['topic', 'detail'],
              additionalProperties: false,
            },
          },
          evidence: {
            type: 'array',
             description: `可选证据列表（最多 ${PROBE_LIMITS.maxEvidenceEntries} 项，按 JSON 序列化计总量最多 ${PROBE_LIMITS.maxEvidenceTotalChars} 字）；非空时正文按证据报告形态渲染；落盘文件名仍为『线索-』前缀。每项 path 必须存在，并至少填写 line、value、text 之一。`,
            items: {
              type: 'object',
              properties: {
                 path: { type: 'string', description: `现有被核实文件路径（相对路径按工作区解析，最多 ${PROBE_LIMITS.maxPathLen} 字）` },
                 line: { type: 'string', description: `可选行号（最多 ${PROBE_LIMITS.maxEvidenceLineLen} 字）；${LINE_FORMAT_HINT}` },
                 value: { type: 'string', description: `可选核实值（最多 ${PROBE_LIMITS.maxEvidenceValueLen} 字）` },
                 text: { type: 'string', description: `可选原文摘录（最多 ${PROBE_LIMITS.maxEvidenceTextLen} 字）` },
                 note: { type: 'string', description: `可选备注（最多 ${PROBE_LIMITS.maxEvidenceNoteLen} 字）` },
              },
              required: ['path'],
              additionalProperties: false,
            },
          },
           taskName: { type: 'string', description: `可选任务短名（最多 ${PROBE_LIMITS.maxTaskNameLen} 字；不要传路径）` },
        },
        required: ['fileMap', 'focusAreas', 'exclusions', 'background'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
          additionalProperties: false,
        },
        render(args, value) {
          return renderSaveProbe(value, Array.isArray(args.evidence) && args.evidence.length > 0)
        },
      },
      timeoutMs: 30000,
      async execute(args, exec) {
        // 先仅读取 cwd 并完成全部参数/路径校验，避免非法调用消耗工件 base 序号。
        const probeCwd = cwdOf(exec)
        const probePathContext = probeCwd === '' ? undefined : pathContextOf(probeCwd, getPathContext)
        const invalid = validateProbe(args, probeCwd, probePathContext)
        if (invalid !== null) throw new Error(invalid)
        const context = resolveSaveContext(args, exec, savePlanDir, probeCwd, () => probePathContext)
        const { cwd, sessionTag, dir, base } = context
        if (cwd === '') throw new Error('save_probe: 会话缺少工作区路径，无法落盘')
        if (sessionTag === '') throw new Error('save_probe: 会话缺少有效标识，无法隔离落盘事务')
        const fileName = `线索-${base}.md`
        try {
          atomicCommit(dir, base, [{ name: fileName, content: renderProbeMarkdown(args) }], undefined, { pathContext: context.pathContext })
        } catch (error) {
          throw new Error(`save_probe: 落盘失败：${error instanceof Error ? error.message : String(error)}`)
        }
        return { path: join(dir, fileName) }
      },
    }
  }

  return { defineSavePlan, defineSaveProbe }
}
