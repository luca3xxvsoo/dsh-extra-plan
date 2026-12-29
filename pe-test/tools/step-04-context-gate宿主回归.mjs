// step-04-context-gate宿主回归.mjs
// 本脚本只使用当前安装宿主包、公共 ctx.agents.create/resume、受控 adapter 与工作区 JSONL。
// 受控 adapter 属于测试夹具，不代表真实 provider；真实 provider/生产/GUI/HUMAN 明确 NOT-RUN。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createIsolatedEnv, makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { createPathContext } from '../../lib/path-policy.js'
import { registerHostDeps } from '../_shared/host-deps.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'
import { recordTestAnomaly } from '../_shared/test-output.mjs'

enterTestCli(import.meta.url, { host: true })



const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..', '..')
const PLUGIN_PATH = join(ROOT, 'index.js')
const GATE_PATH = join(ROOT, 'lib', 'gate-decisions.js')
const ASSEMBLY_PATH = join(ROOT, 'lib', 'assembly-presentation.js')
const AUTHOR_SOURCE_PATH = join(ROOT, 'assets', 'presets', 'extra-plan', 'agent.cordis.yml')
const INSTALL_ROOT_RAW = typeof process.env.DSH_INSTALL_ROOT === 'string' && process.env.DSH_INSTALL_ROOT.trim() !== '' ? process.env.DSH_INSTALL_ROOT.trim() : null
const CONTEXT_GATE_FIXTURE_TEXT = Object.freeze({
  agents: '# context-gate fixture\nfixture baseline instructions\n',
  // dsh-doc 是唯一创造类技能夹具；agent-experience / ordinary-skill 是两项普通技能，不归创造类。
  currentDshDoc: '---\nname: dsh-doc\ndescription: rc2 current creative fixture skill\n---\nrc2 current creative skill body\n',
  currentAgentExperience: '---\nname: agent-experience\ndescription: rc2 current ordinary fixture skill\n---\nrc2 current ordinary skill body\n',
  currentOrdinarySkill: '---\nname: ordinary-skill\ndescription: rc2 current ordinary fixture skill\n---\nrc2 current ordinary skill body\n'
})

const CONTEXT_ENV_KEYS = Object.freeze(['DSH_HOME', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CACHE_HOME', 'DSH_EXTRA_PLAN_CAPTURE_DIR', 'DSH_EXTRA_PLAN_REPORT_DIR', 'TEMP', 'TMP', 'TMPDIR', 'DSH_PROFILE', 'DSH_EXTRA_PLAN_CONFIG_PATH'])

let pass = 0
let fail = 0
let incomplete = 0
let root
let controlled
let registration
let handle
let trace = []
let durableMessages = []
let durableEvents = []
let publicationState
function check(label, condition, detail = '') {
  if (condition) { pass += 1; console.log('PASS  ' + label) }
  else {
    fail += 1
    const legacy = 'FAIL  ' + label + (detail === '' ? '' : '：' + detail)
    recordTestAnomaly('FAIL', label, detail, { legacy })
    console.log(legacy)
  }
}
function incompleteCheck(label, detail) {
  incomplete += 1
  const legacy = 'INCOMPLETE  ' + label + '：' + detail
  recordTestAnomaly('INCOMPLETE', label, detail, { legacy })
  console.log(legacy)
}
function sourceKind(message) {
  return message !== null && typeof message === 'object' && message.source !== null && typeof message.source === 'object' ? message.source.kind : undefined
}
function messageKinds(messages) {
  return Array.isArray(messages) ? messages.map(sourceKind).filter((kind) => typeof kind === 'string') : []
}
function countKinds(messages, kinds) {
  return messageKinds(messages).filter((kind) => kinds.includes(kind)).length
}
function safeCopy(value) {
  try { return JSON.parse(JSON.stringify(value)) } catch { return null }
}
const CONTEXT_PUBLICATION_KINDS = Object.freeze(['agent-instructions', 'skill-catalog'])
const CONTEXT_GATE_PROMPTS = Object.freeze({
  first: 'first fixture prompt',
  second: 'second fixture prompt',
  toolBoundary: 'tool boundary fixture prompt',
  stableL1: 'stable L fixture prompt 1',
  stableL2: 'stable L fixture prompt 2'
})
function userMessagePublicationRecords(events) {
  if (!Array.isArray(events)) return []
  return events.flatMap((event) => {
    if (event === null || typeof event !== 'object' || event.type !== 'user/message') return []
    const message = event.data !== null && typeof event.data === 'object' ? event.data : null
    return [{
      seq: Number.isInteger(event.seq) && event.seq >= 0 ? event.seq : null,
      id: typeof message?.id === 'string' && message.id !== '' ? message.id : null,
      kind: typeof message?.source?.kind === 'string' && message.source.kind !== '' ? message.source.kind : null,
      surfaceOp: event.surfaceOp === undefined ? 'append' : safeCopy(event.surfaceOp),
      source: safeCopy(message?.source ?? null),
      content: safeCopy(message?.content ?? null)
    }]
  })
}
function evaluateBootstrapPublicationBoundary(events, toolCalls) {
  const toolCallSeqs = (Array.isArray(toolCalls) ? toolCalls : []).map((event) => event?.seq).filter(Number.isInteger)
  const boundarySeq = toolCallSeqs.length > 0 ? Math.min(...toolCallSeqs) : null
  const fRecords = userMessagePublicationRecords(events)
  const allSeqsInteger = fRecords.length > 0 && fRecords.every((record) => Number.isInteger(record.seq))
  const violations = allSeqsInteger ? fRecords.filter((record) => record.seq < boundarySeq && CONTEXT_PUBLICATION_KINDS.includes(record.kind)) : []
  return { ok: Number.isFinite(boundarySeq) && allSeqsInteger && violations.length === 0, boundarySeq, fRecordCount: fRecords.length, violations }
}
function evaluatePublicationAssertions(requests, expectedSeries, expectedTotals) {
  const rows = Array.isArray(requests) ? requests : []
  const isMissingValue = (value) => value === null || value === undefined
  const hasRealAnomalies = (request) => {
    const modelAnomalies = request?.publicationIndex?.model?.anomalies
    const durableAnomalies = request?.publicationIndex?.durable?.anomalies
    return (Array.isArray(modelAnomalies) && modelAnomalies.length > 0) || (Array.isArray(durableAnomalies) && durableAnomalies.length > 0)
  }
  const hasMissingPublicationData = (request) => {
    const model = request?.publicationIndex?.model
    const durable = request?.publicationIndex?.durable
    return isMissingValue(model?.newIdCounts) || isMissingValue(model?.newIdTotal) || isMissingValue(durable?.newDurableCounts) || isMissingValue(durable?.newDurableTotal) || isMissingValue(durable?.all) || isMissingValue(durable?.newDurable)
  }
  const rowClasses = rows.map((request) => {
    const status = request?.publicationIndex?.status
    if (status === 'FAIL' || hasRealAnomalies(request)) return 'DETERMINABLE_FAIL'
    if (status === 'INCOMPLETE' || hasMissingPublicationData(request)) return 'INCOMPLETE'
    if (status === 'PASS') return 'PASS'
    return 'DETERMINABLE_FAIL'
  })
  const hasIncomplete = rowClasses.includes('INCOMPLETE')
  const requestShapeOk = Array.isArray(requests) && rows.length === 6
  const expectedValid = Array.isArray(expectedSeries) && expectedSeries.length === 6 && Array.isArray(expectedTotals) && expectedTotals.length === 6
  const newIdSeries = CONTEXT_PUBLICATION_KINDS.map((_, kindIndex) => rows.map((request) => request?.publicationIndex?.model?.newIdCounts?.[kindIndex]))
  const newDurableSeries = CONTEXT_PUBLICATION_KINDS.map((_, kindIndex) => rows.map((request) => request?.publicationIndex?.durable?.newDurableCounts?.[kindIndex]))
  const newIdTotals = rows.map((request) => countTotal(request?.publicationIndex?.model?.newIdCounts))
  const newDurableTotals = rows.map((request) => countTotal(request?.publicationIndex?.durable?.newDurableCounts))
  const undetermined = (rowIndex, value) => rowClasses[rowIndex] === 'INCOMPLETE' && isMissingValue(value)
  const seriesViolations = (series, expected) => rows.flatMap((_, rowIndex) => undetermined(rowIndex, series[rowIndex]) || series[rowIndex] === expected[rowIndex] ? [] : [rowIndex])
  const rowsUnique = (records) => Array.isArray(records) && records.every(isPublicationRecordValid) && new Set(records.map((record) => record.id)).size === records.length && new Set(records.map((record) => record.seq)).size === records.length
  const uniquenessViolations = rows.flatMap((request, rowIndex) => {
    const rowClass = rowClasses[rowIndex]
    const publicationIndex = request?.publicationIndex
    if (rowClass === 'PASS') return publicationIndex?.status === 'PASS' && rowsUnique(publicationIndex?.durable?.all) && rowsUnique(publicationIndex?.durable?.newDurable) ? [] : [rowIndex]
    if (rowClass === 'INCOMPLETE') return [publicationIndex?.durable?.all, publicationIndex?.durable?.newDurable].some((records) => Array.isArray(records) && records.length > 0 && !rowsUnique(records)) ? [rowIndex] : []
    return [rowIndex]
  })
  const crossCheckViolations = rows.flatMap((request, rowIndex) => {
    const rowClass = rowClasses[rowIndex]
    const publicationIndex = request?.publicationIndex
    const crossCheck = publicationIndex?.crossCheck
    if (publicationIndex?.status === 'FAIL' || hasRealAnomalies(request) || crossCheck?.status === 'FAIL') return [rowIndex]
    if (rowClass === 'INCOMPLETE') {
      if (isMissingValue(crossCheck)) return []
      if (Array.isArray(crossCheck)) return crossCheck.length === 0 ? [] : [rowIndex]
      if (typeof crossCheck !== 'object') return [rowIndex]
      const crossStatus = crossCheck.status
      if (crossStatus === 'INCOMPLETE' || isMissingValue(crossStatus)) return []
      return crossStatus === 'PASS' && crossCheck.ok === true ? [] : [rowIndex]
    }
    return crossCheck?.ok === true ? [] : [rowIndex]
  })
  const makeAssertion = (id, label, violations, observed = {}) => {
    const forcedFailure = !requestShapeOk || !expectedValid
    const status = forcedFailure || violations.length > 0 ? 'FAIL' : hasIncomplete ? 'DEFER_INCOMPLETE' : 'PASS'
    const detail = status === 'FAIL' ? JSON.stringify(forcedFailure ? { reason: '请求数或期望序列不满足原六请求门槛', requestCount: rows.length, violations } : { rows: violations, ...observed }) : ''
    return { id, label, status, violations, detail }
  }
  const assertions = [
    makeAssertion('new-id-agent-instructions', '新增agent-instructions ID计数精确为 [0,0,0,1,0,0]', seriesViolations(newIdSeries[0], expectedSeries), { observed: newIdSeries[0], expected: expectedSeries }),
    makeAssertion('new-id-skill-catalog', '新增skill-catalog ID计数精确为 [0,0,0,1,0,0]', seriesViolations(newIdSeries[1], expectedSeries), { observed: newIdSeries[1], expected: expectedSeries }),
    makeAssertion('new-durable-agent-instructions', '新增agent-instructions durable发布计数精确为 [0,0,0,1,0,0]', seriesViolations(newDurableSeries[0], expectedSeries), { observed: newDurableSeries[0], expected: expectedSeries }),
    makeAssertion('new-durable-skill-catalog', '新增skill-catalog durable发布计数精确为 [0,0,0,1,0,0]', seriesViolations(newDurableSeries[1], expectedSeries), { observed: newDurableSeries[1], expected: expectedSeries }),
    makeAssertion('new-id-total', '新增ID合计精确为 [0,0,0,2,0,0]', seriesViolations(newIdTotals, expectedTotals), { observed: newIdTotals, expected: expectedTotals }),
    makeAssertion('new-durable-total', '新增durable发布合计精确为 [0,0,0,2,0,0]', seriesViolations(newDurableTotals, expectedTotals), { observed: newDurableTotals, expected: expectedTotals }),
    makeAssertion('publication-index-unique', '六请求publication索引及新增元数据ID/seq均唯一', uniquenessViolations),
    makeAssertion('model-durable-cross-check', '模型新增与durable发布双向按ID/指纹对应', crossCheckViolations)
  ]
  return { requestCount: rows.length, hasIncomplete, rowClasses, hasDeterminableFailure: assertions.some((assertion) => assertion.status === 'FAIL'), assertions }
}
function rawContextMessageMetadata(messages) {
  if (!Array.isArray(messages)) return []
  return messages.filter((message) => CONTEXT_PUBLICATION_KINDS.includes(sourceKind(message))).map((message) => ({
    id: typeof message?.id === 'string' && message.id !== '' ? message.id : null,
    kind: sourceKind(message),
    source: safeCopy(message?.source ?? null),
    content: safeCopy(message?.content ?? null)
  }))
}
function publicationMetadata(record) {
  return { seq: record.seq, id: record.id, kind: record.kind, surfaceOp: safeCopy(record.surfaceOp), source: safeCopy(record.source ?? null), content: safeCopy(record.content ?? null) }
}
function contextRecordSignature(record) {
  return JSON.stringify({ kind: record?.kind ?? null, source: record?.source ?? null, content: record?.content ?? null })
}
function isPublicationRecordValid(record) {
  return record !== null && typeof record === 'object' && Number.isInteger(record.seq) && record.seq >= 0 && typeof record.id === 'string' && record.id !== '' && typeof record.kind === 'string' && record.kind !== ''
}
function publicationSignature(record) {
  return contextRecordSignature(record)
}
function publicationAnomalies(records) {
  const reasons = new Set()
  const ids = new Set()
  const seqs = new Set()
  const contentIds = new Map()
  for (const record of Array.isArray(records) ? records : []) {
    if (!isPublicationRecordValid(record)) { reasons.add('missing-id-or-seq'); continue }
    if (ids.has(record.id)) reasons.add('duplicate-id')
    if (seqs.has(record.seq)) reasons.add('duplicate-seq')
    const contentKey = publicationSignature(record)
    const previousId = contentIds.get(contentKey)
    if (previousId !== undefined && previousId !== record.id) { reasons.add('same-content-new-id'); reasons.add('duplicate-signature') }
    if (previousId === undefined) contentIds.set(contentKey, record.id)
    ids.add(record.id)
    seqs.add(record.seq)
  }
  return [...reasons]
}
function createPublicationState() {
  return { seenSeqs: new Set(), seenIds: new Set(), seenSignatures: new Set(), recordsBySeq: new Map(), recordsById: new Map() }
}
function observationStatus(missing, anomalies) {
  const consistency = (Array.isArray(anomalies) ? anomalies : []).filter((reason) => !['missing-id-or-seq', 'missing-publication-snapshot'].includes(reason))
  if (consistency.length > 0) return 'FAIL'
  if (Array.isArray(missing) && missing.length > 0) return 'INCOMPLETE'
  return 'PASS'
}
function markObservationIncomplete(observation, reason) {
  if (!Array.isArray(observation.missing)) observation.missing = []
  if (!observation.missing.includes(reason)) observation.missing.push(reason)
  observation.complete = false
  observation.status = observationStatus(observation.missing, observation.anomalies)
  return observation
}
function observePublicationRecords(records, state) {
  const missing = []
  if (!Array.isArray(records)) missing.push('missing-publication-snapshot')
  const candidates = (Array.isArray(records) ? records : []).filter((record) => CONTEXT_PUBLICATION_KINDS.includes(record?.kind))
  const invalid = candidates.filter((record) => !isPublicationRecordValid(record))
  if (invalid.length > 0) missing.push('missing-id-or-seq')
  const target = candidates.filter((record) => isPublicationRecordValid(record))
  const replayed = target.filter((record) => state.seenSeqs.has(record.seq))
  const newDurable = target.filter((record) => !state.seenSeqs.has(record.seq))
  const newIds = newDurable.filter((record) => !state.seenIds.has(record.id))
  const batchAnomalies = publicationAnomalies(target)
  const historicalAnomalies = []
  for (const record of target) {
    const signature = publicationSignature(record)
    const previousSeq = state.recordsBySeq.get(record.seq)
    if (previousSeq !== undefined && (previousSeq.id !== record.id || publicationSignature(previousSeq) !== signature)) historicalAnomalies.push('same-seq-rewritten')
    const previousId = state.recordsById.get(record.id)
    if (previousId !== undefined) {
      if (previousId.seq !== record.seq) historicalAnomalies.push('same-id-new-seq')
      if (publicationSignature(previousId) !== signature) historicalAnomalies.push('historical-id-changed')
    }
    if (newDurable.includes(record) && state.seenSignatures.has(signature)) historicalAnomalies.push('duplicate-signature')
  }
  for (const record of target) {
    if (!state.recordsBySeq.has(record.seq)) state.recordsBySeq.set(record.seq, safeCopy(record))
    if (!state.recordsById.has(record.id)) state.recordsById.set(record.id, safeCopy(record))
    state.seenSeqs.add(record.seq)
    state.seenIds.add(record.id)
    state.seenSignatures.add(publicationSignature(record))
  }
  const invalidAnomalies = publicationAnomalies(invalid)
  const anomalies = [...new Set([...invalidAnomalies, ...batchAnomalies, ...historicalAnomalies])]
  return {
    candidates,
    target,
    replayed,
    newDurable,
    newIds,
    anomalies,
    missing: [...new Set(missing)],
    complete: missing.length === 0,
    status: observationStatus(missing, anomalies),
    diagnostics: { invalid: invalidAnomalies, batch: batchAnomalies, historical: [...new Set(historicalAnomalies)], all: anomalies }
  }
}
function createModelState() {
  return { seenIds: new Set(), recordsById: new Map(), recordsBySignature: new Map() }
}
function isModelRecordValid(record) {
  return record !== null && typeof record === 'object' && typeof record.id === 'string' && record.id !== '' && typeof record.kind === 'string' && record.kind !== ''
}
function observeRawContextMessages(records, state) {
  const missing = []
  if (!Array.isArray(records)) missing.push('missing-model-snapshot')
  const candidates = Array.isArray(records) ? records.filter((record) => CONTEXT_PUBLICATION_KINDS.includes(record?.kind)) : []
  const invalid = candidates.filter((record) => !isModelRecordValid(record))
  if (invalid.length > 0) missing.push('missing-id')
  const target = candidates.filter((record) => isModelRecordValid(record))
  const currentIds = new Set()
  const replayed = []
  const newIds = []
  const anomalies = []
  for (const record of target) {
    if (currentIds.has(record.id)) anomalies.push('duplicate-id')
    const signature = contextRecordSignature(record)
    const previousId = state.recordsById.get(record.id)
    if (previousId !== undefined && previousId.signature !== signature) anomalies.push('historical-id-changed')
    const previousSignature = state.recordsBySignature.get(signature)
    if (previousSignature !== undefined && previousSignature.id !== record.id) anomalies.push('same-content-new-id')
    if (state.seenIds.has(record.id)) replayed.push(record)
    else newIds.push(record)
    currentIds.add(record.id)
  }
  for (const record of target) {
    const signature = contextRecordSignature(record)
    if (!state.recordsById.has(record.id)) state.recordsById.set(record.id, { signature, record: safeCopy(record) })
    if (!state.recordsBySignature.has(signature)) state.recordsBySignature.set(signature, { id: record.id, record: safeCopy(record) })
    state.seenIds.add(record.id)
  }
  const uniqueAnomalies = [...new Set(anomalies)]
  return {
    all: target,
    replayed,
    newIds,
    anomalies: uniqueAnomalies,
    missing: [...new Set(missing)],
    complete: missing.length === 0,
    status: observationStatus(missing, uniqueAnomalies),
    diagnostics: { invalid: invalid.map(() => 'missing-id'), historical: uniqueAnomalies.filter((reason) => reason === 'historical-id-changed'), all: uniqueAnomalies }
  }
}
function compareModelAndDurable(modelRecords, durableRecords) {
  if (!Array.isArray(modelRecords) || !Array.isArray(durableRecords)) return { ok: false, status: 'INCOMPLETE', missing: ['model-or-durable-new-records'], missingModelIds: [], missingDurableIds: [], mismatched: [] }
  const modelById = new Map(modelRecords.map((record) => [record.id, record]))
  const durableById = new Map(durableRecords.map((record) => [record.id, record]))
  const missingDurableIds = [...modelById.keys()].filter((id) => !durableById.has(id))
  const missingModelIds = [...durableById.keys()].filter((id) => !modelById.has(id))
  const mismatched = [...modelById.keys()].filter((id) => durableById.has(id) && contextRecordSignature(modelById.get(id)) !== contextRecordSignature(durableById.get(id)))
  const ok = missingDurableIds.length === 0 && missingModelIds.length === 0 && mismatched.length === 0 && modelRecords.length === durableRecords.length
  return { ok, status: ok ? 'PASS' : 'FAIL', missing: [], missingModelIds, missingDurableIds, mismatched }
}
function compareFinalContextEvidence(requestIndexes, lastModelRaw, finalSurfaceRecords, finalDurableRecords) {
  const missing = []
  const anomalies = []
  const differences = []
  const addDifference = (kind, path, expected, actual) => {
    differences.push({ kind, path, expected: safeCopy(expected), actual: safeCopy(actual) })
  }
  const requiredArrays = [
    ['request-indexes', requestIndexes],
    ['last-model-raw', lastModelRaw],
    ['final-surface-records', finalSurfaceRecords],
    ['final-durable-records', finalDurableRecords]
  ]
  for (const [name, value] of requiredArrays) {
    if (!Array.isArray(value)) missing.push(name)
  }
  if (missing.length > 0) return { ok: false, status: 'INCOMPLETE', missing: [...new Set(missing)], anomalies: [], differences }
  if (requestIndexes.length !== 6) {
    anomalies.push('request-count')
    addDifference('request-count', 'request-indexes.length', 6, requestIndexes.length)
  }
  const expectedModel = []
  const expectedDurable = []
  for (const [requestOffset, requestIndex] of requestIndexes.entries()) {
    const label = 'request-' + String(requestOffset + 1)
    if (requestIndex === null || typeof requestIndex !== 'object') {
      missing.push(label + '-index')
      continue
    }
    if (!requestIndex.model || typeof requestIndex.model !== 'object' || !Array.isArray(requestIndex.model.newIds)) missing.push(label + '-model-newIds')
    else expectedModel.push(...requestIndex.model.newIds)
    if (!requestIndex.durable || typeof requestIndex.durable !== 'object' || !Array.isArray(requestIndex.durable.newDurable)) missing.push(label + '-durable-newDurable')
    else expectedDurable.push(...requestIndex.durable.newDurable)
  }
  const validRecords = (records, label, requireSeq) => {
    let valid = true
    for (const [recordOffset, record] of records.entries()) {
      const validId = record !== null && typeof record === 'object' && typeof record.id === 'string' && record.id !== ''
      const validKind = CONTEXT_PUBLICATION_KINDS.includes(record?.kind) && record?.source !== null && typeof record?.source === 'object' && record?.source?.kind === record?.kind
      const validFingerprint = record?.source !== null && typeof record?.source === 'object' && record?.source?.kind !== undefined && record?.content !== null && record?.content !== undefined
      const validSeq = !requireSeq || Number.isInteger(record?.seq) && record.seq >= 0
      if (!validId || !validKind || !validFingerprint || !validSeq) {
        missing.push(label + '[' + String(recordOffset) + ']')
        valid = false
      }
    }
    return valid
  }
  const complete = validRecords(expectedModel, 'cumulative-model', false)
    && validRecords(expectedDurable, 'cumulative-durable', true)
    && validRecords(lastModelRaw, 'last-model-raw', false)
    && validRecords(finalSurfaceRecords, 'final-surface', false)
    && validRecords(finalDurableRecords, 'final-durable', true)
  if (!complete || missing.length > 0) return { ok: false, status: 'INCOMPLETE', missing: [...new Set(missing)], anomalies: [...new Set(anomalies)], differences }
  const duplicateValues = (values) => {
    const seen = new Set()
    const duplicates = new Set()
    for (const value of values) {
      if (seen.has(value)) duplicates.add(value)
      else seen.add(value)
    }
    return [...duplicates]
  }
  const recordLists = [
    { name: 'cumulative-model', records: expectedModel, hasSeq: false },
    { name: 'last-model-raw', records: lastModelRaw, hasSeq: false },
    { name: 'final-surface', records: finalSurfaceRecords, hasSeq: false },
    { name: 'cumulative-durable', records: expectedDurable, hasSeq: true },
    { name: 'final-durable', records: finalDurableRecords, hasSeq: true }
  ]
  for (const list of recordLists) {
    const duplicateIds = duplicateValues(list.records.map((record) => record.id))
    if (duplicateIds.length > 0) {
      anomalies.push(list.name + '-duplicate-id')
      addDifference('duplicate-id', list.name + '.id', [], duplicateIds)
    }
    if (list.hasSeq) {
      const duplicateSeqs = duplicateValues(list.records.map((record) => record.seq))
      if (duplicateSeqs.length > 0) {
        anomalies.push(list.name + '-duplicate-seq')
        addDifference('duplicate-seq', list.name + '.seq', [], duplicateSeqs)
      }
    }
  }
  const compareSet = (kind, leftName, leftValues, rightName, rightValues) => {
    const leftSet = new Set(leftValues)
    const rightSet = new Set(rightValues)
    const missingRight = [...leftSet].filter((value) => !rightSet.has(value))
    const extraRight = [...rightSet].filter((value) => !leftSet.has(value))
    if (missingRight.length > 0 || extraRight.length > 0) {
      anomalies.push(kind)
      addDifference(kind, leftName + '<->' + rightName, [...leftSet], [...rightSet])
    }
  }
  const idCollections = [
    ['cumulative-model', expectedModel],
    ['last-model-raw', lastModelRaw],
    ['final-surface', finalSurfaceRecords],
    ['final-durable', finalDurableRecords]
  ]
  for (let leftOffset = 0; leftOffset < idCollections.length; leftOffset += 1) {
    for (let rightOffset = leftOffset + 1; rightOffset < idCollections.length; rightOffset += 1) {
      compareSet('context-id-set-mismatch', idCollections[leftOffset][0], idCollections[leftOffset][1].map((record) => record.id), idCollections[rightOffset][0], idCollections[rightOffset][1].map((record) => record.id))
    }
  }
  const byId = (records) => new Map(records.map((record) => [record.id, record]))
  const bySeq = (records) => new Map(records.map((record) => [record.seq, record]))
  const maps = {
    cumulativeModel: byId(expectedModel),
    lastModel: byId(lastModelRaw),
    finalSurface: byId(finalSurfaceRecords),
    cumulativeDurable: byId(expectedDurable),
    finalDurable: byId(finalDurableRecords),
    finalDurableBySeq: bySeq(finalDurableRecords)
  }
  const compareSignatures = (leftName, leftMap, rightName, rightMap) => {
    for (const id of leftMap.keys()) {
      if (!rightMap.has(id)) continue
      const leftRecord = leftMap.get(id)
      const rightRecord = rightMap.get(id)
      if (contextRecordSignature(leftRecord) !== contextRecordSignature(rightRecord)) {
        anomalies.push('context-signature-mismatch')
        addDifference('context-signature-mismatch', leftName + '<->' + rightName + '.id=' + id, leftRecord, rightRecord)
      }
    }
  }
  const signatureMaps = [
    ['cumulative-model', maps.cumulativeModel],
    ['last-model-raw', maps.lastModel],
    ['final-surface', maps.finalSurface],
    ['cumulative-durable', maps.cumulativeDurable],
    ['final-durable', maps.finalDurable]
  ]
  for (let leftOffset = 0; leftOffset < signatureMaps.length; leftOffset += 1) {
    for (let rightOffset = leftOffset + 1; rightOffset < signatureMaps.length; rightOffset += 1) {
      compareSignatures(signatureMaps[leftOffset][0], signatureMaps[leftOffset][1], signatureMaps[rightOffset][0], signatureMaps[rightOffset][1])
    }
  }
  compareSet('publication-id-set-mismatch', 'cumulative-durable', expectedDurable.map((record) => record.id), 'final-durable', finalDurableRecords.map((record) => record.id))
  compareSet('publication-seq-set-mismatch', 'cumulative-durable', expectedDurable.map((record) => record.seq), 'final-durable', finalDurableRecords.map((record) => record.seq))
  for (const record of expectedDurable) {
    const finalById = maps.finalDurable.get(record.id)
    if (finalById !== undefined && finalById.seq !== record.seq) {
      anomalies.push('publication-id-seq-mismatch')
      addDifference('publication-id-seq-mismatch', 'id=' + record.id, record.seq, finalById.seq)
    }
    const finalBySeq = maps.finalDurableBySeq.get(record.seq)
    if (finalBySeq !== undefined && finalBySeq.id !== record.id) {
      anomalies.push('publication-seq-id-mismatch')
      addDifference('publication-seq-id-mismatch', 'seq=' + String(record.seq), record.id, finalBySeq.id)
    }
    if (finalBySeq !== undefined && contextRecordSignature(finalBySeq) !== contextRecordSignature(record)) {
      anomalies.push('publication-seq-signature-mismatch')
      addDifference('publication-seq-signature-mismatch', 'seq=' + String(record.seq), record, finalBySeq)
    }
  }
  const status = anomalies.length > 0 ? 'FAIL' : 'PASS'
  return { ok: status === 'PASS', status, missing: [], anomalies: [...new Set(anomalies)], differences }
}
function formatFinalConsistencyFailure(finalConsistency, completeEvidencePath, maxLength = 800) {
  const differences = Array.isArray(finalConsistency?.differences) ? finalConsistency.differences : []
  const kindCounts = new Map()
  for (const difference of differences) {
    const kind = typeof difference?.kind === 'string' && difference.kind !== '' ? difference.kind : 'unknown'
    kindCounts.set(kind, (kindCounts.get(kind) || 0) + 1)
  }
  const byKind = Object.fromEntries([...kindCounts.entries()].sort(([left], [right]) => left.localeCompare(right)))
  const pathText = String(completeEvidencePath ?? '')
  const counts = 'differences total=' + String(differences.length) + ' byKind=' + JSON.stringify(byKind)
  const marker = ' [摘要截断]'
  const suffix = ' | 完整differences见落盘final.consistency.differences'
  const samplesLabel = ' | samples='
  const evidenceLabel = ' | completeEvidence='
  const sampleCount = Math.min(3, differences.length)
  if (!(maxLength > 0)) return ''
  const buildSamples = (pathLimit, count) => {
    let truncated = false
    const samples = differences.slice(0, count).map((difference) => {
      let kind = String(difference?.kind ?? 'unknown')
      if (kind.length > 48) { kind = kind.slice(0, 48) + '…'; truncated = true }
      let path = String(difference?.path ?? '')
      if (path.length > pathLimit) { path = path.slice(0, pathLimit) + '…'; truncated = true }
      return { kind, path }
    })
    return { text: JSON.stringify(samples), truncated }
  }
  const full = buildSamples(160, sampleCount)
  const fullText = counts + samplesLabel + full.text + evidenceLabel + pathText + suffix
  if (fullText.length + (full.truncated ? marker.length : 0) <= maxLength) return fullText + (full.truncated ? marker : '')
  for (const pathLimit of [120, 96, 72, 48, 32, 24, 16, 8, 4, 0]) {
    const candidate = buildSamples(pathLimit, sampleCount)
    const boundedText = counts + samplesLabel + candidate.text + evidenceLabel + pathText + suffix + marker
    if (boundedText.length <= maxLength) return boundedText
  }
  const remaining = maxLength - counts.length - marker.length - suffix.length - evidenceLabel.length
  if (remaining >= samplesLabel.length + 2 + (pathText.length > 0 ? 2 : 0)) {
    for (let count = sampleCount; count >= 0; count -= 1) {
      for (const pathLimit of [160, 120, 96, 72, 48, 32, 24, 16, 8, 4, 0]) {
        const candidate = buildSamples(pathLimit, count)
        const pathBudget = remaining - samplesLabel.length - candidate.text.length
        if (pathBudget < (pathText.length > 0 ? 2 : 0)) continue
        const pathOutput = pathText.length <= pathBudget ? pathText : pathText.slice(0, pathBudget - 1) + '…'
        const boundedText = counts + samplesLabel + candidate.text + evidenceLabel + pathOutput + suffix + marker
        if (boundedText.length <= maxLength) return boundedText
      }
    }
  }
  if (counts.length + marker.length <= maxLength) return counts + marker
  if (maxLength <= marker.length) return marker.slice(0, maxLength)
  return counts.slice(0, maxLength - marker.length) + marker
}
function publicationKindCounts(records) {
  if (!Array.isArray(records)) return null
  return CONTEXT_PUBLICATION_KINDS.map((kind) => records.filter((record) => record.kind === kind).length)
}
function countTotal(values) {
  return Array.isArray(values) ? values.reduce((total, value) => total + (Number.isInteger(value) ? value : 0), 0) : null
}
function requestCountStatus(requests, expected = 6) {
  return Array.isArray(requests) && requests.length === expected ? 'PASS' : 'FAIL'
}
function sourceHash(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function persistenceMethodsAvailable(service) {
  return service !== null && (typeof service === 'object' || typeof service === 'function') && ['flush', 'stat', 'list', 'open'].every((name) => typeof service[name] === 'function')
}
function sessionHeaderMatches(actual, expected) {
  return actual !== null && typeof actual === 'object' && expected !== null && typeof expected === 'object' && actual.id === expected.id && actual.version === expected.version && actual.cwd === expected.cwd
}
function eventFieldsMatch(left, right) {
  return left?.seq === right?.seq && JSON.stringify(left?.type) === JSON.stringify(right?.type) && JSON.stringify(left?.data) === JSON.stringify(right?.data)
}
function durablePrefixMatches(expected, actual) {
  if (!Array.isArray(expected) || expected.length === 0 || !Array.isArray(actual) || actual.length < expected.length) return false
  return expected.every((event, index) => eventFieldsMatch(event, actual[index]))
}
function hasToolCall(events) {
  return Array.isArray(events) && events.some((event) => event?.type === 'tool/call' || Array.isArray(event?.type) && event.type.includes('tool/call'))
}
function persistenceEvidenceValid({ service, statSnapshot, listSnapshots, readHandle, readResult, expectedHeader, expectedEvents }) {
  const listed = Array.isArray(listSnapshots) && listSnapshots.some((snapshot) => sessionHeaderMatches(snapshot?.header, expectedHeader))
  return persistenceMethodsAvailable(service) && sessionHeaderMatches(statSnapshot?.header, expectedHeader) && listed && readHandle !== null && typeof readHandle === 'object' && typeof readHandle.read === 'function' && typeof readHandle.close === 'function' && sessionHeaderMatches(readHandle.header, expectedHeader) && durablePrefixMatches(expectedEvents, readResult?.events) && hasToolCall(expectedEvents)
}
async function inspectPersistence(service, expectedHeader, expectedEvents) {
  let statSnapshot
  let listSnapshots
  let readHandle
  let readResult
  let failure = ''
  try {
    if (!persistenceMethodsAvailable(service)) failure = 'sessionPersistence缺少flush/stat/list/open'
    else {
      await service.flush()
      statSnapshot = await service.stat(expectedHeader.id)
      listSnapshots = await service.list()
      readHandle = await service.open(expectedHeader.id, 'read')
      if (readHandle === null || typeof readHandle.read !== 'function') failure = 'open(read)未返回可读handle'
      else readResult = await readHandle.read(0, Array.isArray(expectedEvents) ? expectedEvents.length : 0)
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error)
  } finally {
    if (readHandle !== undefined) {
      if (readHandle === null || typeof readHandle.close !== 'function') {
        if (failure === '') failure = 'read handle缺少close'
      } else {
        try { await readHandle.close() } catch (error) { failure = (failure === '' ? '' : failure + '; ') + 'close失败: ' + (error instanceof Error ? error.message : String(error)) }
      }
    }
  }
  const ok = failure === '' && persistenceEvidenceValid({ service, statSnapshot, listSnapshots, readHandle, readResult, expectedHeader, expectedEvents })
  return { ok, detail: ok ? 'flush/stat/list/open/read/close及非空durable prefix均核对通过' : failure || '持久化快照、header或durable prefix不匹配' }
}

async function main() {
  let previousEnv = null
  try {
    previousEnv = Object.fromEntries(CONTEXT_ENV_KEYS.map((key) => [key, process.env[key]]))
    publicationState = createPublicationState()
    const contextFixture = makeFixtureDir({ label: 'context-gate' })
    const BATCH_DIR = contextFixture.root
    const HOME_DIR = join(BATCH_DIR, 'home')
    const SESSION_ROOT = join(BATCH_DIR, 'sessions')
    const WORKSPACE = join(BATCH_DIR, 'workspace')
    const SKILLS_ROOT = join(BATCH_DIR, 'skills')
    const TRACE_PATH = join(BATCH_DIR, 'request-trace.json')
    const DURABLE_PATH = join(BATCH_DIR, 'durable-events.json')
    const PUBLICATION_INDEX_PATH = join(BATCH_DIR, 'context-publication-index.json')
    mkdirSync(HOME_DIR, { recursive: true })
    mkdirSync(SESSION_ROOT, { recursive: true })
    mkdirSync(join(WORKSPACE, '.git'), { recursive: true })
    mkdirSync(join(SKILLS_ROOT, 'dsh-doc'), { recursive: true })
    mkdirSync(join(SKILLS_ROOT, 'agent-experience'), { recursive: true })
    mkdirSync(join(SKILLS_ROOT, 'ordinary-skill'), { recursive: true })
    writeFileSync(join(WORKSPACE, 'AGENTS.md'), CONTEXT_GATE_FIXTURE_TEXT.agents, 'utf8')
    writeFileSync(join(SKILLS_ROOT, 'dsh-doc', 'SKILL.md'), CONTEXT_GATE_FIXTURE_TEXT.currentDshDoc, 'utf8')
    writeFileSync(join(SKILLS_ROOT, 'agent-experience', 'SKILL.md'), CONTEXT_GATE_FIXTURE_TEXT.currentAgentExperience, 'utf8')
    writeFileSync(join(SKILLS_ROOT, 'ordinary-skill', 'SKILL.md'), CONTEXT_GATE_FIXTURE_TEXT.currentOrdinarySkill, 'utf8')
    const contextIsolatedEnv = createIsolatedEnv({ fixture: contextFixture, extra: { DSH_PROFILE: 'context-gate', DSH_EXTRA_PLAN_CONFIG_PATH: undefined } })
    for (const key of CONTEXT_ENV_KEYS) {
      const value = contextIsolatedEnv[key]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    const INSTALL_ROOT = INSTALL_ROOT_RAW === null ? null : createPathContext({ hostDataRoot: INSTALL_ROOT_RAW }).hostDataRoot
    await registerHostDeps()
    const { Context } = await import('@deepseek-ai/cordis')
    const { default: Loader } = await import('@deepseek-ai/cordis-plugin-loader')
    const { LlmAdapter } = await import('@deepseek-ai/dsh-llm')
    const { parsePresetYaml } = await import('../../lib/preset-settings.js')
    const plugin = await import(pathToFileURL(PLUGIN_PATH).href)
const gate = plugin.decisions
const assetRows = parsePresetYaml(readFileSync(join(ROOT, 'assets', 'presets', 'extra-plan', 'agent.cordis.yml'), 'utf8'))
function flatten(rows, out = []) {
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue
    out.push(row)
    if (row.group === true && Array.isArray(row.config)) flatten(row.config, out)
  }
  return out
}
const assetExtraConfig = flatten(assetRows).find((row) => row.id === 'extra-plan')?.config
const sourceHashes = { index: sourceHash(PLUGIN_PATH), gateDecisions: sourceHash(GATE_PATH), assembly: sourceHash(ASSEMBLY_PATH), author: sourceHash(AUTHOR_SOURCE_PATH), observer: sourceHash(fileURLToPath(import.meta.url)) }
console.log('BASELINE_HEAD=' + String(process.env.CONTEXT_GATE_BASELINE_HEAD || '00de0e4b05a23bb0092361805ceba481181ba371'))
console.log('HOST_INSTALL_ROOT=' + String(INSTALL_ROOT))
console.log('SOURCE_HASH=' + JSON.stringify(sourceHashes))
check('持久化helper拒绝缺失服务纯负例', persistenceMethodsAvailable(undefined) === false)
check('持久化helper拒绝假header纯负例', sessionHeaderMatches({ id: 'wrong', version: 1, cwd: 'wrong' }, { id: 'expected', version: 1, cwd: 'expected' }) === false)
check('持久化helper拒绝空durable前缀纯负例', durablePrefixMatches([{ seq: 0, type: 'tool/call', data: {} }], []) === false)
console.log('BATCH_DIR=' + BATCH_DIR)
console.log('PUBLICATION_INDEX_PATH=' + PUBLICATION_INDEX_PATH)
const purePublication = { seq: 10, id: 'publication-pure-a', kind: 'agent-instructions', surfaceOp: 'append', source: { kind: 'agent-instructions', revision: 'pure' }, content: [{ type: 'text', text: 'same publication body' }] }
const replayState = createPublicationState()
const firstReplay = observePublicationRecords([purePublication], replayState)
const secondReplay = observePublicationRecords([purePublication], replayState)
check('publication helper允许同ID跨请求历史重放', firstReplay.newIds.length === 1 && firstReplay.newDurable.length === 1 && secondReplay.newIds.length === 0 && secondReplay.newDurable.length === 0 && secondReplay.replayed.length === 1 && secondReplay.anomalies.length === 0)
const sameSignatureState = createPublicationState()
observePublicationRecords([purePublication], sameSignatureState)
const sameSignature = observePublicationRecords([{ ...purePublication, seq: 11, id: 'publication-pure-b' }], sameSignatureState)
check('publication helper拒绝新增ID同签名重复', sameSignature.anomalies.includes('duplicate-signature') && sameSignature.diagnostics.historical.includes('duplicate-signature'))
const sameRequestId = observePublicationRecords([{ ...purePublication, seq: 20, id: 'same-request-id' }, { ...purePublication, seq: 21, id: 'same-request-id', content: [{ type: 'text', text: 'different body' }] }], createPublicationState())
check('publication helper拒绝同请求重复ID', sameRequestId.anomalies.includes('duplicate-id') && sameRequestId.diagnostics.batch.includes('duplicate-id'))
const sameRequestSeq = observePublicationRecords([{ ...purePublication, seq: 22, id: 'same-request-seq-a' }, { ...purePublication, seq: 22, id: 'same-request-seq-b', content: [{ type: 'text', text: 'different seq body' }] }], createPublicationState())
check('publication helper拒绝同请求重复seq', sameRequestSeq.anomalies.includes('duplicate-seq') && sameRequestSeq.diagnostics.batch.includes('duplicate-seq'))
const sameSeqRewriteState = createPublicationState()
observePublicationRecords([purePublication], sameSeqRewriteState)
const sameSeqRewrite = observePublicationRecords([{ ...purePublication, content: [{ type: 'text', text: 'rewritten same seq' }] }], sameSeqRewriteState)
check('publication helper拒绝同seq改写', sameSeqRewrite.anomalies.includes('same-seq-rewritten') && sameSeqRewrite.diagnostics.historical.includes('same-seq-rewritten'))
const republishState = createPublicationState()
observePublicationRecords([purePublication], republishState)
const republish = observePublicationRecords([{ ...purePublication, seq: 12 }], republishState)
check('publication helper拒绝同ID新seq重新发布', republish.anomalies.includes('same-id-new-seq') && republish.diagnostics.historical.includes('same-id-new-seq'))
const missingPublication = observePublicationRecords([{ ...purePublication, id: null }, { ...purePublication, seq: null }], createPublicationState())
check('publication helper缺失ID或seq只归INCOMPLETE', missingPublication.status === 'INCOMPLETE' && missingPublication.missing.includes('missing-id-or-seq') && missingPublication.newDurable.length === 0)
const missingSnapshot = observePublicationRecords(null, createPublicationState())
check('publication helper缺失snapshot只归INCOMPLETE', missingSnapshot.status === 'INCOMPLETE' && missingSnapshot.missing.includes('missing-publication-snapshot') && missingSnapshot.newDurable.length === 0)
const rawModelMessage = (id, text = 'same raw body', revision = 'pure') => ({ id, role: 'system', source: { kind: 'agent-instructions', revision }, content: [{ type: 'text', text }] })
const rawReplayState = createModelState()
const rawFirstReplay = observeRawContextMessages(rawContextMessageMetadata([rawModelMessage('raw-pure-a')]), rawReplayState)
const rawSecondReplay = observeRawContextMessages(rawContextMessageMetadata([rawModelMessage('raw-pure-a')]), rawReplayState)
check('model helper允许同ID历史重放', rawFirstReplay.newIds.length === 1 && rawSecondReplay.newIds.length === 0 && rawSecondReplay.replayed.length === 1 && rawSecondReplay.anomalies.length === 0)
const rawSignatureState = createModelState()
observeRawContextMessages(rawContextMessageMetadata([rawModelMessage('raw-pure-a')]), rawSignatureState)
const rawSignature = observeRawContextMessages(rawContextMessageMetadata([rawModelMessage('raw-pure-b')]), rawSignatureState)
check('model helper拒绝同签名新ID', rawSignature.status === 'FAIL' && rawSignature.anomalies.includes('same-content-new-id'))
const rawDuplicate = observeRawContextMessages(rawContextMessageMetadata([rawModelMessage('raw-duplicate'), rawModelMessage('raw-duplicate', 'changed')]), createModelState())
check('model helper拒绝同请求重复raw ID', rawDuplicate.status === 'FAIL' && rawDuplicate.anomalies.includes('duplicate-id'))
const rawChangedState = createModelState()
observeRawContextMessages(rawContextMessageMetadata([rawModelMessage('raw-change')]), rawChangedState)
const rawChanged = observeRawContextMessages(rawContextMessageMetadata([rawModelMessage('raw-change', 'changed', 'changed')]), rawChangedState)
check('model helper拒绝历史ID改content/source', rawChanged.status === 'FAIL' && rawChanged.anomalies.includes('historical-id-changed'))
const rawMissing = observeRawContextMessages(rawContextMessageMetadata([{ id: null, source: { kind: 'agent-instructions' }, content: [{ type: 'text', text: 'missing id' }] }]), createModelState())
check('model helper缺失raw ID只归INCOMPLETE', rawMissing.status === 'INCOMPLETE' && rawMissing.missing.includes('missing-id') && rawMissing.newIds.length === 0)
const crossRecord = { id: 'cross-a', kind: 'agent-instructions', source: { kind: 'agent-instructions', revision: 'cross' }, content: [{ type: 'text', text: 'cross body' }] }
const modelOnly = compareModelAndDurable([crossRecord], [])
const durableOnly = compareModelAndDurable([], [{ ...crossRecord, seq: 99 }])
const crossMismatch = compareModelAndDurable([crossRecord], [{ ...crossRecord, seq: 100, source: { kind: 'agent-instructions', revision: 'changed' } }])
check('双来源helper拒绝模型有而发布无', modelOnly.status === 'FAIL' && modelOnly.missingDurableIds.includes('cross-a'))
check('双来源helper拒绝发布有而模型无', durableOnly.status === 'FAIL' && durableOnly.missingModelIds.includes('cross-a'))
check('双来源helper拒绝同ID指纹错配', crossMismatch.status === 'FAIL' && crossMismatch.mismatched.includes('cross-a'))
const finalFixtureRecords = [
  { id: 'final-agent-instructions', kind: 'agent-instructions', source: { kind: 'agent-instructions', revision: 'fixture-agent' }, content: [{ type: 'text', text: 'fixture agent body' }] },
  { id: 'final-skill-catalog', kind: 'skill-catalog', source: { kind: 'skill-catalog', revision: 'fixture-skill' }, content: [{ type: 'text', text: 'fixture skill body' }] }
]
const finalFixtureDurable = finalFixtureRecords.map((record, index) => ({ ...safeCopy(record), seq: 401 + index, surfaceOp: 'append' }))
const makeFinalFixtureIndex = (hasHistory, hasNew) => ({
  model: { raw: hasHistory ? safeCopy(finalFixtureRecords) : [], newIds: hasNew ? safeCopy(finalFixtureRecords) : [] },
  durable: { all: hasHistory ? safeCopy(finalFixtureDurable) : [], newDurable: hasNew ? safeCopy(finalFixtureDurable) : [] }
})
const finalFixtureRequestIndexes = [
  makeFinalFixtureIndex(false, false),
  makeFinalFixtureIndex(false, false),
  makeFinalFixtureIndex(false, false),
  makeFinalFixtureIndex(true, true),
  makeFinalFixtureIndex(true, false),
  makeFinalFixtureIndex(true, false)
]
const finalFixturePass = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, finalFixtureDurable)
check('最终一致性纯例合法夹具PASS', finalFixturePass.status === 'PASS' && finalFixturePass.ok === true && finalFixturePass.missing.length === 0 && finalFixturePass.anomalies.length === 0)
const finalDurableMissing = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, finalFixtureDurable.slice(0, 1))
check('最终一致性反例-最终durable缺一行FAIL', finalDurableMissing.status === 'FAIL' && finalDurableMissing.ok === false)
const finalDurableExtra = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, [...finalFixtureDurable, { seq: 403, id: 'final-extra-publication', kind: 'agent-instructions', source: { kind: 'agent-instructions', revision: 'fixture-extra' }, content: [{ type: 'text', text: 'extra body' }] }])
check('最终一致性反例-最终durable多一行FAIL', finalDurableExtra.status === 'FAIL' && finalDurableExtra.ok === false)
const finalDurableDuplicateId = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, [finalFixtureDurable[0], { ...finalFixtureDurable[1], id: finalFixtureDurable[0].id }])
check('最终一致性反例-最终durable重复IDFAIL', finalDurableDuplicateId.status === 'FAIL' && finalDurableDuplicateId.ok === false)
const finalDurableDuplicateSeq = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, [finalFixtureDurable[0], { ...finalFixtureDurable[1], seq: finalFixtureDurable[0].seq }])
check('最终一致性反例-最终durable重复seqFAIL', finalDurableDuplicateSeq.status === 'FAIL' && finalDurableDuplicateSeq.ok === false)
const finalDurableIdNewSeq = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, [{ ...finalFixtureDurable[0], seq: 499 }, finalFixtureDurable[1]])
check('最终一致性反例-原ID换seqFAIL', finalDurableIdNewSeq.status === 'FAIL' && finalDurableIdNewSeq.ok === false)
const finalDurableContentRewrite = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, [{ ...finalFixtureDurable[0], content: [{ type: 'text', text: 'rewritten durable content' }] }, finalFixtureDurable[1]])
check('最终一致性反例-最终durable content改写FAIL', finalDurableContentRewrite.status === 'FAIL' && finalDurableContentRewrite.ok === false)
const finalDurableSourceRewrite = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, [{ ...finalFixtureDurable[0], source: { kind: 'agent-instructions', revision: 'rewritten-source' } }, finalFixtureDurable[1]])
check('最终一致性反例-最终durable source改写FAIL', finalDurableSourceRewrite.status === 'FAIL' && finalDurableSourceRewrite.ok === false)
const finalSurfaceMissingId = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords.slice(0, 1), finalFixtureDurable)
check('最终一致性反例-最终surface缺IDFAIL', finalSurfaceMissingId.status === 'FAIL' && finalSurfaceMissingId.ok === false)
const lastModelFingerprintRewrite = compareFinalContextEvidence(finalFixtureRequestIndexes, [{ ...finalFixtureRecords[0], content: [{ type: 'text', text: 'rewritten model content' }] }, finalFixtureRecords[1]], finalFixtureRecords, finalFixtureDurable)
check('最终一致性反例-最后模型指纹改写FAIL', lastModelFingerprintRewrite.status === 'FAIL' && lastModelFingerprintRewrite.ok === false)
const nullRequestIndexes = compareFinalContextEvidence(null, finalFixtureRecords, finalFixtureRecords, finalFixtureDurable)
const nullLastModelRaw = compareFinalContextEvidence(finalFixtureRequestIndexes, null, finalFixtureRecords, finalFixtureDurable)
const nullFinalSurface = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, null, finalFixtureDurable)
const nullFinalDurable = compareFinalContextEvidence(finalFixtureRequestIndexes, finalFixtureRecords, finalFixtureRecords, null)
check('最终一致性缺request索引只归INCOMPLETE', nullRequestIndexes.status === 'INCOMPLETE' && nullRequestIndexes.ok === false && nullRequestIndexes.missing.length > 0)
check('最终一致性缺最后model.raw只归INCOMPLETE', nullLastModelRaw.status === 'INCOMPLETE' && nullLastModelRaw.ok === false && nullLastModelRaw.missing.length > 0)
check('最终一致性缺最终surface只归INCOMPLETE', nullFinalSurface.status === 'INCOMPLETE' && nullFinalSurface.ok === false && nullFinalSurface.missing.length > 0)
check('最终一致性缺最终durable只归INCOMPLETE', nullFinalDurable.status === 'INCOMPLETE' && nullFinalDurable.ok === false && nullFinalDurable.missing.length > 0)
check('请求序列helper拒绝额外第七请求', requestCountStatus([0, 1, 2, 3, 4, 5, 6]) === 'FAIL')
check('publication helper不把agent/inbox/spliced当user/message发布', userMessagePublicationRecords([{ seq: 13, type: 'agent/inbox/spliced', data: { target: 'next-turn', inserted: [{ id: 'inbox-only', source: { kind: 'agent-instructions' } }] } }]).length === 0)

// 第一层：纯决策函数与真实生产绑定。
check('数组tool/call与字符串tool/call均结束F', gate.isBootstrapPhase({ session: { snapshotEvents: () => [{ type: ['assistant', 'tool/call'] }] } }) === false && gate.isBootstrapPhase({ session: { snapshotEvents: () => [{ type: 'tool/call' }] } }) === false)

class FirstRouteAdapter extends LlmAdapter {
  constructor(allowHigh) {
    super()
    this.allowHigh = allowHigh
    this.catalogs = []
    this.resolved = []
    this.prepared = []
    this.streams = []
  }
  providerInfo(provider) { return { id: provider, name: 'controlled first-route adapter' } }
  listModels(provider) {
    const models = ['fixture-route-a', 'fixture-route-b']
    this.catalogs.push({ provider, models })
    return Promise.resolve(models.map(id => ({ provider, id, name: id, inputModalities: ['text'] })))
  }
  async resolveModel(provider, model) {
    this.resolved.push({ provider, model })
    if (model !== 'fixture-route-a' && model !== 'fixture-route-b') return null
    const efforts = model === 'fixture-route-a' && !this.allowHigh ? ['low'] : ['low', 'high']
    return { provider, id: model, name: model, inputModalities: ['text'], context: { contextWindow: 32768 }, defaultMaxTokens: 128, reasoning: { efforts: efforts.map(id => ({ id, name: id })) } }
  }
  async prepareCall(provider, model) {
    this.prepared.push({ provider, model })
    return { model: await this.resolveModel(provider, model), stream: options => this.stream(options) }
  }
  async *stream(options) {
    this.streams.push({ sessionId: options.sessionId, provider: options.provider, model: options.model, reasoningEffort: options.reasoningEffort })
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'controlled first request' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

class ControlledAdapter extends LlmAdapter {
  constructor() { super(); this.calls = 0 }
  providerInfo(provider) { return { id: provider, name: 'context-gate controlled adapter' } }
  providerRetryPolicy() { return undefined }
  listModels(provider) { return Promise.resolve([{ provider, id: 'context-gate-model', name: 'context-gate-model', inputModalities: ['text'] }]) }
  resolveModel(provider, model) { return Promise.resolve({ provider, id: model, name: model, inputModalities: ['text'], context: { contextWindow: 32768 }, defaultMaxTokens: 128, systemPromptUpdate: 'in-history', toolUpdate: 'in-history' }) }
  async prepareCall(provider, model) {
    const info = await this.resolveModel(provider, model)
    return { model: info, stream: (options) => this.stream(options) }
  }
  async *stream(options) {
    this.calls += 1
    if (this.calls === 3) {
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'context-gate-read-1', name: 'read', arguments: JSON.stringify({ file_path: join(WORKSPACE, 'AGENTS.md') }) } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'controlled response ' + String(this.calls) } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

const PTC_ALL_PLUGIN_TOOLS = Object.freeze(['edit_plan_draft', 'extra_plan_gate', 'save_plan', 'save_probe'])
const PTC_EXPECTED_PLUGIN_TOOLS = Object.freeze({
  main: Object.freeze(['edit_plan_draft', 'extra_plan_gate', 'save_plan', 'save_probe']),
  planner: Object.freeze(['edit_plan_draft', 'save_plan']),
  prober: Object.freeze(['save_probe']),
})
function ptcHashText(text) {
  return createHash('sha256').update(String(text)).digest('hex')
}
function ptcSectionsOf(message) {
  const sections = message?.source?.kind === 'system-prompt' && Array.isArray(message.source.sections) ? message.source.sections : []
  return sections.map((section) => ({ name: section?.name, state: section?.state, order: section?.order, contentIndex: section?.contentIndex, ...(section?.noticeIndex === undefined ? {} : { noticeIndex: safeCopy(section.noticeIndex) }) }))
}
function ptcSdkOfSystemMessage(message) {
  if (message?.role !== 'system' || message?.source?.kind !== 'system-prompt' || !Array.isArray(message?.source?.sections)) return null
  const section = message.source.sections.find((item) => item?.name === 'tools:sdk' && item.state === 'active')
  if (section === undefined || !Number.isInteger(section.contentIndex)) return null
  const block = Array.isArray(message.content) ? message.content[section.contentIndex] : undefined
  const text = typeof block?.text === 'string' ? block.text : ''
  const names = [...text.matchAll(/^(?:tools\.([A-Za-z_$][A-Za-z0-9_$]*)|tools\[("(?:[^"\\]|\\.)*")\]): \(args: /gm)]
    .map((match) => match[1] ?? JSON.parse(match[2]))
  return { textLength: text.length, hash: ptcHashText(text), names }
}
function ptcDurableSystemEvents(events) {
  if (!Array.isArray(events)) return []
  return events.filter((event) => event?.type === 'system/message').map((event) => {
    const message = event?.data?.message
    return { seq: event.seq, id: typeof message?.id === 'string' ? message.id : null, messageRole: typeof message?.role === 'string' ? message.role : null, sourceKind: typeof message?.source?.kind === 'string' ? message.source.kind : null, surfaceOp: event.surfaceOp === undefined ? null : safeCopy(event.surfaceOp), sections: ptcSectionsOf(message), sdk: ptcSdkOfSystemMessage(message) }
  })
}
function ptcPluginToolNames(sdk) {
  return Array.isArray(sdk?.names) ? sdk.names.filter((name) => PTC_ALL_PLUGIN_TOOLS.includes(name)).sort() : []
}
function evaluatePtcAnchoredSdkTrajectory(trajectory, expectedPluginNames) {
  const failures = []
  const requests = Array.isArray(trajectory?.requests) ? trajectory.requests : []
  const systems = Array.isArray(trajectory?.durableSystemEvents) ? trajectory.durableSystemEvents : []
  const expected = [...expectedPluginNames].sort()
  if (requests.length === 0) failures.push('missing-requests')
  const fObserved = requests.filter((request) => request?.phase === 'F')
  if (fObserved.length === 0) failures.push('missing-F-observation')
  if (fObserved.some((request) => request?.sdk?.present === true)) failures.push('F-sdk-visible')
  const firstLIndex = requests.findIndex((request) => request?.phase === 'L')
  const firstL = firstLIndex < 0 ? null : requests[firstLIndex]
  const sdkAppends = systems.filter((event) => event?.sdk !== null && event?.sdk !== undefined && event?.surfaceOp === 'append')
  if (sdkAppends.length !== 1) failures.push('sdk-append-count:' + String(sdkAppends.length))
  const authority = sdkAppends.length === 1 ? sdkAppends[0] : null
  const stableL = requests.filter((request) => request?.phase === 'L')
  if (stableL.length < 2) failures.push('stable-L-request-count:' + String(stableL.length))
  if (firstLIndex < 0) failures.push('missing-first-L')
  else {
    if (firstL.sdk?.present !== true) failures.push('first-L-sdk-missing')
    else if (JSON.stringify(ptcPluginToolNames(firstL.sdk)) !== JSON.stringify(expected)) failures.push('first-L-plugin-set:' + JSON.stringify(ptcPluginToolNames(firstL.sdk)))
  }
  for (const request of stableL) {
    if (request.sdk?.present !== true) { failures.push('missing-sdk-at-L:' + String(request.requestIndex)); continue }
    if (authority !== null && (request.sdk.messageId !== authority.id || request.sdk.hash !== authority.sdk.hash)) failures.push('request-durable-sdk-mismatch:' + String(request.requestIndex))
  }
  const toolCalls = Array.isArray(trajectory?.toolCalls) ? trajectory.toolCalls : []
  const stepEnds = Array.isArray(trajectory?.stepEnds) ? trajectory.stepEnds : []
  if (toolCalls.length === 0) failures.push('missing-durable-tool-call')
  else {
    const firstCallSeq = toolCalls[0]?.seq
    const firstEnd = stepEnds.find((event) => Number.isInteger(event?.seq) && Number.isInteger(firstCallSeq) && event.seq > firstCallSeq)
    if (firstEnd === undefined) failures.push('missing-step-end-after-first-call')
    else {
      if (firstL === null || !Number.isInteger(firstL.durableLastSeq) || firstL.durableLastSeq <= firstEnd.seq) failures.push('first-L-not-after-step-end')
      if (authority !== null && !(authority.seq > firstEnd.seq)) failures.push('sdk-not-after-step-end')
    }
  }
  return { status: failures.length === 0 ? 'PASS' : 'FAIL', failures }
}
class ScriptedPtcAdapter extends ControlledAdapter {
  constructor(script, onRequest) {
    super()
    this.script = script
    this.onRequest = onRequest
  }
  async *stream(options) {
    this.calls += 1
    if (typeof this.onRequest === 'function') this.onRequest(options, this.calls)
    const action = Array.isArray(this.script) ? this.script[this.calls - 1] : undefined
    if (action !== undefined && action.kind === 'tool') {
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: action.id, name: action.name, arguments: action.arguments } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: action?.text ?? 'controlled PTC response stop' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

try {
  root = new Context()
  await root.plugin(Loader, { baseUrl: import.meta.url })
  const rows = [
    { id: 'llm', name: '@deepseek-ai/dsh-llm' },
    { id: 'session', name: '@deepseek-ai/dsh-session-store' },
    { id: 'session-data-persisted', name: '@deepseek-ai/dsh-session-data-persisted' },
    { id: 'session-persistence-jsonl', name: '@deepseek-ai/dsh-session-persistence-jsonl', config: { root: SESSION_ROOT, compression: 'zstd' } },
    // 投影前提：dsh-agent-instructions / 两类 source 的输出依赖 workingDirectory 服务（真实宿主
    // 由 dsh-working-directory 提供）。缺该行时 tool-fs/agent-instructions 的 source 恒 0，夹具会假红。
    { id: 'working-directory', name: '@deepseek-ai/dsh-working-directory', config: { defaultDirectory: WORKSPACE } },
    { id: 'session-projection', name: '@deepseek-ai/dsh-session-projection' },
    { id: 'agent', name: '@deepseek-ai/dsh-agent' },
    { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: '' } },
    { id: 'extra-plan', name: pathToFileURL(PLUGIN_PATH).href, config: { ...assetExtraConfig, anchoredBootstrap: true, creativeMode: false, usageLedger: { enabled: false, path: '' }, diagFile: join(BATCH_DIR, 'extra-plan-errors.jsonl') } },
    { id: 'tools', name: '@deepseek-ai/dsh-tools' },
    { id: 'tool-registry-native', name: '@deepseek-ai/dsh-tool-registry-native' },
    { id: 'sandbox-policy', name: '@deepseek-ai/dsh-sandbox-policy', config: { mode: 'workspace-write', workspaceRoot: WORKSPACE } },
    { id: 'fs-sandbox', name: '@deepseek-ai/dsh-fs-sandbox', config: { cwd: WORKSPACE } },
    { id: 'fs-observation-policy', name: '@deepseek-ai/dsh-fs-observation-policy' },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    { id: 'skill', name: '@deepseek-ai/dsh-skill' },
    { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem', config: { includeDefaultRoots: false, dshHome: HOME_DIR, agentsHome: join(BATCH_DIR, 'agents-home'), customSkillDirs: [SKILLS_ROOT], watch: false } },
    { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
    { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
    { id: 'agent-loop', name: '@deepseek-ai/dsh-agent-loop' },
  ]
  for (const row of rows) await root.loader.create(row)
  await root.loader.await()
  // 展示工具夹具 provider：真实 dsh-tool-cordis 不在本夹具行内，注册同名全局工具，使 C=0 的 agent 作用域 restrict({ deny }) 与 C=1 的保留都能在 request.tools 上取到非空证据。
  // 必须经根 ctx 注册：插件 fork ctx 的注册是 scope-local，既不可收窄也不进 agent 视野。
  const CORDIS_FIXTURE_TOOL_NAMES = ['cordis_inspect']
  for (const name of CORDIS_FIXTURE_TOOL_NAMES) {
    root.tools.register({
      name,
      description: 'Cordis presentation fixture tool ' + name + '.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [] },
    })
  }
  check('原装宿主核心插件加载完成（Session/agent-instructions/tool-skill）', root.agents !== undefined && root.llm !== undefined && root.skills !== undefined)
  controlled = new ControlledAdapter()
  registration = root.llm.registerAdapter(['context-gate-controlled'], controlled)
  root.on('llm/stream', (options, next) => {
    const agent = handle?.agent
    const session = agent?.session
    const sessionHeader = safeCopy(session?.header ?? null)
    const sessionId = typeof sessionHeader?.id === 'string' && sessionHeader.id !== '' ? sessionHeader.id : null
    const dispatchSeq = Number.isInteger(session?.seq) && session.seq >= 0 ? session.seq : null
    const snapshotEvents = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : null
    const events = Array.isArray(snapshotEvents) ? snapshotEvents : null
    const eventRows = Array.isArray(events) ? events : []
    const activeHeader = eventRows.filter((event) => event !== null && typeof event === 'object' && event.type === 'request/header').at(-1)
    const precedingToolCalls = eventRows.filter((event) => event !== null && typeof event === 'object' && (event.type === 'tool/call' || Array.isArray(event.type) && event.type.includes('tool/call'))).length
    const modelState = publicationState.modelState || (publicationState.modelState = createModelState())
    const rawMessages = options !== null && typeof options === 'object' ? options.messages : null
    const rawMetadata = Array.isArray(rawMessages) ? rawContextMessageMetadata(rawMessages) : null
    const modelObservation = observeRawContextMessages(rawMetadata, modelState)
    const publicationRecords = Array.isArray(events) ? userMessagePublicationRecords(events) : null
    const publicationObservation = observePublicationRecords(publicationRecords, publicationState)
    const previousRequest = trace.at(-1)
    const observationGap = previousRequest !== undefined && (sessionId === null || previousRequest.sessionId !== sessionId || dispatchSeq === null || previousRequest.dispatchSeq === null || dispatchSeq <= previousRequest.dispatchSeq)
    if (sessionId === null || sessionHeader?.version === undefined || sessionHeader?.cwd === undefined) {
      markObservationIncomplete(modelObservation, 'missing-session-metadata')
      markObservationIncomplete(publicationObservation, 'missing-session-metadata')
    }
    if (activeHeader === undefined) {
      markObservationIncomplete(modelObservation, 'missing-request-header')
      markObservationIncomplete(publicationObservation, 'missing-request-header')
    }
    if (observationGap) {
      markObservationIncomplete(modelObservation, 'observation-gap')
      markObservationIncomplete(publicationObservation, 'observation-gap')
    }
    let crossCheck = compareModelAndDurable(modelObservation.newIds, publicationObservation.newDurable)
    if (modelObservation.status === 'INCOMPLETE' || publicationObservation.status === 'INCOMPLETE') {
      crossCheck = { ...crossCheck, ok: false, status: 'INCOMPLETE', missing: [...new Set([...(crossCheck.missing || []), 'observation-incomplete'])] }
    }
    const indexStatus = [modelObservation.status, publicationObservation.status, crossCheck.status].includes('FAIL')
      ? 'FAIL'
      : [modelObservation.status, publicationObservation.status, crossCheck.status].includes('INCOMPLETE') ? 'INCOMPLETE' : 'PASS'
    trace.push({
      requestIndex: trace.length + 1,
      sessionId,
      parentSession: sessionHeader?.parentSession || null,
      session: sessionHeader,
      dispatchSeq,
      activeHeaderSeq: activeHeader?.seq ?? null,
      precedingToolCalls,
      phase: agent === undefined ? 'unknown' : gate.isBootstrapPhase(agent) ? 'F' : 'L',
      role: 'main',
      anchoredBootstrap: true,
      creativeMode: false,
      adapter: 'controlled',
      sourceHash: { ...sourceHashes },
      messages: safeCopy(options?.messages),
      tools: safeCopy(options?.tools),
      config: safeCopy(options?.config),
      publicationIndex: {
        format: 2,
        status: indexStatus,
        session: { id: sessionId, header: sessionHeader, dispatchSeq, activeHeaderSeq: activeHeader?.seq ?? null },
        model: {
          raw: modelObservation.all.map(safeCopy),
          replayed: modelObservation.replayed.map(safeCopy),
          newIds: modelObservation.newIds.map(safeCopy),
          newIdCounts: modelObservation.complete ? publicationKindCounts(modelObservation.newIds) : null,
          newIdTotal: modelObservation.complete ? modelObservation.newIds.length : null,
          missing: modelObservation.missing,
          anomalies: modelObservation.anomalies,
          diagnostics: modelObservation.diagnostics,
          status: modelObservation.status
        },
        durable: {
          all: publicationObservation.candidates.map(publicationMetadata),
          replayed: publicationObservation.replayed.map(publicationMetadata),
          newDurable: publicationObservation.newDurable.map(publicationMetadata),
          newDurableCounts: publicationObservation.complete ? publicationKindCounts(publicationObservation.newDurable) : null,
          newDurableTotal: publicationObservation.complete ? publicationObservation.newDurable.length : null,
          missing: publicationObservation.missing,
          anomalies: publicationObservation.anomalies,
          diagnostics: publicationObservation.diagnostics,
          status: publicationObservation.status
        },
        crossCheck
      }
    })
    return next()
  })
  const sessionId = 'context-gate-host-' + String(Date.now())
  handle = await root.agents.create({ sessionId, meta: { cwd: WORKSPACE }, agentOptions: { provider: 'context-gate-controlled', model: 'context-gate-model' } })
  const prompt = (text) => ({ id: 'context-gate-user-' + String(trace.length), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } })
  handle.agent.followup(prompt(CONTEXT_GATE_PROMPTS.first))
  await handle.agent.whenIdle()
  check('真AgentLoop首个F请求不含两类来源', trace.length >= 1 && countKinds(trace[0].messages, ['agent-instructions', 'skill-catalog']) === 0)
  handle.agent.followup(prompt(CONTEXT_GATE_PROMPTS.second))
  await handle.agent.whenIdle()
  check('真AgentLoop第二个F请求仍不含两类来源', trace.length >= 2 && countKinds(trace[1].messages, ['agent-instructions', 'skill-catalog']) === 0)
  handle.agent.followup(prompt(CONTEXT_GATE_PROMPTS.toolBoundary))
  await handle.agent.whenIdle()
  const events = handle.agent.session.snapshotEvents()
  const toolCalls = events.filter((event) => event !== null && typeof event === 'object' && (event.type === 'tool/call' || Array.isArray(event.type) && event.type.includes('tool/call')))
  check('首个durable tool/call由受控adapter真实进入Session', toolCalls.length >= 1)
  durableMessages = handle.agent.session.deriveMessages()
  check('首个tool/call后L请求恢复agent-instructions与skill-catalog', trace.length >= 4 && countKinds(trace[trace.length - 1].messages, ['agent-instructions', 'skill-catalog']) >= 1)
  const visibleAfterFirstL = handle.agent.session.deriveMessages()
  const visibleCatalogs = Array.isArray(visibleAfterFirstL) ? visibleAfterFirstL.filter((message) => sourceKind(message) === 'skill-catalog') : []
  check('真宿主deriveMessages暴露当前可见skill-catalog签名基准', visibleCatalogs.length >= 1 && visibleCatalogs.at(-1)?.source?.entries?.some((entry) => entry.name === 'ordinary-skill'))
  const directDedupeTarget = (Array.isArray(visibleAfterFirstL) ? visibleAfterFirstL : []).filter((message) => CONTEXT_PUBLICATION_KINDS.includes(sourceKind(message))).map((message) => ({ role: message?.role, content: safeCopy(message?.content), source: safeCopy(message?.source) }))
  const directDedupe = gate.dedupeProjectedContextDecision({ kind: 'enter', messages: directDedupeTarget }, visibleAfterFirstL)
  check('真实宿主目录消息可由同一纯函数按当前surface去重', countKinds(directDedupe.messages, ['skill-catalog']) === 0)
  handle.agent.followup(prompt(CONTEXT_GATE_PROMPTS.stableL1))
  await handle.agent.whenIdle()
  handle.agent.followup(prompt(CONTEXT_GATE_PROMPTS.stableL2))
  await handle.agent.whenIdle()
  const projectedAgentCounts = trace.map((request) => countKinds(request.messages, ['agent-instructions']))
  const projectedCatalogCounts = trace.map((request) => countKinds(request.messages, ['skill-catalog']))
  const projectedCounts = trace.map((request) => countKinds(request.messages, ['agent-instructions', 'skill-catalog']))
  console.log('TRACE_STABLE_AGENT_INSTRUCTIONS=' + JSON.stringify(projectedAgentCounts))
  console.log('TRACE_STABLE_SKILL_CATALOG=' + JSON.stringify(projectedCatalogCounts))
  console.log('TRACE_STABLE_SOURCE_COUNTS=' + JSON.stringify(projectedCounts))
  const expectedRawAgentCounts = [0, 0, 0, 1, 1, 1]
  const expectedRawCatalogCounts = [0, 0, 0, 1, 1, 1]
  const expectedRawCounts = [0, 0, 0, 2, 2, 2]
  check('稳定受控流程恰好六请求', requestCountStatus(trace) === 'PASS')
  check('raw agent-instructions保留第4/5/6请求历史', JSON.stringify(projectedAgentCounts) === JSON.stringify(expectedRawAgentCounts))
  check('raw skill-catalog保留第4/5/6请求历史', JSON.stringify(projectedCatalogCounts) === JSON.stringify(expectedRawCatalogCounts))
  check('raw两类source合计保留第4/5/6请求历史', JSON.stringify(projectedCounts) === JSON.stringify(expectedRawCounts))
  check('观察器SHA精确绑定当前运行脚本', sourceHashes.observer === sourceHash(fileURLToPath(import.meta.url)))
  const newIdSeries = CONTEXT_PUBLICATION_KINDS.map((_, kindIndex) => trace.map((request) => request.publicationIndex?.model?.newIdCounts?.[kindIndex]))
  const newDurableSeries = CONTEXT_PUBLICATION_KINDS.map((_, kindIndex) => trace.map((request) => request.publicationIndex?.durable?.newDurableCounts?.[kindIndex]))
  const newIdTotals = trace.map((request) => countTotal(request.publicationIndex?.model?.newIdCounts))
  const newDurableTotals = trace.map((request) => countTotal(request.publicationIndex?.durable?.newDurableCounts))
  console.log('PUBLICATION_NEW_ID_COUNTS=' + JSON.stringify(newIdSeries))
  console.log('PUBLICATION_NEW_DURABLE_COUNTS=' + JSON.stringify(newDurableSeries))
  console.log('PUBLICATION_TOTAL_NEW_ID_COUNTS=' + JSON.stringify(newIdTotals))
  console.log('PUBLICATION_TOTAL_NEW_DURABLE_COUNTS=' + JSON.stringify(newDurableTotals))
  const expectedNewPublicationSeries = [0, 0, 0, 1, 0, 0]
  const expectedNewPublicationTotals = [0, 0, 0, 2, 0, 0]
  const publicationAssertions = evaluatePublicationAssertions(trace, expectedNewPublicationSeries, expectedNewPublicationTotals)
  for (const assertion of publicationAssertions.assertions) {
    if (assertion.status === 'PASS') check(assertion.label, true)
    else if (assertion.status === 'FAIL') check(assertion.label, false, assertion.detail)
    else console.log('SKIP ' + assertion.label + '：证据INCOMPLETE且可判定数据无偏离，缺证由INCOMPLETE承接')
  }
  check('新增发布记录seq/id/kind无缺失或重复异常', trace.every((request) => (request.publicationIndex?.model?.anomalies || []).length === 0 && (request.publicationIndex?.durable?.anomalies || []).length === 0))
  const bootstrapPublication = evaluateBootstrapPublicationBoundary(events, toolCalls)
  check('F阶段durable user/message不含两类source', bootstrapPublication.ok, JSON.stringify({ boundarySeq: bootstrapPublication.boundarySeq, fRecordCount: bootstrapPublication.fRecordCount, violations: bootstrapPublication.violations }))
  const currentKinds = messageKinds(durableMessages)
  check('L阶段durable surface含agent-instructions或skill-catalog', currentKinds.includes('agent-instructions') && currentKinds.includes('skill-catalog'))
  const catalogMessage = durableMessages.find((message) => sourceKind(message) === 'skill-catalog')
  const entries = catalogMessage?.source?.entries || []
  const entryNames = new Set(entries.filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string').map((entry) => entry.name))
  // dsh-doc 是唯一创造类技能（隐藏但仍注册）；两项ordinary必须保留。
  const c0HiddenCreativeNames = ['dsh-doc']
  const c0OrdinaryNames = ['agent-experience', 'ordinary-skill']
  check('C=0真实目录投影保留两项ordinary且隐藏唯一creative（dsh-doc）', c0OrdinaryNames.every((name) => entryNames.has(name)) && c0HiddenCreativeNames.every((name) => !entryNames.has(name)))
  // request.tools 集合断言（C=0）：L 请求工具面不含 cordis 展示工具，且它仍在 restrict 前可收窄名内
  // （证明缺席来自 agent 作用域 restrict({ deny })，不是工具未注册的空通过；投影副本不作判据）。
  const requestToolNamesOf = (request) => Array.isArray(request?.tools) ? request.tools.map((tool) => tool?.name).filter((name) => typeof name === 'string') : []
  const c0TraceLength = trace.length
  const c0LastToolNames = requestToolNamesOf(trace[c0TraceLength - 1])
  const c0Restrictable = typeof root.tools.names === "function" ? (root.tools.names(handle.agent)?.restrictable instanceof Set ? root.tools.names(handle.agent).restrictable : null) : null
  // request.tools（F 面）：引导期 wire 面 = restrict allow（bootstrapShellTools ∪ bootstrapCommonTools）∩ 可收窄名。
  // 期望值由环境自动推导：已注册的必须在场、平台未装的允许缺席；集合外出现即判白名单失效。
  const F_FACE_ALLOWED_TOOL_NAMES = ['bash', 'pwsh', 'read']
  const fFaceExpected = c0Restrictable === null ? null : F_FACE_ALLOWED_TOOL_NAMES.filter((name) => c0Restrictable.has(name))
  const fFaceToolNames = requestToolNamesOf(trace[0])
  check('F阶段真实request.tools恰为引导允许集∩可收窄名（闸门/save工具相位屏蔽生效）',
    trace.length >= 1
      && c0Restrictable !== null && fFaceExpected !== null && fFaceExpected.length > 0
      && fFaceToolNames.length === fFaceExpected.length
      && fFaceExpected.every((name) => fFaceToolNames.includes(name)),
    JSON.stringify({ fFaceToolNames, expected: fFaceExpected, allowed: F_FACE_ALLOWED_TOOL_NAMES }))
  check('C=0真实request.tools不含cordis展示工具且仍可收窄（restrict deny 生效）',
    c0LastToolNames.length > 0
      && c0Restrictable !== null
      && CORDIS_FIXTURE_TOOL_NAMES.every((name) => !c0LastToolNames.includes(name))
      && CORDIS_FIXTURE_TOOL_NAMES.every((name) => c0Restrictable.has(name)))
  // request.tools 集合断言（C=1）：同夹具把 settings 行热读为 creativeMode=true 后不再 arm deny，展示工具须重新出现在 L 请求工具面（与 C=0 互为反证）；本段请求不进入最终证据序列。
  {
    const c1SettingsPath = join(WORKSPACE, 'cordis.patch.yml')
    writeFileSync(c1SettingsPath, ['- id: dsh-extra-plan-settings', '  name: dsh-extra-plan/settings', '  config:', '    creativeMode: true', ''].join('\n'), 'utf8')
    process.env.DSH_EXTRA_PLAN_CONFIG_PATH = c1SettingsPath
    const c1Adapter = new ControlledAdapter()
    const c1Registration = root.llm.registerAdapter(['context-gate-c1'], c1Adapter)
    try {
      const c1Handle = await root.agents.create({ sessionId: 'context-gate-c1-' + String(Date.now()), meta: { cwd: WORKSPACE }, agentOptions: { provider: 'context-gate-c1', model: 'context-gate-model' } })
      const c1Prompt = (index) => ({ id: 'context-gate-c1-user-' + String(index), role: 'user', content: [{ type: 'text', text: 'C=1 fixture prompt ' + String(index) }], source: { kind: 'user' } })
      for (let index = 0; index < 3; index += 1) {
        c1Handle.agent.followup(c1Prompt(index))
        await c1Handle.agent.whenIdle()
      }
      const c1ToolNames = trace.slice(c0TraceLength).map(requestToolNamesOf)
      const c1LastNames = c1ToolNames.length > 0 ? c1ToolNames[c1ToolNames.length - 1] : []
      check('C=1真实request.tools保留cordis展示工具（不 arm restrict deny，与C=0互证）',
        c1ToolNames.length >= 2
          && c1LastNames.length >= CORDIS_FIXTURE_TOOL_NAMES.length + 1
          && CORDIS_FIXTURE_TOOL_NAMES.every((name) => c1LastNames.includes(name)))
      const c1DerivedMessages = c1Handle.agent.session.deriveMessages()
      const c1CatalogMessage = (Array.isArray(c1DerivedMessages) ? c1DerivedMessages : []).slice().reverse().find((message) => sourceKind(message) === 'skill-catalog' && Array.isArray(message?.source?.entries))
      const c1CatalogNames = new Set((c1CatalogMessage?.source?.entries || []).filter((entry) => entry !== null && typeof entry === 'object' && typeof entry.name === 'string').map((entry) => entry.name))
      const c1RetainedNames = ['dsh-doc', 'agent-experience', 'ordinary-skill']
      check('C=1公开session.deriveMessages末个合法catalog保留唯一creative（dsh-doc）及两项ordinary', c1RetainedNames.every((name) => c1CatalogNames.has(name)))
      await c1Handle.dispose()
    } finally {
      c1Registration()
      trace.length = c0TraceLength
      delete process.env.DSH_EXTRA_PLAN_CONFIG_PATH
    }
  }
  const skillSnapshot = await root.skills.snapshot({ cwd: WORKSPACE, scope: handle.agent })
  const hiddenSkillNames = ['dsh-doc']
  const ordinarySkillNames = ['agent-experience', 'ordinary-skill']
  const snapshotNames = new Set((Array.isArray(skillSnapshot?.skills) ? skillSnapshot.skills : []).map((skill) => skill?.name).filter((name) => typeof name === 'string'))
  const hiddenSkills = await Promise.all(hiddenSkillNames.map((name) => root.skills.get(name, { cwd: WORKSPACE, scope: handle.agent })))
  const ordinarySkills = await Promise.all(ordinarySkillNames.map((name) => root.skills.get(name, { cwd: WORKSPACE, scope: handle.agent })))
  check('skill snapshot保留唯一隐藏creative（dsh-doc）与两项ordinary且get不注销隐藏项', skillSnapshot.complete === true && [...hiddenSkillNames, ...ordinarySkillNames].every((name) => snapshotNames.has(name)) && hiddenSkills.every((skill, index) => skill?.name === hiddenSkillNames[index]) && ordinarySkills.every((skill, index) => skill?.name === ordinarySkillNames[index]))
  const traceKinds = trace.map((request) => countKinds(request.messages, ['agent-instructions', 'skill-catalog']))
  check('宿主request与durable source在F/L边界可对照', traceKinds.slice(0, 2).every((count) => count === 0) && traceKinds.slice(2).some((count) => count > 0))
  durableMessages = handle.agent.session.deriveMessages()
  const finalSnapshotEvents = typeof handle.agent.session.snapshotEvents === 'function' ? handle.agent.session.snapshotEvents() : null
  durableEvents = Array.isArray(finalSnapshotEvents) ? safeCopy(finalSnapshotEvents) : null
  const finalUserRecords = Array.isArray(durableEvents) ? userMessagePublicationRecords(durableEvents) : null
  const finalUserMessageIds = new Set((finalUserRecords || []).filter((record) => record.kind === 'user').map((record) => record.id))
  const incompleteRequests = trace.filter((request) => request.publicationIndex?.status === 'INCOMPLETE').map((request) => request.requestIndex)
  if (!Array.isArray(durableEvents) || incompleteRequests.length > 0) incompleteCheck('context双来源最终证据完整性', !Array.isArray(durableEvents) ? '缺少最终snapshotEvents' : '请求缺少完整模型/发布证据: ' + JSON.stringify(incompleteRequests))
  if (Array.isArray(durableEvents) && incompleteRequests.length === 0) {
    check('最终durable snapshot覆盖第5/6请求user/message', requestCountStatus(trace) === 'PASS' && Array.isArray(durableEvents) && finalUserMessageIds.has('context-gate-user-4') && finalUserMessageIds.has('context-gate-user-5'))
  }
  const finalModelRaw = Array.isArray(trace.at(-1)?.publicationIndex?.model?.raw) ? trace.at(-1).publicationIndex.model.raw : null
  const finalSurfaceRecords = Array.isArray(durableMessages) ? rawContextMessageMetadata(durableMessages) : null
  const finalContextDurable = Array.isArray(finalUserRecords) ? finalUserRecords.filter((record) => CONTEXT_PUBLICATION_KINDS.includes(record.kind)).map(publicationMetadata) : null
  const finalConsistency = compareFinalContextEvidence(trace.map((request) => request.publicationIndex || null), finalModelRaw, finalSurfaceRecords, finalContextDurable)
  if (finalConsistency.status === 'FAIL') check('context双来源最终一致性', false, formatFinalConsistencyFailure(finalConsistency, PUBLICATION_INDEX_PATH))
  else if (finalConsistency.status === 'INCOMPLETE') incompleteCheck('context双来源最终一致性', JSON.stringify(finalConsistency.missing))
  else check('context双来源最终一致性', finalConsistency.ok === true)
  const publicationEvidence = {
    format: 2,
    sessionId: handle.agent.session.header.id,
    parentSession: handle.agent.session.header.parentSession || null,
    sourceHashes: { ...sourceHashes },
    observer: sourceHashes.observer,
    sourceKinds: [...CONTEXT_PUBLICATION_KINDS],
    requestCount: trace.length,
    requests: trace.map((request) => ({
      requestIndex: request.requestIndex,
      sessionId: request.sessionId,
      dispatchSeq: request.dispatchSeq,
      phase: request.phase,
      model: request.publicationIndex?.model || null,
      durable: request.publicationIndex?.durable || null,
      crossCheck: request.publicationIndex?.crossCheck || null
    })),
    final: {
      model: trace.at(-1)?.publicationIndex?.model || null,
      consistency: finalConsistency,
      durable: finalContextDurable,
      userMessageIds: [...finalUserMessageIds],
      durableEventCount: Array.isArray(durableEvents) ? durableEvents.length : null
    }
  }
  const persistenceEvidence = await inspectPersistence(root?.sessionPersistence, handle?.agent?.session?.header, durableEvents)
  publicationEvidence.final.persistence = persistenceEvidence
  writeFileSync(TRACE_PATH, JSON.stringify({ format: 1, sessionId: handle.agent.session.header.id, parentSession: handle.agent.session.header.parentSession || null, sourceHash: { ...sourceHashes }, adapter: 'controlled', requests: trace }, null, 2), 'utf8')
  writeFileSync(DURABLE_PATH, JSON.stringify({ sourceHash: { ...sourceHashes }, messages: safeCopy(durableMessages), events: durableEvents, persistence: persistenceEvidence }, null, 2), 'utf8')
  writeFileSync(PUBLICATION_INDEX_PATH, JSON.stringify(publicationEvidence, null, 2), 'utf8')
  check('publication-index v2明确双来源与最终持久化结果', publicationEvidence.format === 2 && publicationEvidence.observer === sourceHashes.observer && Array.isArray(publicationEvidence.requests) && publicationEvidence.requests.length === trace.length && publicationEvidence.final.persistence === persistenceEvidence)
  check('完整宿主request trace、durable与publication-index证据已写入本轮工件', existsSync(TRACE_PATH) && existsSync(DURABLE_PATH) && existsSync(PUBLICATION_INDEX_PATH) && statSync(TRACE_PATH).size > 0 && statSync(DURABLE_PATH).size > 0 && statSync(PUBLICATION_INDEX_PATH).size > 0)
  const persistenceDetail = String(persistenceEvidence.detail || '')
  if (persistenceEvidence.ok) check('真实JSONL持久化flush/stat/list/open/read/close与最终durable prefix核对', true)
  else if (/缺少|missing|not found|not installed|dependency/i.test(persistenceDetail)) incompleteCheck('真实JSONL持久化集成层', persistenceDetail)
  else check('真实JSONL持久化flush/stat/list/open/read/close与最终durable prefix核对', false, persistenceDetail)

  // 独立 Native 夹具：由插件启动期选路，由真实宿主发首个生成请求。
  const firstRouteEvidence = []
  const routeProvider = 'fixture-route-provider'
  const parentRoute = { provider: routeProvider, model: 'fixture-route-b', reasoningEffort: 'low' }
  const firstRouteOf = value => ({ provider: value?.provider, model: value?.model, reasoningEffort: value?.reasoningEffort })
  const routeMatches = (value, expected) => value?.provider === expected.provider && value?.model === expected.model && value?.reasoningEffort === expected.reasoningEffort
  const routeHeadersOf = agent => agent.session.snapshotEvents().filter(event => event?.type === 'request/header')
  for (const [label, allowHigh] of [['候选接受', true], ['候选拒档', false]]) {
    const description = '首请求默认选路 ' + label
    const routeRoot = new Context()
    const adapter = new FirstRouteAdapter(allowHigh)
    const id = allowHigh ? 'first-route-accept' : 'first-route-fallback'
    const childId = id + '-child'
    const diagFile = join('first-route', id + '.jsonl')
    const diagPath = join(WORKSPACE, diagFile)
    const expected = allowHigh ? { provider: routeProvider, model: 'fixture-route-a', reasoningEffort: 'high' } : parentRoute
    const observed = []
    let parentHandle, childHandle, unregister
    try {
      await routeRoot.plugin(Loader, { baseUrl: import.meta.url })
      for (const row of rows) {
        if (row.id === 'session-persistence-jsonl') await routeRoot.loader.create({ ...row, config: { ...row.config, root: join(BATCH_DIR, id + '-sessions') } })
        else if (row.id === 'extra-plan') await routeRoot.loader.create({ ...row, config: { ...row.config, crossProviderPlannerModel: false, plannerModel: 'fixture-route-a', plannerReasoningEffort: 'high', diagFile } })
        else await routeRoot.loader.create(row)
      }
      await routeRoot.loader.await()
      if (typeof routeRoot.agents?.create !== 'function' || typeof routeRoot.llm?.registerAdapter !== 'function') {
        incompleteCheck(description, '缺少真实宿主创建或适配器注册服务')
        continue
      }
      unregister = routeRoot.llm.registerAdapter([routeProvider], adapter)
      routeRoot.on('llm/stream', (options, next) => {
        observed.push({ sessionId: options.sessionId, ...firstRouteOf(options) })
        return next()
      })
      const parentId = id + '-parent'
      parentHandle = await routeRoot.agents.create({ sessionId: parentId, meta: { cwd: WORKSPACE }, agentOptions: parentRoute })
      const inherited = parentHandle.agent.model.current()
      check(description + ' 父驻留并提供继承路由', routeRoot.agents.get(parentId) === parentHandle.agent && routeMatches(inherited, parentRoute), JSON.stringify(firstRouteOf(inherited)))
      childHandle = await routeRoot.agents.create({ sessionId: childId, meta: { cwd: WORKSPACE, parentSession: parentId, origin: 'subagent', delegationDepth: 1, agentPreset: 'extra-plan-planner' }, agentOptions: { ...inherited, subagentDepth: 1 } })
      const child = childHandle.agent
      if (typeof child.model?.current !== 'function' || typeof child.session?.snapshotEvents !== 'function') {
        incompleteCheck(description, '缺少宿主选择或会话事件的观察能力')
        continue
      }
      const before = { selection: firstRouteOf(child.model.current()), headers: routeHeadersOf(child).length, catalogs: [...adapter.catalogs], resolved: [...adapter.resolved], prepares: adapter.prepared.length, hostStreams: observed.length, adapterStreams: adapter.streams.length }
      const degrade = existsSync(diagPath) ? readFileSync(diagPath, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)).filter(row => row.type === 'degrade' && row.sessionId === childId) : []
      check(description + ' 创建期目录及精确配置预检零生成', routeMatches(before.selection, expected) && before.headers === 0 && before.prepares === 0 && before.hostStreams === 0 && before.adapterStreams === 0 && before.catalogs.length === 1 && before.catalogs[0].provider === routeProvider && before.catalogs[0].models.includes('fixture-route-a') && before.resolved.some(row => row.provider === routeProvider && row.model === 'fixture-route-a'), JSON.stringify(before))
      check(description + ' 只在明确拒档时回退', allowHigh ? degrade.length === 0 : degrade.length === 1 && degrade[0].provider === routeProvider && degrade[0].plannerModel === 'fixture-route-a' && degrade[0].decision === 'inherit-parent' && degrade[0].reason === 'effort-unsupported', JSON.stringify(degrade))
      child.followup({ id: id + '-prompt', role: 'user', content: [{ type: 'text', text: 'controlled first-route fixture prompt' }], source: { kind: 'user' } })
      await child.whenIdle()
      const headers = routeHeadersOf(child).map(event => ({ ...firstRouteOf(event.data?.header?.config), reason: event.data?.reason, adapterDefault: event.data?.header?.adapterDefaults?.reasoningEffort === true }))
      const after = { headers, hostStreams: observed, adapterStreams: adapter.streams, prepares: adapter.prepared, catalogs: adapter.catalogs.length }
      check(description + ' 首个正式请求三方组合一致', child.session.header.id === childId && headers.length === 1 && headers[0].reason === 'initial' && !headers[0].adapterDefault && routeMatches(headers[0], expected) && observed.length === 1 && observed[0].sessionId === childId && routeMatches(observed[0], expected) && adapter.streams.length === 1 && adapter.streams[0].sessionId === childId && routeMatches(adapter.streams[0], expected) && adapter.prepared.length === 1 && adapter.catalogs.length === before.catalogs.length, JSON.stringify(after))
      firstRouteEvidence.push({ label, childId, inherited: firstRouteOf(inherited), expected, before, degrade, after })
    } catch (error) {
      const detail = error instanceof Error ? error.stack || error.message : String(error)
      if (error?.code === 'MODULE_NOT_FOUND' || error?.code === 'ERR_MODULE_NOT_FOUND') incompleteCheck(description, detail)
      else check(description, false, detail)
    } finally {
      try { await childHandle?.dispose() } finally {
        try { await parentHandle?.dispose() } finally {
          try { unregister?.() } finally { await routeRoot.fiber?.dispose() }
        }
      }
    }
  }
  const firstRouteEvidencePath = join(BATCH_DIR, 'first-request-route-evidence.json')
  const firstRouteHostVersion = JSON.parse(readFileSync(join(INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'), 'utf8')).version
  writeFileSync(firstRouteEvidencePath, JSON.stringify({ hostVersion: firstRouteHostVersion, installRoot: INSTALL_ROOT, adapter: 'controlled', actualProvider: 'NOT-RUN', cases: firstRouteEvidence }, null, 2), 'utf8')
  console.log('FIRST_ROUTE_EVIDENCE_PATH=' + firstRouteEvidencePath)

  // 独立 PTC 轨迹：真实 AgentLoop + 正式 PTC registry/runtime；受控 adapter 只决定模型响应，不替代宿主装配或事件。
  // 夹具仅使用 W 隔离目录；真实 provider/生产/GUI/HUMAN 始终 NOT-RUN，底层 PTC worker 的实际失败如实落证据。
  const PTC_EVIDENCE_PATH = join(BATCH_DIR, 'ptc-sdk-evidence.json')
  const PTC_INSTALL_ANCHOR = INSTALL_ROOT === null ? null : join(INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
  const PTC_SESSION_ROOT = join(BATCH_DIR, 'ptc-sessions')
  mkdirSync(PTC_SESSION_ROOT, { recursive: true })
  const PTC_PROMPT_ID = (state, index) => state.id + '-user-' + String(index)
  const ptcDrive = async (state, index) => {
    state.handle.agent.followup({ id: PTC_PROMPT_ID(state, index), role: 'user', content: [{ type: 'text', text: 'controlled PTC fixture prompt ' + String(index) }], source: { kind: 'user' } })
    await state.handle.agent.whenIdle()
  }
  const ptcRunCode = (id, code, description) => ({ kind: 'tool', id, name: 'run_code', arguments: JSON.stringify({ code, description }) })
  const ptcText = (text) => ({ kind: 'text', text })
  const ptcReadCode = "const r = await tools.read({ file_path: " + JSON.stringify(join(WORKSPACE, 'AGENTS.md')) + " }); inspect(r);"
  const ptcRejectCode = "const r = await tools.save_probe({}); inspect(r);"
  const ptcRoots = new Set()
  const ptcTrajectories = []
  const ptcEvaluations = []
  const ptcOriginalWarn = console.warn
  const ptcOrphanWarnings = []
  console.warn = (...args) => {
    const text = args.map((item) => typeof item === 'string' ? item : String(item)).join(' ')
    if (text.includes('is live without its parent agent')) ptcOrphanWarnings.push(text)
    ptcOriginalWarn(...args)
  }
  function ptcObserveRequest(state, options, requestIndex) {
    const agent = state.handle?.agent
    const events = agent !== undefined && typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents() : []
    const rows = Array.isArray(events) ? events : []
    const rawMessages = options !== null && typeof options === 'object' && Array.isArray(options.messages) ? options.messages : []
    const rawSystemInputs = rawMessages.filter((message) => message?.role === 'system' && message?.source?.kind === 'system-prompt').map((message) => ({ messageId: typeof message.id === 'string' ? message.id : null, role: message.role, sections: ptcSectionsOf(message), sdk: ptcSdkOfSystemMessage(message) }))
    const active = rawSystemInputs.filter((item) => item.sdk !== null).at(-1)
    const sdk = active === undefined ? { present: false } : { present: true, messageId: active.messageId, hash: active.sdk.hash, textLength: active.sdk.textLength, names: [...active.sdk.names] }
    state.requests.push({ requestIndex, sessionId: typeof agent?.session?.header?.id === 'string' ? agent.session.header.id : null, role: state.role, phase: agent === undefined ? 'unknown' : gate.isBootstrapPhase(agent) ? 'F' : 'L', durableEventCount: rows.length, durableLastSeq: rows.length === 0 ? null : (Number.isInteger(rows.at(-1)?.seq) ? rows.at(-1).seq : null), directToolNames: Array.isArray(options?.tools) ? options.tools.map((tool) => tool?.name).filter((name) => typeof name === 'string') : null, sdk, rawSystemInputs, durableSystemsAtRequest: ptcDurableSystemEvents(rows) })
  }
  async function ptcBootRoot(label, anchoredBootstrap, creativeMode) {
    if (PTC_INSTALL_ANCHOR === null || !existsSync(PTC_INSTALL_ANCHOR)) throw new Error('PTC专项缺少已核对的真实dsh安装锚')
    const ptcRoot = new Context()
    ptcRoots.add(ptcRoot)
    ptcRoot.provide('profileContext', { home: HOME_DIR, dir: HOME_DIR, patchPath: join(HOME_DIR, 'cordis.patch.yml'), installAnchor: PTC_INSTALL_ANCHOR })
    await ptcRoot.plugin(Loader, { baseUrl: import.meta.url })
    const rows = [
      { id: 'llm', name: '@deepseek-ai/dsh-llm' },
      { id: 'session', name: '@deepseek-ai/dsh-session-store' },
      { id: 'session-data-persisted', name: '@deepseek-ai/dsh-session-data-persisted' },
      { id: 'session-persistence-jsonl', name: '@deepseek-ai/dsh-session-persistence-jsonl', config: { root: PTC_SESSION_ROOT, compression: 'zstd' } },
      { id: 'working-directory', name: '@deepseek-ai/dsh-working-directory', config: { defaultDirectory: WORKSPACE } },
      { id: 'session-projection', name: '@deepseek-ai/dsh-session-projection' },
      { id: 'agent', name: '@deepseek-ai/dsh-agent' },
      { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: '' } },
      { id: 'tools', name: '@deepseek-ai/dsh-tools' },
      { id: 'subprocess', name: '@deepseek-ai/dsh-subprocess-local' },
      { id: 'sandbox-policy', name: '@deepseek-ai/dsh-sandbox-policy', config: { mode: 'workspace-write', workspaceRoot: WORKSPACE } },
      { id: 'fs-sandbox', name: '@deepseek-ai/dsh-fs-sandbox', config: { cwd: WORKSPACE } },
      { id: 'fs-observation-policy', name: '@deepseek-ai/dsh-fs-observation-policy' },
      { id: 'sandbox', name: '@deepseek-ai/dsh-sandbox-local' },
      { id: 'ptc-runtime', name: '@deepseek-ai/dsh-ptc-runtime-node' },
      { id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' },
      { id: 'extra-plan', name: pathToFileURL(PLUGIN_PATH).href, config: { ...assetExtraConfig, anchoredBootstrap, creativeMode, usageLedger: { enabled: false, path: '' }, diagFile: join(BATCH_DIR, 'extra-plan-errors-' + label + '.jsonl') } },
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
      { id: 'skill', name: '@deepseek-ai/dsh-skill' },
      { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem', config: { includeDefaultRoots: false, dshHome: HOME_DIR, agentsHome: join(BATCH_DIR, 'ptc-agents-home'), customSkillDirs: [SKILLS_ROOT], watch: false } },
      { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
      { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
      { id: 'agent-loop', name: '@deepseek-ai/dsh-agent-loop' },
    ]
    for (const row of rows) await ptcRoot.loader.create(row)
    await ptcRoot.loader.await()
    return ptcRoot
  }
  function ptcState(id, role, provider, script, anchoredBootstrap, creativeMode, parentMode = 'live') {
    const state = { id, role, provider, anchoredBootstrap, creativeMode, parentMode, parentId: null, ptcRoot: undefined, requests: [], handle: undefined, adapter: undefined }
    state.adapter = new ScriptedPtcAdapter(script, (options, requestIndex) => ptcObserveRequest(state, options, requestIndex))
    return state
  }
  async function ptcCreateAgent(ptcRoot, state) {
    state.ptcRoot = ptcRoot
    if (state.role === 'planner' || state.role === 'prober') {
      state.parentId = state.id + '-parent'
      if (state.parentMode === 'live') {
        if (ptcRoot.agents.get(state.parentId) === undefined) await ptcRoot.agents.create({ sessionId: state.parentId, meta: { cwd: WORKSPACE }, agentOptions: { provider: state.parentId + '-provider', model: 'ptc-controlled-model' } })
        if (ptcRoot.agents.get(state.parentId) === undefined) throw new Error('PTC专项未能创建真实父Agent：' + state.parentId)
      }
    }
    ptcRoot.llm.registerAdapter([state.provider], state.adapter)
    const meta = { cwd: WORKSPACE }
    if (state.role === 'planner' || state.role === 'prober') Object.assign(meta, { origin: 'subagent', delegationDepth: 1, parentSession: state.parentId, agentPreset: state.role === 'planner' ? 'extra-plan-planner' : 'extra-plan-prober' })
    state.handle = await ptcRoot.agents.create({ sessionId: state.id, meta, agentOptions: { provider: state.provider, model: 'ptc-controlled-model' } })
    return state
  }
  function ptcFinalize(state) {
    const events = state.handle.agent.session.snapshotEvents()
    const rows = Array.isArray(events) ? events : []
    const header = safeCopy(state.handle.agent.session.header ?? null)
    return {
      id: state.id, role: state.role, anchoredBootstrap: state.anchoredBootstrap, creativeMode: state.creativeMode, parentMode: state.role === 'planner' || state.role === 'prober' ? state.parentMode : null, parentId: state.parentId, parentAgentLive: typeof header?.parentSession === 'string' && state.ptcRoot !== undefined ? state.ptcRoot.agents.get(header.parentSession) !== undefined : null, provider: state.provider, sessionId: typeof header?.id === 'string' ? header.id : null, sessionHeader: header, requestCount: state.adapter.calls, requests: state.requests, durableEventCount: rows.length, durableSystemEvents: ptcDurableSystemEvents(rows),
      toolCalls: rows.filter((event) => event?.type === 'tool/call').map((event) => ({ seq: event.seq, name: event?.data?.name, callId: event?.data?.callId, turn: event?.data?.turn, step: event?.data?.step, argumentsTextLength: typeof event?.data?.arguments === 'string' ? event.data.arguments.length : null })),
      toolResults: rows.filter((event) => event?.type === 'tool/result').map((event) => { const message = event?.data?.message; const content = Array.isArray(message?.content) ? message.content : []; const text = content.map((block) => typeof block?.text === 'string' ? block.text : '').join('\n'); return { seq: event.seq, isError: message?.isError === true, text: text.length > 2000 ? text.slice(0, 2000) + '…' : text, textLength: text.length } }),
      stepEnds: rows.filter((event) => event?.type === 'step/end').map((event) => ({ seq: event.seq, turn: event?.data?.turn, step: event?.data?.step })),
    }
  }
  function ptcRecordEvaluation(record, expectedPluginNames, label) {
    const evaluation = evaluatePtcAnchoredSdkTrajectory(record, expectedPluginNames)
    ptcEvaluations.push({ trajectory: record.id, label, expectedPluginNames: [...expectedPluginNames].sort(), ...evaluation })
    check(label, evaluation.status === 'PASS', evaluation.failures.join(','))
    return evaluation
  }
  const ptcGenericScript = (tag) => [ptcRunCode(tag + '-call-1', ptcReadCode, 'controlled admitted first tool'), ptcText('controlled first L observed'), ptcText('controlled stable L observed')]
  let primaryRecord
  let coldRecord
  let negativeControls = []
  try {
    // main / A=1 / C=0：同一独立根内覆盖无 durable、首工具准入、L 拒绝、UNKNOWN_TOOL 早退及稳定续步。
    const mainC0 = await ptcBootRoot('main-c0', true, false)
    const primary = await ptcCreateAgent(mainC0, ptcState('ptc-main-c0-primary', 'main', 'ptc-main-c0-primary-provider', [ptcText('controlled F assistant-only stop'), ptcRunCode('ptc-main-c0-primary-call-2', ptcReadCode, 'controlled admitted first run_code'), ptcRunCode('ptc-main-c0-primary-call-3', ptcRejectCode, 'controlled L gated member rejection'), { kind: 'tool', id: 'ptc-main-c0-primary-call-4', name: 'save_probe', arguments: '{}' }, ptcText('controlled first L stop'), ptcText('controlled stable L stop')], true, false))
    await ptcDrive(primary, 1)
    const afterNoCall = primary.handle.agent.session.snapshotEvents()
    check('PTC main A1 C0 仅assistant文本无durable tool/call仍为F且SDK隐藏', primary.adapter.calls === 1 && primary.requests.length === 1 && primary.requests[0].phase === 'F' && primary.requests[0].sdk.present === false && Array.isArray(afterNoCall) && !afterNoCall.some((event) => event?.type === 'tool/call'))
    await ptcDrive(primary, 2)
    await ptcDrive(primary, 3)
    primaryRecord = ptcFinalize(primary)
    ptcTrajectories.push(primaryRecord)
    const primaryL = evaluatePtcAnchoredSdkTrajectory(primaryRecord, PTC_EXPECTED_PLUGIN_TOOLS.main)
    ptcEvaluations.push({ trajectory: primaryRecord.id, label: 'PTC main A1 C0 first-L/稳定续步', expectedPluginNames: [...PTC_EXPECTED_PLUGIN_TOOLS.main], ...primaryL })
    check('PTC main A1 C0 六请求轨迹：首完整SDK含四工具且唯一append、下一L复用不重发', primaryRecord.requestCount === 6 && primaryL.status === 'PASS', primaryL.failures.join(',') + ' calls=' + primaryRecord.requestCount)
    const firstToolResult = primaryRecord.toolResults[0] ?? {}
    check('PTC main A1 C0 首个run_code经宿主声明并提交durable调用（执行结果如实记录，不伪造成功）', primaryRecord.toolCalls[0]?.name === 'run_code' && ((firstToolResult.isError === true && /worker-exit|spawn EPERM|workspace grant failed/.test(firstToolResult.text ?? '')) || (firstToolResult.isError === false && /<content>/.test(firstToolResult.text ?? ''))))
    check('PTC main A1 C0 L内受控闸门真实拒绝并记录工具结果', primaryRecord.toolCalls[1]?.name === 'run_code' && primaryRecord.toolResults[1]?.isError === true && (primaryRecord.toolResults[1]?.text ?? '').includes('拆解预审未通过'))
    check('PTC main A1 C0 直呼绑定名由宿主UNKNOWN_TOOL早退且durable调用已提交', primaryRecord.toolCalls[2]?.name === 'save_probe' && primaryRecord.toolResults[2]?.isError === true && (primaryRecord.toolResults[2]?.text ?? '').includes('unknown tool "save_probe"'))
    const fGateFirst = await ptcCreateAgent(mainC0, ptcState('ptc-main-c0-f-plugin-gate-first', 'main', 'ptc-main-c0-f-plugin-gate-provider', [{ kind: 'tool', id: 'ptc-main-c0-f-plugin-gate-call-1', name: 'save_probe', arguments: '{}' }, ptcText('controlled L after F plugin gate stop'), ptcText('controlled stable L after F plugin gate')], true, false))
    await ptcDrive(fGateFirst, 1)
    await ptcDrive(fGateFirst, 2)
    const fGateRecord = ptcFinalize(fGateFirst)
    ptcTrajectories.push(fGateRecord)
    ptcRecordEvaluation(fGateRecord, PTC_EXPECTED_PLUGIN_TOOLS.main, 'PTC main A1 C0 首工具在F阶段被插件闸门拒绝：durable已提交，下一L完整且唯一append')
    check('PTC main A1 C0 F阶段直呼save_probe的真实结果为插件闸门拒绝（不称UNKNOWN_TOOL）', fGateRecord.toolCalls[0]?.name === 'save_probe' && fGateRecord.toolResults[0]?.isError === true && (fGateRecord.toolResults[0]?.text ?? '').includes('子代理未放行：save_probe') && !(fGateRecord.toolResults[0]?.text ?? '').includes('unknown tool'))
    const hostUnknownFirst = await ptcCreateAgent(mainC0, ptcState('ptc-main-c0-host-unknown-first', 'main', 'ptc-main-c0-host-unknown-provider', [{ kind: 'tool', id: 'ptc-main-c0-host-unknown-call-1', name: 'read', arguments: JSON.stringify({ file_path: join(WORKSPACE, 'AGENTS.md') }) }, ptcText('controlled L after host UNKNOWN_TOOL stop'), ptcText('controlled stable L after host UNKNOWN_TOOL')], true, false))
    await ptcDrive(hostUnknownFirst, 1)
    await ptcDrive(hostUnknownFirst, 2)
    const hostUnknownRecord = ptcFinalize(hostUnknownFirst)
    ptcTrajectories.push(hostUnknownRecord)
    ptcRecordEvaluation(hostUnknownRecord, PTC_EXPECTED_PLUGIN_TOOLS.main, 'PTC main A1 C0 宿主UNKNOWN_TOOL作为首个调用：durable已提交，下一L完整且唯一append')
    check('PTC main A1 C0 首个直呼read由宿主UNKNOWN_TOOL早退且真实结果文本含unknown tool', hostUnknownRecord.toolCalls[0]?.name === 'read' && hostUnknownRecord.toolResults[0]?.isError === true && (hostUnknownRecord.toolResults[0]?.text ?? '').includes('unknown tool "read"') && (hostUnknownRecord.toolResults[0]?.text ?? '').includes('run_code'))
    const rejectFirst = await ptcCreateAgent(mainC0, ptcState('ptc-main-c0-reject-first', 'main', 'ptc-main-c0-reject-provider', [ptcRunCode('ptc-main-c0-reject-call-1', ptcRejectCode, 'controlled rejected first tool'), ptcText('controlled L after reject stop'), ptcText('controlled stable L after reject')], true, false))
    await ptcDrive(rejectFirst, 1)
    await ptcDrive(rejectFirst, 2)
    const rejectRecord = ptcFinalize(rejectFirst)
    ptcTrajectories.push(rejectRecord)
    ptcRecordEvaluation(rejectRecord, PTC_EXPECTED_PLUGIN_TOOLS.main, 'PTC main A1 C0 首工具run_code拆解预审被插件闸门拒绝：durable已提交，下一L完整且唯一append')
    check('PTC main A1 C0 不同Session的首工具轨迹各自独立完成且未串用', new Set([primaryRecord.sessionId, fGateRecord.sessionId, hostUnknownRecord.sessionId, rejectRecord.sessionId]).size === 4)
    const negWrong = safeCopy(primaryRecord)
    const firstActualL = negWrong.requests.find((request) => request.phase === 'L')
    negWrong.requests[0].sdk = safeCopy(firstActualL.sdk)
    const negWrongEval = evaluatePtcAnchoredSdkTrajectory(negWrong, PTC_EXPECTED_PLUGIN_TOOLS.main)
    const negDuplicate = safeCopy(primaryRecord)
    const authorityEvent = negDuplicate.durableSystemEvents.find((event) => event.sdk !== null && event.surfaceOp === 'append')
    const maxSystemSeq = Math.max(...negDuplicate.durableSystemEvents.map((event) => Number.isInteger(event.seq) ? event.seq : 0))
    negDuplicate.durableSystemEvents.push({ ...safeCopy(authorityEvent), seq: maxSystemSeq + 1, id: 'negative-duplicate-sdk-append' })
    const negDuplicateEval = evaluatePtcAnchoredSdkTrajectory(negDuplicate, PTC_EXPECTED_PLUGIN_TOOLS.main)
    negativeControls = [{ id: 'negative-f-sdk-visible', mutation: '把首L的合法SDK复制到F请求（错误顺序）', ...negWrongEval }, { id: 'negative-second-sdk-append', mutation: '在durable系统事件追加第二个同哈希tools:sdk append', ...negDuplicateEval }]
    check('PTC专项独立负例：错误顺序与重复append均被判FAIL', negWrongEval.status === 'FAIL' && negWrongEval.failures.includes('F-sdk-visible') && negDuplicateEval.status === 'FAIL' && negDuplicateEval.failures.includes('sdk-append-count:2'), JSON.stringify(negativeControls.map((item) => [item.id, item.status, item.failures])))

    // 其余 A=1 可复现性：main C=1，planner C=0/C=1，prober C=0 新合同。
    const mainC1 = await ptcBootRoot('main-c1', true, true)
    const mainC1State = await ptcCreateAgent(mainC1, ptcState('ptc-main-c1', 'main', 'ptc-main-c1-provider', ptcGenericScript('ptc-main-c1'), true, true))
    await ptcDrive(mainC1State, 1)
    await ptcDrive(mainC1State, 2)
    const mainC1Record = ptcFinalize(mainC1State)
    ptcTrajectories.push(mainC1Record)
    ptcRecordEvaluation(mainC1Record, PTC_EXPECTED_PLUGIN_TOOLS.main, 'PTC main A1 C1 首L完整、唯一append且下一L复用')
    for (const creative of [false, true]) {
      const tag = 'ptc-planner-c' + (creative ? '1' : '0')
      const plannerRoot = await ptcBootRoot('planner-c' + String(Number(creative)), true, creative)
      const plannerState = await ptcCreateAgent(plannerRoot, ptcState(tag, 'planner', tag + '-provider', ptcGenericScript(tag), true, creative))
      await ptcDrive(plannerState, 1)
      await ptcDrive(plannerState, 2)
      const plannerRecord = ptcFinalize(plannerState)
      ptcTrajectories.push(plannerRecord)
      ptcRecordEvaluation(plannerRecord, PTC_EXPECTED_PLUGIN_TOOLS.planner, 'PTC planner A1 C=' + (creative ? '1' : '0') + ' 仅原save_plan/edit_plan_draft、唯一append且下一L复用')
    }
    const proberRoot = await ptcBootRoot('prober-c0', true, false)
    const proberState = await ptcCreateAgent(proberRoot, ptcState('ptc-prober-c0', 'prober', 'ptc-prober-c0-provider', ptcGenericScript('ptc-prober-c0'), true, false))
    await ptcDrive(proberState, 1)
    await ptcDrive(proberState, 2)
    const proberRecord = ptcFinalize(proberState)
    ptcTrajectories.push(proberRecord)
    const proberF = proberRecord.requests[0]
    const proberFirstL = proberRecord.requests[1]
    const proberLaterL = proberRecord.requests[2]
    const proberExpected = JSON.stringify([...PTC_EXPECTED_PLUGIN_TOOLS.prober])
    const proberSystemsAtF = Array.isArray(proberF?.durableSystemsAtRequest) ? proberF.durableSystemsAtRequest : []
    const proberSystemsAtFirstL = Array.isArray(proberFirstL?.durableSystemsAtRequest) ? proberFirstL.durableSystemsAtRequest : []
    const proberSystemsAtLaterL = Array.isArray(proberLaterL?.durableSystemsAtRequest) ? proberLaterL.durableSystemsAtRequest : []
    const proberSdkAppendsOf = (systems) => systems.filter((event) => event?.sdk !== null && event?.sdk !== undefined && event?.surfaceOp === 'append')
    const proberSdkAtF = proberSdkAppendsOf(proberSystemsAtF)
    const proberSdkAtFirstL = proberSdkAppendsOf(proberSystemsAtFirstL)
    const proberSdkAtLaterL = proberSdkAppendsOf(proberSystemsAtLaterL)
    const proberFinalSdkAppends = proberSdkAppendsOf(Array.isArray(proberRecord.durableSystemEvents) ? proberRecord.durableSystemEvents : [])
    const proberAuthority = proberFinalSdkAppends.length === 1 ? proberFinalSdkAppends[0] : null
    const proberLiveProof = proberRecord.parentAgentLive === true && proberRecord.parentMode === 'live' && proberRecord.sessionHeader?.origin === 'subagent' && proberRecord.sessionHeader?.parentSession === proberRecord.parentId && proberRecord.sessionHeader?.agentPreset === 'extra-plan-prober'
    const proberFNames = Array.isArray(proberF?.sdk?.names) ? proberF.sdk.names : []
    // 新合同：prober 非锚定，F 首请求 SDK 即含且仅含 save_probe，且该 SDK 已是本会话唯一 durable tools:sdk append。
    const proberFHasOwnTools = proberF?.phase === 'F' && proberF?.requestIndex === 1 && proberF?.sdk?.present === true && JSON.stringify(ptcPluginToolNames(proberF.sdk)) === proberExpected && proberFNames.includes('save_probe') && !['save_plan', 'edit_plan_draft', 'extra_plan_gate'].some((name) => proberFNames.includes(name)) && proberAuthority !== null && proberF.sdk.messageId === proberAuthority.id && proberF.sdk.hash === proberAuthority.sdk.hash && proberSdkAtF.length === 1 && proberSdkAtF[0].id === proberAuthority.id && proberSdkAtF[0].sdk.hash === proberAuthority.sdk.hash
    const proberFirstLReuses = proberFirstL?.phase === 'L' && proberFirstL?.requestIndex === 2 && proberFirstL?.sdk?.present === true && proberAuthority !== null && proberFirstL.sdk.messageId === proberF?.sdk?.messageId && proberFirstL.sdk.hash === proberF?.sdk?.hash && proberFirstL.sdk.messageId === proberAuthority.id && proberFirstL.sdk.hash === proberAuthority.sdk.hash && JSON.stringify(ptcPluginToolNames(proberFirstL.sdk)) === proberExpected && proberSdkAtFirstL.length === 1 && proberSdkAtFirstL[0].id === proberAuthority.id && proberSdkAtFirstL[0].sdk.hash === proberAuthority.sdk.hash && JSON.stringify(proberSystemsAtFirstL) === JSON.stringify(proberSystemsAtF)
    const proberLaterLReuses = proberLaterL?.phase === 'L' && proberLaterL?.requestIndex === 3 && proberLaterL?.sdk?.present === true && proberAuthority !== null && proberLaterL.sdk.messageId === proberF?.sdk?.messageId && proberLaterL.sdk.hash === proberF?.sdk?.hash && proberLaterL.sdk.messageId === proberAuthority.id && proberLaterL.sdk.hash === proberAuthority.sdk.hash && JSON.stringify(ptcPluginToolNames(proberLaterL.sdk)) === proberExpected && proberSdkAtLaterL.length === 1 && proberSdkAtLaterL[0].id === proberAuthority.id && proberSdkAtLaterL[0].sdk.hash === proberAuthority.sdk.hash && JSON.stringify(proberSystemsAtLaterL) === JSON.stringify(proberSystemsAtF) && proberFinalSdkAppends.length === 1
    check('PTC prober A1 C0 真实live子会话：同root父Agent存活、F首请求SDK已含且仅含save_probe（已有唯一权威append）', proberLiveProof && proberFHasOwnTools)
    check('PTC prober A1 C0 新合同：首个L与F同messageId/hash并仍仅含save_probe，无新tools:sdk append', proberFirstLReuses)
    check('PTC prober A1 C0 新合同：后续L(requestIndex=3)复用同一SDK与messageId/hash，全程tools:sdk append恰1次', proberLaterLReuses)
    const proberFailures = []
    if (!proberLiveProof) proberFailures.push('live-parent-proof')
    if (!proberFHasOwnTools) proberFailures.push('F-sdk-own-tools-or-authority')
    if (!proberFirstLReuses) proberFailures.push('first-L-sdk-reuse')
    if (!proberLaterLReuses) proberFailures.push('later-L-sdk-reuse-or-append-count')
    ptcEvaluations.push({ trajectory: proberRecord.id, label: 'PTC prober A1 C0 新合同：F首请求SDK已含且仅含save_probe，F/首个L/后续L同messageId/hash且全程唯一append', expectedPluginNames: [...PTC_EXPECTED_PLUGIN_TOOLS.prober], status: proberFailures.length === 0 ? 'PASS' : 'FAIL', failures: proberFailures })

    // 缺父fail-open诊断对照：仅记录旧缺父形状被当root并会走新交接，不称作prober排除项。
    const orphanState = await ptcCreateAgent(proberRoot, ptcState('ptc-prober-orphan-c0', 'prober', 'ptc-prober-orphan-c0-provider', ptcGenericScript('ptc-prober-orphan-c0'), true, false, 'orphan'))
    await ptcDrive(orphanState, 1)
    await ptcDrive(orphanState, 2)
    const orphanRecord = ptcFinalize(orphanState)
    ptcTrajectories.push(orphanRecord)
    const orphanEval = evaluatePtcAnchoredSdkTrajectory(orphanRecord, PTC_EXPECTED_PLUGIN_TOOLS.prober)
    ptcEvaluations.push({ trajectory: orphanRecord.id, label: 'PTC fail-open诊断对照（非prober排除项）：缺父prober被当root，新step-end交接使首L带save_probe', expectedPluginNames: [...PTC_EXPECTED_PLUGIN_TOOLS.prober], ...orphanEval })
    check('PTC fail-open诊断对照（非prober排除项）：缺父prober被当root并触发新交接，首L含save_probe', orphanRecord.parentAgentLive === false && orphanRecord.parentMode === 'orphan' && orphanEval.status === 'PASS', orphanEval.failures.join(','))

    // A=0 新合同：非锚定 main/planner 的 F 首请求 SDK 即含各自角色插件工具（toolNamesFor 不做锚定隐藏）；
    // 首个 L 与后续 L 复用同一 durable tools:sdk，不再由既有 pre-step 兜底补发，也不产生新的 tools:sdk append。
    for (const creative of [false, true]) {
      const cLabel = creative ? '1' : '0'
      const tag = 'ptc-a0-main-c' + cLabel
      const a0Root = await ptcBootRoot('a0-main-c' + String(Number(creative)), false, creative)
      const a0State = await ptcCreateAgent(a0Root, ptcState(tag, 'main', tag + '-provider', ptcGenericScript(tag), false, creative))
      await ptcDrive(a0State, 1)
      await ptcDrive(a0State, 2)
      const a0Record = ptcFinalize(a0State)
      ptcTrajectories.push(a0Record)
      const firstA0 = a0Record.requests[0]
      const secondA0 = a0Record.requests[1]
      const lastA0 = a0Record.requests.at(-1)
      const a0ExpectedMain = JSON.stringify([...PTC_EXPECTED_PLUGIN_TOOLS.main])
      const a0SystemsAppendOf = (request) => Array.isArray(request?.durableSystemsAtRequest) ? request.durableSystemsAtRequest.filter((event) => event?.sdk !== null && event?.sdk !== undefined && event?.surfaceOp === 'append') : []
      const a0Appends = a0Record.durableSystemEvents.filter((event) => event?.sdk !== null && event?.sdk !== undefined && event?.surfaceOp === 'append')
      const a0Authority = a0Appends.length === 1 ? a0Appends[0] : null
      const a0SdkAtF = a0SystemsAppendOf(firstA0)
      const a0FNames = Array.isArray(firstA0?.sdk?.names) ? firstA0.sdk.names : []
      const a0FHasAll = firstA0?.phase === 'F' && firstA0?.requestIndex === 1 && firstA0?.sdk?.present === true && JSON.stringify(ptcPluginToolNames(firstA0.sdk)) === a0ExpectedMain && ['save_plan', 'edit_plan_draft', 'save_probe', 'extra_plan_gate'].every((name) => a0FNames.includes(name)) && a0Authority !== null && firstA0.sdk.messageId === a0Authority.id && firstA0.sdk.hash === a0Authority.sdk.hash && a0SdkAtF.length === 1 && a0SdkAtF[0].id === a0Authority.id && a0SdkAtF[0].sdk.hash === a0Authority.sdk.hash
      const a0Reuses = (request) => request?.phase === 'L' && request?.sdk?.present === true && a0Authority !== null && request.sdk.messageId === a0Authority.id && request.sdk.hash === a0Authority.sdk.hash && request.sdk.messageId === firstA0?.sdk?.messageId && request.sdk.hash === firstA0?.sdk?.hash && JSON.stringify(ptcPluginToolNames(request.sdk)) === a0ExpectedMain
      const a0FirstLReuses = secondA0?.requestIndex === 2 && a0Reuses(secondA0)
      const a0LastLReuses = lastA0?.requestIndex === 3 && a0Reuses(lastA0) && a0Appends.length === 1 && lastA0?.sdk?.messageId === secondA0?.sdk?.messageId && lastA0?.sdk?.hash === secondA0?.sdk?.hash
      check('PTC A0 main C=' + cLabel + ' 新合同：F首请求SDK即含主角色四工具且已有唯一权威append', a0FHasAll)
      check('PTC A0 main C=' + cLabel + ' 新合同：首个L复用F的SDK同messageId/hash且仍含四工具，无新append', a0FirstLReuses)
      check('PTC A0 main C=' + cLabel + ' 新合同：最后请求(requestIndex=3)仍复用同一SDK，全程tools:sdk append恰1次', a0LastLReuses)
      const a0Failures = []
      if (!a0FHasAll) a0Failures.push('F-sdk-four-tools-or-authority')
      if (!a0FirstLReuses) a0Failures.push('first-L-sdk-reuse')
      if (!a0LastLReuses) a0Failures.push('last-L-sdk-reuse-or-append-count')
      ptcEvaluations.push({ trajectory: a0Record.id, label: 'PTC A0 main C=' + cLabel + ' 新合同：F首请求SDK即含四工具、首个L与后续L复用同messageId/hash且全程唯一append', expectedPluginNames: [...PTC_EXPECTED_PLUGIN_TOOLS.main], status: a0Failures.length === 0 ? 'PASS' : 'FAIL', failures: a0Failures })
      // 同循环新增 A=0 planner 轨迹：F 首请求即仅含 save_plan/edit_plan_draft，后续请求全程复用同一 durable SDK。
      const plannerTag = 'ptc-a0-planner-c' + cLabel
      const a0PlannerState = await ptcCreateAgent(a0Root, ptcState(plannerTag, 'planner', plannerTag + '-provider', ptcGenericScript(plannerTag), false, creative))
      await ptcDrive(a0PlannerState, 1)
      await ptcDrive(a0PlannerState, 2)
      const a0PlannerRecord = ptcFinalize(a0PlannerState)
      ptcTrajectories.push(a0PlannerRecord)
      const a0PlannerF = a0PlannerRecord.requests[0]
      const a0PlannerFirstL = a0PlannerRecord.requests[1]
      const a0PlannerLastL = a0PlannerRecord.requests.at(-1)
      const a0PlannerExpected = JSON.stringify([...PTC_EXPECTED_PLUGIN_TOOLS.planner])
      const a0PlannerAppends = a0PlannerRecord.durableSystemEvents.filter((event) => event?.sdk !== null && event?.sdk !== undefined && event?.surfaceOp === 'append')
      const a0PlannerAuthority = a0PlannerAppends.length === 1 ? a0PlannerAppends[0] : null
      const a0PlannerSdkAtF = a0SystemsAppendOf(a0PlannerF)
      const a0PlannerFNames = Array.isArray(a0PlannerF?.sdk?.names) ? a0PlannerF.sdk.names : []
      const a0PlannerFHasOwnTools = a0PlannerF?.phase === 'F' && a0PlannerF?.requestIndex === 1 && a0PlannerF?.sdk?.present === true && JSON.stringify(ptcPluginToolNames(a0PlannerF.sdk)) === a0PlannerExpected && a0PlannerFNames.includes('save_plan') && a0PlannerFNames.includes('edit_plan_draft') && !a0PlannerFNames.includes('save_probe') && !a0PlannerFNames.includes('extra_plan_gate') && a0PlannerAuthority !== null && a0PlannerF.sdk.messageId === a0PlannerAuthority.id && a0PlannerF.sdk.hash === a0PlannerAuthority.sdk.hash && a0PlannerSdkAtF.length === 1 && a0PlannerSdkAtF[0].id === a0PlannerAuthority.id && a0PlannerSdkAtF[0].sdk.hash === a0PlannerAuthority.sdk.hash
      const a0PlannerReuses = (request) => request?.phase === 'L' && request?.sdk?.present === true && a0PlannerAuthority !== null && request.sdk.messageId === a0PlannerAuthority.id && request.sdk.hash === a0PlannerAuthority.sdk.hash && request.sdk.messageId === a0PlannerF?.sdk?.messageId && request.sdk.hash === a0PlannerF?.sdk?.hash && JSON.stringify(ptcPluginToolNames(request.sdk)) === a0PlannerExpected
      const a0PlannerFirstLReuses = a0PlannerFirstL?.requestIndex === 2 && a0PlannerReuses(a0PlannerFirstL)
      const a0PlannerLastLReuses = a0PlannerLastL?.requestIndex === 3 && a0PlannerReuses(a0PlannerLastL) && a0PlannerAppends.length === 1 && a0PlannerLastL?.sdk?.messageId === a0PlannerFirstL?.sdk?.messageId && a0PlannerLastL?.sdk?.hash === a0PlannerFirstL?.sdk?.hash
      check('PTC A0 planner C=' + cLabel + ' 新合同：F首请求SDK即含且仅含save_plan/edit_plan_draft（已有唯一权威append）', a0PlannerFHasOwnTools)
      check('PTC A0 planner C=' + cLabel + ' 新合同：首个L复用F的SDK同messageId/hash且仍仅含save_plan/edit_plan_draft，无新append', a0PlannerFirstLReuses)
      check('PTC A0 planner C=' + cLabel + ' 新合同：后续L(requestIndex=3)仍复用同一SDK，全程tools:sdk append恰1次', a0PlannerLastLReuses)
      const a0PlannerFailures = []
      if (!a0PlannerFHasOwnTools) a0PlannerFailures.push('F-sdk-planner-tools-or-authority')
      if (!a0PlannerFirstLReuses) a0PlannerFailures.push('first-L-sdk-reuse')
      if (!a0PlannerLastLReuses) a0PlannerFailures.push('later-L-sdk-reuse-or-append-count')
      ptcEvaluations.push({ trajectory: a0PlannerRecord.id, label: 'PTC A0 planner C=' + cLabel + ' 新合同：F首请求SDK即含且仅含save_plan/edit_plan_draft，后续请求复用同messageId/hash且全程唯一append', expectedPluginNames: [...PTC_EXPECTED_PLUGIN_TOOLS.planner], status: a0PlannerFailures.length === 0 ? 'PASS' : 'FAIL', failures: a0PlannerFailures })
    }

    // 冷恢复：释放整棵原宿主与全部agent，再用新Context从持久Session恢复已进入L的原轨迹。
    for (const state of [primary, fGateFirst, hostUnknownFirst, rejectFirst]) await state.handle.dispose()
    await mainC0.sessionPersistence.flush()
    await mainC0.fiber.dispose()
    ptcRoots.delete(mainC0)
    const coldRoot = await ptcBootRoot('main-c0-cold', true, false)
    const coldState = ptcState('ptc-main-c0-cold', 'main', primaryRecord.provider, [ptcText('controlled resumed L first response'), ptcText('controlled resumed L stable response')], true, false)
    coldRoot.llm.registerAdapter([coldState.provider], coldState.adapter)
    coldState.handle = await coldRoot.agents.resume({ resumeSessionId: primaryRecord.sessionId, agentOptions: { provider: coldState.provider, model: 'ptc-controlled-model' } })
    await ptcDrive(coldState, 1)
    await ptcDrive(coldState, 2)
    coldRecord = ptcFinalize(coldState)
    const coldFirst = coldRecord.requests[0]
    const coldSecond = coldRecord.requests[1]
    const coldExpected = JSON.stringify([...PTC_EXPECTED_PLUGIN_TOOLS.main])
    check('PTC冷恢复：新Context恢复原L会话，首个请求仍为L并携带完整主角色SDK', coldRecord.sessionId === primaryRecord.sessionId && coldRecord.requestCount === 2 && coldFirst?.phase === 'L' && coldFirst?.sdk?.present === true && JSON.stringify(ptcPluginToolNames(coldFirst.sdk)) === coldExpected && coldFirst.durableEventCount > 0)
    check('PTC冷恢复：续步保持同一历史SDK ID/hash且无新append', coldSecond?.phase === 'L' && coldSecond?.sdk?.present === true && coldSecond.sdk.messageId === coldFirst?.sdk?.messageId && coldSecond.sdk.hash === coldFirst?.sdk?.hash && JSON.stringify(coldRecord.durableSystemEvents) === JSON.stringify(primaryRecord.durableSystemEvents))
  } finally {
    try {
      for (const ptcRoot of ptcRoots) {
        try { await ptcRoot.fiber.dispose() } catch (error) { console.error('PTC Cordis root dispose failed: ' + (error instanceof Error ? error.message : String(error))) }
      }
    } finally {
      console.warn = ptcOriginalWarn
    }
  }
  const ptcLiveChildIds = ['ptc-planner-c0', 'ptc-planner-c1', 'ptc-prober-c0']
  const ptcLiveWarnings = ptcOrphanWarnings.filter((text) => ptcLiveChildIds.some((id) => text.includes('"' + id + '"')))
  check('PTC planner/prober真实live父子：运行日志无缺父被当root告警', ptcLiveWarnings.length === 0, JSON.stringify(ptcLiveWarnings))
  check('PTC fail-open诊断对照：仅缺父orphan触发root gates告警，真实live子会话不触发', ptcOrphanWarnings.some((text) => text.includes('"ptc-prober-orphan-c0"') && text.includes('root gates apply')) && ptcOrphanWarnings.every((text) => text.includes('"ptc-prober-orphan-c0"')), JSON.stringify(ptcOrphanWarnings))
  const ptcHostVersion = PTC_INSTALL_ANCHOR !== null && existsSync(PTC_INSTALL_ANCHOR) ? safeCopy(JSON.parse(readFileSync(PTC_INSTALL_ANCHOR, 'utf8')).version) : null
  const ptcEvidence = { format: 1, hostVersion: ptcHostVersion, installRoot: INSTALL_ROOT, evidenceLevel: 'controlled-host-real-AgentLoop-real-PTC-registry/runtime', sourceHashes: { ...sourceHashes }, boundary: { fixture: 'isolated W under .extra-plan/test-tmp', registry: '@deepseek-ai/dsh-tool-registry-ptc', runtime: '@deepseek-ai/dsh-ptc-runtime-node', sandboxFixtureMode: 'workspace-write', adapter: 'controlled', actualProvider: 'NOT-RUN', production: 'NOT-RUN', gui: 'NOT-RUN', human: 'NOT-RUN' }, orphanWarnings: ptcOrphanWarnings, trajectories: ptcTrajectories, coldRecovery: coldRecord, evaluations: ptcEvaluations, negativeControls }
  if (ptcHostVersion === null) incompleteCheck('PTC专项记录真实宿主版本', '缺少已核对安装锚，无法读取版本')
  else check('PTC专项记录真实dsh宿主版本与受控证据边界', typeof ptcHostVersion === 'string' && ptcHostVersion !== '' && ptcEvidence.boundary.actualProvider === 'NOT-RUN')
  writeFileSync(PTC_EVIDENCE_PATH, JSON.stringify(ptcEvidence, null, 2), 'utf8')
  check('PTC专项请求、durable事件、原始system/message seq/op与负例证据已写入W产物', existsSync(PTC_EVIDENCE_PATH) && statSync(PTC_EVIDENCE_PATH).size > 0)
  console.log('PTC_EVIDENCE_PATH=' + PTC_EVIDENCE_PATH)
} catch (error) {
  const detail = error instanceof Error ? error.stack || error.message : String(error)
  const dependencyMissing = error?.code === 'MODULE_NOT_FOUND' || error?.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (?:package|module)|missing dependency|not installed/i.test(detail)
    if (dependencyMissing) incompleteCheck('真实宿主/公共AgentLoop集成层', detail)
    else check('真实宿主/公共AgentLoop集成层', false, detail)
  }
  } catch (error) {
    const detail = error instanceof Error ? error.stack || error.message : String(error)
    const dependencyMissing = error?.code === 'MODULE_NOT_FOUND' || error?.code === 'ERR_MODULE_NOT_FOUND' || /Cannot find (?:package|module)|missing dependency|not installed/i.test(detail) || /缺少显式\s*(?:DSH_INSTALL_ROOT|安装根)/i.test(detail)
    if (dependencyMissing) incompleteCheck('真实宿主初始化/导入层', detail)
    else check('真实宿主初始化/导入层', false, detail)
  } finally {
    if (handle !== undefined) {
      try { await handle.dispose() } catch (error) { console.error('宿主handle dispose failed: ' + (error instanceof Error ? error.message : String(error))) }
    }
    if (registration !== undefined) {
      try { registration() } catch {}
    }
    if (root !== undefined) {
      try { if (root.fiber !== undefined && typeof root.fiber.dispose === 'function') await root.fiber.dispose() } catch (error) { console.error('Cordis root dispose failed: ' + (error instanceof Error ? error.message : String(error))) }
    }
    if (previousEnv !== null) {
      try {
        for (const [key, value] of Object.entries(previousEnv)) {
          if (value === undefined) delete process.env[key]
          else process.env[key] = value
        }
      } catch (error) {
        console.error('环境恢复 failed: ' + (error instanceof Error ? error.message : String(error)))
      }
    }
    console.log('真实provider/生产/GUI/HUMAN: NOT-RUN')
    console.log('NOT-RUN  1')
    console.log('通过 ' + pass + ', 失败 ' + fail + ', INCOMPLETE ' + incomplete)
    process.exitCode = fail === 0 && incomplete === 0 ? 0 : 1
  }
}
await main()
