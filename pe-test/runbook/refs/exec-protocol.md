# 七、执行协议（按需参考）

> 本文件迁移旧 runbook §7.1、§7.3、§7.5、§7.6，保留章节编号与来源，供按需读取；已按实机取证校准，不再宣称与旧文逐字同口径，校准记录见 [README §7](../README.md#7-实机取证校准相对-b073cfb)（尤其 §7.3 正文提示、§7.5 自动层分层）。§7.2 陷阱见 [traps.json](traps.json)，§7.4 域分组见 [domains.json](domains.json)，HUMAN 专项见 [human-job-notice.md](human-job-notice.md)。

<a id="/preflight-setup"></a>

### 7.1 前置状态搭建
- 从当前工作目录确认仓库根后，记录会话目录名 / SESSION_ID（见 C5）。PTC 专项 C=0/C=1 各须取得首帧在 A=1/M=ptc/对应 C 合格的顶层会话证据，合格既有会话可直接取证，仅无合格会话时新开；native 轮机械闸门回归可复用重启后的既有会话，但 F/L 证据要按本节口径分列。
- **先执行第 0 节四步前置检查**：从唯一全局行 `dsh-extra-plan-settings.config` 读取 A=`anchoredBootstrap`、C=`creativeMode`、M=`toolPresentationMode` 与 `runcodeCatchGate`；再把 M 与内存 definition 内 executor 行 id 对拍，并记录 `config.gateWords` 现场 6 词。**现状快照对照**（以部署实况为准）：

| 来源 | A=anchoredBootstrap（settings 权威行） | C=creativeMode（settings 权威行） | M=toolPresentationMode（settings 权威值→声明行投影对拍） | runcodeCatchGate（settings 行） |
|:--|:--|:--|:--|:--|
| 仓库默认（settings/asset 对拍） | true | false | native（声明行同值） | false |
| 部署实况（`DSH_HOME/profiles/<profile>/cordis.patch.yml`；A/C/M/runcodeCatchGate 均以当前 settings 权威行读取，M 另对拍 definition 内存派生值） | 现场读取 | 现场读取 | 现场读取并与 definition 内存派生值对拍 | 现场读取 |

  → 以第 0 节自查结果为准：起步 M 既非 native 也非 ptc → 按第 0 节第 2 步提示用户切到本轮 mode（1 次后端权威行配置更新＋重启 Harness 生效；A/C 只记录现场 settings 权威值；起步 runcodeCatchGate 已是 true → 第一轮固定 catchGate=true，可直接开始；起步非 true → 切 native 的同一次后端权威行更新搭车设为 true。
- 其它前置值（报告须记录同一部署配置快照）：exploreBudget、modelProbeTimeoutSeconds、savePlanDir=.extra-plan、plannerModel、otherAgentModel、plannerReasoningEffort、otherAgentReasoningEffort、reviewerUsesPlannerModel、crossProviderPlannerModel、plannerPromptSuffix 与现场 6 个闸门关键词；每批子代理派发前现场重读本节列出的开关、模型与推理等级（用户中途改配置后不得沿用旧值）；save_probe 限制只引用 `lib/save-contract.js#PROBE_LIMITS`（不在本 runbook 维护第二份操作表）。
- **派发通知三方核对（Native 与 PTC 通用）**：每批子代理派发前从全局 `dsh-extra-plan-settings` 权威行现场读取 `crossProviderPlannerModel`、`plannerModel`、`otherAgentModel`、`plannerReasoningEffort`、`otherAgentReasoningEffort`、`modelProbeTimeoutSeconds` 与 `reviewerUsesPlannerModel`，连同主会话当前 provider/model/reasoningEffort 记入该批配置快照；配置经用户手动修改后下一批必须重读重算期望，不得沿用旧轮或出厂值。期望来源：规划者取 `plannerModel` 与 `plannerReasoningEffort`；探查者、执行者取 `otherAgentModel` 与 `otherAgentReasoningEffort`；验收者在 `reviewerUsesPlannerModel=true` 时取规划者那一对，否则取「其他子代理」那一对；按当前规则区分候选所用档与整组继承的顶层主会话当前档（含默认）；`crossProviderPlannerModel` 决定四个标准角色是否允许跨提供商选路，其本身不进通知文本，最终 provider/model 以实际选路为准。推送消息核对：委派后的下一个主会话步骤读取新增的 `user/message`（`source.kind=plugin:dsh-extra-plan`），逐行核对 `角色(session_id) 提供商:<provider> 模型:<model> 推理等级:<effort>`——角色词与子会话 `header.agentPreset` 对应（规划者 `extra-plan-planner`、执行者 `extra-plan-executor`、验收者 `extra-plan-reviewer`、探查者 `extra-plan-prober`），各子代理 `session_id` 互不相同且等于该子会话日志头 `id`（`origin=subagent`、`parentSession` 为主会话），provider/model/effort 与该子代理实际生效值逐项一致（实际 effort 缺省或为空串显示「默认」，非空原样显示）。日志核对：解码每个子代理的会话日志，以最终 `request/header.config` 的 provider/model/reasoningEffort 与最终 `model/selection`、`assistant/message.message.source` 的 provider/model 为实际值；设置值是期望目标，日志实际值是通知正确性的判据，实际值偏离设置期望时另记选路异常，不以通知掩盖。去重与计数：同一 pre-step 窗口登记的多名子代理合并为一条 user 消息、每名一行，不同窗口各自注入；每个 `session_id` marker 在整个主会话日志中只出现一次，后续多个步骤或回合复查不得重复；通知注入不占用户操作计数，也不推进 route/purpose/clarified。Native 与 PTC 两轮均在各自委派点执行本核对，结果分别记入对应轮次报告。
- **后端权威行改动（由用户操作，AI 只旁读）**：第一轮前置 = 把「工具执行器」**切到 native** ＋ 把 `runcodeCatchGate` 置 true（**同一次后端权威行更新**），随后重启 Harness 生效，即 4.1 的 U7；轮间 U8 = 再 1 次后端权威行配置更新**只把模式切到 `ptc`**（`runcodeCatchGate` 保持 true 不动），随后重启 Harness 生效；2A 段跑完后 U9 = 1 次后端权威行更新**只把 `runcodeCatchGate` 切为 false**（插件侧配置热读、权威行更新即生效，**不重启、不新开会话**）。后端权威行配置更新共 2 次（U8、U9），起步 mode/catchGate 不合规时为 3 次（U7、U8、U9）。
- 全程只动工作区会话；**AI 不触碰生产环境**（DSH_HOME/profiles、.agent-presets 零操作）；后端权威行改动**由用户操作** —— 其受管文件为 profile patch `DSH_HOME/profiles/<profile>/cordis.patch.yml`（13 项权威设置统一落 `dsh-extra-plan-settings` 全局行，其中 12 项热读，仅 `toolPresentationMode` 1 项装载期值由该快照派生到内存 definition），即后端权威行的**正常写入路径**（不是 AI 的写入路径）；两个历史配置 ID 不作来源、不自动迁移、不回退、不判旧 owner，真实旧行不编辑、不删除。`web_fetch` 恒可见，不涉及开关切换与生效验证。

- A42/A43 只读取证命令（子代理完成后执行）。先用同一部署快照的 `PLANNER_PROMPT_SUFFIX`；示例仅在实际为空串时直接照用：
  ```powershell
  $env:PLANNER_PROMPT_SUFFIX = ''
  node pe-test/tools/step-07-子代理模型与引导取证.mjs --session '顶层会话ID' --sessions-dir '含空格的绝对会话根' --discover-children --full
  ```
  ```bash
  PLANNER_PROMPT_SUFFIX='' \
    node pe-test/tools/step-07-子代理模型与引导取证.mjs --session '顶层会话ID' --sessions-dir '含空格的绝对会话根' --discover-children --full
  ```
  实际会话在 H 时，两种终端都追加 `--host-root` 与带引号的绝对数据根路径。无 `--session`/`--sessions-dir` 记 `NOT-RUN`（exit 0）；会话选择非法/不完整、或选择后缺 `PLANNER_PROMPT_SUFFIX` 必须报输入错误（exit 1）；`SESSION_ID` 只作报告/输出字段，不作选择参数。该命令只读取会话日志、不改日志/配置、不自动猜会话、不发请求，直接 `node`，无需 Host 代码 preload；取证包装器会在 `pe-test/reports/` 自动生成报告目录（gitignored、不入库），并非零写盘。plannerModel / otherAgentModel / plannerReasoningEffort / otherAgentReasoningEffort / reviewerUsesPlannerModel / crossProviderPlannerModel / modelProbeTimeoutSeconds 由报告人只读部署侧 settings 行 `dsh-extra-plan-settings` 的 config.* 取得（step-07 脚本不输出），与 PLANNER_PROMPT_SUFFIX 一并作为同一部署快照记录。同一部署快照还须一并登记 llm provider 集合与登录态（rc2 起含 `deepseek-account`，未登录时其模型目录为空）与 `crossProviderPlannerModel` 开关值。
- A42 推理强度与续聊对照（HUMAN，未执行记 NOT-RUN）：开启跨提供商，新建子代理 A，用目标模型不支持的子代理档位（如 xhigh）验证候选；候选全败且允许回退时应整组继承顶层主会话当前提供商、模型和推理档位（包括默认），不得带入用于候选验证的档位，不发兜底探针。候选支持相同档位作为正向对照。继续 A 或恢复已有会话，应由宿主沿用原模型，不再选路。区分 model/selection（已选择）、request/header（尝试路由与请求配置）和 assistant/message（实际响应来源）；只选中、没有正式请求不能算模型验证通过。 另以跨提供商关闭新建子代理做对照：主会话 B 须用其实际选择作为回退，子配置 A+可用档位应保持原组合；A 不在主 provider 目录或档位不受支持时须看到 B+主档位，主会话具体档和默认档都记录，默认档按宿主语义保留。仅指定子档位时也要校验组合；真实生成请求失败不作为自动换模型的触发。

<a id="/user-cooperation-protocol"></a>

### 7.3 用户配合协议
- AI 逐条给出精确操作脚本（点哪个选项、跳过（点跳过按钮）、连续调某个工具 N 次、带哪个参数）；用户照做；AI **当场**照录工具卡片文案并判定「通过（文案与期望关键句一致）/ 不通过（给出实际文案）」。**实机闸门正文提示硬要求**：凡需用户点选的 extra_plan_gate，AI 必须把闸门序号与应点选项原文（或跳过/取消）写在对话正文，并指明卡片；不得只写 run_code description/工具参数备注（界面不可见）。误点：原样记录实际 outcome 与偏差；skipped 不改字段，按需重发同一 gate；answered 到非预期路线须先向用户确认再重发对应闸门，以最后一次用户答复为准，不将中间误选记为通过。
- 每完成一域由用户在清单勾选；支持「发版前跑全量、改闸门后按域增量」。
- 两轮之间 AI 只发 3.3 的**转告语**，等用户把 `toolPresentationMode` 切到 ptc 并重启 Harness（mode 为装载期快照）后**再继续第二轮**；`runcodeCatchGate` 的 true→false 由 U9 在 2A 段结束后单独热读切换（权威行更新即生效、**无需重启**），随后进入 2B 段（3.4.8）。

<a id="/special-evidence/sdk-text-reuse"></a>

### 7.5 P2-2 SDK 文本复用取证（step-04 自动层，非实机 PTC-CLEAN 判据）
- **自动层 F→L→L（step-04 本地 mock renderer）**：受控 F→L→L 只在 `step-04` 的本地 mock renderer 执行；F 输入仅 `read`，完整 L 输入完整 schema，同一 agent 同一 key 再调用；不要求真实会话或人工发第二次调用。F 仍核对 `tool:read` 的手写文案（变量② `cfg.bootstrapReadHint`；含 tools.read/file_path，且不含官方骨架），不把完整 L 段文本当作 F 证据。
- **自动层硬判据**：renderer 计数首次 1、第二次仍 1，且两次 L 文本逐字相等，仅属自动层硬判据；调用计数是通过/失败门槛、耗时只报告不得设置毫秒阈值，也仅属自动层。step-04 同时机械覆盖不同 agent、嵌套 parameters/output、language、renderer 引用、并发、reject 重试、dispose、迟到 Promise、F/native 与 F/ptc 不完整渲染及 C=0 runtime deny 对拍。
- **实机边界（PTC-CLEAN）**：PTC-CLEAN 只记录真实 F 首帧全文、实际首个 durable tool/call、首个 L 全文与后续调用。宿主仅在系统提示变化时落新 `system/message`，后续无新事件记「无第二次 L 事件（正常，文本未变）」而非失败；出现新文本照录，不要求非受控实机会话逐字不变。不得把受控计数/逐字对拍当实机通过或失败判据。
- **边界记录**：这是 agent-only（仅 Agent）缓存，只在同一 plugin apply 的同一 agent 对象内命中，不按 sessionId 跨 agent 共享；完整 key 为保序保字段的 renderer 输入指纹+原始 language+active renderer 身份。schema/language/renderer 变化失效；无法无损指纹、失败降级空文本、过期 Promise 均不缓存。agent/disposed、new agent、new apply、部署/重启后必须重新生成。
- **取证命令**：按[取证输出与依赖前缀设置](../../docs/ai-维护手册.md#mjs-测试输出合同与-human-取证分层)中的平台写法设置只读依赖前缀后，在工作区内执行 `node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-04-路由与写闸门.mjs`（必要 preload 保留）；查看器直接 `node pe-test/tools/step-04-工具清单查看.mjs <新建实机会话目录的明确路径>`（会话在宿主数据根时加 `--host-root <H 数据根>`，不传裸短名）；后者只接受新会话目录，报告逐字文本/精确目录/计数，不用历史 `textLength`、`textHits` 证明命中。固定排除边界：生产部署、预设声明行下发、`.agent-presets` 状态目录同步与 P2-3 不在该命令取证范围。

<a id="/special-evidence/gate-words-single-source"></a>

### 7.6 闸门关键词单源实机取证
前置：完成第 0 节四步（含**现场 6 词快照**）。本节 A 类为**改词后的现场复验**（不改词可免测，等价逻辑由 `step-04` 的 `GW1-GW16`／`GW23-GW27` 覆盖）；B 类（旧词无效）由专用闸门工具承接，旧实现见[历史归档](../../docs/ai-历史故障与机制归档.md#旧实现与已退役路径)；C/D 两类在改了词或升级版本时必须执行。

- **A 定制词识别（证明词表来自 profile 全局行，不是作者默认或 JS 常量）**：由用户在当前 profile 的 `DSH_HOME/profiles/<profile>/cordis.patch.yml` 中把唯一全局行 `dsh-extra-plan-settings.config.gateWords` 6 个字段**全部换成与出厂词不重叠的新词**（例如 甲主执行/乙执行/丙规划/丁否决/戊完整/庚重做；6 值必须两两不同），**重启 Harness（不新开会话）**，然后按第一轮编排重跑三类闸门：`extra_plan_gate({ gate: 'route' })`、`extra_plan_gate({ gate: 'purpose' })`、`extra_plan_gate({ gate: 'clarify' })`；作者 `assets/presets/extra-plan/agent.cordis.yml` 仅作默认真源，不是现场改动对象；历史配置 ID 政策见本节边界。**A 类取证在两轮中各执行一次**：第二轮用 run_code 成员形态重跑三类闸门（主会话侧一律写成 run_code 成员、不用直呼）。
  - 判据①：闸门选项用**新词**时状态机正常推进（route→purpose→clarified 依次置位，写工具与委派按路线放行）。
  - 判据②：deny 卡片文案里的「选项固定为…」逐字等于**新词**拼出的句子（无出厂词）。
  - 判据③：模型侧或日志里 persona 生效文本中的选项词等于新词（6 个 `{{extra_plan_*}}` 变量注册成功、宿主严格渲染通过）。
- **B 旧词无效（静态回归）**：只核对 `step-04` 的 `GW17–GW19`；不是两轮实机取证项。历史判据见[机制归档](../../docs/ai-历史故障与机制归档.md#旧实现与已退役路径)。
- **C 普通重启（现场全局行逐字保留）**：在**未升级版本**的前提下修改唯一全局行 `dsh-extra-plan-settings.config.gateWords` 或其它设置，重启 Harness：
  - 判据：以同一版本的纯 definition 与全局合法快照判定 `idle` → **唯一全局行不被改写**（不产生 edit）、合法值生效；若当前规范行已存的 `config.gateWords` 整个缺失、缺键或非法，重启按当前资产默认整组补齐，旧键从本次写盘移除；核对补齐后的六词及同步结果。只有当前资产 definition 自身损坏才严格抛错且零写；不得为测试而改生产资产，资产负例在隔离夹具取证。历史配置 ID 政策见本节边界；不以历史行作为该次实测现场修改位置。
- **D 版本变化升级（新版纯 definition 与当前设置快照装配）**：安装/更新到新的发行版本后重启：
  - 判据①：现场 6 词以升级前保存的**全局行合法快照**为准，不以作者资产词覆盖；新版纯 definition 的非用户设置内容（如 `bootstrapPersona`）来自新版资产，persona 仅含必填 prefix、不含旧 text 兼容键，且含 6 个 `{{extra_plan_*}}` 变量引用。
  - 判据②：全局行十三项与 gateWords 均完整合法时按新版纯 definition 挂载并判定 `idle`（不写盘）；普通设置缺项/非法项只用新默认；gateWords 缺失/非法时的回落与整组补齐口径同 C 判据（旧键随写盘删除，资产自身损坏才严格失败且零写）；历史配置 ID 政策见本节边界（不承诺旧值）；1 项装载期值（`toolPresentationMode`）由全局快照派生到内存 definition。
  - 判据③：**挂载/升级判定不依赖任何自有状态台账或发布状态字段**——判定只依赖新版纯 definition、全局合法快照与既有 profile 配置。插件运行期确会在数据根 `logs/dsh-extra-plan/` 下写运维用途的 `extra-plan-usage-ledger.jsonl`（用量账本：启动时扫描 v4 会话日志后覆盖式更新、幂等）与 `extra-plan-*.jsonl` 诊断日志（如 `extra-plan-anchored.jsonl` 的 `assemble-diag`），这些写盘**不参与**挂载/迁移判定，也不得作为升级成功或失败的依据；本判据只约束「判定依据」，不禁止上述运维写盘。
  - 判据④：新版本模板本身坏（缺键/重复/保留后缀）时同步**抛错且目标物不被替换**（唯一全局行的旧值原样保留）。
- 取证命令（先按[取证输出与依赖前缀设置](../../docs/ai-维护手册.md#mjs-测试输出合同与-human-取证分层)设置只读依赖前缀；仓库 mock 证据不替代实机）：`node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-01-设置迁移.mjs`（描述表与源模板定位矩阵）、`node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-04-路由与写闸门.mjs`（GW 段：定制词三路 dispatch 与旧词拒绝）、`node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-00-全流程回归.mjs`（GWY/GWV/GWC 段）。
- 边界：本节只读/改 profile patch 的唯一全局行（`DSH_HOME/profiles/<profile>/cordis.patch.yml`）属**用户侧部署动作**；两个历史配置 ID 不读取、不自动迁移、不回退、不判旧 owner，真实旧行不编辑、不删除；为当前规范行唯一性/指纹可读取含旧行的同一 raw 文件，但不按历史 ID 取值；AI 不代做生产部署，只出判据与取证脚本。挂载/升级判定不使用任何自有状态目录（运行期仍会写 `logs/dsh-extra-plan/` 下的用量账本与诊断日志，见 D 判据③）。
