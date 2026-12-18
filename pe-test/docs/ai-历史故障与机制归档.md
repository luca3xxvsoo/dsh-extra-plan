# 历史故障与机制归档

> **历史追溯层，非当前运行真源，非默认加载。** 当前状态、真相源和可执行合同以 [READAI](../../READAI.md)、[ai-机制设计](ai-机制设计.md)、源码与回归脚本为准。本文保留旧实现、故障过程、日期、批次标签和来源，避免把历史数字误当当前值。

## 归档边界

- 本文承接机制设计中的事故经过、旧实现、候选方案、日期化修订和批次叙事；当前安全结论仍回到 [ai-机制设计](ai-机制设计.md#当前安全结论索引)。
- `exploreBudget`、`PROBE_LIMITS`、gateWords、模型路由和 A/C/M 的当前值不以本文为源；本文出现的数字只表示历史报告口径。
- 本文不授权任何生产部署、DSH_HOME 写入或源码修改。

## 旧实现与已退役路径

1. **旧预设载体**：早期文档把预设描述为分发到 `$DSH_HOME/.agent-presets/extra-plan/` 的目录，并配套 `postinstall`/`distribute-preset.mjs`、manifest 和状态目录迁移。0.1.7 后改为 profile patch 根级 `preset-extra-plan` 声明行；extra-plan 核心包无 postinstall，启动自愈由 `lib/preset-sync.js` 负责。
2. **旧宿主 API/插槽**：`settings.register`、`settings.plugin.item` 与旧的独立设置卡片属于已退役路径；当前 0.2 独立 `settings.plugins.tab` 不再注册，但 0.1.7 原始 `plugins.row.config` keyed row 兼容接线由 0.1.7/0.2 支持构建保留，宿主提供对应 slot 时显示插件详情配置，slot 缺失时走 configEditor/SettingsForms 或 profile 权威行后备路径。后端 `.volatile()` Config、settings API、权威行/投影/热读仍活动。
3. **旧运行面**：`tool:cordis` 段、7 项 Cordis 工具、`codeRuntime`、`agentPresets.resolve/skills.register`、旧 workflow worker 包和旧工具结果信封不属于当前合同；旧 `customSkillDirs` 已被 `bundledSkillDir` 取代；当前只保留两项 Cordis 展示工具、`ptcRuntime` 与当前 PTC dispatch。
4. **旧兼容面**：0.1.2-rc.1～0.1.5-rc.2 的同码兼容、旧 `session.jsonl.zstd` 主世代、旧 profile 副本和旧预设迁移链只作历史回放背景；该历史快照当时的 peer 范围为 0.1.7-rc.1/rc.2 与 0.2.0-rc.1/rc.2，0.2.0-rc.2 仅有用户提供的范围受限 HUMAN 基线（2026-10-01 rc2 兼容反馈批次），不能把该命名批次之外的修复说成已通过。
5. **旧流程**：原 13 步流程已由主会话探查二选一、route→purpose→clarify、批准和执行/验收交接替换；旧步骤编号只用于历史报告配对。
6. **旧普通 ask 闸门面（A14/A15/A41-1～A41-4 与 7.6-B 旧词无效退役）**：早期三类闸门（route/purpose/clarify）依赖模型手写普通 `ask_user_question` 的选项与问序，因而存在两类真实失败模式——模型用旧出厂词、模型自加 `(Recommended)`/`（推荐）` 后缀伪造选项；当时以 A14/A15（普通 ask 的选项与结构校验）、A41-1～A41-4（目的闸门选项形态与问序）、7.6-B（改词后旧 label 不得复活）作为实机判据。专用 `extra_plan_gate` 上线后，选项与问序一律由插件按当前 `gateWords` 生成，模型只传 `gate` 枚举参数、既不能也不需关心具体词，上述攻击面在结构上不可达：普通 ask 由 `mainGateReason` 直接放行且不推进任何字段，`recommended` 只接受与当前选项原文一致的值（否则 `INVALID_RECOMMENDED`）。故这 6 项按「已退役·放行（编号保留）」处理，编号不删除、不计入实机覆盖、不再要求实机取证；等价保护改由 `step-04` 直呼面静态断言承担——其中 `GW17-GW19` 保留作**防御性回归**，断言「状态机只认 `route` 枚举、不认 `routeLabel` 文本」，防止实现退化后文本伪造重新生效。§7.6-B 原文退役理由（自 ai-实机闸门测试流程.md 迁入）：旧架构下模型手写选项文案，存在「改词后仍用旧出厂词」「自加 `(Recommended)`／`（推荐）` 后缀伪造选项」的伪造面，故当时要求实机验证旧 label 不复活；专用 `extra_plan_gate` 上线后模型只传 `gate` 枚举、选项由插件按 `gateWords` 生成，该攻击面结构性消失，7.6 正文只保留退役结论与 `GW17-GW19` 回归承担说明。
7. **A22 返回链闸门退役（run_code 内 ask/gate 的「顶层 return await」处方）**：旧口径原文：run_code 内 `ask_user_question` / `extra_plan_gate` 必须「顶层 return await」或「变量接收后紧随顶层 return」，否则以「结果未正确返回用户层」拒绝。失效原因：宿主 0.3.0-rc.1 的 run_code 不支持顶层 return（实测报 `Return statement is not allowed here`），插件处方与宿主契约互斥，导致 ptc 模式下主会话闸门工具无任何可执行调用形态（路线状态无法推进）。处置：整条删除该闸门（含其兼管的动态 `tools[var]`／别名／拼接转义名静态度量），运行时由宿主 `tools/pre-execute` 逐成员兜底。后续约定：结果交回改用 `inspect(...)`，仅为模型可见性建议，不再由插件强制。

## 故障与修复时间线

### 2026-09-10：run_code 容错开关

多调用容错教学文案曾造成修复循环。`runcodeCatchGate` 后来收敛为只影响多调用独立 try/catch 检查，不改变状态锚点、ask 返回链、预算耗尽白名单、`job_output` 或执行者豁免。当前行为见 [机制设计第二节](ai-机制设计.md#二run_code-组判定与-planner-预算)。

### 2026-09-12：探查者级联与预设载体

规划子代理派出的 one-shot 探查者曾因 planner 轮次结束、owner disposed 而级联取消；结论是禁止 planner 委派探查者，改由 planner 申请继续探查，再由主会话探查/委派并转达线索。同期旧 `.agent-presets` 分发叙事开始退役，旧版本兼容和 persona 双写曾作为跨代补救材料保留。

### 2026-09-23：PTC 拒绝包装与状态清理

PTC 子调用被拒时，宿主曾把中文闸门 reason 包进英文 `code run failed (exception)` 与 worker 栈，模型看不到教学文案；插件增加 `tools/post-execute` 的精确记录消费，只替换失败结果 `content`，未命中则透传。连带修复把拒绝与取消分开：拒绝不重置锚点，取消才清四字段。真实 PTC 端到端改写仍属于部署后实机项。

### 2026-09-25：v4 消息身份、MALFORMED 与子代理“腰斩”

- v4 行准入要求消息 `source.kind` 是生产者自有值，developer/message 还必须带正整数 `turn/step`；旧的 `{ kind:'plugin', plugin: ... }` 包裹形态退役。预算提醒和 MALFORMED 恢复改用 `plugin:@local/dsh-extra-plan`，坐标缺失时跳过注入但仍返回 retry。
- `save_probe` 参数过长可能在宿主流层触发 `MALFORMED_RESPONSE`，工具 execute 尚未运行；兜底转移到 `agent/request-error`，同一 turn/step 限次 retry 并注入短中文提示。
- 子代理回合可能出现无新 request/header、零 token、无结算详情的“腰斩”；`agent/error` 诊断落盘用于记录逐字错误，不能把记录存在写成宿主 retry 已通过。
- profile 内错误版本的 `@deepseek-ai/dsh-llm` 曾让工具集变化产生 `tool_removal`，DeepSeek API 返回 422，并造成后续会话每轮失败。处置是宿主运行时包只作 peerDependencies，清理 profile、污染会话续聊和 native↔PTC 切换仍待用户实测。

### 2026-09-26：展示投影、取证与补全批次

- P2-2 从每次完整渲染改为 apply 内 agent-keyed WeakMap；F/PTC 不读完整 SDK cache，L 才按完整 schema/language/renderer key 复用。renderer reject、降级空文本、迟到 promise、dispose 都加入边界回归。
- step-07 从全工作区 `parseSession` 常驻改为 `headerOfDir` 两阶段头扫描，只解析命中的直接 child，解决默认堆 OOM；输出语义保持 attempted route 与 actual provenance 分栏。
- 2026-09-26 实机流程补入 A49/A50、B0-B4、C13 和 deny 强/弱证据分级；来源为既有实机流程历史表注，这些是历史补全来源，不得据此改写当前 A/U/C/D/S/B 原始矛盾。
- 2026-09-26 取证记录（历史原值）：both ＋ catchGate=true 已覆盖 52 条实机项中的 51 条与 A21 的拦截面。0.2.1 起按 native 轮与 ptc 轮两轮重建：第一轮 native（直呼面）覆盖 A01-A56 的直呼侧；第二轮 ptc 分 2A 段（catchGate=true：A21 拦截面、A29/A31/A33、全部 run_code 聚合面、A38 弱证据）与 2B 段（catchGate=false：A21 放行面、开关局部性佐证、planner 续测）两段补验。用户完成轮间更新后按实机流程补测并把两轮取证结果合并到日期化报告。
- P2-2 历史取证曾以完整 L 首次渲染 2 次为未修复基线；后续边界回归将硬判据收敛为完整 L 首次 1、第二次仍 1，文本逐字相等，耗时只记录不设毫秒阈值。

### 2026-09-29：v0.4.0 四工具闸门与统计演进

- v0.4.0 增补 A51-A56：job_kill 仅直行放行、send_message 对 running 目标拒绝、job_list/list_agents 同锚点防轮询；六项均为实机直测项，A55/A56 要求同轮内第二次调用。来源为既有实机流程表注与 step-04 断言，旧编号及文案不在当前归档外重写。
- 该批次保留实机可测项统计由 44→52、第一轮 43→51 的演进值；统计只属于当时表口径，不替代当前脚本真实计数。

### 2026-10-31：验收者模型复用开关、空串零探针与游标降级基线

第 11 项设置 `reviewerUsesPlannerModel` 落地：验收者复用 `plannerModel` 解析，默认关闭、仅影响验收者，推理力度仍随主会话继承。
同批处理两个边界：`plannerModel` 与 `otherAgentModel` 同为空串且跨 provider 开关为真时不再探针，零网络直接回退父会话；usage 账本 cursor 降级改由 ledger 扫描最大 seq 重建去重基线，避免重复追加历史行。

- 关键故障：`resolveReviewerEntry` 是 `createModelRouting` 的闭包返回值，却被写进 `index.js` 模块级 import，ESM 链接失败、插件完全无法加载；该缺陷被「16 个判据点全部通过」的假阳性掩盖一轮，直到执行者跑真实脚本在 import 阶段崩溃才暴露。
- 方案缺陷：检查 2 的验收期望自相矛盾（「行数不变」与「写回 seq 等于历史最大 seq」互斥）；`lib/settings.js` 未被任何任务覆盖；三处计数注释漏列；全局检查被塞进任务级判定，导致中间阶段必然红；35 处现行文档旧口径未覆盖。
- 教训：静态检查加局部导入代替不了完整模块加载；判据点全过只是必要条件，必须由真实脚本执行兜底。
- 结局：AUTO 矩阵 12 个脚本 2595 通过 / 0 失败 / 1 既有 SKIP，批次经独立验收 PASS。

### 2026-11-01：pro 验收者对照与 F1 升级装载、F2 缓存串味

插件部署后开启 `reviewerUsesPlannerModel`，派一名跑在 `deepseek-v4-pro` 上的验收者做端到端复核。同一角色的验收者此前用 `deepseek-flash` 对同一份代码给出「判据点全过」，并漏掉了会让插件无法加载的 import 错配。
这是「便宜模型验收看不出问题」的首个直接对照证据；本轮复核随后挖出两条独立缺陷。

- F1（高·升级阻断）：`readDiskValues` 把 `state=missing` 也 push 进 problems，boot 期对非空 problems 一律 throw，导致 settings 行已存在但缺新键的老用户升级时插件整体不装载（首装因行不存在走 silent 分支所以安全）。修法：boot 期只把 ambiguous/invalid 视为 hard problem 抛出，missing 改为告警一次并按 fallback 回填内存值、不写盘。
- F2（中·缓存串味）：`reviewerRouteCache` 的 key 只有 plannerModel、cross 真假、顶层 provider 三段，缓存值却携带 model 与 maxTokens，于是 ① 会话内主会话改 maxTokens 后新验收者仍复用旧值；② 首次解析失败被 catch 兜底成父 fallback 后当作 settled 永久缓存，主会话换 model 后新验收者仍拿旧 fallback。修法：key 扩为五段，并入 parentModel 与 parentMaxTokens。
- 教训：缓存 key 必须覆盖缓存值的全部输入；「行存在但缺新键」与「首次安装」不可共用同一判定分支。
- 结局：新增 G6 与 MR10/MR11 三条用例（均验证「修复前必红」），2598 通过 / 0 失败，批次经独立验收 PASS。

### 2026-11-01：账本启动自动归档与 stale-lock 原子接管

动机：插件默认开启账本写入，而唯一归档工具 `step-99-用量统计.mjs` 位于 `pe-test/`，不在 package.json 的 files 发布清单里，从 npm 安装的用户机器上没有归档工具，账本只增不减、无限上涨。
实现：新建 `lib/usage-archive.js`（约 700 行）内置启动归档，由宿主平面插件 `dsh-extra-plan-settings` 的 apply 在服务进程启动时调用一次，预算 3000ms，失败一律回滚并追加写 `usage-ledger/archive-failed.log`，绝不阻断 DSH 启动；仅覆盖 H 根默认账本，自定义 `usageLedger.path` 不在范围内。

- 设计取舍：不搬迁 step-99 而在 lib 新建独立实现，因为 step-00 的 M6 用「第 N 次 clock 调用」定点超时加 8 个 IO 序号故障点，搬迁必然破坏该脆弱测试面。代价是存在两份归档实现，用新增 M6-T2 对拍用例锁语义一致，验收确认达「语义期望对拍」级（九字段身份逐键相等、四桶累加、seq 取 max、跨批次并一条），但受验收禁止项限制不能调 archiveLedger 做字节级差分。
- stale-lock 改造：原先死 PID 锁只返回 stale-lock 失败，`foldUsage` 因此静默 delayed，一次进程被强杀后账本写入即永久停止（每条消息用量丢失且界面无提示）。改为原子接管：rename 到 `.stale-` 随机名独占搬走 → 复核 token → 不匹配立即还原 → 匹配才删除 → 成功则继续取锁；写入端与归档端同时受益，接管成功保持静默。
- 契约与方案缺陷：双根合同 B4 为启动归档开例外，原禁令精确限定到维护 CLI step-99，并新增条款列明例外四要素（仅 usage-archive.js、仅服务进程启动、仅 usage-ledger 用途、仅 H 默认账本）；任务 4 只覆盖 step-00，漏了 step-04 的 P4-31 与 P4-G2-2 两处 stale-lock 断言；预期条数估算错误（831 vs 实际 836）；为堵「理论上的无界循环」加的 deadline 检查曾引入 waitMs=0 时「接管成功却返回 timeout」的语义副作用，本批审查已修复：接管成功直接 continue，deadline 只约束活锁轮询分支。
- 遗留隐患：生成器复跑地图时可能把既有文件说明重置为「（待补充）」，而 `--check` 只比结构查不出来；僵尸锁接管成功静默，频繁强杀不会在日志留痕。
- 结局：2605 通过 / 0 失败，三批均经独立验收 PASS。

### 2026-11-02：手工归档移除与账本说明行落地

动机：手工归档与插件启动归档长期是两份实现，口径只能靠对拍维持；本批把手工归档收敛到单一入口，并给账本加首行人读说明。

- ① step-99 的 `--archive` 删除并改报 `usage-removed`：检查位于 `parseMaintenanceArgs` 之后、构造维护上下文之前，避免 W 外目标先被 `ROOT_ESCAPE` 抢报；统计路径与持锁语义不变。
- ② 归档收敛到 `lib/usage-archive.js` 的 `archiveLedger`（启动归档与直调共用同一入口），新增 `options.onCheck` 阶段探针，阶段依次为 start／parse-archive／parse-active／unique／summarize／serialize／publish；step-00 的 B1/B2 断言改由阶段探针锚定并删除 clock 序号标定，另加「onCheck 恒 false 且预算 60000 不自然超时」的反证。
- ③ 归档首行新增中文说明行：`kind` 为 `账本说明`，`键` 列 15 键名；无说明版的旧归档在下次归档时自动升级（补写首行），空 groups 仍写空文件。
- ④ step-00 的语义类断言迁到 `usageArchiveModule`（直接 import lib 模块），回归 844 通过 / 0 失败。
- ⑤ 环境事实：跑 step-00 必须同时设置 `DSH_INSTALL_ROOT` 且用 `node --import ./pe-test/_shared/host-preload.mjs --full`，否则 preload 直接以 `ROOT_REQUIRED` 失败。

### 2026-11-01：未提交改动全量审查与八项修复

动机：三批改动（验收者 pro 开关、F1/F2、启动归档）提交前做一次全量审查，查死代码、冗余代码、错误逻辑与文档未更新，避免把缺陷带进提交。

- 错误逻辑（1 项，真缺陷）：`acquireUsageLedgerLock` 接管成功后仍检查 `Date.now() >= deadline`，`waitMs=0` 时锁已被删除却返回 `timeout`。两处测试注释把它当规范绕开（「waitMs 必须 > 0」），该边界因此零覆盖。修复为接管成功直接 `continue`（下一轮 `tryCreateLock` 必然成功），deadline 只约束活锁轮询分支；两处测试恢复 `waitMs: 0`，M6 与 P4-31 重新覆盖该边界。
- 死代码（4 项，均在 `lib/usage-archive.js`）：`rmSync` 导入并登记进 `DEFAULT_FS_OPS` 但全文零调用；`duplicateV2Rows`／`coveredByArchiveRows` 两个计数器在 return 键删除后声明即永不被读取；return 的 `covered` 与 `coveredByArchiveRows` 同值重复且生产与测试均无消费点；`STARTUP_ARCHIVE_BUDGET_MS` 导出无人 import。全部清除后语义等价——两种跳过分支退化为单行 `continue`，仅不再计数。
- 冗余（1 项）：`settings.js` 的 `apply()` 首行曾把启动归档整体塞进约 500 字符单行 try/catch，抽成模块级 `startupArchiveForApply(ctx)`，三处 warn 文案逐字保留、调用时序不变。
- 文档未更新（3 项）：`ai-概览.md` 仍写「stale-lock 仅在核实 owner 后显式维护」（该文件不在本批 git 改动内，属更早提交）；本归档上一条把 waitMs=0 副作用记为缺陷却未修，已同步改为「已修复」口径；两处测试注释把实现缺陷写成规范。
- 审查方法：由 pro 规划子代理逐行读完全部改动并写最小复现，锚点与行号由主会话逐项复核。复核发现方案自身一处缺陷——任务 2 原只删 return 三键而保留四个计数器，会留下「声明后永不读取」的死变量，且使验收 grep 口径必然失败；退回规划子代理后由一处拆成八个 M 点。
- 实测：step-00 836、step-04 639、step-01-设置页配置 132，均 0 失败；代码地图 `--check` exit 0。`waitMs` 改回 0 后 M6 仍通过，反证接管语义自洽。
- 代码地图人工节清理：`## 意图速查` 是人工维护节，生成器 `extractKeepSection` 整节原样保留，其中 step-99 关键符号段的 24 个行号全部过时（该 CLI 已从 767 行涨到 1148 行，且生成根默认不含 `pe-test/tools`）。因该节设计上只放「意图词 → 函数名」（标题即写明行号去函数索引取），改为纯符号名清单并补漏掉的 `TOKEN_KEYS`，不再维护行号。
- 环境记录：跑回归必须用 `node --import ./pe-test/_shared/host-preload.mjs`；`NODE_PATH` 对 ESM 无效，不能用来解析 `@deepseek-ai/dsh-llm`。本机 Node 已为 v26.13.0。

### 2026-12-07：job_list 防轮询闸门撤销

动机：会话确认发现当前宿主 job_list 已是通用后台作业列表工具（dsh-tool-jobs，列出本会话全部后台作业，不涉子代理），v0.4.0 引入的 job_list/list_agents 同锚点防轮询共用文案「禁止轮询子代理状态，停止操作并等待子代理通知」对 list_agents（子代理树列表工具）贴切、对 job_list 语义漂移。用户决策撤销 job_list 一侧防轮询；list_agents 保留防轮询与文案不变；job_output 的 wait:true 前台等待拦截（防主会话无意义等待设计）与 job_kill 直行放行均不变。

- 实现：pollGuardGateReason/recordPollGuardCall 判定与记账名单收敛为仅 list_agents，mainGateReason 接线同步；step-04 PG2/PG5/PG7/PG8、CN1/CN4/CN5/CN7/CN8/CN9/CN11/CN12/CN13、P4-0 共 31 行断言期望同步（job_list 期望改 allow，list_agents 断言与通知解锁链换用 list_agents 承载）。
- 实机口径：A55 改为 job_list 放行对照项（同轮两次均放行）、A56 保留 deny 期望；H-JOB 专项判定与陷阱⑧⑫⑬同步为 list_agents 口径。
- 来源：用户决策与本会话探查结论（宿主 dsh-tool-jobs schema 与插件 lib/gate-decisions.js 静态核实）；正式文档同步进概览/机制设计/代码地图/维护手册/实机流程/宿主耦合台账。

## 历史批次与标签

- P0-2/P0-3：注册失败分类、journal 阶段语义、当前 entries 形状与恢复边界。
- P0-4/P1-2/P1-4：session 分桶、usage final fold、provider/cw/rs 字段、cursor 增量与全量对拍。
- P1-3/P2-2：跨 provider 真实探针并发、SDK 文本复用与 renderer 调用计数。
- P2-4/B1/B2：默认值生成链、profile patch 声明行、settings 权威值上移、无 manifest 迁移与 per-apply 工厂边界。
- 这些标签用于旧报告定位，不构成当前版本的额外配置项、性能承诺或部署步骤。

## 历史清洗与事务坑点

- 证据引用曾采用“单侧装饰剥除”，导致 `_private.md`、`(abc).md` 等合法路径被误删字符；修复为成对剥除、单侧不剥，并保留 `.` 与 `/`。当前行为见 [代码地图](ai-代码地图.md) 的 `trimProbeEvidenceDecor`/`extractProbeEvidenceRefs` 描述。
- 原子提交曾把 journal 删除和 tmp 清理混为一体；阶段感知规则后来明确为 pre-journal 条件清理、post-journal 保留现场、全部目标确认后清 journal。当前合同见 `atomicCommit` 与 step-06。
- usage 曾在 disposed 异步路径中晚于 Map 回收，造成末轮漏记；后来固定同步 final fold → pending claims → session 回收。当前不变量见 [机制设计第六节](ai-机制设计.md#六session-生命周期与-usage-账本)。
- 宿主 settings 写链曾把权威值、声明行投影和回滚混在客户端；当前 settings 行是权威值，PUT 仅投影，`projection.applied` 是领域回执。

## 历史来源索引

- 入口/职责：`线索-ai文档精简规划-session2-20260929135248013-8148-0.md`、`线索-ai文档尾部补查-session2-20260929140123344-8148-0.md`、`线索-AI文档职责核对-b9d4b0d0-20260929142212491-8148-0.md`、`线索-文档职责核对-9d3fa918-20260929142106718-8148-0.md`。
- 机制/地图：`线索-代码地图结构探查-ce1ffe9c-20260929141732861-8148-0.md`、`线索-代码地图后段索引探查-0e48bc6d-20260929142018952-8148-0.md`。
- 宿主/失败面：`线索-宿主台账升级留档核对-7a50359c-20260929142001555-8148-0.md`、`线索-宿主耦合台账复核-4d2b33fc-20260929142933865-8148-0.md`、`线索-台账升级面核对-77303b0b-20260929142411630-8148-0.md`。
- 实机/批次：`线索-闸门流程证据-962d9715-20260929141857735-8148-0.md`、`线索-闸门流程顺序探查-ea77ca39-20260929143056782-8148-0.md`、`线索-实机闸门流程核对-a916aad4-20260929142411974-8148-0.md`。
- 原始当前入口与源码证据：`ai-机制设计.md`（备份版）、`plugins/dsh-extra-plan/index.js`、`lib/save-contract.js`、`lib/save-persistence.js`、`lib/model-routing.js`、`lib/sdk-text-cache.js`、`plugins/dsh-extra-plan/assets/presets/extra-plan/agent.cordis.yml`。

## 0.1.7 / 0.2.0 阶段宿主契约变化依据

> 本节由「单版本口径（仅 dsh 0.2.1-rc.2）」清理迁入：以下 23 条注释原文原先散落在插件源码、预设作者源与回归脚本里，说明「为什么当前实现是这个形状」。清理后活代码不再保留版本依据注释，原文逐字存此备查。行号为清理前快照行号（该批原文件镜像已不可用）。本节只作历史依据，不是当前合同；当前契约以源码、[ai-机制设计](ai-机制设计.md) 与回归脚本为准。
### 插件主入口 `plugins/dsh-extra-plan/index.js`

**1. `plugins/dsh-extra-plan/index.js:186`**（原文 186-194 行）

```text
// 注入形状（已按宿主 0.1.7-rc.2 源码核实；2026-09-25 订正）：developer/message 在已知事件白名单
// （dsh-session lib/types/known-event-types.js L36）；append 必须带 surfaceOp:'append'
// （dsh-session lib/index.js L294-308）；message 需非空 id、role='developer'、source.kind
// 非空字符串、content 数组（同文件 L1151-1176）；纯文本 content 不得带 headerSeq（L246-256）。
// **原记「invariant.js 无该分支（故无需坐标）」已被宿主源码证伪**：v4 行准入要求
// developer/message 自带 turn/step 且均为 ≥1 的整数，宿主 append 只补 seq/time、绝不补坐标，
// 坐标必须由调用方给出（实机报错为 SessionFormatError: developer/message turn must be a
// non-negative safe integer）；关系校验 companion 未挂载于活动 profile，故只需满足行准入。
// source 同须用生产者自有 kind，v4 禁止旧包裹形状（kind 取旧兜底值 plugin + plugin 包名字段）；本插件统一 plugin:dsh-extra-plan。
```

- 解释该快照中的当时行为：`malformedRecovery` 注入 developer/message 时必须自带 turn/step 坐标、`surfaceOp:'append'`、`source.kind` 用插件自有值 `plugin:dsh-extra-plan`；纯文本 content 不带 headerSeq。该快照中的注入形状按此实现。

**2. `plugins/dsh-extra-plan/index.js:377`**（原文 377-378 行）

```text
  // 预设目录后 skills.register 两个 SKILL.md。dsh 0.1.7-rc.1 的 resolve() 只返回 {id[,broken]}，
  // 恒无 path → 整块静默失效（预设挂载成功但 skill 永远不注册）。
```

- 解释该快照中的当时行为：说明为什么不能在 apply 期经 `agentPresets.resolve('cordis')` + `skills.register` 注册官方 SKILL.md：resolve 只返回 `{id[,broken]}`，恒无 path，整块静默失效。

**3. `plugins/dsh-extra-plan/index.js:381`**（原文 381-382 行）

```text
  // skill-filesystem 行进入本预设组合；0.2.0-rc.2 换通道：旧 customSkillDirs 经 ctx.fs 扫 asar 抛
  // 非 absent 错被 registry 整体跳过，故改 bundledSkillDir（trustedHost → node:fs）+ watch: false；
```

- 解释该快照中的当时行为：当时 C=1 创造 skill 面改由预设 `skill-filesystem` 行 `bundledSkillDir`（trustedHost → node:fs、watch:false）静态注册。

**4. `plugins/dsh-extra-plan/index.js:440`**（原文 440-442 行）

```text
  // HK1（0.1.7 换代）：agent/session-start 已删除；agent/created 升为 serial——
  // 监听器被宿主 await，任何抛出都会让会话创建失败。故整块必须吞错：内部异常只
  // console.warn 留痕，绝不放任传播（gateRuntime 已在 apply 期求值，此处不再抛）。
```

- 解释该快照中的当时行为：`agent/created` 为 serial：监听器内异常只 `console.warn` 留痕，不得放任传播导致会话创建失败。

**5. `plugins/dsh-extra-plan/index.js:460`**（原文 460-461 行）

```text
  // （0.2.0-rc.2 换通道，旧 customSkillDirs 走 ctx.fs 扫 asar 会抛错；不再靠「不注册」），
  // 一律从模型可见 catalog 隐藏——只影响名字可见性，skill 仍注册、按名调用仍可加载。
```

- 解释该快照中的当时行为：C=0 用 catalog 投影隐藏三个官方 cordis skill 名；skill 仍静态注册、按名调用仍可加载，不靠「不注册」实现隐藏。

**6. `plugins/dsh-extra-plan/index.js:681`**（原文 681 行）

```text
          // 0.1.7 服务名换代：codeRuntime → ptcRuntime（dsh-tools 的 PTC 运行服务）。
```

- 解释该快照中的当时行为：SDK renderer 语言取 `ctx.get('ptcRuntime').language`；旧服务名 `codeRuntime` 已不存在，缺失时回退 `typescript`。

### 预设作者源 `plugins/dsh-extra-plan/assets/presets/extra-plan/agent.cordis.yml`

**7. `plugins/dsh-extra-plan/assets/presets/extra-plan/agent.cordis.yml:99`**（原文 99-103 行）

```text
  # 【换通道修法】dsh 0.2.0-rc.2 下 customSkillDirs 经 ctx.fs 扫 asar 内路径会抛非 absent 错误
  # （realpath.native 非 asar 感知 + stat bigint 混算），provider 被 registry 整体跳过 → catalog 一条不发
  # （官方 cordis 预设同坏，session-ffcf6cc8 实测）。故改用 bundledSkillDir：trustedHost=true → 走裸
  # node:fs 通道（Electron 对 asar 感知），trustedHost 语义 = 跳过 ctx.fs 沙箱、指向官方只读内容；
  # 并加 watch: false（asar 目录不可 watch，否则 list() complete=false 同样不发 catalog）。
```

- 解释该快照中的当时行为：`skill-filesystem` 行改用 `bundledSkillDir` + `watch: false` 的换通道理由（asar 下的 ctx.fs 通道会抛非 absent 错、provider 被 registry 整体跳过、catalog 一条不发）。

**8. `plugins/dsh-extra-plan/assets/presets/extra-plan/agent.cordis.yml:301`**（原文 301-303 行）

```text
    # 0.1.7：旧的 worker-thread 工作流行（worker-thread 替身包）整包消失，替身为 dsh-workflow-ptc
    # （其行实例 PtcWorkflowEngine 继承 dsh-workflow 的 WorkflowEngine，仍注册 workflowEngine，
    # 由本组 isolate.workflowEngine 覆盖）；provider 保留本仓自定义薄委托层名。
```

- 解释该快照中的当时行为：预设 workflow 行替身为 `dsh-workflow-ptc`（PtcWorkflowEngine 继承 WorkflowEngine，仍注册 workflowEngine），由本组 `isolate.workflowEngine` 覆盖。

**9. `plugins/dsh-extra-plan/assets/presets/extra-plan/agent.cordis.yml:348`**（原文 348-357 行）

```text
# 0.1.7-rc.2 起 dsh-tool-cordis 只注册两个只读工具：列表工具（cordis_inspect_list，host
# 即时返回）与查询工具（cordis_inspect 系列的 _query 后缀名，对 client 平台无超时、直到页面
# 应答或取消才返回，见 step-01 S-宿主真值）；cordis_run 等 5 名已不存在，故不在任何 deny
# 清单中列出（deny 未知名会使宿主 tools.restrict() 抛错、子代理创建失败）。若某受支持版本
# 仍注册该 5 名工具：主会话由插件硬闸门按 write/edit 同规则管控（路由未确认拒绝、批准/直行
# 放行）；执行者/规划/验收/探查四子代理改由运行时闸门（plannerGateReason /
# childReadonlyGateReason）兜住。查询工具对 client 平台可能永久 pending（等页面应答），
# 0.2.1 起四角色预设（本文件第二文档）不挂 dsh-tool-cordis，查询工具天然不可见
# （探查者为一次性子代理，卡死即整条线索丢失）；主会话仍放行；列表工具 host 即时返回、
# 无卡死风险，不入任何 deny。
```

- 解释该快照中的当时行为：`dsh-tool-cordis` 只注册两个只读工具（cordis_inspect_list 与 cordis_inspect 的 _query 名），`cordis_run` 等 5 名不得写进 deny（未知名会让 `tools.restrict()` 抛错）；第二文档四角色不挂该行，故查询工具对子代理天然不可见。

### 回归脚本 `pe-test/tools/step-04-路由与写闸门.mjs`

**10. `pe-test/tools/step-04-路由与写闸门.mjs:58`**（原文 58-59 行）

```text
// （本机 npm 全局 dsh 实测 0.1.7-rc.2，profiles/web 另有 profile 内副本）；
// 故 Config 的 volatile/默认值契约改用源码文本静态核对（机械可核对），不依赖本机 schemastery 版本。
```

- 解释该快照中的当时行为：该测试不 import `lib/settings.js`（顶层依赖宿主 schemastery），改为源码文本静态核对 Config 的 volatile/默认值契约，避免依赖本机 schemastery 版本。

**11. `pe-test/tools/step-04-路由与写闸门.mjs:268`**（原文 268-270 行）

```text
// 0.1.7 取径订正：C=1 创造 skill 面不再经 agentPresets.resolve('cordis') 运行期注册
// （该 resolve 在 0.1.7 只返回 {id[,broken]}，path 恒 undefined），改为预设 skill-filesystem
// 行 config.customSkillDirs 静态注册——故 agentPresets/skills mock 与其断言整体退役。
```

- 解释该快照中的当时行为：创造 skill 面改为预设行静态注册后，`agentPresets`/`skills` mock 及其断言整体退役；mock harness 只保留 ptcRuntime 等当时使用的服务。

**12. `pe-test/tools/step-04-路由与写闸门.mjs:269`**（原文 269 行）

```text
// （该 resolve 在 0.1.7 只返回 {id[,broken]}，path 恒 undefined），改为预设 skill-filesystem
```

- 解释该快照中的当时行为：同上块续行：resolve 只返回 `{id[,broken]}`、path 恒 undefined，这是静态注册取径的直接依据。

**13. `pe-test/tools/step-04-路由与写闸门.mjs:279`**（原文 279 行）

```text
      // 0.1.7 服务名换代：codeRuntime → ptcRuntime（SDK renderer 语言来源）。
```

- 解释该快照中的当时行为：harness 的 `ctx.get('ptcRuntime')` mock 对应插件 SDK renderer 语言来源，服务名为换代后的 `ptcRuntime`。

**14. `pe-test/tools/step-04-路由与写闸门.mjs:598`**（原文 598-599 行）

```text
// 0.1.7 换代：agent/session-start 已删除，会话启动注册改由 agent/created（serial，payload
// { agent, source }) 承担——监听器被宿主 await，抛错即会话创建失败。
```

- 解释该快照中的当时行为：回归夹具统一用 `agent/created`（serial，payload `{ agent, source }`）驱动会话启动注册，不再有 `agent/session-start` 通道。

**15. `pe-test/tools/step-04-路由与写闸门.mjs:1270`**（原文 1270 行）

```text
      // 0.1.7 换代：dsh-tool-jobs 的完成通知源为 { kind:'tool-jobs', form:'notice' }（旧 plugin 兜底 kind 已废）。
```

- 解释该快照中的当时行为：tool-jobs 完成通知的源形状是 `{ kind:'tool-jobs', form:'notice' }`；旧 `plugin` 兜底 kind 不再参与 job_output 重复调用放行。

**16. `pe-test/tools/step-04-路由与写闸门.mjs:2211`**（原文 2211-2212 行）

```text
// C=1 创造 skill 面（0.2.0-rc.2 换通道）：预设 skill-filesystem 行的 config.bundledSkillDir
// 指向官方包内 skills/（含 3 个 SKILL.md 目录）并配 watch: false；旧键 customSkillDirs 已删（坏通道）。
```

- 解释该快照中的当时行为：装配矩阵对 `skill-filesystem` 行的期望是 `config.bundledSkillDir` 指向官方包内 skills/ 且 `watch: false`；旧键 `customSkillDirs` 已删。

**17. `pe-test/tools/step-04-路由与写闸门.mjs:2666`**（原文 2666-2668 行）

```text
  // 夹具 = profile patch 内的 settings 行（0.1.7 新载体：captureRowSettings 按
  // id='dsh-extra-plan-settings' + config.<key> 定位），exploreBudget 取与内置默认 18
  // 不同的值，确保「读到文件」与「回退 fallback」可区分。
```

- 解释该快照中的当时行为：live-config 夹具取 profile patch 内的 `settings` 行（`id='dsh-extra-plan-settings'` + `config.<key>` 定位），exploreBudget 取非默认值以区分「读到文件」与「回退 fallback」。

### 其它回归脚本与共享模块

**18. `pe-test/tools/step-00-全流程回归.mjs:931`**（原文 931 行）

```text
// 0.1.7 换代：agent/session-start 已删除，启动注册改由 agent/created（serial）承担。
```

- 解释该快照中的当时行为：schema 段启动注册由 `agent/created` 承担，回归脚本直接调用其监听器。

**19. `pe-test/tools/step-00-跨平台写拦截.mjs:104`**（原文 104 行）

```text
  'nano notes.txt',       // 文本编辑器写文件：拦截（v0.1.7 起 BASH_MUTATION 覆盖 nano/vim/vi）
```

- 解释该快照中的当时行为：`nano`/`vim`/`vi` 文本编辑器写文件归入 `BASH_MUTATION` 拦截集合，用例数据保持该行。

**20. `plugins/dsh-extra-plan/lib/executor-spawn.js:9`**（原文 9-10 行）

```text
// config.deny（11 项，含 subagent_plan；0.1.7 起宿主已无 cordis 执行口工具 cordis_run，
// 故不列出——deny 未知名会使宿主 tools.restrict() 抛错），预设加载路径下本清单不可达；
```

- 解释该快照中的当时行为：`DEFAULT_DENY` 仅作 fallback（11 项，含 subagent_plan）；不列 `cordis_run` 的原因是 deny 未知名会让 `tools.restrict()` 抛错，预设加载路径恒以 `config.deny` 为准。

**21. `pe-test/_shared/host-deps.mjs:14`**（原文 14-15 行）

```text
//   不写盘）——profile 副本会被 DSH 优先解析并顶替宿主同名运行时行（0.1.7-rc.1 副本缺 tool-update 投影 →
//   会话内工具集变化产生的线上 tool_removal 被 API 422 拒绝、整会话报废；详见 ai-宿主耦合台账.md CF12）。
```

- 解释该快照中的当时行为：现场告警语义：profile 副本会被 DSH 优先解析并顶替宿主同名运行时行（缺 tool-update 投影），线上 `tool_removal` 会被 API 422 拒绝、整会话报废；只告警不改解析。

### 插件库 `plugins/dsh-extra-plan/lib`

**22. `plugins/dsh-extra-plan/lib/assembly-presentation.js:20`**（原文 20-21 行）

```text
// C=1 创造模式官方 skill 面（skill-filesystem 行 bundledSkillDir 静态注册，0.2.0-rc.2 换通道：
// 旧 customSkillDirs 经 ctx.fs 扫 asar 抛非 absent 错 → 改 trustedHost/node:fs 通道 + watch: false）：
```

- 解释该快照中的当时行为：`CREATIVE_SKILL_NAMES` 对应 `skill-filesystem` 行的 `bundledSkillDir` 静态注册（trustedHost/node:fs 通道 + watch:false），C=0 时只做投影隐藏。

**23. `plugins/dsh-extra-plan/lib/preset-yaml.js:550`**（原文 550 行）

```text
 * 纯字符串处理、不写文件；dsh 0.1.7-rc.1 的宿主写链一律走 configEditor.edit。
```

- 已退役的历史实现：`patchYamlScalar` 只做纯字符串、保格式的迁移期文本改写，不写文件（该符号已从 `preset-yaml.js` 删除，当前保格式改写不再由该函数承担）；宿主写链一律走 `configEditor.edit`。

## 当前结论回链

当前必须继续遵守的结论只有：拒绝不清状态、取消清阶段；组拒无副作用；方案/验收成对原子落盘；strict 模型路由必须真实 probe 或可靠 fallback；A/C/M 仅是模型可见投影；P2-2 cache 不跨 Agent；usage final fold 已随改造11删除，不再列为必须继续遵守的结论。任何历史描述与当前合同冲突时，以 [ai-机制设计](ai-机制设计.md) 和源码/回归真源为准。 2026-09-29 文档索引补充：旧公开 preset 声明与 client-bridge 已退役；两公开行、内部 carrier、纯 definition 与官方 adapter 的事实以该命名批次方案/验收和源码为准，不改写本段历史事实。

## step-02 断言检测力审计的退役结论

原 `pe-test/tools` 下的该静态审计脚本（step-02 断言检测力审计）已删除，文档不再把它当作复核判据或使用口径。退役依据与基线数值留档如下：

- 判据形态：只认行首 `console.log` 的 `PASS` 文案、固定函数名 `check` 与 `checkTrue`、字面量 `try` / `catch` 形态；换输出通道或抽 helper 即失明。
- 实跑基线：扫描 21 个文件，模式 A 4 条、模式 B 0 条、模式 C 72 条，合计 76 条命中，退出码恒为 1，其中真阳性约 1 条；命中数与缺陷数不可等同。
- 六类注入的命中与漏判：同一行内条件打印命中，`if` 与打印跨行且块内有 pass 计数则漏判；恒真 `x===x` 与 `length>=0` 命中，裸 `true` 与 `obj` 非空判断漏判；`try/catch` 吞错命中，promise 的 `catch` 漏判；条件被注释掉且块内有 pass 计数漏判；同源自证 0 命中。
- 结论：静态形态扫描不能作为防假绿门禁。本次实际出现的三类恒绿（同源自证、trap 未接线、S07-3 同源）零命中，新写的 step-06-08 共 318 行断言仅命中 1 条，对重构后的新式脚本基本失明。
- 替代方向：改为注入式变异自检——向被测逻辑注入恒真、吞错、未接线等变异，验证对应断言确实能红；不再靠扩充形态词表判绿。

## 围栏完善批次登记与修正清单

自 [ai-宿主耦合台账](ai-宿主耦合台账.md) 迁入：原台账「四、本轮 16 项登记与修正状态」整节（16 项登记口径、已修正 14 处修改点、不改文件 2 项）。逐项编号与括号内的「台账 Lxx」均为修改前的行号口径，只作批次过程留痕，不作当前基线；各条结论的现行口径以台账对应 HS/HK/SD/CF 表行为准。

- 登记口径：16 项登记＝15 项漂移＋1 项澄清（CF13）；15 项漂移＝13 项改正文（HS 5／HK 2／SD 4 含 SD10-A 拆两点／CF 2：CF11 与 settings-contract 注释）＋2 项不改文件（client.js 行数 596/595 属主会话口述更正、CF13 为澄清项）；改文件共 14 处修改点（SD10-A 拆两点使 SD 段 5 处）。
- 已修正（14 处修改点，逐项现行口径）：
1. HS2（台账 L40）：行 id 同时是命名空间、configForms key；详情槽 id 实测 `dsh-extra-plan-settings-global`（lib/client.js L580）——已修正。
2. HS12（台账 L45）：父路由继承；本仓无显式 agentOptions 行配置（仅 agent.cordis.yml L283/L315 注释提及）——已修正。
3. HS13（台账 L46）：`parsePresetYaml` 仅空 documents 返回 undefined（lib/preset-yaml.js）——已修正。
4. HS35（台账 L68）：Config 元数据本仓只用 `.step/.min/.max/.default/.volatile` 语义——已修正。
5. HS37（台账 L70）：`ctx.get(tools)` 方法面 `register/schemas/definitions/view`，本仓无 tools.get( 调用——已修正。
6. HK8（台账 L96）：八个钩子 `payload.agent`（第 8 处 index.js:554），assemble 用 context.agent、工具钩子用 exec.agent——已修正。
7. HK20（台账 L107）：child 判据为 header.origin/delegationDepth + subagent/descriptor，parentSession 不参与——已修正。
8. SD2（台账 L127）：三代名清单只在 pe-test/_shared/session-finder.mjs 与 pe-test/_shared/v4-tool-result.mjs——已修正。
9. SD13（台账 L133）：代码对 system/message 零读取，真实判据是装配段名 tools:sdk / tools:ptc-only——已修正。
10. SD10-A 第 1 处（台账 L135）：`observeSession(sessionId)`，本仓调用均不传 options——已修正。
11. SD10-A 第 2 处（台账 L135）：同步兜底的实际使用者不止两处——闸门 getState（index.js:601）、agent-session 内部 scanEvents、gate-decisions 判定与两处钩子事件快照（index.js:1044/1469）——已修正。
12. SD28（台账 L153）：`TokenUsage` 为 input/output/cache 字段（reasoning 在 lib/usage-ledger.js 命中 0）——已修正。
13. CF11（台账 L186）：退役说明行与 L33 总表同口径——CF1/CF2 与 CF11（已随兼容插件下线删除）已删除，作为历史归档，不列当前安装合同——已修正。
14. settings-contract 注释（`lib/settings-contract.js` L162）：注释已为「11 项 UI 设置」——已修正；该项是实际改了文件的修改点：同一提交里已把该行注释的「10 项」改成「11 项」（git 记录可查），不是仅登记。
- 不改文件（2 项）：client.js 行数 596/595——主会话口述更正，台账与围栏都不以行数为判据，不改文件；CF13（客户端注册面 `exports.inject=[slots,locale,configForms]`）——澄清项，CF 表已按现口径记录，不改正文，计入「＋1 项澄清」。

旧台账列出的探查工件名存此备查；本次不校验其当前可用性，不作为活动证据链接：

- 线索：`.extra-plan/线索-宿主耦合围栏完善-session3-20261208194615123-14556-0.md`
- HS 段：`.extra-plan/线索-HS宿主服务注册面盘点-32f1c073-20261208193738041-14556-0.md`
- HK 段：`.extra-plan/线索-HK段钩子与组合契约盘点-8cb8f2aa-20261208193840370-14556-0.md`
- SD 段：`.extra-plan/线索-SD段宿主读取点盘点-8f136f40-20261208194038467-14556-0.md`
- CF 段：`.extra-plan/线索-CF段与非JS宿主载体盘点-9c070eda-20261208194049802-14556-0.md`
- 基础设施/围栏：`.extra-plan/线索-宿主耦合边界围栏-基础设施盘点-253de0ce-20261208193823297-14556-0.md`

## 旧实机取证样例与预算观察
摘自修订前的实机闸门测试流程。没有明确版本或日期的样例不补造；以下数值不用于当前验收。

- C14 旧样例（版本未标注）：`preset=extra-plan-planner`、`modes=[{"seq":2,"mode":"workspace-write","source":"delegation"},{"seq":4,"mode":"read-only","source":"delegation"}]`、`firstToolCallSeq=17`、判定 `true`。

- A26 旧 PTC 观察（版本未标注）：一个 step 内并发 17 次调用跨过「剩余 ≤ 阈值」边界 → 整体漏采（首测「未观察到」）；改「一步一调用」后第 15 次命中「本轮探查预算还剩 3 次」。

- 探查者预热前旧现场工具数：45 项（实机流程旧预热段及 rc.1 首测块引述）。这是观察值，不是后续工具面门槛。

- `0.2.2-rc.5` 仓库隔离回归（自 ai-宿主耦合台账 ⑥ 移入）：显式 rc.5 只读安装代码根上的仓库隔离回归；2026-11-28 `step-04` 路由与写闸门专项 1048 通过、0 失败。仅限当次冻结源码及用例，不代表当前源码、完整矩阵或生产通过。

- Cordis Loader 同 id 唯一性取证（0.2.1-rc.2 安装根，自 ai-宿主耦合台账「二、宿主事实」移入）：`node_modules/@deepseek-ai/cordis-plugin-loader/lib/index.js` 的 `ensureId` 只为缺 id 的条目补随机 id（且仅避让 `store` 键），入口装载与 `resolve` 均无唯一性断言。

## 已修复断言与审计判据的历史记录（自 ai-维护手册 迁入）

本节收录原 ai-维护手册「已知限制与遗留项」一章中属于批次叙事与已退役工具口径的条目：前者记录已修复的无效断言清单，后者记录已删除的 step-02 静态审计脚本的模式 A/C 判据说明；均不作当前复核判据。

- **step-07 的 S07-3 两条**：是什么——两条 `S07-3 …成立=PASS/FAIL` 曾只按三元表达式拼文案，恒 PASS 且不进入退出码。为什么不修——已修复：违例逐条收集进 `s07Failures` 并由 `process.exitCode` 收口；两条结论行仍按原样式打印。如何判断不是新 bug——看 `s07Failures` 是否参与退出码；只看文案 PASS 不足以判定通过。
- **一键step测试 的 `classifyForensic`**：是什么——该分类函数曾恒返回 `HUMAN`，把可判定的结论压成单一状态。为什么不修——已修复并有回归锁。如何判断不是新 bug——`HUMAN` 只应出现在取证不完整处；若某条本可判定却仍为 `HUMAN`，先查 `classifyForensic` 分支，不要当成新故障。
- **step-04 的 `p2RendererTrapSchema`**：是什么——曾是死变量（赋值后无人消费），对应断言实际不检测任何东西。为什么不修——已修复（变量被真实消费或清理）。如何判断不是新 bug——检索到该名字只剩注释或文档引用，属已清理残留，不是回归。
- **step-06-08 的 5 条自证断言**：是什么——5 条断言用被测实现自身产物反证同一实现（自证），条件实际恒真。为什么不修——已修复并有回归锁。如何判断不是新 bug——自证形态会在模式 B（`|| true`、长度 `>= 0` 等恒真形态）复现为命中；命中不等于新 bug，先核对是否已换成独立真值来源。
- **step-01 的「三处同源」**：是什么——该跨处守护曾由生成器字面构造出「同源」结论，无法发现漂移。为什么不修——已修复：现取资产行、`HOST_ROW_IDS` 声明常量、`MODE_BY_ROW_ID` 派生映射三方实际取值比对，并计入 `pass` / `fail`。如何判断不是新 bug——同源类断言必须能指出三个独立取数来源；只剩一处来源时按「自证」复核。
- **step-01-预设完整性 的装饰性输出**：是什么——`preset.yml` 有效性那一行曾只有 `console.log('PASS …')`，没有失败路径、也不进计数。为什么不修——本批已修复：改成「成立则 `pass += 1`、不成立则 `fail += 1` 并打印实际类型（数组 / null / typeof）」的双分支真断言。如何判断不是新 bug——同类形态由模式 A 的条件式打印判据报出；若该分支确实带 `pass` / `fail` 计数，按既有计数排除规则不会报出（真断言不误报）。
- **模式 C 的「赋布尔标志后由 check 消费」误报簇**：是什么——`catch` 内赋布尔标志、随后由 `check` 消费的写法，在静态层面与静默吞错同构，会被归成一个簇（约 17 条）。为什么不修——工具只看 catch 块体，不推断后续消费链。如何判断不是新 bug——报出后若该 `catch` 之后确有 `check` 或失败登记消费，即属已知误报，剔除后再人工裁定。
- **模式 A 的条件式打印覆盖依赖本批新增判据**：是什么——新增的 `A_CONDITIONAL_PRINT` 判据识别「`if` / `else if` 开头、同一行内含 `console.log` / `console.error` 且含独立单词 `PASS` / `FAIL`」的装饰性输出；行首不是 `console` 前缀的旧形态此前会整条漏过。为什么不修——判据刻意只覆盖同行的 `if (条件) console.log('PASS …')` 形态，把 `if` 与打印拆到两行仍属已知盲区，扩展需另行评估。如何判断不是新 bug——同一行内的形态已被覆盖；跨行拆分的漏报属已知盲区，不算回归。
