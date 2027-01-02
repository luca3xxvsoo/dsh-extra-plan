# 实机闸门流程 Runbook（AI / 人共用入口）

> 本目录 `pe-test/runbook/` 是实机闸门流程的**唯一真源**；按轮次选读，不整目录通读。

## 1. 先选轮次

| 轮次 | 配置 | 目的与边界 | 前提（以现场探测为准） | 读取文件 |
|---|---|---|---|---|
| **R1** Native | `native` + `runcodeCatchGate=true` | 直呼面全量：U1→U6 各路线、A45 重置、A02/A39 复验、探查者／规划者／验收者／执行者的 Native 委派与通知、step-07 与收尾 | 起步配置不合规先走 U7；只有实际切换 mode 才须重启并新开会话。U0 仅发一条新 user/message 复位 | [rounds/native.json](rounds/native.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[evidence.md](refs/evidence.md) |
| **R2A** PTC 拦截面 | `ptc` + `runcodeCatchGate=true` | U1b→U6b 拦截面；run_code 成员/聚合取证、A21 拦截面、A29/A31/A33、A38 弱证据、四序列 PTC 形态 | R1 完成；U8 只切 `toolPresentationMode` 为 ptc （catchGate 保持 true），重启装载后新开会话；U0 以新消息复位 | [rounds/ptc-2a.json](rounds/ptc-2a.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[output-layers.md](refs/output-layers.md)、[evidence.md](refs/evidence.md) |
| **R2B** PTC 放行面 | `ptc` + `runcodeCatchGate=false` | 仅 U9 热读切换后的续测：A21 放行面、开关局部性、planner 续测 A21、A54-1；不重启、不新开会话、不重跑 2A | 2A 全部跑完；U9 只把 `runcodeCatchGate` 切 false（同一 PTC 会话，mode 保持 ptc），不改变 flow；另由 U0 发一条新 user/message 回 `route=none` | [rounds/ptc-2b.json](rounds/ptc-2b.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[evidence.md](refs/evidence.md) |
| **PTC-CLEAN** 干净会话 | `ptc` + 现场 C | 定义为 C=0/C=1 各取一条首帧归属对应 C 的 A=1/M=ptc 顶层会话，可为既有（合格既有会话可复用；仅无合格会话时才新开）；流程：F→实际首个 durable tool/call（任意形态）→首个 L→后续调用观察（不要求第二 L 事件）；HP0/HP1 沿用旧名义；native HN 独立记录支仅留槽位、不混记 | 首帧判据（A=1/M=ptc/首帧归属对应 C）；不跨 C；HN 须在独立 native 配置/会话/报告执行 | [rounds/ptc-clean.json](rounds/ptc-clean.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[context-gate.md](refs/context-gate.md)、[output-layers.md](refs/output-layers.md) |

- 各轮固定配置快照与状态推进见 round 的 `config` / `stateBefore` / `stateAfter`；不得用 2A 结果填 2B，不得把 `coverage.notRun` 记成通过。
- 轮次之间是固定快照切换，不并列、不互相顶替；轮间用户动作（U7/U8/U9）见 [rounds/user-ops.json](rounds/user-ops.json) 与各 round 的前置说明。

## 2. 读取顺序与方法

1. 读本 README 选轮次 → 读 [index.json](index.json) 看计数、路径与边界。
2. 读所选 round（如 [rounds/native.json](rounds/native.json)）的 `steps`：按 `.order` 执行，逐 action 看 `caseRefs` / `expectedRef` / `templateRef` / `userOpRefs` / `evidenceHint`。
3. 按 ID 取期望：运行校验器 `--show <A-ID>`，或直接读 [cases/cases.jsonl](cases/cases.jsonl) 对应行（先查 [cases/index.json](cases/index.json) 的 `line`）。
4. 按指针取负载：`templateRef` → `templates/*.json` 对应文件的 `records.<id>`（两个 pure spec 按整文件，例：[prompts.json](templates/prompts.json)）；`sequenceRef` → [rounds/sequences/planner.json](rounds/sequences/planner.json) 等四个序列文件；用户动作 → [rounds/user-ops.json](rounds/user-ops.json)；规则/取证/收尾 → [refs/preflight.md](refs/preflight.md) 等 refs 主题文件。
5. 不要整目录通读，不要搜长文；按 round 的指针与 ID 精准定位。模板只给负载，期望原文只在 case 记录里。

## 3. 目录与职责

| 路径 | 职责 |
|---|---|
| [index.json](index.json) | 总索引：schemas / rounds / sequences / userOps / cases / templates / refs / fixtures / validator / 边界 |
| `README.md` | 本入口：选区、读取顺序、现场快照与清理导航 |
| [cases/cases.jsonl](cases/cases.jsonl) | 70 条 A 表完整记录；`expectation` 与 `probeExpectations` 的逐字原文唯一真源（17 条变体 / 10 条 case） |
| [cases/index.json](cases/index.json) | 轻量索引：70 项 id→line/标题/roles/可达性/tags；不含逐字期望正文 |
| `schema/*.json` | 3 个记录 schema（case / round / template）与 `x-semanticConstraints` |
| `rounds/*.json` | 4 个固定配置轮次：steps/actions 编排、覆盖声明、收尾 |
| [rounds/user-ops.json](rounds/user-ops.json) | 17 行用户操作清单：U1-U9、U1b-U6b（15 变量行）＋ U0 ＋ REPORT-WINDOW；计数口径见 `accounting` |
| `rounds/sequences/*.json` | [planner](rounds/sequences/planner.json)、[probe](rounds/sequences/probe.json)、[reviewer](rounds/sequences/reviewer.json)、[executor](rounds/sequences/executor.json) 四个共用子序列 |
| `templates/*.json` | 7 文件：37 条 records ＋ 2 个 pure spec（附录1 BASE、附录2 MODIFY）；只存负载与指针 |
| `refs/*` | 11 文件：规则、取证、结果/陷阱/域、协议、收尾；不存期望原文 |
| [fixtures/probe-anchor-target.md](fixtures/probe-anchor-target.md) | DC-001 的 modify 探针目标夹具（两个真实标题各恰一次） |
| [../tools/实机流程清单校验.mjs](../tools/实机流程清单校验.mjs) | 只读校验器（见 §5）；不写盘、不联网、不读真实 profile/会话 |

## 4. 用户操作、现场配置快照与清理

- **用户操作**：[rounds/user-ops.json](rounds/user-ops.json) 是唯一清单。`rows` 共 17 条登记：15 个变量行（含条件项 U7），外加 U0 常数项和 REPORT-WINDOW。R1 与 2A 各 6 个状态操作槽（含必做的跳过），各实际推进字段 5 次；U0 不占槽。配置更新另计 2 次，起步需 U7 时为 3 次。报告窗口只有①另发路线闸门选「主会话执行」另计 +1，②③不另计。各项以 `accounting` 与 `rows` 的计数字段为准。
- **前置与现场探测**：[refs/preflight.md](refs/preflight.md) 是强制前置；`mode` / `runcodeCatchGate` / `gateWords` 等以实测时现场读取到的值为准，并写进该次实测配置快照。round 文件里的 `config` 是各轮固定快照，不是出厂默认规则。
- **观察与计数口径**：[refs/presentation-rules.md](refs/presentation-rules.md)（F/L 边界、观察面、计数与报表口径）；[refs/output-layers.md](refs/output-layers.md)（输出层与报告落盘窗口）。
- **清理与收尾**：[refs/cleanup.md](refs/cleanup.md)；各轮 `wrapUp.cleanup` / `postChecks` 给出本轮清理与核对清单。
- **其它主题**：[evidence.md](refs/evidence.md)（取证件 C1-C14）、[exec-protocol.md](refs/exec-protocol.md)（委派与通知）、[human-job-notice.md](refs/human-job-notice.md)、[context-gate.md](refs/context-gate.md)、[outcomes.json](refs/outcomes.json)（4 种闸门结果）、[traps.json](refs/traps.json)（14 条陷阱）、[domains.json](refs/domains.json)（11 个域）。
- **现场快照示例（仅当前现场，不是规则）**：`toolPresentationMode=native`、`runcodeCatchGate=true`、`anchoredBootstrap=true`、`creativeMode=true`、`exploreBudget=18`、`gateWords` 为默认六词。执行前一律按 [refs/preflight.md](refs/preflight.md) 现场复测；若与示例不同，改的是实测快照与 round 选区，不是本文件的说明。

## 5. 校验器

```text
node pe-test/tools/实机流程清单校验.mjs --check        # 全量只读校验，输出计数/错误摘要
node pe-test/tools/实机流程清单校验.mjs --show A02     # 输出单条 case JSON（含 expectation / probeExpectations）
node pe-test/tools/实机流程清单校验.mjs --show A57
node pe-test/tools/实机流程清单校验.mjs --help
```

- `--check`：解析 JSON/JSONL、校验 schema 基本约束与模板语义约束、ID 唯一与完整、引用闭环（含 `migration-map.sections` 的 `target`/`targets` 指向 `rounds/*.json#/...` 的 JSON Pointer：文件、对象键或数组数字下标缺失/解析失败即错误）、声明计数与 `index.json` 交叉一致性；通过 exit `0`，发现错误 exit `1`。
- `--show <A-ID>`：按 id 输出单条 case；未知 id exit `2`。未知/不完整参数 exit `2`。
- 只读：不写业务文件、不建缓存/报告、不读真实 profile/会话、不联网；不接入一键 AUTO、step-00 或任何 runner；只校验 `pe-test/runbook/` 内清单自身的自洽性，不读取旧文档、不做新旧内容对比，也不检查插件行为。

## 6. 期望唯一真源与边界

- **期望只在这里**：A 表期望与附录变体的逐字原文只在 [cases/cases.jsonl](cases/cases.jsonl)（含 `probeExpectations`）。`templates/*.json` 只存负载与指针；`refs/*` 只存规则/取证/收尾；`index.json` 与 README 只做导航与计数，不复述期望。
- **与旧文档无关**：校验器只校验 `pe-test/runbook/` 内清单自身的自洽性；不读取旧单文件 runbook、不做迁移基线指纹比对，其存在与否不影响 `--check`。
- **校验器范围**：`--check` 不检查插件行为、不替代实机闸门测试或一键回归；`--show` 只是按 ID 输出单条 case 的查询快捷方式。

<a id="7-实机取证校准相对-b073cfb"></a>

## 7. 实机取证口径

- ① **闸门正文提示与误点**：凡需用户点选的 `extra_plan_gate`，AI 必须把闸门序号与应点选项原文（或跳过/取消）写在对话正文并指明卡片，不得只写 run_code description/工具参数备注（界面不可见）。误点须保留证据并原样记录实际 outcome 与偏差；`skipped` 不改字段，按需重发同一 gate；`answered` 到非预期路线须先向用户确认再重发对应闸门，以最后一次用户答复为准，不将中间误选记为通过。
- ② **写后停手与回读**：executor 写后停手→主会话 `read` 回读→授权执行者删除。
- ③ **save_probe 校验拒绝**：校验拒绝是成员 throw/e.message，无顶层聚合行。
- ④ **PTC-CLEAN 按首帧归属判定**：C=0/C=1 各取一条首帧归属对应 C 的 A=1/M=ptc 顶层会话；合格既有会话可直接取证、可复用，仅无合格会话时新开，不跨 C。
- ⑤ **实机 clean 口径与自动层分界**：实机 clean 首个 durable tool/call 为任意形态，不要求首调用为单成员 tools.read、后续同有效输入、第二 L 全文或 renderer 1/1；P2-2 受控输入/计数归 step-04 自动层本地 mock，实机无新 system/message 为正常（记「无第二次 L 事件（正常，文本未变）」，出现新文本照录，不要求非受控实机会话逐字不变），不得把受控计数/逐字对拍当实机通过或失败判据。
- ⑥ **generated preset 的 executor 行**：盘上 generated preset 的 executor 行可仍为 native；运行时由 settings 派生内存 definition，属预期。
- ⑦ **报告写盘**：取证包装器会自动在 `pe-test/reports/` 落报告目录（gitignored、不入库），属预期非零写盘；它只读取会话日志、不改日志/配置、不发请求。
- ⑧ **校验器边界**：清单校验器只验证 `pe-test/runbook/` 的结构、引用与自洽性，不验证插件行为或实机结果；`migration-map` 仅供溯源，其中的轮次指针仍纳入校验。PTC-CLEAN 是独立的现行取证轮次。
