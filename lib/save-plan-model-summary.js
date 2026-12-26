// save_plan 模型直通摘要：把 normalizeSpec 的 model 适配成 parseTaskDocument 的产出形状。
// 汇总本体（buildSummary/summarizeFileRecord）只保留在 lib/save-plan-validation.js 一份，
// 本模块由该文件注入本体后复用，绝不复制第二份汇总逻辑；校验入口的导出面因此仍是七项。
// 调用约定：先加载 lib/save-plan-validation.js（它在本模块注册汇总本体），再调 buildSummaryFromModel。
import { OPERATION_LABELS } from './save-plan-spec.js'
import { parseCheckRefs, parseDependencies, parseResources, pathKey } from './save-plan-shared-checks.js'

// 判定 spec 模型（normalizeSpec 产物）：解析产物一定带 isPlan 布尔与本卷 document，模型没有。
function isModelSpec(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.prototype.hasOwnProperty.call(value, 'tasks') && Array.isArray(value.tasks)
    && Array.isArray(value.checks)
    && !Object.prototype.hasOwnProperty.call(value, 'isPlan')
}

// 单行化与渲染层同口径（lib/save-plan-render.js textOf）：换行压成空格再 trim。
// 适配器必须用同一口径，否则摘要里的原始换行会让 model 路径与「渲染两卷后解析」不等。
function parsedText(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[\r\n]+/g, ' ').trim()
}

function parsedTextList(value) {
  return Array.isArray(value) ? value.map(parsedText) : []
}

function parsedOperationLabel(operation) {
  const label = OPERATION_LABELS[parsedText(operation)]
  return label === undefined ? '' : label
}

// 文件记录按渲染口径重建：主/关联/收尾角色决定字段名，操作决定出现哪些定位字段。
function adaptModelFileRecords(files, fallbackRole, isPlan) {
  const records = []
  for (const rawFile of Array.isArray(files) ? files : []) {
    const file = rawFile !== null && typeof rawFile === 'object' ? rawFile : {}
    const operation = parsedText(file.operation)
    const role = fallbackRole === 'closure' ? 'closure' : parsedText(file.role) === 'main' ? 'main' : 'related'
    const record = {
      path: parsedText(file.path),
      role,
      operations: [parsedOperationLabel(operation)],
      sourceEncodings: isPlan === true && operation === 'modify' ? [parsedText(file.encoding)] : [],
      points: []
    }
    for (const rawPoint of Array.isArray(file.points) ? file.points : []) {
      const point = rawPoint !== null && typeof rawPoint === 'object' ? rawPoint : {}
      const acceptance = point.acceptance !== null && typeof point.acceptance === 'object' ? point.acceptance : {}
      if (isPlan === true) {
        record.points.push({
          id: parsedText(point.id),
          locations: operation === 'modify' ? [parsedText(point.location)] : [],
          anchors: operation === 'modify' ? [parsedText(point.anchor)] : [],
          actions: [parsedText(point.action)],
          sources: operation === 'generate' ? parsedTextList(point.generationSources) : [],
          commands: operation === 'generate' ? [parsedText(point.generationCommand)] : [],
          outputs: operation === 'generate' ? parsedTextList(point.generationOutputs) : []
        })
      } else {
        record.points.push({
          id: parsedText(point.id),
          locations: [parsedText(acceptance.location)],
          expectations: parsedTextList(acceptance.expectations)
        })
      }
    }
    records.push(record)
  }
  return records
}

function fileKeysOfRecords(records) {
  return new Set(records.map((record) => pathKey(record.path)))
}

function fileSetOfRecords(records) {
  return new Set(records.map((record) => record.path))
}

function splitMainAndRelated(records) {
  const mainFiles = []
  const relatedFiles = []
  for (const record of records) {
    if (record.role === 'main') mainFiles.push(record.path)
    else if (record.role === 'related') relatedFiles.push(record.path)
  }
  return { mainFiles, relatedFiles }
}

// 渲染口径：依赖与收尾依赖按任务 id 升序写成 [任务N]，空则「无」。
function taskRefText(ids) {
  return ids.length === 0 ? '无' : ids.map((id) => '[任务' + id + ']').join('、')
}

// 渲染口径：独占资源为空串时不出现该行，出现时恰好一条；resourceIds 再由 parseResources 解析。
function resourceFieldsOf(value) {
  const text = parsedText(value)
  const resources = text === '' ? [] : [text]
  return { resources, resourceIds: resources.length === 1 ? parseResources(resources[0]).ids : [] }
}

// 正式验收：模型已解析成 { ids, labels }，渲染成「[检查N]、[检查M]」后再走同一解析器取回 id。
function formalAcceptanceOf(acceptance) {
  const labels = acceptance !== null && typeof acceptance === 'object' && Array.isArray(acceptance.labels) ? acceptance.labels : []
  return labels.map(parsedText).filter((label) => label !== '').join('、')
}

// 把 normalizeSpec 的 model 适配成 parseTaskDocument 的两卷产出形状（字段名与解析器一致），
// 使 buildSummary/summarizeFileRecord 无需第二份实现即可复用。
function adaptModelToParsed(model) {
  const source = model !== null && typeof model === 'object' ? model : {}
  const modelTasks = Array.isArray(source.tasks) ? source.tasks : []
  const modelChecks = Array.isArray(source.checks) ? source.checks : []
  const taskIds = []
  const planTasks = []
  const checklistTasks = []
  for (const rawTask of modelTasks) {
    const task = rawTask !== null && typeof rawTask === 'object' ? rawTask : {}
    const id = Number(task.id)
    const dependsOn = (Array.isArray(task.dependsOn) ? task.dependsOn : [])
      .map(Number).filter((value) => Number.isInteger(value)).sort((left, right) => left - right)
    const dependencyText = taskRefText(dependsOn)
    const planRecords = adaptModelFileRecords(task.files, 'task', true)
    const planFiles = splitMainAndRelated(planRecords)
    const modifications = []
    for (const record of planRecords) for (const point of record.points) modifications.push(...point.actions)
    const planResources = resourceFieldsOf(task.resources)
    taskIds.push(id)
    planTasks.push({
      kind: 'task',
      id,
      title: parsedText(task.title),
      mainFiles: planFiles.mainFiles,
      relatedFiles: planFiles.relatedFiles,
      files: planRecords,
      fileKeys: fileKeysOfRecords(planRecords),
      fileSet: fileSetOfRecords(planRecords),
      groups: [parsedText(task.group)],
      dependencyFields: [dependencyText],
      dependencies: parseDependencies(dependencyText).ids,
      dependencyReasons: [dependsOn.length === 0 ? '无' : parsedText(task.dependencyReason)],
      groupReasons: [parsedText(task.groupReason) === '' ? '无' : parsedText(task.groupReason)],
      modifications,
      selfChecks: parsedTextList(task.selfChecks),
      resources: planResources.resources,
      resourceIds: planResources.resourceIds,
      expectations: [],
      prohibitions: [],
      formalAcceptance: [],
      checkRefs: []
    })
    const checkRecords = adaptModelFileRecords(task.files, 'task', false)
    const checkFiles = splitMainAndRelated(checkRecords)
    const acceptanceText = formalAcceptanceOf(task.formalAcceptance)
    checklistTasks.push({
      kind: 'task',
      id,
      title: parsedText(task.title),
      mainFiles: checkFiles.mainFiles,
      relatedFiles: checkFiles.relatedFiles,
      files: checkRecords,
      fileKeys: fileKeysOfRecords(checkRecords),
      fileSet: fileSetOfRecords(checkRecords),
      groups: [],
      dependencyFields: [],
      dependencies: [],
      dependencyReasons: [],
      groupReasons: [],
      modifications: [],
      selfChecks: [],
      resources: [],
      resourceIds: [],
      expectations: parsedTextList(task.expectations),
      prohibitions: parsedTextList(task.prohibitions),
      formalAcceptance: [acceptanceText],
      checkRefs: parseCheckRefs(acceptanceText).ids
    })
  }
  const checks = []
  for (let index = 0; index < modelChecks.length; index += 1) {
    const check = modelChecks[index] !== null && typeof modelChecks[index] === 'object' ? modelChecks[index] : {}
    const checkResources = resourceFieldsOf(check.resources)
    checks.push({
      kind: 'check',
      id: Number(check.id) || index + 1,
      title: parsedText(check.title),
      reviewGroups: [parsedText(check.reviewGroup)],
      evidenceModes: [parsedText(check.evidenceMode)],
      workdirs: [parsedText(check.workdir)],
      checks: parsedTextList(check.checks),
      evidence: parsedTextList(check.evidence),
      resources: checkResources.resources,
      resourceIds: checkResources.resourceIds,
      checkRefs: [],
      coverageTasks: [],
      coverageClosure: false,
      coverageGlobal: false
    })
  }
  const checkById = new Map(checks.map((check) => [check.id, check]))
  // 与 validateChecks 的 attachRefs 同口径：任务→覆盖任务，收尾/全局→对应覆盖位。
  const attachCoverage = (ids, owner, taskId) => {
    for (const id of ids) {
      const check = checkById.get(id)
      if (check === undefined) continue
      if (owner === 'task') check.coverageTasks.push(taskId)
      else if (owner === 'closure') check.coverageClosure = true
      else if (owner === 'global') check.coverageGlobal = true
    }
  }
  for (let index = 0; index < checklistTasks.length; index += 1) {
    attachCoverage(checklistTasks[index].checkRefs, 'task', checklistTasks[index].id)
  }
  const closureSource = source.closure !== null && typeof source.closure === 'object' ? source.closure : null
  let planClosure = null
  let checklistClosure = null
  if (closureSource !== null) {
    const planClosureDependencyText = taskRefText(taskIds.slice().sort((left, right) => left - right))
    const planClosureRecords = adaptModelFileRecords(closureSource.files, 'closure', true)
    const planClosureResources = resourceFieldsOf(closureSource.resources)
    planClosure = {
      kind: 'closure',
      closureFiles: planClosureRecords.map((record) => record.path),
      files: planClosureRecords,
      fileKeys: fileKeysOfRecords(planClosureRecords),
      fileSet: fileSetOfRecords(planClosureRecords),
      closureDependencies: [planClosureDependencyText],
      dependencies: parseDependencies(planClosureDependencyText).ids,
      closureActions: parsedTextList(closureSource.actions),
      selfChecks: parsedTextList(closureSource.selfChecks),
      resources: planClosureResources.resources,
      resourceIds: planClosureResources.resourceIds,
      expectations: [],
      prohibitions: [],
      formalAcceptance: [],
      checkRefs: []
    }
    const closureRecords = adaptModelFileRecords(closureSource.files, 'closure', false)
    const closureAcceptanceText = formalAcceptanceOf(closureSource.formalAcceptance)
    checklistClosure = {
      kind: 'closure',
      closureFiles: closureRecords.map((record) => record.path),
      files: closureRecords,
      fileKeys: fileKeysOfRecords(closureRecords),
      fileSet: fileSetOfRecords(closureRecords),
      closureDependencies: [],
      dependencies: [],
      closureActions: [],
      selfChecks: [],
      resources: [],
      resourceIds: [],
      expectations: parsedTextList(closureSource.expectations),
      prohibitions: parsedTextList(closureSource.prohibitions),
      formalAcceptance: [closureAcceptanceText],
      checkRefs: parseCheckRefs(closureAcceptanceText).ids
    }
    attachCoverage(checklistClosure.checkRefs, 'closure', null)
  }
  const globalSource = source.globalAcceptance !== null && typeof source.globalAcceptance === 'object' ? source.globalAcceptance : null
  let global = null
  if (globalSource !== null) {
    const globalAcceptanceText = formalAcceptanceOf(globalSource.formalAcceptance)
    global = {
      kind: 'global',
      expectations: parsedTextList(globalSource.expectations),
      prohibitions: parsedTextList(globalSource.prohibitions),
      formalAcceptance: [globalAcceptanceText],
      checkRefs: parseCheckRefs(globalAcceptanceText).ids
    }
    attachCoverage(global.checkRefs, 'global', null)
  }
  for (const check of checks) check.coverageTasks = Array.from(new Set(check.coverageTasks)).sort((left, right) => left - right)
  return {
    plan: {
      document: 'plan',
      isPlan: true,
      instruction: parsedText(source.dispatchNote),
      tasks: planTasks,
      closure: planClosure,
      checks: [],
      global: null,
      diagnostics: []
    },
    checklist: {
      document: 'checklist',
      isPlan: false,
      instruction: parsedText(source.reviewNote),
      tasks: checklistTasks,
      closure: checklistClosure,
      checks,
      global,
      diagnostics: []
    }
  }
}

// 汇总本体由 lib/save-plan-validation.js 在模块初始化时注入（全仓唯一一份 buildSummary）。
let summaryBuilder = null

function bindSummaryBuilder(builder) {
  summaryBuilder = typeof builder === 'function' ? builder : null
}

// 模型直通摘要入口：先适配成解析形状，再交给注入的同一份 buildSummary 本体。
function buildSummaryFromModel(model) {
  if (typeof summaryBuilder !== 'function') throw new TypeError('buildSummaryFromModel: 汇总本体未注入，请先加载 lib/save-plan-validation.js')
  const adapted = adaptModelToParsed(model)
  return summaryBuilder(adapted.plan, adapted.checklist)
}

export { adaptModelToParsed, bindSummaryBuilder, buildSummaryFromModel, isModelSpec }
