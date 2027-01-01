#!/usr/bin/env node
// 实机流程清单校验器（只读）
// 用法：
//   node pe-test/tools/实机流程清单校验.mjs --check
//   node pe-test/tools/实机流程清单校验.mjs --show <A-ID>
//   node pe-test/tools/实机流程清单校验.mjs --help
//
// 约束：
//   - 仅使用 Node 内置模块；只读 pe-test/runbook/ 下的结构化产物与旧文档迁移基线；
//   - 不写盘、不建缓存/报告、不访问网络、不读取真实 profile / 会话；
//   - 仓库根按脚本自身位置解析（pe-test/tools/ → ../..），不依赖当前目录；
//   - 退出码：0=通过 / --show 命中；1=校验发现错误；2=参数错误或 --show 未知 id。
//
// 说明：schema 校验使用本文件内置的轻量 JSON Schema 子集引擎（$ref/type/required/
// properties/additionalProperties/patternProperties/items/uniqueItems/enum/const/
// pattern/minLength/minItems/minProperties/minimum/oneOf/allOf/if-then-else），
// 以及 template.schema.json 声明的 x-semanticConstraints 语义约束。

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { TextDecoder } from 'node:util';

const SCRIPT_FILE = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_FILE);
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
const RUNBOOK_REL = 'pe-test/runbook';
const RUNBOOK_DIR = path.join(REPO_ROOT, 'pe-test', 'runbook');
const VALIDATOR_REL = path.relative(REPO_ROOT, SCRIPT_FILE).split(path.sep).join('/');

const rel = (...parts) => [RUNBOOK_REL, ...parts].join('/');
const MAP_REL = rel('migration-map.json');
const INDEX_REL = rel('index.json');
const README_REL = rel('README.md');
const CASES_REL = rel('cases', 'cases.jsonl');
const CASES_INDEX_REL = rel('cases', 'index.json');
const USER_OPS_REL = rel('rounds', 'user-ops.json');
const OUTCOMES_REL = rel('refs', 'outcomes.json');
const TRAPS_REL = rel('refs', 'traps.json');
const DOMAINS_REL = rel('refs', 'domains.json');

const SCHEMA_RELS = {
  case: rel('schema', 'case.schema.json'),
  round: rel('schema', 'round.schema.json'),
  template: rel('schema', 'template.schema.json'),
};
const ROUND_RELS = [
  rel('rounds', 'native.json'),
  rel('rounds', 'ptc-2a.json'),
  rel('rounds', 'ptc-2b.json'),
  rel('rounds', 'ptc-clean.json'),
];
const SEQUENCE_RELS = [
  rel('rounds', 'sequences', 'planner.json'),
  rel('rounds', 'sequences', 'probe.json'),
  rel('rounds', 'sequences', 'reviewer.json'),
  rel('rounds', 'sequences', 'executor.json'),
];
const TEMPLATE_RELS = [
  rel('templates', 'save-plan.base.json'),
  rel('templates', 'save-plan.modify.json'),
  rel('templates', 'save-plan.probes.json'),
  rel('templates', 'save-probe.payloads.json'),
  rel('templates', 'prompts.json'),
  rel('templates', 'shell-commands.json'),
  rel('templates', 'ptc-run-code.json'),
];
const PURE_SPEC_RELS = new Set([
  rel('templates', 'save-plan.base.json'),
  rel('templates', 'save-plan.modify.json'),
]);
const REFS_JSON_RELS = [OUTCOMES_REL, TRAPS_REL, DOMAINS_REL];
const EXPECTED_JSON_FILE_COUNT =
  1 + Object.keys(SCHEMA_RELS).length + 1 + ROUND_RELS.length + 1 +
  SEQUENCE_RELS.length + TEMPLATE_RELS.length + REFS_JSON_RELS.length + 1; // + index.json

const EXPECTED_COUNTS = {
  sectionHeadings: 62,
  headingsIncludingDocumentTitle: 63,
  caseSourceRows: 66,
  cases: 69,
  uRows: 15,
  cSourceRows: 10,
  cEntries: 14,
  traps: 14,
  domains: 11,
  appendices: 10,
  deliberateChanges: 1,
};

function printUsage(stream = process.stdout) {
  stream.write([
    '实机流程清单校验器（只读，不写盘、不联网、不读取真实 profile/会话）',
    '',
    '用法：',
    '  node pe-test/tools/实机流程清单校验.mjs --check',
    '      全量校验 pe-test/runbook/ 结构化清单、schema 基本约束、ID 唯一与完整、',
    '      引用闭环、声明计数与迁移基线、index.json 交叉一致性，输出计数与错误摘要。',
    '  node pe-test/tools/实机流程清单校验.mjs --show <A-ID>',
    '      直接输出 cases/cases.jsonl 中该 id 的单条 case JSON（pretty print），',
    '      含其 expectation 与 probeExpectations。例：--show A02、--show A57。',
    '  node pe-test/tools/实机流程清单校验.mjs --help',
    '',
    '退出码：0=通过或 --show 命中；1=校验失败；2=未知/不完整参数或 --show 未知 id。',
    '路径按脚本自身位置解析仓库根，可在任意当前目录运行。',
    '',
  ].join('\n'));
}

function readUtf8(abs) {
  const buf = fs.readFileSync(abs);
  return new TextDecoder('utf-8', { fatal: true }).decode(buf);
}

function countLines(text) {
  if (text.length === 0) return 0;
  const lf = (text.match(/\n/g) || []).length;
  return text.endsWith('\n') ? lf : lf + 1;
}

function showCase(id) {
  const abs = path.join(RUNBOOK_DIR, 'cases', 'cases.jsonl');
  let text;
  try {
    text = readUtf8(abs);
  } catch (e) {
    process.stderr.write(`无法读取 ${CASES_REL}: ${e.message}\n`);
    return 1;
  }
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  let found = null;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === '') continue;
    let rec;
    try {
      rec = JSON.parse(lines[i]);
    } catch (e) {
      process.stderr.write(`${CASES_REL} 第 ${i + 1} 行解析失败: ${e.message}\n`);
      return 1;
    }
    if (rec && rec.id === id) {
      if (found) {
        process.stderr.write(`case id 重复，无法唯一确定: ${id}\n`);
        return 1;
      }
      found = rec;
    }
  }
  if (!found) {
    process.stderr.write(`未找到 case id：${id}（未知 id）\n`);
    return 2;
  }
  process.stdout.write(`${JSON.stringify(found, null, 2)}\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// 轻量 JSON Schema 子集校验
// ---------------------------------------------------------------------------

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

function resolvePointer(root, pointer) {
  if (typeof pointer !== 'string' || !pointer.startsWith('/')) return { ok: false, reason: '不是 JSON Pointer' };
  let cur = root;
  for (const raw of pointer.slice(1).split('/')) {
    let key;
    try {
      key = decodeURIComponent(raw);
    } catch {
      key = raw;
    }
    key = key.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(cur)) {
      // 数组只接受规范的数字下标（0 或非零开头十进制），拒绝 length/负数/前导零等键。
      if (!/^(0|[1-9][0-9]*)$/.test(key)) return { ok: false, reason: `数组下标非法: ${key}` };
      const index = Number(key);
      if (index >= cur.length) return { ok: false, reason: `数组下标越界: ${key}（长度 ${cur.length}）` };
      cur = cur[index];
      continue;
    }
    if (cur === null || cur === undefined || typeof cur !== 'object' ||
        !Object.prototype.hasOwnProperty.call(cur, key)) {
      return { ok: false, reason: `路径段不存在: ${key}` };
    }
    cur = cur[key];
  }
  return { ok: true, value: cur };
}

function resolveLocalRef(rootSchema, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) {
    throw new Error(`不支持的 $ref: ${String(ref)}`);
  }
  const res = resolvePointer(rootSchema, ref.slice(1));
  if (!res.ok) throw new Error(`$ref 无法解析 ${ref}: ${res.reason}`);
  return res.value;
}

function typeMatches(type, value) {
  switch (type) {
    case 'object': return value !== null && typeof value === 'object' && !Array.isArray(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'integer': return typeof value === 'number' && Number.isInteger(value);
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    default: return false;
  }
}

function schemaTypeName(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function validateSchema(schema, value, rootSchema, at, out, depth = 0) {
  if (out.length > 200) return;
  if (schema === undefined || schema === true) return;
  if (schema === false) {
    out.push({ at, msg: 'schema 为 false，不允许任何值' });
    return;
  }
  if (depth > 80) {
    out.push({ at, msg: '$ref 嵌套过深（>80），已停止' });
    return;
  }
  if (schema.$ref !== undefined) {
    let target;
    try {
      target = resolveLocalRef(rootSchema, schema.$ref);
    } catch (e) {
      out.push({ at, msg: e.message });
      return;
    }
    validateSchema(target, value, rootSchema, at, out, depth + 1);
  }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => typeMatches(t, value))) {
      out.push({ at, msg: `类型应为 ${types.join('|')}，实际 ${schemaTypeName(value)}` });
      return;
    }
  }
  let matched = false;
  if (Object.prototype.hasOwnProperty.call(schema, 'const')) {
    matched = true;
    if (!deepEqual(value, schema.const)) out.push({ at, msg: `应等于常量 ${JSON.stringify(schema.const)}，实际 ${JSON.stringify(value)}` });
  }
  if (Array.isArray(schema.enum)) {
    matched = true;
    if (!schema.enum.some((e) => deepEqual(e, value))) {
      out.push({ at, msg: `不在枚举 ${JSON.stringify(schema.enum)} 中（实际 ${JSON.stringify(value)}）` });
    }
  }
  if (!matched && schema.enum !== undefined) {
    // none
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      out.push({ at, msg: `字符串长度 ${value.length} < ${schema.minLength}` });
    }
    if (schema.pattern !== undefined) {
      let re = null;
      try {
        re = new RegExp(schema.pattern);
      } catch {
        re = null;
      }
      if (re && !re.test(value)) {
        out.push({ at, msg: `不匹配模式 ${schema.pattern}（实际 ${JSON.stringify(value)}）` });
      }
    }
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    out.push({ at, msg: `数值 ${value} < 最小值 ${schema.minimum}` });
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      out.push({ at, msg: `数组元素数 ${value.length} < ${schema.minItems}` });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      out.push({ at, msg: `数组元素数 ${value.length} > ${schema.maxItems}` });
    }
    if (schema.uniqueItems === true) {
      outer: for (let i = 0; i < value.length; i += 1) {
        for (let j = i + 1; j < value.length; j += 1) {
          if (deepEqual(value[i], value[j])) {
            out.push({ at: `${at}[${j}]`, msg: `数组元素重复（与下标 ${i} 相同）` });
            break outer;
          }
        }
      }
    }
    if (schema.items !== undefined && !Array.isArray(schema.items) && schema.items !== true) {
      for (let i = 0; i < value.length; i += 1) {
        validateSchema(schema.items, value[i], rootSchema, `${at}[${i}]`, out, depth + 1);
      }
    }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    if (schema.minProperties !== undefined && Object.keys(value).length < schema.minProperties) {
      out.push({ at, msg: `对象属性数 ${Object.keys(value).length} < ${schema.minProperties}` });
    }
    if (Array.isArray(schema.required)) {
      for (const r of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(value, r)) out.push({ at, msg: `缺少必填字段 ${r}` });
      }
    }
    const props = schema.properties || {};
    const pats = schema.patternProperties ? Object.entries(schema.patternProperties) : [];
    for (const [k, v] of Object.entries(value)) {
      let known = false;
      if (Object.prototype.hasOwnProperty.call(props, k)) {
        known = true;
        validateSchema(props[k], v, rootSchema, `${at}.${k}`, out, depth + 1);
      }
      for (const [p, ps] of pats) {
        let re = null;
        try {
          re = new RegExp(p);
        } catch {
          re = null;
        }
        if (re && re.test(k)) {
          known = true;
          validateSchema(ps, v, rootSchema, `${at}.${k}`, out, depth + 1);
        }
      }
      if (!known) {
        if (schema.additionalProperties === false) {
          out.push({ at: `${at}.${k}`, msg: `不允许的附加字段 ${k}` });
        } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
          validateSchema(schema.additionalProperties, v, rootSchema, `${at}.${k}`, out, depth + 1);
        }
      }
    }
  }
  if (Array.isArray(schema.allOf)) {
    schema.allOf.forEach((s, i) => validateSchema(s, value, rootSchema, `${at}<allOf[${i}]>`, out, depth + 1));
  }
  if (Array.isArray(schema.oneOf)) {
    let pass = 0;
    const sub = [];
    schema.oneOf.forEach((s, i) => {
      const tmp = [];
      validateSchema(s, value, rootSchema, at, tmp, depth + 1);
      if (tmp.length === 0) pass += 1;
      else sub.push(`分支${i}: ${tmp[0].msg}`);
    });
    if (pass !== 1) {
      out.push({
        at,
        msg: `oneOf 需恰匹配 1 个分支，实际 ${pass} 个${sub.length ? `（${sub.join('；').slice(0, 320)}）` : ''}`,
      });
    }
  }
  if (schema.if !== undefined) {
    const tmp = [];
    validateSchema(schema.if, value, rootSchema, at, tmp, depth + 1);
    if (tmp.length === 0) {
      if (schema.then !== undefined) validateSchema(schema.then, value, rootSchema, at, out, depth + 1);
    } else if (schema.else !== undefined) {
      validateSchema(schema.else, value, rootSchema, at, out, depth + 1);
    }
  }
  if (schema.not !== undefined) {
    const tmp = [];
    validateSchema(schema.not, value, rootSchema, at, tmp, depth + 1);
    if (tmp.length === 0) out.push({ at, msg: '命中 not 禁止的 schema' });
  }
}

// ---------------------------------------------------------------------------
// 全量校验
// ---------------------------------------------------------------------------

function runCheck() {
  const errors = [];
  const stats = {
    jsonOk: 0,
    jsonExpected: EXPECTED_JSON_FILE_COUNT,
    schemaErrors: { case: 0, round: 0, template: 0, sequence: 0 },
    baseline: null,
    readme: null,
  };
  const jsonByRel = new Map();
  // migration-map.sections target/targets 中指向 rounds/*.json 的 JSON Pointer 统计
  // （按出现次数计数；unique 记录去重后的解析结果，失败也计入错误）。
  const pointerStats = { refs: 0, failedRefs: 0, unique: new Map() };
  // rounds/sequences 递归遍历中 entryCaseId（如 delegation.entryCaseId）的校验计数
  const refStats = { entryCaseIdChecked: 0, entryCaseIdPassed: 0 };

  function err(category, file, reason, at = '') {
    errors.push({ category, file: file || '', at, reason });
  }

  function absOf(repoRel) {
    return path.resolve(REPO_ROOT, repoRel);
  }

  function insideRepo(abs) {
    const r = path.relative(REPO_ROOT, abs);
    return r !== '' && !r.startsWith('..') && !path.isAbsolute(r);
  }

  function checkPath(repoRel, category, context, opts = {}) {
    if (typeof repoRel !== 'string' || repoRel.length === 0) {
      err(category, '', `路径为空${context ? `（${context}）` : ''}`);
      return false;
    }
    const abs = absOf(repoRel);
    if (!insideRepo(abs)) {
      err(category, repoRel, `路径越出仓库根${context ? `（${context}）` : ''}`);
      return false;
    }
    let st;
    try {
      st = fs.statSync(abs);
    } catch {
      err(category, repoRel, `不存在${context ? `（${context}）` : ''}`);
      return false;
    }
    if (opts.dir) {
      if (!st.isDirectory()) {
        err(category, repoRel, `应为目录${context ? `（${context}）` : ''}`);
        return false;
      }
    } else if (!st.isFile()) {
      err(category, repoRel, `应为文件${context ? `（${context}）` : ''}`);
      return false;
    }
    try {
      fs.accessSync(abs, fs.constants.R_OK);
    } catch {
      err(category, repoRel, `不可读${context ? `（${context}）` : ''}`);
      return false;
    }
    return true;
  }

  function loadJson(repoRel) {
    try {
      const text = readUtf8(absOf(repoRel));
      const data = JSON.parse(text);
      jsonByRel.set(repoRel, data);
      stats.jsonOk += 1;
      return data;
    } catch (e) {
      err('json', repoRel, `读取/解析失败: ${e.message}`);
      return null;
    }
  }

  // ---- 1. 读取全部 JSON / JSONL / 文本产物 --------------------------------
  const map = loadJson(MAP_REL);
  const schemas = {};
  for (const [name, r] of Object.entries(SCHEMA_RELS)) schemas[name] = loadJson(r);
  const casesIndex = loadJson(CASES_INDEX_REL);
  const roundEntries = ROUND_RELS.map((r) => ({ rel: r, data: loadJson(r) }));
  const sequenceEntries = SEQUENCE_RELS.map((r) => ({ rel: r, data: loadJson(r) }));
  const userOps = loadJson(USER_OPS_REL);
  const templateEntries = TEMPLATE_RELS.map((r) => ({ rel: r, data: loadJson(r) }));
  const outcomes = loadJson(OUTCOMES_REL);
  const trapsDoc = loadJson(TRAPS_REL);
  const domainsDoc = loadJson(DOMAINS_REL);
  const indexDoc = loadJson(INDEX_REL);

  let cases = [];
  let jsonlLines = 0;
  try {
    const text = readUtf8(absOf(CASES_REL));
    const lines = text.split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    jsonlLines = lines.length;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].trim() === '') {
        err('jsonl', CASES_REL, `第 ${i + 1} 行为空行`);
        continue;
      }
      try {
        cases.push(JSON.parse(lines[i]));
      } catch (e) {
        err('jsonl', CASES_REL, `第 ${i + 1} 行解析失败: ${e.message}`);
      }
    }
  } catch (e) {
    err('jsonl', CASES_REL, `读取失败: ${e.message}`);
  }

  let readmeText = null;
  try {
    readmeText = readUtf8(absOf(README_REL));
    const bytes = Buffer.byteLength(readmeText, 'utf8');
    stats.readme = { lines: countLines(readmeText), bytes };
    if (readmeText.trim() === '') err('readme', README_REL, 'README 为空');
  } catch (e) {
    err('readme', README_REL, `读取失败: ${e.message}`);
  }

  // 关键主数据缺失时，后续大量检查无意义；仍输出已收集的错误。
  if (!map) {
    return report();
  }

  const mapRel = MAP_REL;
  const mapIds = Array.isArray(map.cases) ? map.cases.map((c) => c && c.id) : [];
  const mapIdSet = new Set(mapIds.filter((x) => typeof x === 'string'));
  const caseIdSet = new Set(cases.map((c) => c && c.id).filter((x) => typeof x === 'string'));
  const casesById = new Map();
  for (const c of cases) {
    if (c && typeof c.id === 'string' && !casesById.has(c.id)) casesById.set(c.id, c);
  }

  function countRepoPathCheck(repoRel, category, context, opts) {
    return checkPath(repoRel, category, context, opts);
  }

  // ---- 2. 迁移基线（只读旧文档） ------------------------------------------
  {
    const b = map.baseline || {};
    if (typeof b.path !== 'string' || b.path === '') {
      err('baseline', mapRel, 'baseline.path 缺失');
    } else if (checkPath(b.path, 'baseline', 'migration-map.baseline.path')) {
      try {
        const abs = absOf(b.path);
        const buf = fs.readFileSync(abs);
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        const lines = countLines(text);
        stats.baseline = { path: b.path, bytes: buf.length, lines, sha256: sha };
        if (buf.length !== b.bytes) err('baseline', b.path, `字节数不符：声明 ${b.bytes}，实际 ${buf.length}`);
        if (lines !== b.lines) err('baseline', b.path, `行数不符：声明 ${b.lines}，实际 ${lines}`);
        if (String(sha) !== String(b.sha256).toLowerCase()) {
          err('baseline', b.path, `sha256 不符：声明 ${b.sha256}，实际 ${sha}`);
        }
        if (b.readOnly !== true) err('baseline', mapRel, 'baseline.readOnly 应为 true');
      } catch (e) {
        err('baseline', b.path, `基线读取失败: ${e.message}`);
      }
    }
  }

  // ---- 3. migration-map 计数 / 内部长度 / 原始编号清单 --------------------
  {
    const counts = map.counts || {};
    for (const [k, v] of Object.entries(EXPECTED_COUNTS)) {
      if (counts[k] !== v) err('counts', mapRel, `counts.${k} 应为 ${v}，实际 ${JSON.stringify(counts[k])}`);
    }
    const arrExpect = {
      sections: 62,
      cases: 69,
      uRows: 15,
      cRows: 10,
      cEntries: 14,
      traps: 14,
      domains: 11,
      appendices: 10,
      deliberateChanges: 1,
    };
    for (const [k, v] of Object.entries(arrExpect)) {
      if (!Array.isArray(map[k]) || map[k].length !== v) {
        err('counts', mapRel, `migration-map.${k} 长度应为 ${v}，实际 ${Array.isArray(map[k]) ? map[k].length : schemaTypeName(map[k])}`);
      }
    }
    const on = map.originalNumbering || {};
    const onExpect = {
      caseRows: 66,
      expandedCaseIds: 69,
      uRows: 15,
      cRows: 10,
      cEntries: 14,
      traps: 14,
      domains: 11,
      appendices: 10,
    };
    for (const [k, v] of Object.entries(onExpect)) {
      if (!Array.isArray(on[k]) || on[k].length !== v) {
        err('counts', mapRel, `originalNumbering.${k} 长度应为 ${v}，实际 ${Array.isArray(on[k]) ? on[k].length : schemaTypeName(on[k])}`);
      }
    }
    if (Array.isArray(on.expandedCaseIds)) {
      const onSet = new Set(on.expandedCaseIds);
      for (const id of onSet) if (!caseIdSet.has(id)) err('ids', mapRel, `originalNumbering.expandedCaseIds 含未登记 case: ${id}`);
      for (const id of caseIdSet) if (!onSet.has(id)) err('ids', mapRel, `originalNumbering.expandedCaseIds 缺少 case: ${id}`);
    }
    // cRows → cEntries 展开闭环
    const cEntryIds = new Set((map.cEntries || []).map((x) => x && x.id));
    for (const cr of map.cRows || []) {
      for (const id of (cr && cr.ids) || []) {
        if (!cEntryIds.has(id)) err('ids', mapRel, `cRows 条目 ${cr.sourceRowId || '?'} 引用的 ${id} 不在 cEntries 中`);
      }
    }
  }

  // ---- 4. migration-map.targets / templateTargets 可解析 -------------------
  {
    function checkTargetInner(target, context) {
      if (typeof target !== 'string' || target.length === 0) {
        err('refs', mapRel, `target 非字符串或为空: ${JSON.stringify(target)}（${context}）`);
        return false;
      }
      const hashAt = target.indexOf('#');
      const filePart = hashAt < 0 ? target : target.slice(0, hashAt);
      const frag = hashAt < 0 ? '' : target.slice(hashAt + 1);
      if (!checkPath(filePart, 'refs', context)) return false;
      if (frag === '') return true;
      const abs = absOf(filePart);
      try {
        if (filePart.endsWith('.md')) {
          const txt = readUtf8(abs);
          const esc = frag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`(?:id|name)\\s*=\\s*["']${esc}["']`);
          if (!re.test(txt)) {
            err('refs', filePart, `缺少锚点 "${frag}"（${context}）`);
            return false;
          }
        } else if (filePart.endsWith('.jsonl')) {
          if (!caseIdSet.has(frag)) {
            err('refs', filePart, `片段引用的 case id 不存在: ${frag}（${context}）`);
            return false;
          }
        } else if (filePart.endsWith('.json')) {
          const data = jsonByRel.get(filePart);
          if (data === undefined) {
            err('refs', filePart, `目标 JSON 未成功解析（${context}）`);
            return false;
          } else if (frag.startsWith('/')) {
            // 错误级：文件/键/数组下标任一不存在或 Pointer 解析失败都必须计入错误。
            const res = resolvePointer(data, frag);
            if (!res.ok) {
              err('refs', filePart, `JSON Pointer 无法解析 "${frag}": ${res.reason}（${context}）`);
              return false;
            }
          } else if (!(data && data.records && typeof data.records === 'object' &&
                       Object.prototype.hasOwnProperty.call(data.records, frag))) {
            err('refs', filePart, `模板 record id 不存在: ${frag}（${context}）`);
            return false;
          }
        } else {
          err('refs', filePart, `不支持的片段目标格式（${context}）`);
          return false;
        }
      } catch (e) {
        err('refs', filePart, `片段检查读取失败: ${e.message}（${context}）`);
        return false;
      }
      return true;
    }

    function checkTarget(target, context, opts = {}) {
      const tracked = opts.trackSectionRoundPointer === true;
      if (tracked) {
        pointerStats.refs += 1;
        if (!pointerStats.unique.has(target)) pointerStats.unique.set(target, true);
      }
      const ok = checkTargetInner(target, context);
      if (tracked && !ok) {
        pointerStats.failedRefs += 1;
        pointerStats.unique.set(target, false);
      }
      return ok;
    }

    const SECTION_ROUND_POINTER_RE = /^pe-test\/runbook\/rounds\/[^#]+\.json#\//;
    for (const key of ['sections', 'cases', 'uRows', 'cRows', 'cEntries', 'traps', 'domains', 'appendices']) {
      for (const it of map[key] || []) {
        const label = (it && (it.id || it.sourceRowId || it.number || it.sourceLine)) || '?';
        const raw = [];
        if (it && Array.isArray(it.targets)) raw.push(...it.targets);
        else if (it && it.targets !== undefined) raw.push(it.targets);
        if (it && it.target !== undefined) raw.push(it.target);
        if (key === 'sections') {
          // sections 的 target 与 targets 逐个出现检查（不去重计数）：
          // 其中 rounds/*.json#/... 的 JSON Pointer 全部计入错误级统计。
          for (const t of raw) {
            const tracked = typeof t === 'string' && SECTION_ROUND_POINTER_RE.test(t);
            checkTarget(t, `migration-map.${key}[${label}]`, tracked ? { trackSectionRoundPointer: true } : {});
          }
        } else {
          for (const t of new Set(raw)) checkTarget(t, `migration-map.${key}[${label}]`);
        }
      }
    }
    for (const a of map.appendices || []) {
      const tt = (a && a.templateTargets) || {};
      for (const id of Object.keys(tt)) {
        checkTarget(tt[id], `migration-map.appendices[${a.number}].templateTargets[${id}]`);
      }
    }
  }

  // ---- 5. targetLayout 计划路径全部存在 -----------------------------------
  {
    function walkStrings(node, at, visit) {
      if (typeof node === 'string') {
        visit(node, at);
      } else if (Array.isArray(node)) {
        node.forEach((v, i) => walkStrings(v, `${at}[${i}]`, visit));
      } else if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) walkStrings(v, `${at}.${k}`, visit);
      }
    }
    walkStrings(map.targetLayout || {}, 'targetLayout', (s, at) => {
      if (/^pe-test\/\S+$/.test(s)) {
        const filePart = s.split('#')[0];
        const isDir = filePart.endsWith('/');
        checkPath(isDir ? filePart.replace(/\/+$/, '') : filePart, 'paths', `migration-map.${at}`, { dir: isDir });
      }
    });
    // 关键 targetLayout 契约
    const tl = map.targetLayout || {};
    if (!tl.entry || tl.entry.readme !== README_REL) err('paths', mapRel, `targetLayout.entry.readme 应为 ${README_REL}`);
    if (!tl.entry || tl.entry.index !== INDEX_REL) err('paths', mapRel, `targetLayout.entry.index 应为 ${INDEX_REL}`);
    if (!tl.entry || tl.entry.validator !== VALIDATOR_REL) err('paths', mapRel, `targetLayout.entry.validator 应为 ${VALIDATOR_REL}`);
    if (!tl.schemas || Object.keys(tl.schemas).length !== 3) err('paths', mapRel, 'targetLayout.schemas 应列出 3 个 schema');
    if (!tl.refs || Object.keys(tl.refs).length !== 11) err('paths', mapRel, `targetLayout.refs 应列出 11 个 refs 文件，实际 ${tl.refs ? Object.keys(tl.refs).length : 0}`);
    if (!Array.isArray(tl.rounds) || tl.rounds.length !== 4) err('paths', mapRel, 'targetLayout.rounds 应列出 4 个轮次');
    if (!tl.sequences || Object.keys(tl.sequences).length !== 4) err('paths', mapRel, 'targetLayout.sequences 应列出 4 个序列');
    if (!tl.templates || !Array.isArray(tl.templates.files) || tl.templates.files.length !== 7) {
      err('paths', mapRel, 'targetLayout.templates.files 应列出 7 个模板文件');
    }
  }

  // ---- 6. Schema 基本约束 -------------------------------------------------
  if (schemas.case) {
    cases.forEach((rec, i) => {
      const out = [];
      validateSchema(schemas.case, rec, schemas.case, '$', out);
      stats.schemaErrors.case += out.length;
      for (const e of out.slice(0, 12)) err('schema-case', `${CASES_REL}:${i + 1}`, e.msg, e.at);
      if (out.length > 12) err('schema-case', `${CASES_REL}:${i + 1}`, `另有 ${out.length - 12} 条 schema 错误未列出`);
    });
  }
  for (const re of roundEntries) {
    if (!re.data || !schemas.round) continue;
    const out = [];
    validateSchema(schemas.round, re.data, schemas.round, '$', out);
    stats.schemaErrors.round += out.length;
    for (const e of out.slice(0, 15)) err('schema-round', re.rel, e.msg, e.at);
    if (out.length > 15) err('schema-round', re.rel, `另有 ${out.length - 15} 条 schema 错误未列出`);
  }
  for (const se of sequenceEntries) {
    if (!se.data || !schemas.round || !schemas.round.$defs || !schemas.round.$defs.step) continue;
    for (const [sk, st] of Object.entries(se.data.steps || {})) {
      const out = [];
      validateSchema(schemas.round.$defs.step, st, schemas.round, `$.steps.${sk}`, out);
      stats.schemaErrors.sequence += out.length;
      for (const e of out.slice(0, 12)) err('schema-sequence', se.rel, e.msg, e.at);
      if (out.length > 12) err('schema-sequence', se.rel, `另有 ${out.length - 12} 条 schema 错误未列出`);
    }
  }

  // ---- 7. IDs 唯一与完整 --------------------------------------------------
  {
    const seen = new Map();
    for (const [i, c] of cases.entries()) {
      if (!c || typeof c.id !== 'string') {
        err('ids', CASES_REL, `第 ${i + 1} 行缺少字符串 id`);
        continue;
      }
      if (seen.has(c.id)) err('ids', CASES_REL, `case id 重复: ${c.id}（第 ${seen.get(c.id) + 1} 行与第 ${i + 1} 行）`);
      else seen.set(c.id, i);
    }
    const mapSeen = new Set();
    for (const id of mapIds) {
      if (typeof id !== 'string') err('ids', mapRel, 'cases 中存在非字符串 id');
      else if (mapSeen.has(id)) err('ids', mapRel, `migration-map.cases id 重复: ${id}`);
      else mapSeen.add(id);
    }
    if (jsonlLines !== 69) err('counts', CASES_REL, `JSONL 行数应为 69，实际 ${jsonlLines}`);
    if (cases.length !== 69) err('counts', CASES_REL, `case 记录数应为 69，实际 ${cases.length}`);
    for (const id of caseIdSet) if (!mapIdSet.has(id)) err('ids', mapRel, `cases.jsonl 的 id ${id} 不在 migration-map.cases 中`);
    for (const id of mapIdSet) if (!caseIdSet.has(id)) err('ids', CASES_REL, `migration-map.cases 的 id ${id} 未出现在 cases.jsonl`);
  }

  // ---- 8. cases/index.json 与 JSONL 对齐 ----------------------------------
  let idxItems = [];
  if (casesIndex) {
    idxItems = Array.isArray(casesIndex.items) ? casesIndex.items : [];
    if (casesIndex.count !== 69) err('counts', CASES_INDEX_REL, `count 应为 69，实际 ${JSON.stringify(casesIndex.count)}`);
    if (!Array.isArray(casesIndex.items)) err('schema', CASES_INDEX_REL, 'items 应为数组');
    if (idxItems.length !== 69) err('counts', CASES_INDEX_REL, `items 长度应为 69，实际 ${idxItems.length}`);
    const lineSeen = new Set();
    const idSeen = new Set();
    idxItems.forEach((it, i) => {
      if (!it || typeof it !== 'object') {
        err('ids', CASES_INDEX_REL, `items[${i}] 不是对象`);
        return;
      }
      const expectedLine = i + 1;
      if (it.line !== expectedLine) err('ids', CASES_INDEX_REL, `items[${i}].line 应为 ${expectedLine}，实际 ${JSON.stringify(it.line)}`);
      if (lineSeen.has(it.line)) err('ids', CASES_INDEX_REL, `line 重复: ${JSON.stringify(it.line)}`);
      else lineSeen.add(it.line);
      if (idSeen.has(it.id)) err('ids', CASES_INDEX_REL, `id 重复: ${it.id}`);
      else idSeen.add(it.id);
      const rec = cases[i];
      if (rec) {
        if (it.id !== rec.id) err('ids', CASES_INDEX_REL, `items[${i}].id=${it.id} 与 JSONL 第 ${expectedLine} 行 id=${rec.id} 不一致`);
        if (it.title !== rec.title) err('ids', CASES_INDEX_REL, `items[${i}].title 与 JSONL 第 ${expectedLine} 行不一致（${it.id}）`);
        if (!deepEqual(it.roles, rec.roles)) err('ids', CASES_INDEX_REL, `items[${i}].roles 与 JSONL 第 ${expectedLine} 行不一致（${it.id}）`);
        {
          // 索引是轻量索引：reachability 只保留分类/模式/轮次等子集，可省略 summary 等字段；
          // 只比较索引实际声明的键，且必须与 JSONL 原记录一致。
          const ir = it.reachability && typeof it.reachability === 'object' ? it.reachability : {};
          const cr = rec.reachability && typeof rec.reachability === 'object' ? rec.reachability : {};
          for (const k of Object.keys(ir)) {
            if (!deepEqual(ir[k], cr[k])) err('ids', CASES_INDEX_REL, `items[${i}].reachability.${k} 与 JSONL 第 ${expectedLine} 行不一致（${it.id}）`);
          }
        }
        if (!deepEqual(it.tags, rec.tags)) err('ids', CASES_INDEX_REL, `items[${i}].tags 与 JSONL 第 ${expectedLine} 行不一致（${it.id}）`);
      }
    });
    for (let n = 1; n <= 69; n += 1) if (!lineSeen.has(n)) err('ids', CASES_INDEX_REL, `缺少 line=${n} 的索引项`);
    for (const id of caseIdSet) if (!idSeen.has(id)) err('ids', CASES_INDEX_REL, `索引缺少 case: ${id}`);
  }

  // ---- 9. 轮次 / 序列 / 用户操作 / refs 数组 ------------------------------
  const roundIdSet = new Set();
  for (const re of roundEntries) {
    if (!re.data) continue;
    const rid = re.data.roundId;
    if (typeof rid !== 'string' || rid === '') {
      err('ids', re.rel, 'roundId 缺失');
    } else if (roundIdSet.has(rid)) {
      err('ids', re.rel, `roundId 重复: ${rid}`);
    } else {
      roundIdSet.add(rid);
    }
  }
  {
    const expected = ['R1', 'R2A', 'R2B', 'PTC-CLEAN'];
    for (const id of expected) if (!roundIdSet.has(id)) err('ids', ROUND_RELS[0], `缺少轮次 roundId: ${id}`);
    for (const id of roundIdSet) if (!expected.includes(id)) err('ids', ROUND_RELS[0], `出现未声明轮次 roundId: ${id}`);
    const tlRounds = Array.isArray(map.targetLayout && map.targetLayout.rounds) ? map.targetLayout.rounds : [];
    for (const item of tlRounds) {
      const re = roundEntries.find((r) => r.rel === item.path);
      if (!re || !re.data) err('refs', mapRel, `targetLayout.rounds 路径未加载成功: ${item.path}`);
      else if (re.data.roundId !== item.roundId) err('refs', mapRel, `targetLayout.rounds 将 ${item.path} 标为 ${item.roundId}，实际 ${re.data.roundId}`);
    }
    if (tlRounds.length === 4) {
      for (const re of roundEntries) {
        if (re.data && !tlRounds.some((x) => x.path === re.rel)) err('refs', mapRel, `轮次文件 ${re.rel} 未登记在 targetLayout.rounds`);
      }
    }
  }

  const sequenceIdSet = new Set();
  for (const se of sequenceEntries) {
    if (!se.data) continue;
    const sid = se.data.sequenceId;
    if (typeof sid !== 'string' || sid === '') err('ids', se.rel, 'sequenceId 缺失');
    else if (sequenceIdSet.has(sid)) err('ids', se.rel, `sequenceId 重复: ${sid}`);
    else sequenceIdSet.add(sid);
  }
  {
    const expected = ['planner', 'probe', 'reviewer', 'executor'];
    for (const id of expected) if (!sequenceIdSet.has(id)) err('ids', SEQUENCE_RELS[0], `缺少 sequenceId: ${id}`);
    for (const id of sequenceIdSet) if (!expected.includes(id)) err('ids', SEQUENCE_RELS[0], `出现未声明 sequenceId: ${id}`);
    const tlSeq = (map.targetLayout && map.targetLayout.sequences) || {};
    for (const [id, p] of Object.entries(tlSeq)) {
      const se = sequenceEntries.find((x) => x.rel === p);
      if (!se || !se.data) err('refs', mapRel, `targetLayout.sequences.${id} 路径未加载成功: ${p}`);
      else if (se.data.sequenceId !== id) err('refs', mapRel, `targetLayout.sequences.${id} 指向的 ${p} 实际 sequenceId=${se.data.sequenceId}`);
    }
  }

  const rows = (userOps && userOps.rows && typeof userOps.rows === 'object' && !Array.isArray(userOps.rows)) ? userOps.rows : {};
  const rowKeys = Object.keys(rows);
  const rowIdSet = new Set(rowKeys);
  const expectedRowKeys = [
    'U0', 'U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7', 'U8', 'U9',
    'U1b', 'U2b', 'U3b', 'U4b', 'U5b', 'U6b', 'REPORT-WINDOW',
  ];
  if (userOps) {
    if (rowKeys.length !== 17) err('counts', USER_OPS_REL, `rows 应恰有 17 项，实际 ${rowKeys.length}`);
    for (const k of expectedRowKeys) if (!rowIdSet.has(k)) err('ids', USER_OPS_REL, `rows 缺少必有的行: ${k}`);
    for (const k of rowKeys) if (!expectedRowKeys.includes(k)) err('ids', USER_OPS_REL, `rows 出现未声明的行: ${k}`);
    for (const [k, row] of Object.entries(rows)) {
      if (!row || typeof row !== 'object') {
        err('schema-user-ops', USER_OPS_REL, `rows.${k} 不是对象`);
        continue;
      }
      if (row.id !== k) err('ids', USER_OPS_REL, `rows.${k}.id=${JSON.stringify(row.id)} 与键不一致`);
      if (!Array.isArray(row.coverageCases)) {
        err('schema-user-ops', USER_OPS_REL, `rows.${k}.coverageCases 应为数组`);
      } else {
        for (const id of row.coverageCases) {
          if (typeof id === 'string' && id.startsWith('A') && !caseIdSet.has(id)) {
            err('refs', USER_OPS_REL, `rows.${k}.coverageCases 引用不存在的 case: ${id}`);
          }
        }
        if (typeof row.coverageCount === 'number' && row.coverageCount !== row.coverageCases.length) {
          err('counts', USER_OPS_REL, `rows.${k}.coverageCount=${row.coverageCount} 与 coverageCases 长度 ${row.coverageCases.length} 不一致`);
        }
      }
      if (typeof row.action !== 'string' || row.action.length === 0) err('schema-user-ops', USER_OPS_REL, `rows.${k}.action 应为非空字符串`);
    }
    const acc = userOps.accounting || {};
    if (acc.variableRowCount !== 15) err('counts', USER_OPS_REL, `accounting.variableRowCount 应为 15，实际 ${JSON.stringify(acc.variableRowCount)}`);
    if (!Array.isArray(acc.variableRows) || acc.variableRows.length !== 15) {
      err('counts', USER_OPS_REL, `accounting.variableRows 应为 15 项，实际 ${Array.isArray(acc.variableRows) ? acc.variableRows.length : schemaTypeName(acc.variableRows)}`);
    } else {
      const mapUIds = (map.uRows || []).map((x) => x && x.id).filter((x) => typeof x === 'string');
      const a = [...acc.variableRows].sort();
      const b = [...mapUIds].sort();
      if (!deepEqual(a, b)) err('ids', USER_OPS_REL, `accounting.variableRows 与 migration-map.uRows 不一致（${a.join(',')} vs ${b.join(',')}）`);
      for (const id of acc.variableRows) if (!rowIdSet.has(id)) err('ids', USER_OPS_REL, `accounting.variableRows 引用不存在的行: ${id}`);
    }
    if (!Array.isArray(acc.countedAsUserOperationRows)) {
      err('schema-user-ops', USER_OPS_REL, 'accounting.countedAsUserOperationRows 应为数组');
    }
  }

  let outcomesCount = 0;
  let trapsCount = 0;
  let domainsCount = 0;
  if (outcomes) {
    const list = Array.isArray(outcomes.outcomes) ? outcomes.outcomes : [];
    outcomesCount = list.length;
    if (list.length !== 4) err('counts', OUTCOMES_REL, `outcomes 应为 4 条，实际 ${list.length}`);
    for (const [i, o] of list.entries()) {
      if (!o || typeof o !== 'object') {
        err('schema-refs', OUTCOMES_REL, `outcomes[${i}] 不是对象`);
        continue;
      }
      for (const k of ['outcome', 'stateEffect', 'resultFields', 'nextAction', 'cardContent']) {
        if (typeof o[k] !== 'string' || o[k].length === 0) err('schema-refs', OUTCOMES_REL, `outcomes[${i}].${k} 应为非空字符串`);
      }
    }
    const names = list.map((o) => o && o.outcome);
    if (new Set(names).size !== names.length) err('ids', OUTCOMES_REL, 'outcomes[].outcome 存在重复');
  }
  const trapIdSet = new Set();
  if (trapsDoc) {
    const traps = (trapsDoc.traps && typeof trapsDoc.traps === 'object' && !Array.isArray(trapsDoc.traps)) ? trapsDoc.traps : {};
    const keys = Object.keys(traps);
    trapsCount = keys.length;
    if (keys.length !== 14) err('counts', TRAPS_REL, `traps 应为 14 条，实际 ${keys.length}`);
    for (const k of keys) trapIdSet.add(k);
    for (let i = 1; i <= 14; i += 1) {
      const id = `TRAP-${String(i).padStart(2, '0')}`;
      if (!traps[id]) err('ids', TRAPS_REL, `缺少 ${id}`);
    }
    for (const [k, t] of Object.entries(traps)) {
      trapIdSet.add(k);
      if (!t || typeof t !== 'object') {
        err('schema-refs', TRAPS_REL, `traps.${k} 不是对象`);
        continue;
      }
      if (t.id !== k) err('ids', TRAPS_REL, `traps.${k}.id=${JSON.stringify(t.id)} 与键不一致`);
      if (typeof t.title !== 'string' || t.title.length === 0) err('schema-refs', TRAPS_REL, `traps.${k}.title 应为非空字符串`);
      if (typeof t.text !== 'string' || t.text.length === 0) err('schema-refs', TRAPS_REL, `traps.${k}.text 应为非空字符串`);
      if (Array.isArray(t.caseRefs)) {
        for (const id of t.caseRefs) if (!caseIdSet.has(id)) err('refs', TRAPS_REL, `traps.${k}.caseRefs 引用不存在的 case: ${id}`);
      }
    }
  }
  const domainIdSet = new Set();
  if (domainsDoc) {
    const domains = (domainsDoc.domains && typeof domainsDoc.domains === 'object' && !Array.isArray(domainsDoc.domains)) ? domainsDoc.domains : {};
    const keys = Object.keys(domains);
    domainsCount = keys.length;
    if (keys.length !== 11) err('counts', DOMAINS_REL, `domains 应为 11 条，实际 ${keys.length}`);
    for (const k of keys) domainIdSet.add(k);
    for (let i = 1; i <= 11; i += 1) {
      const id = `D${i}`;
      if (!domains[id]) err('ids', DOMAINS_REL, `缺少 ${id}`);
    }
    for (const [k, d] of Object.entries(domains)) {
      if (!d || typeof d !== 'object') {
        err('schema-refs', DOMAINS_REL, `domains.${k} 不是对象`);
        continue;
      }
      if (d.id !== k) err('ids', DOMAINS_REL, `domains.${k}.id=${JSON.stringify(d.id)} 与键不一致`);
      if (typeof d.scope !== 'string' || d.scope.length === 0) err('schema-refs', DOMAINS_REL, `domains.${k}.scope 应为非空字符串`);
    }
  }

  // ---- 10. 模板文件 / 记录 / 语义约束 --------------------------------------
  const recordIds = new Set();
  const recordIdFile = new Map();
  const templateRecordList = [];
  let collectionFileCount = 0;
  const pureSpecIds = new Set();
  const pureSpecIdByRel = new Map();
  for (const te of templateEntries) {
    const data = te.data;
    if (!data) continue;
    const isPure = PURE_SPEC_RELS.has(te.rel);
    if (isPure) {
      if (Object.prototype.hasOwnProperty.call(data, 'records')) {
        err('template-semantics', te.rel, 'pure spec 文件不应是 {records} 集合包装');
      }
      if (typeof data.dispatchNote !== 'string' || typeof data.reviewNote !== 'string' ||
          !Array.isArray(data.tasks) || !Array.isArray(data.checks)) {
        err('template-semantics', te.rel, 'pure spec 至少应含 dispatchNote/reviewNote/tasks[]/checks[]');
      }
      if (te.rel.endsWith('save-plan.modify.json') && typeof data.backupFolder !== 'string') {
        err('template-semantics', te.rel, 'MODIFY pure spec 缺少 backupFolder 字符串');
      }
      continue;
    }
    collectionFileCount += 1;
    if (!data.records || typeof data.records !== 'object' || Array.isArray(data.records)) {
      err('template-semantics', te.rel, '模板集合缺少 records 对象');
      continue;
    }
    for (const [key, rec] of Object.entries(data.records)) {
      templateRecordList.push({ rel: te.rel, key, rec });
      if (!rec || typeof rec !== 'object') {
        err('template-semantics', te.rel, `records.${key} 不是对象`, key);
        continue;
      }
      if (rec.id !== key) err('template-semantics', te.rel, `records.${key}.id=${JSON.stringify(rec.id)} 与集合键不一致`, key);
      if (typeof rec.id === 'string') {
        if (recordIds.has(rec.id)) err('template-semantics', te.rel, `模板 record id 跨文件重复: ${rec.id}（已见于 ${recordIdFile.get(rec.id)}）`, key);
        else {
          recordIds.add(rec.id);
          recordIdFile.set(rec.id, te.rel);
        }
      }
      if (schemas.template) {
        const out = [];
        validateSchema(schemas.template, rec, schemas.template, `records.${key}`, out);
        stats.schemaErrors.template += out.length;
        for (const e of out.slice(0, 12)) err('schema-template', te.rel, e.msg, e.at);
        if (out.length > 12) err('schema-template', te.rel, `另有 ${out.length - 12} 条 schema 错误未列出`, key);
      }
    }
  }
  {
    // appendices 的 templateIds / templateTargets 汇聚出 35 个模板/纯 spec id
    const appendIds = [];
    const appendTargets = new Map();
    for (const a of map.appendices || []) {
      const ids = Array.isArray(a.templateIds) ? a.templateIds : [];
      const tt = (a.templateTargets && typeof a.templateTargets === 'object') ? a.templateTargets : {};
      for (const id of ids) appendIds.push(id);
      for (const [id, t] of Object.entries(tt)) {
        if (appendTargets.has(id)) err('ids', mapRel, `appendices.templateTargets 的 id 重复: ${id}`);
        appendTargets.set(id, t);
      }
      const keySet = Object.keys(tt).sort();
      const idSet = [...ids].sort();
      if (!deepEqual(keySet, idSet)) err('ids', mapRel, `附录 ${a.number} 的 templateIds 与 templateTargets 键集合不一致`);
      for (const id of ids) if (!tt[id]) err('ids', mapRel, `附录 ${a.number} 的 templateIds 含 ${id} 但 templateTargets 无对应目标`);
      for (const id of Object.keys(tt)) if (!ids.includes(id)) err('ids', mapRel, `附录 ${a.number} 的 templateTargets 含 ${id} 但 templateIds 未列出`);
    }
    if (appendIds.length !== 35) err('counts', mapRel, `appendices.templateIds 合计应为 35，实际 ${appendIds.length}`);
    if (new Set(appendIds).size !== appendIds.length) err('ids', mapRel, 'appendices.templateIds 存在重复 id');
    for (const [id, t] of appendTargets) {
      const hashAt = String(t).indexOf('#');
      if (hashAt >= 0) {
        const frag = String(t).slice(hashAt + 1);
        if (!recordIds.has(frag)) err('ids', mapRel, `appendices.templateTargets[${id}] 的片段 ${frag} 不是模板 record id`);
      } else {
        pureSpecIds.add(id);
        pureSpecIdByRel.set(t, id);
        if (!PURE_SPEC_RELS.has(t)) err('ids', mapRel, `appendices.templateTargets[${id}] 指向非 pure spec 文件: ${t}`);
      }
    }
    if (pureSpecIds.size !== 2) err('counts', mapRel, `pure spec id 应为 2 个，实际 ${pureSpecIds.size}`);
    for (const r of PURE_SPEC_RELS) {
      if (!pureSpecIdByRel.has(r)) err('ids', mapRel, `pure spec 文件未登记 templateTargets: ${r}`);
    }
    if (templateRecordList.length !== 33) err('counts', rel('templates'), `模板 records 总数应为 33，实际 ${templateRecordList.length}`);
    if (collectionFileCount !== 5) err('counts', rel('templates'), `模板集合文件应为 5 个，实际 ${collectionFileCount}`);
    if (templateEntries.filter((t) => t.data).length !== 7) err('counts', rel('templates'), `模板文件应为 7 个，实际 ${templateEntries.filter((t) => t.data).length}`);
    const allTemplateIds = new Set([...recordIds, ...pureSpecIds]);
    if (allTemplateIds.size !== 35) err('counts', mapRel, `模板/纯 spec id 合计应为 35，实际 ${allTemplateIds.size}`);
    for (const id of appendIds) if (!allTemplateIds.has(id)) err('ids', mapRel, `appendices.templateIds 含未知模板/纯 spec id: ${id}`);
    for (const id of allTemplateIds) if (!appendIds.includes(id)) err('ids', mapRel, `模板/纯 spec id ${id} 未登记在 appendices.templateIds`);
    stats.templateIdCount = allTemplateIds.size;
  }
  const allTemplateIds = new Set([...recordIds, ...pureSpecIds]);

  // T-PARSEABLE：轻量解析器
  function liteShellCheck(src, label) {
    // 面向本清单中单行/短命令的轻量词法检查：引号与括号配对、非空。
    let quote = null;
    let escaped = false;
    const stack = [];
    const pairs = { '(': ')', '{': '}', '[': ']' };
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '`') escaped = true;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (pairs[ch]) {
        stack.push(pairs[ch]);
      } else if (ch === ')' || ch === '}' || ch === ']') {
        if (stack.pop() !== ch) return `${label}: 括号不配对（位置 ${i + 1} 的 ${ch}）`;
      }
    }
    if (quote) return `${label}: 引号未闭合（${quote}）`;
    if (stack.length > 0) return `${label}: 括号未闭合（缺少 ${stack[stack.length - 1]}）`;
    return '';
  }

  function materializeTemplate(rec) {
    let text = typeof rec.content === 'string' ? rec.content : '';
    if (!text && rec.contentRef !== undefined) text = rec.__resolvedBody || '';
    for (const v of Array.isArray(rec.variables) ? rec.variables : []) {
      if (!v || typeof v.name !== 'string') continue;
      const sample = Object.prototype.hasOwnProperty.call(v, 'sample')
        ? v.sample
        : `SAMPLE_${v.name}`;
      const sval = typeof sample === 'string' ? sample : JSON.stringify(sample);
      text = text.split(`\${${v.name}}`).join(String(sval));
    }
    return text;
  }

  for (const { rel: fileRel, key, rec } of templateRecordList) {
    if (!rec || typeof rec !== 'object') continue;
    const at = `records.${key}`;
    const hasContent = rec.content !== undefined;
    const hasRef = rec.contentRef !== undefined;
    if (hasContent === hasRef) err('template-semantics', fileRel, 'content 与 contentRef 必须恰有其一', at);
    let body = null;
    if (hasContent) {
      if (typeof rec.content === 'string' && rec.content.length > 0) body = rec.content;
      else err('template-semantics', fileRel, 'content 必须为非空字符串', at);
    }
    if (hasRef) {
      if (typeof rec.contentRef !== 'string' || rec.contentRef.length === 0) {
        err('template-semantics', fileRel, 'contentRef 必须为非空字符串', at);
      } else {
        const refFile = rec.contentRef.split('#')[0];
        const templatesDir = path.join(RUNBOOK_DIR, 'templates');
        const targetAbs = path.resolve(templatesDir, refFile);
        const relToTemplates = path.relative(templatesDir, targetAbs);
        if (relToTemplates.startsWith('..') || path.isAbsolute(relToTemplates)) {
          err('template-semantics', fileRel, `contentRef 越出 templates/: ${rec.contentRef}`, at);
        } else if (!fs.existsSync(targetAbs) || !fs.statSync(targetAbs).isFile()) {
          err('template-semantics', fileRel, `contentRef 目标不存在: ${rec.contentRef}`, at);
        } else {
          try {
            const t = readUtf8(targetAbs);
            if (t.trim() === '') err('template-semantics', fileRel, `contentRef 目标为空: ${rec.contentRef}`, at);
            else body = t;
          } catch (e) {
            err('template-semantics', fileRel, `contentRef 目标不可读/非 UTF-8: ${rec.contentRef}: ${e.message}`, at);
          }
        }
      }
    }
    // 变量名唯一
    const varList = Array.isArray(rec.variables) ? rec.variables : [];
    const declared = new Set();
    for (const v of varList) {
      if (v && typeof v.name === 'string') {
        if (declared.has(v.name)) err('template-semantics', fileRel, `variables 名称重复: ${v.name}`, at);
        declared.add(v.name);
      }
    }
    if (body !== null) {
      const found = new Set();
      for (const m of body.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) found.add(m[1]);
      for (const name of found) {
        if (!declared.has(name)) err('template-semantics', fileRel, `出现未声明占位符 \${${name}}`, at);
      }
      for (const v of varList) {
        if (v && v.required === true && typeof v.name === 'string' && !found.has(v.name)) {
          err('template-semantics', fileRel, `必填变量 \${${v.name}} 未在正文中出现`, at);
        }
      }
      // T-PARSEABLE
      const materialized = materializeTemplate({ ...rec, __resolvedBody: body });
      let parseErr = '';
      if (rec.kind === 'json') {
        try {
          JSON.parse(materialized);
        } catch (e) {
          parseErr = `JSON 解析失败: ${e.message}`;
        }
      } else if (rec.kind === 'javascript') {
        try {
          new vm.Script(`(async () => {\n${materialized}\n})`, { filename: key });
        } catch (e) {
          parseErr = `JavaScript 解析失败: ${e.message}`;
        }
      } else if (rec.kind === 'powershell' || rec.kind === 'bash') {
        parseErr = liteShellCheck(materialized, rec.kind);
      } else if (rec.kind === 'prompt' || rec.kind === 'markdown' || rec.kind === 'text') {
        // 仅要求 UTF-8 可读且非空；已由读取阶段保证
      } else {
        parseErr = `kind=${rec.kind} 未在只读校验器中登记解析器`;
      }
      if (parseErr) err('template-parse', fileRel, parseErr, at);
    }
    // T-USED-BY-CASES
    for (const id of Array.isArray(rec.usedByCases) ? rec.usedByCases : []) {
      if (!caseIdSet.has(id)) err('refs', fileRel, `usedByCases 引用不存在的 case: ${id}`, at);
    }
    // 辅助字段 expectedCaseIds（若有）同样必须命中 case 集合
    for (const id of Array.isArray(rec.expectedCaseIds) ? rec.expectedCaseIds : []) {
      if (!caseIdSet.has(id)) err('refs', fileRel, `expectedCaseIds 引用不存在的 case: ${id}`, at);
    }
    // T-USED-BY-ROUNDS：值必须存在于轮次；声明时须覆盖直接引用该模板的轮次
    for (const id of Array.isArray(rec.usedByRounds) ? rec.usedByRounds : []) {
      if (!roundIdSet.has(id)) err('refs', fileRel, `usedByRounds 引用不存在的 roundId: ${id}`, at);
    }
    if (Array.isArray(rec.usedByRounds)) {
      const direct = new Set();
      for (const re of roundEntries) {
        if (!re.data) continue;
        for (const st of Object.values(re.data.steps || {})) {
          for (const ac of Object.values((st && st.actions) || {})) {
            if (ac && ac.templateRef === rec.id) direct.add(re.data.roundId);
          }
        }
      }
      for (const rid of direct) {
        if (!rec.usedByRounds.includes(rid)) {
          err('template-semantics', fileRel, `usedByRounds=[${rec.usedByRounds.join(',')}] 未覆盖直接引用该模板的轮次 ${rid}`, at);
        }
      }
    }
    // baseRef / baseRefPath 可解析（辅助指针）
    if (typeof rec.baseRef === 'string' && !allTemplateIds.has(rec.baseRef)) {
      err('refs', fileRel, `baseRef 引用未知模板/纯 spec id: ${rec.baseRef}`, at);
    }
    if (typeof rec.baseRefPath === 'string') {
      const targetAbs = path.resolve(path.join(RUNBOOK_DIR, 'templates'), rec.baseRefPath);
      const r = path.relative(path.join(RUNBOOK_DIR, 'templates'), targetAbs);
      if (r.startsWith('..') || path.isAbsolute(r) || !fs.existsSync(targetAbs)) {
        err('refs', fileRel, `baseRefPath 目标不存在: ${rec.baseRefPath}`, at);
      }
    }
  }

  // ---- 11. 引用闭环：cases 的引用 ------------------------------------------
  let probeEntries = 0;
  let probeCaseCount = 0;
  for (const c of cases) {
    if (!c || typeof c !== 'object') continue;
    const cid = c.id || '?';
    for (const id of Array.isArray(c.relatedCaseRefs) ? c.relatedCaseRefs : []) {
      if (!caseIdSet.has(id)) err('refs', CASES_REL, `case ${cid} 的 relatedCaseRefs 引用不存在的 case: ${id}`);
    }
    for (const id of Array.isArray(c.domainRefs) ? c.domainRefs : []) {
      if (domainsDoc && !domainIdSet.has(id)) err('refs', CASES_REL, `case ${cid} 的 domainRefs 引用不存在的 domain: ${id}`);
    }
    if (Array.isArray(c.probeExpectations)) {
      probeCaseCount += 1;
      probeEntries += c.probeExpectations.length;
      for (const [i, pe] of c.probeExpectations.entries()) {
        const at = `${cid}.probeExpectations[${i}]`;
        if (!pe || typeof pe !== 'object') {
          err('schema-case', CASES_REL, `${at} 不是对象`);
          continue;
        }
        for (const k of ['appendix', 'variantId', 'text']) {
          if (typeof pe[k] !== 'string' || pe[k].length === 0) err('schema-case', CASES_REL, `${at}.${k} 应为非空字符串`);
        }
        if (pe.messages !== undefined) {
          if (!Array.isArray(pe.messages) || pe.messages.some((m) => typeof m !== 'string')) {
            err('schema-case', CASES_REL, `${at}.messages 应为字符串数组`);
          }
        }
        if (pe.templateIds !== undefined) {
          if (!Array.isArray(pe.templateIds) || pe.templateIds.some((t) => typeof t !== 'string')) {
            err('schema-case', CASES_REL, `${at}.templateIds 应为字符串数组`);
          } else {
            for (const tid of pe.templateIds) {
              if (!allTemplateIds.has(tid)) err('refs', CASES_REL, `${at}.templateIds 引用未知模板/纯 spec id: ${tid}`);
            }
          }
        }
      }
    }
  }

  // 直接引用该模板的轮次（供上方语义约束已用同样口径；这里不重复计算）

  // ---- 12. 引用闭环：rounds / sequences 遍历 ------------------------------
  const CASE_REF_KEYS = new Set([
    'entryCaseId', 'caseRefs', 'caseIds', 'nativeRequiredCaseIds', 'ptcRequiredCaseIds',
  ]);
  const TEMPLATE_REF_KEYS = new Set([
    'templateRef', 'promptTemplateRef', 'templateIds',
  ]);
  const AUTOMATION_EXEMPT_REF_CHECK = new Set(['refs']);

  function checkRefPath(value, file, at) {
    if (typeof value !== 'string' || value.length === 0) {
      err('refs', file, `引用路径应为非空字符串（${JSON.stringify(value)}）`, at);
      return;
    }
    const filePart = value.split('#')[0];
    if (filePart === '') {
      err('refs', file, `引用路径缺少文件部分: ${value}`, at);
      return;
    }
    checkPath(filePart, 'refs', at);
  }

  function checkExpectedRef(value, file, at) {
    if (typeof value !== 'string' || value.length === 0) {
      err('refs', file, 'expectedRef 应为非空字符串', at);
      return;
    }
    const ids = [...value.matchAll(/\bA(?:0[1-9]|[1-5][0-9]|6[0-3])(?:-\d+)?\b/g)].map((m) => m[0]);
    if (ids.length === 0) {
      err('refs', file, `expectedRef 中未找到 A 编号: ${value}`, at);
      return;
    }
    for (const id of ids) {
      if (!caseIdSet.has(id)) err('refs', file, `expectedRef 引用不存在的 case: ${id}（${value}）`, at);
    }
    for (const m of value.matchAll(/variantId=([A-Za-z0-9._-]+)/g)) {
      const vid = m[1];
      const exists = ids.some((id) => {
        const rec = casesById.get(id);
        return rec && Array.isArray(rec.probeExpectations) &&
          rec.probeExpectations.some((p) => p && p.variantId === vid);
      });
      if (!exists) err('refs', file, `expectedRef 指向的 variantId 不存在于对应 case 的 probeExpectations: ${vid}`, at);
    }
  }

  function walkRefs(node, file, at, visit) {
    if (Array.isArray(node)) {
      node.forEach((v, i) => walkRefs(v, file, `${at}[${i}]`, visit));
      return;
    }
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        visit(k, v, at, file);
        walkRefs(v, file, `${at}.${k}`, visit);
      }
    }
  }

  function makeRefVisitor() {
    return (k, v, at, file) => {
      const p = at === '$' ? `$.${k}` : at;
      if (k === 'entryCaseId') {
        // 任意嵌套位置（delegation / step / action 等）出现的 entryCaseId 都必须是
        // cases.jsonl 中真实存在的 case id；由 walkRefs 递归遍历保证不依赖固定层级。
        refStats.entryCaseIdChecked += 1;
        if (typeof v === 'string' && caseIdSet.has(v)) {
          refStats.entryCaseIdPassed += 1;
        } else {
          err('refs', file, `entryCaseId 引用不存在的 case: ${JSON.stringify(v)}`, p);
        }
        return;
      }
      if (CASE_REF_KEYS.has(k)) {
        if (Array.isArray(v)) {
          for (const id of v) {
            if (typeof id !== 'string' || !caseIdSet.has(id)) err('refs', file, `${k} 引用不存在的 case: ${JSON.stringify(id)}`, p);
          }
        } else if (typeof v === 'string') {
          if (!caseIdSet.has(v)) err('refs', file, `${k} 引用不存在的 case: ${v}`, p);
        } else {
          err('refs', file, `${k} 应为字符串或字符串数组`, p);
        }
        return;
      }
      if (k === 'expectedRef') {
        checkExpectedRef(v, file, p);
        return;
      }
      if (TEMPLATE_REF_KEYS.has(k)) {
        const list = Array.isArray(v) ? v : [v];
        for (const id of list) {
          if (typeof id !== 'string' || !allTemplateIds.has(id)) err('refs', file, `${k} 引用不存在的模板/纯 spec id: ${JSON.stringify(id)}`, p);
        }
        return;
      }
      if (k === 'templateRefsUsed') {
        if (!Array.isArray(v)) {
          err('refs', file, 'templateRefsUsed 应为数组', p);
          return;
        }
        for (const id of v) {
          if (!allTemplateIds.has(id)) err('refs', file, `templateRefsUsed 引用不存在的模板/纯 spec id: ${String(id)}`, p);
        }
        return;
      }
      if (k === 'userOpRefs' || k === 'uRowIds' || k === 'userOps') {
        if (!Array.isArray(v)) {
          if (k === 'userOpRefs' || k === 'uRowIds') err('refs', file, `${k} 应为数组`, p);
          return;
        }
        for (const item of v) {
          if (typeof item === 'string') {
            if (userOps && !rowIdSet.has(item)) err('refs', file, `${k} 引用不存在的 user-ops 行: ${item}`, p);
          } else if (k === 'userOps' && item && typeof item === 'object') {
            // 内联用户动作：允许；若带 id 须存在
            if (typeof item.id === 'string' && userOps && !rowIdSet.has(item.id)) err('refs', file, `内联 userOps.id 引用不存在的行: ${item.id}`, p);
          } else if (k !== 'userOps') {
            err('refs', file, `${k} 的元素应为字符串`, p);
          }
        }
        return;
      }
      if (k === 'domainIds') {
        if (!Array.isArray(v)) {
          err('refs', file, 'domainIds 应为数组', p);
          return;
        }
        for (const id of v) if (domainsDoc && !domainIdSet.has(id)) err('refs', file, `domainIds 引用不存在的 domain: ${String(id)}`, p);
        return;
      }
      if (k === 'sequenceRef') {
        if (typeof v !== 'string' || !sequenceIdSet.has(v)) err('refs', file, `sequenceRef 引用不存在的序列: ${JSON.stringify(v)}`, p);
        return;
      }
      if (k === 'sequenceRefs') {
        if (!Array.isArray(v)) {
          err('refs', file, 'sequenceRefs 应为数组', p);
          return;
        }
        for (const id of v) if (typeof id !== 'string' || !sequenceIdSet.has(id)) err('refs', file, `sequenceRefs 引用不存在的序列: ${JSON.stringify(id)}`, p);
        return;
      }
      if (k === 'preflightRefs' || k === 'evidenceRefs' || k === 'preconditionRefs') {
        if (!Array.isArray(v)) {
          err('refs', file, `${k} 应为数组`, p);
          return;
        }
        for (const x of v) checkRefPath(x, file, p);
        return;
      }
      if (k === 'noticeCheckRef') {
        checkRefPath(v, file, p);
        return;
      }
      if (k === 'refs' && !AUTOMATION_EXEMPT_REF_CHECK.has('__never__')) {
        if (Array.isArray(v)) for (const x of v) checkRefPath(x, file, p);
        else if (typeof v === 'string') checkRefPath(v, file, p);
        return;
      }
      if (k === 'notRun' || k === 'notRunInNative') {
        if (Array.isArray(v)) {
          for (const item of v) {
            if (item && typeof item === 'object' && typeof item.id === 'string' && /^A\d/.test(item.id)) {
              // id 允许带括注（如 “A37（1000/1001 文本边界）”）：取开头的 A 编号做闭环校验。
              const m = /^(A(?:0[1-9]|[1-5][0-9]|6[0-3])(?:-\d+)?)/.exec(item.id);
              if (!m || !caseIdSet.has(m[1])) err('refs', file, `${k} 条目引用不存在的 case: ${item.id}`, p);
            }
          }
        }
        return;
      }
    };
  }

  for (const re of roundEntries) {
    if (!re.data) continue;
    walkRefs(re.data, re.rel, '$', makeRefVisitor());
  }
  for (const se of sequenceEntries) {
    if (!se.data) continue;
    walkRefs(se.data, se.rel, '$', makeRefVisitor());
  }

  // ---- 13. refs/ 文件与 fixtures -------------------------------------------
  {
    const tlRefs = (map.targetLayout && map.targetLayout.refs) || {};
    const refPaths = Object.values(tlRefs);
    if (refPaths.length !== 11) err('counts', mapRel, `targetLayout.refs 应有 11 个路径，实际 ${refPaths.length}`);
    if (new Set(refPaths).size !== 11) err('ids', mapRel, 'targetLayout.refs 存在重复路径');
    for (const p of refPaths) checkPath(p, 'refs', `targetLayout.refs`);
    if (!refPaths.includes(OUTCOMES_REL)) err('refs', mapRel, 'targetLayout.refs 未包含 outcomes.json');
    if (!refPaths.includes(TRAPS_REL)) err('refs', mapRel, 'targetLayout.refs 未包含 traps.json');
    if (!refPaths.includes(DOMAINS_REL)) err('refs', mapRel, 'targetLayout.refs 未包含 domains.json');

    const fx = (map.targetLayout && map.targetLayout.fixture) || {};
    if (typeof fx.path !== 'string') {
      err('paths', mapRel, 'targetLayout.fixture.path 缺失');
    } else if (checkPath(fx.path, 'paths', 'targetLayout.fixture.path')) {
      try {
        const txt = readUtf8(absOf(fx.path));
        for (const h of Array.isArray(fx.mustContainHeadings) ? fx.mustContainHeadings : []) {
          const count = txt.split(h).length - 1;
          if (count !== 1) err('fixture', fx.path, `真实标题 "${h}" 应恰出现 1 次，实际 ${count} 次`);
        }
      } catch (e) {
        err('fixture', fx.path, `夹具读取失败: ${e.message}`);
      }
    }
  }

  // ---- 14. README 本地链接可达 --------------------------------------------
  if (readmeText !== null) {
    for (const m of readmeText.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      let target = m[1];
      if (/^(https?:|mailto:|#)/i.test(target)) continue;
      target = target.split('#')[0];
      if (!target) continue;
      const abs = path.resolve(RUNBOOK_DIR, target);
      const r = path.relative(REPO_ROOT, abs);
      if (r.startsWith('..') || path.isAbsolute(r)) {
        err('readme-links', README_REL, `链接越出仓库: ${m[1]}`);
        continue;
      }
      try {
        fs.accessSync(abs, fs.constants.R_OK);
      } catch {
        err('readme-links', README_REL, `链接目标不存在或不可读: ${m[1]}`);
      }
    }
  }

  // ---- 15. index.json 交叉一致性 ------------------------------------------
  const actualTemplateFiles = templateEntries.map((te) => {
    const data = te.data;
    const isRecords = !!(data && data.records && typeof data.records === 'object' && !Array.isArray(data.records) && !PURE_SPEC_RELS.has(te.rel));
    return {
      rel: te.rel,
      kind: PURE_SPEC_RELS.has(te.rel) ? 'pure-spec' : 'records',
      recordCount: isRecords ? Object.keys(data.records).length : 0,
      specId: pureSpecIdByRel.get(te.rel) || null,
    };
  });

  if (indexDoc) {
    const ix = indexDoc;
    const ixRel = INDEX_REL;
    const bad = (reason, at = '') => err('index', ixRel, reason, at);
    if (ix.schemaVersion !== '1.0.0') bad(`schemaVersion 应为 1.0.0，实际 ${JSON.stringify(ix.schemaVersion)}`);
    if (typeof ix.generatedFrom !== 'string' || ix.generatedFrom.length === 0) bad('generatedFrom 应为非空静态口径字符串');
    if (typeof ix.updatedAtPolicy !== 'string' || ix.updatedAtPolicy.length === 0) bad('updatedAtPolicy 应为非空静态口径字符串');
    if (!ix.sourceOfTruth || typeof ix.sourceOfTruth.statement !== 'string' || !ix.sourceOfTruth.statement.includes('唯一真源')) {
      bad('sourceOfTruth.statement 应声明本目录为唯一真源');
    }
    if (!ix.sourceOfTruth || !ix.sourceOfTruth.legacyBaseline || ix.sourceOfTruth.legacyBaseline.path !== (map.baseline && map.baseline.path)) {
      bad('sourceOfTruth.legacyBaseline.path 应与 migration-map.baseline.path 一致');
    }
    if (ix.readme && ix.readme.path !== README_REL) bad(`readme.path 应为 ${README_REL}`);
    if (!Array.isArray(ix.readOrder) || ix.readOrder.length < 3) {
      bad('readOrder 应为至少 3 步的数组');
    } else {
      if (ix.readOrder[0].read !== README_REL) bad(`readOrder[0].read 应为 ${README_REL}`);
      if (ix.readOrder[1].read !== INDEX_REL) bad(`readOrder[1].read 应为 ${INDEX_REL}`);
      ix.readOrder.forEach((s, i) => {
        if (!s || typeof s.step !== 'number' || typeof s.read !== 'string' || s.read.length === 0) bad(`readOrder[${i}] 应含数值 step 与非空 read`, 'readOrder');
      });
    }
    // rounds
    if (!Array.isArray(ix.rounds) || ix.rounds.length !== 4) {
      bad('rounds 应列出 4 个轮次');
    } else {
      for (const [i, r] of ix.rounds.entries()) {
        if (!r || typeof r.roundId !== 'string' || typeof r.path !== 'string' ||
            typeof r.title !== 'string' || r.title.length === 0 ||
            typeof r.purpose !== 'string' || r.purpose.length === 0) {
          bad(`rounds[${i}] 应含 roundId/path/title/purpose 非空字符串`, `rounds[${i}]`);
          continue;
        }
        const actual = roundEntries.find((x) => x.rel === r.path);
        if (!actual || !actual.data) {
          bad(`rounds[${i}].path 未加载: ${r.path}`, `rounds[${i}]`);
          continue;
        }
        if (actual.data.roundId !== r.roundId) bad(`rounds[${i}].roundId=${r.roundId} 与实际 ${actual.data.roundId} 不一致`, `rounds[${i}]`);
        if (actual.data.title !== r.title) bad(`rounds[${i}].title 与实际 ${actual.data.roundId} 标题不一致`, `rounds[${i}]`);
        if (!deepEqual(r.config, actual.data.config)) bad(`rounds[${i}].config 与实际 ${actual.data.roundId} config 不一致`, `rounds[${i}]`);
      }
      const ixRoundIds = ix.rounds.map((r) => r && r.roundId);
      if (new Set(ixRoundIds).size !== 4) bad('rounds 的 roundId 存在重复');
      for (const id of roundIdSet) if (!ixRoundIds.includes(id)) bad(`rounds 缺少实际轮次 ${id}`);
      for (const id of ixRoundIds) if (!roundIdSet.has(id)) bad(`rounds 含未知轮次 ${id}`);
    }
    // sequences
    if (!Array.isArray(ix.sequences) || ix.sequences.length !== 4) {
      bad('sequences 应列出 4 个序列');
    } else {
      for (const [i, s] of ix.sequences.entries()) {
        if (!s || typeof s.sequenceId !== 'string' || typeof s.path !== 'string' ||
            typeof s.title !== 'string' || s.title.length === 0) {
          bad(`sequences[${i}] 应含 sequenceId/path/title 非空字符串`, `sequences[${i}]`);
          continue;
        }
        const actual = sequenceEntries.find((x) => x.rel === s.path);
        if (!actual || !actual.data) {
          bad(`sequences[${i}].path 未加载: ${s.path}`, `sequences[${i}]`);
          continue;
        }
        if (actual.data.sequenceId !== s.sequenceId) bad(`sequences[${i}].sequenceId 与实际不一致`, `sequences[${i}]`);
        if (actual.data.title !== s.title) bad(`sequences[${i}].title 与实际不一致`, `sequences[${i}]`);
        if (s.actor !== actual.data.actor) bad(`sequences[${i}].actor 与实际不一致`, `sequences[${i}]`);
      }
      const ixSeqIds = ix.sequences.map((s) => s && s.sequenceId);
      if (new Set(ixSeqIds).size !== 4) bad('sequences 的 sequenceId 存在重复');
      for (const id of sequenceIdSet) if (!ixSeqIds.includes(id)) bad(`sequences 缺少实际序列 ${id}`);
    }
    // userOps
    if (!ix.userOps || ix.userOps.path !== USER_OPS_REL) {
      bad(`userOps.path 应为 ${USER_OPS_REL}`);
    } else {
      if (ix.userOps.rowCount !== rowKeys.length) bad(`userOps.rowCount=${ix.userOps.rowCount} 与实际 ${rowKeys.length} 不一致`);
      if (ix.userOps.variableRowCount !== 15) bad('userOps.variableRowCount 应为 15');
      if (!Array.isArray(ix.userOps.rows) || !deepEqual([...ix.userOps.rows].sort(), [...rowKeys].sort())) {
        bad('userOps.rows 应与 user-ops.json 的 rows 键集合一致');
      }
    }
    // cases
    if (!ix.cases || ix.cases.path !== CASES_REL || ix.cases.index !== CASES_INDEX_REL) {
      bad(`cases.path/index 应指向 ${CASES_REL} / ${CASES_INDEX_REL}`);
    } else {
      if (ix.cases.count !== cases.length) bad(`cases.count=${ix.cases.count} 与实际 ${cases.length} 不一致`);
      if (ix.cases.jsonlLines !== jsonlLines) bad(`cases.jsonlLines=${ix.cases.jsonlLines} 与实际 ${jsonlLines} 不一致`);
      if (ix.cases.indexCount !== idxItems.length) bad(`cases.indexCount=${ix.cases.indexCount} 与实际 ${idxItems.length} 不一致`);
      if (ix.cases.probeExpectationEntries !== probeEntries) bad(`cases.probeExpectationEntries=${ix.cases.probeExpectationEntries} 与实际 ${probeEntries} 不一致`);
      if (ix.cases.casesWithProbeExpectations !== probeCaseCount) bad(`cases.casesWithProbeExpectations=${ix.cases.casesWithProbeExpectations} 与实际 ${probeCaseCount} 不一致`);
    }
    // schemas
    if (!Array.isArray(ix.schemas) || ix.schemas.length !== 3) {
      bad('schemas 应列出 3 个 schema');
    } else {
      const ixSchemaPaths = ix.schemas.map((s) => s && s.path);
      for (const [name, p] of Object.entries(SCHEMA_RELS)) {
        if (!ixSchemaPaths.includes(p)) bad(`schemas 缺少 ${name}: ${p}`);
        const entry = ix.schemas.find((s) => s && s.path === p);
        if (entry && entry.name !== name) bad(`schemas 中 ${p} 的 name 应为 ${name}`);
      }
    }
    // templates
    if (!ix.templates || !Array.isArray(ix.templates.files)) {
      bad('templates.files 应为数组');
    } else {
      if (ix.templates.files.length !== 7) bad(`templates.files 应列出 7 个文件，实际 ${ix.templates.files.length}`);
      if (ix.templates.fileCount !== 7) bad(`templates.fileCount 应为 7，实际 ${ix.templates.fileCount}`);
      if (ix.templates.recordCount !== templateRecordList.length) bad(`templates.recordCount=${ix.templates.recordCount} 与实际 ${templateRecordList.length} 不一致`);
      if (ix.templates.pureSpecCount !== 2) bad(`templates.pureSpecCount 应为 2，实际 ${ix.templates.pureSpecCount}`);
      if (ix.templates.templateIdCount !== allTemplateIds.size) bad(`templates.templateIdCount=${ix.templates.templateIdCount} 与实际 ${allTemplateIds.size} 不一致`);
      for (const [i, f] of ix.templates.files.entries()) {
        if (!f || typeof f.path !== 'string') {
          bad(`templates.files[${i}].path 缺失`);
          continue;
        }
        const actual = actualTemplateFiles.find((x) => x.rel === f.path);
        if (!actual) {
          bad(`templates.files[${i}].path 不是模板清单文件: ${f.path}`);
          continue;
        }
        if (f.kind !== actual.kind) bad(`templates.files[${i}].kind 应为 ${actual.kind}`, f.path);
        if (f.kind === 'records') {
          if (f.records !== actual.recordCount) bad(`templates.files[${i}].records=${f.records} 与实际 ${actual.recordCount} 不一致`, f.path);
        } else {
          if (f.records !== 0) bad(`templates.files[${i}].records 对 pure spec 应为 0`, f.path);
          if (f.specId !== actual.specId) bad(`templates.files[${i}].specId 应为 ${actual.specId}`, f.path);
        }
      }
      const ixTplPaths = ix.templates.files.map((f) => f && f.path);
      for (const p of TEMPLATE_RELS) if (!ixTplPaths.includes(p)) bad(`templates.files 缺少 ${p}`);
    }
    // refs
    if (!ix.refs || !Array.isArray(ix.refs.files)) {
      bad('refs.files 应为数组');
    } else {
      const tlRefs = Object.values((map.targetLayout && map.targetLayout.refs) || {});
      if (ix.refs.files.length !== 11) bad(`refs.files 应列出 11 个文件，实际 ${ix.refs.files.length}`);
      if (ix.refs.fileCount !== 11) bad(`refs.fileCount 应为 11，实际 ${ix.refs.fileCount}`);
      const ixRefPaths = ix.refs.files.map((f) => f && f.path);
      for (const p of tlRefs) if (!ixRefPaths.includes(p)) bad(`refs.files 缺少 ${p}`);
      for (const p of ixRefPaths) if (!tlRefs.includes(p)) bad(`refs.files 含未在 targetLayout.refs 登记的路径: ${p}`);
      for (const [label, pathValue, count, expected] of [
        ['outcomes', ix.refs.outcomes && ix.refs.outcomes.path, outcomesCount, 4],
        ['traps', ix.refs.traps && ix.refs.traps.path, trapsCount, 14],
        ['domains', ix.refs.domains && ix.refs.domains.path, domainsCount, 11],
      ]) {
        const obj = ix.refs[label];
        if (!obj || obj.path !== pathValue) bad(`refs.${label}.path 缺失或非法`);
        if (!obj || obj.count !== count || count !== expected) bad(`refs.${label}.count 应为实际 ${count}（基线 ${expected}），index 写 ${obj && obj.count}`);
      }
    }
    // fixtures
    {
      const fx = (map.targetLayout && map.targetLayout.fixture) || {};
      if (!Array.isArray(ix.fixtures) || ix.fixtures.length !== 1) {
        bad('fixtures 应列出 1 个夹具');
      } else {
        const f = ix.fixtures[0];
        if (!f || f.path !== fx.path) bad(`fixtures[0].path 应为 ${fx.path}`);
        if (!f || !deepEqual(f.mustContainHeadings, fx.mustContainHeadings)) bad('fixtures[0].mustContainHeadings 应与 migration-map 一致');
      }
    }
    // validator
    if (!ix.validator || typeof ix.validator.path !== 'string') {
      bad('validator.path 缺失');
    } else {
      if (ix.validator.path !== VALIDATOR_REL) bad(`validator.path 应为 ${VALIDATOR_REL}`);
      if (ix.validator.readOnly !== true) bad('validator.readOnly 应为 true');
      if (!Array.isArray(ix.validator.usage) || ix.validator.usage.length < 3) bad('validator.usage 应至少含 --check、--show、--help 三条用法');
      if (!ix.validator.exitCodes || typeof ix.validator.exitCodes !== 'object' ||
          !('0' in ix.validator.exitCodes) || !('1' in ix.validator.exitCodes) || !('2' in ix.validator.exitCodes)) {
        bad('validator.exitCodes 应声明 0/1/2');
      }
    }
    // migrationBaseline
    if (!ix.migrationBaseline) {
      bad('migrationBaseline 缺失');
    } else {
      const b = map.baseline || {};
      const ib = ix.migrationBaseline;
      if (ib.path !== b.path) bad('migrationBaseline.path 与 migration-map 不一致');
      if (ib.bytes !== b.bytes) bad('migrationBaseline.bytes 与 migration-map 不一致');
      if (ib.lines !== b.lines) bad('migrationBaseline.lines 与 migration-map 不一致');
      if (String(ib.sha256).toLowerCase() !== String(b.sha256).toLowerCase()) bad('migrationBaseline.sha256 与 migration-map 不一致');
      if (typeof ib.status !== 'string' || ib.status.length === 0) bad('migrationBaseline.status 应为非空说明');
    }
    // knownBoundaries
    if (!Array.isArray(ix.knownBoundaries) || ix.knownBoundaries.length === 0 ||
        ix.knownBoundaries.some((s) => typeof s !== 'string' || s.length === 0)) {
      bad('knownBoundaries 应为非空字符串数组');
    } else if (!/任务\s*9\/10/.test(ix.knownBoundaries.join(' '))) {
      bad('knownBoundaries 应声明任务9/10 本轮未执行');
    }
  }

  return report();

  // -------------------------------------------------------------------------
  function report() {
    const line = '─'.repeat(64);
    const out = [];
    out.push('实机流程清单校验（只读；不写盘、不联网、不读取真实 profile/会话）');
    out.push(`仓库根: ${REPO_ROOT}`);
    out.push(`校验器: ${VALIDATOR_REL}`);
    out.push(line);
    out.push('— 计数摘要 —');
    out.push(`JSON 解析: ${stats.jsonOk}/${stats.jsonExpected} 个文件；JSONL: ${jsonlLines} 行，解析成功 ${cases.length} 条`);
    out.push(`cases: ${cases.length} 条；index: ${idxItems.length} 项；probeExpectations: ${probeEntries} 条 / ${probeCaseCount} 条 case`);
    out.push(`rounds: ${roundEntries.filter((r) => r.data).length}（${roundEntries.map((r) => (r.data && r.data.roundId) || '未解析').join(', ')}）`);
    out.push(`sequences: ${sequenceEntries.filter((s) => s.data).length}（${sequenceEntries.map((s) => (s.data && s.data.sequenceId) || '未解析').join(', ')}）`);
    out.push(`user-ops rows: ${rowKeys.length}；templates: ${templateRecordList.length} records / ${collectionFileCount} 集合文件 + ${pureSpecIds.size} pure spec（ids ${stats.templateIdCount || 0}）`);
    out.push(`schemas: ${Object.values(schemas).filter(Boolean).length}；refs 文件: ${Object.values((map.targetLayout && map.targetLayout.refs) || {}).length}；outcomes: ${outcomesCount}；traps: ${trapsCount}；domains: ${domainsCount}`);
    out.push(`schema 约束错误: case ${stats.schemaErrors.case}，round ${stats.schemaErrors.round}，template ${stats.schemaErrors.template}，sequence ${stats.schemaErrors.sequence}`);
    if (map) {
      const uniqueTotal = pointerStats.unique.size;
      const uniqueFailed = [...pointerStats.unique.values()].filter((ok) => ok === false).length;
      out.push(`migration-map.sections rounds JSON Pointer: 检查 ${pointerStats.refs} 处（去重 ${uniqueTotal} 个），失败 ${pointerStats.failedRefs} 处（去重 ${uniqueFailed} 个；错误级，失败即计入退出码）`);
      out.push(`entryCaseId（rounds/sequences 递归遍历）: 检查 ${refStats.entryCaseIdChecked} 处，通过 ${refStats.entryCaseIdPassed} 处，失败 ${refStats.entryCaseIdChecked - refStats.entryCaseIdPassed} 处`);
    }
    if (stats.baseline) {
      const b = map && map.baseline ? map.baseline : {};
      const ok = stats.baseline.bytes === b.bytes && stats.baseline.lines === b.lines && stats.baseline.sha256 === String(b.sha256).toLowerCase();
      out.push(`迁移基线: ${stats.baseline.path}（${stats.baseline.bytes} 字节 / ${stats.baseline.lines} 行 / sha256 ${stats.baseline.sha256.slice(0, 16)}…；与声明${ok ? '一致' : '不一致'}）`);
    }
    if (stats.readme) out.push(`README: ${README_REL}（${stats.readme.lines} 行 / ${stats.readme.bytes} 字节）`);
    out.push(line);
    out.push('— 错误明细 —');
    if (errors.length === 0) {
      out.push('（无）');
    } else {
      const byCat = {};
      for (const e of errors) byCat[e.category] = (byCat[e.category] || 0) + 1;
      out.push(`按类别: ${Object.entries(byCat).map(([k, v]) => `${k}=${v}`).join('，')}`);
      const max = 60;
      for (const e of errors.slice(0, max)) {
        out.push(`- [${e.category}] ${e.file}${e.at ? ` @ ${e.at}` : ''}: ${e.reason}`);
      }
      if (errors.length > max) out.push(`…另有 ${errors.length - max} 条未列出`);
    }
    out.push(line);
    out.push(`结果: ${errors.length === 0 ? 'PASS（0 错误）' : `FAIL（${errors.length} 错误）`}`);
    process.stdout.write(`${out.join('\n')}\n`);
    return errors.length === 0 ? 0 : 1;
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function main(argv) {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    printUsage(process.stdout);
    return 0;
  }
  if (argv.length === 1 && argv[0] === '--check') {
    return runCheck();
  }
  if (argv.length === 2 && argv[0] === '--show') {
    return showCase(argv[1]);
  }
  process.stderr.write(`未知或不完整的参数: ${argv.length === 0 ? '(无)' : argv.join(' ')}\n\n`);
  printUsage(process.stderr);
  return 2;
}

process.exitCode = main(process.argv.slice(2));
