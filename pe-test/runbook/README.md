# 实机闸门流程 Runbook（AI / 人共用入口）

> 本目录 `pe-test/runbook/` 是实机闸门流程的**唯一真源**。旧单文件 runbook（[ai-实机闸门测试流程.md](../docs/ai-实机闸门测试流程.md)）仍作为只读迁移基线保留，待最终对拍与用户确认后下线；任务9/10 本轮未执行，[仓库根 README](../../README.md) 与历史归档保持原样。

## 1. 先选轮次

| 轮次 | 配置 | 目的与边界 | 前提（以现场探测为准） | 读取文件 |
|---|---|---|---|---|
| **R1** Native | `native` + `runcodeCatchGate=true` | 直呼面全量：U1→U6 各路线、A45 重置、A02/A39 复验、四角色 native 委派与通知、step-07 与收尾 | U0 常数项：重启装载 native 快照＋一条新 user/message 回 `route=none`；起步 mode/catchGate 不合规先走 U7 | [rounds/native.json](rounds/native.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[evidence.md](refs/evidence.md) |
| **R2A** PTC 拦截面 | `ptc` + `runcodeCatchGate=true` | U1b→U6b 拦截面；run_code 成员/聚合取证、A21 拦截面、A29/A31/A33、A38 弱证据、四序列 PTC 形态 | R1 完成；U8 只切 `toolPresentationMode` 为 ptc 并重启装载（catchGate 保持 true）；U0 锚点前移 | [rounds/ptc-2a.json](rounds/ptc-2a.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[output-layers.md](refs/output-layers.md)、[evidence.md](refs/evidence.md) |
| **R2B** PTC 放行面 | `ptc` + `runcodeCatchGate=false` | 仅 U9 热读切换后的续测：A21 放行面、开关局部性、planner 续测 A21、A54-1；不重启、不新开会话、不重跑 2A | 2A 全部跑完；U9 只把 `runcodeCatchGate` 切 false（mode 保持 ptc）；U0 一条新 user/message 回 `route=none` | [rounds/ptc-2b.json](rounds/ptc-2b.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[evidence.md](refs/evidence.md) |
| **PTC-CLEAN** 干净会话 | `ptc` + 现场 C | C=0/C=1 各开一条干净 A=1/M=ptc 顶层会话：F→首个 durable tool/call→L→第二调用；HP0/HP1 沿用旧名义；native HN 独立记录支仅留槽位、不混记 | 每个 C 值各用全新会话；旧会话只能证 L；不跨 C 复用；HN 须在独立 native 配置/会话/报告执行 | [rounds/ptc-clean.json](rounds/ptc-clean.json)、[preflight.md](refs/preflight.md)、[presentation-rules.md](refs/presentation-rules.md)、[context-gate.md](refs/context-gate.md)、[output-layers.md](refs/output-layers.md) |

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
| [index.json](index.json) | 总索引：schemas / rounds / sequences / userOps / cases / templates / refs / fixtures / validator / 迁移基线与边界 |
| `README.md` | 本入口：选区、读取顺序、现场快照与清理导航 |
| [cases/cases.jsonl](cases/cases.jsonl) | 69 条 A 表完整记录；`expectation` 与 `probeExpectations` 的逐字原文唯一真源（13 条变体 / 9 条 case） |
| [cases/index.json](cases/index.json) | 轻量索引：69 项 id→line/标题/roles/可达性/tags；不含逐字期望正文 |
| `schema/*.json` | 3 个记录 schema（case / round / template）与 `x-semanticConstraints` |
| `rounds/*.json` | 4 个固定配置轮次：steps/actions 编排、覆盖声明、收尾 |
| [rounds/user-ops.json](rounds/user-ops.json) | 17 行用户操作清单：U1-U9、U1b-U6b（15 变量行）＋ U0 ＋ REPORT-WINDOW；计数口径见 `accounting` |
| `rounds/sequences/*.json` | [planner](rounds/sequences/planner.json)、[probe](rounds/sequences/probe.json)、[reviewer](rounds/sequences/reviewer.json)、[executor](rounds/sequences/executor.json) 四个共用子序列 |
| `templates/*.json` | 7 文件：33 条 records ＋ 2 个 pure spec（附录1 BASE、附录2 MODIFY）；只存负载与指针 |
| `refs/*` | 11 文件：规则、取证、结果/陷阱/域、协议、收尾；不存期望原文 |
| [fixtures/probe-anchor-target.md](fixtures/probe-anchor-target.md) | DC-001 的 modify 探针目标夹具（两个真实标题各恰一次） |
| [../tools/实机流程清单校验.mjs](../tools/实机流程清单校验.mjs) | 只读校验器（见 §5）；不写盘、不联网、不读真实 profile/会话 |
| [../docs/ai-实机闸门测试流程.md](../docs/ai-实机闸门测试流程.md) | 旧单文件 runbook：只读迁移基线，待最终对拍与用户确认后下线 |

## 4. 用户操作、现场配置快照与清理

- **用户操作**：[rounds/user-ops.json](rounds/user-ops.json) 是唯一清单；`rows` 含 U0、U1-U9、U1b-U6b、REPORT-WINDOW，共 17 行；变量行 15（U0 为常数项、REPORT-WINDOW 为报告窗口，不计行）。哪些动作计入用户操作、哪些只是状态推进，以 `accounting` 与各行 `countsAs*` 为准。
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

- `--check`：解析 JSON/JSONL、校验 schema 基本约束与模板语义约束、ID 唯一与完整、引用闭环（含 `migration-map.sections` 的 `target`/`targets` 指向 `rounds/*.json#/...` 的 JSON Pointer：文件、对象键或数组数字下标缺失/解析失败即错误）、声明计数与迁移基线、`index.json` 交叉一致性；通过 exit `0`，发现错误 exit `1`。
- `--show <A-ID>`：按 id 输出单条 case；未知 id exit `2`。未知/不完整参数 exit `2`。
- 只读：不写业务文件、不建缓存/报告、不读真实 profile/会话、不联网；不接入一键 AUTO、step-00 或任何 runner。

## 6. 期望唯一真源与边界

- **期望只在这里**：A 表期望与附录变体的逐字原文只在 [cases/cases.jsonl](cases/cases.jsonl)（含 `probeExpectations`）。`templates/*.json` 只存负载与指针；`refs/*` 只存规则/取证/收尾；`index.json` 与 README 只做导航与计数，不复述期望。
- 旧单文件 runbook 是只读迁移基线：保留待最终对拍与用户确认后下线；任务9/10 本轮未执行，[仓库根 README](../../README.md) 与历史归档不改。
- 校验器的迁移基线摘要（路径/字节/行数/sha256）见 [index.json](index.json) 的 `migrationBaseline`；校验器每次 `--check` 都会只读复算。
