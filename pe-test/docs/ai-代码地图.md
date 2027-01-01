# 代码地图（dsh-extra-plan）

> **维护分工**：行号区间/增删行由脚本 node pe-test/tools/代码地图生成.mjs 增量同步；**功能描述、备注、以及「意图速查」整节由 AI/人维护**（脚本刷新不会覆盖）。
> **用法**：先看「意图速查」按意图词找函数名 → 再到「函数索引」按函数名取行号区间 → read 该区间。
> 上次同步：2027-01-01 19:06:19（脚本自动更新时间戳行）

## 意图速查（人工维护：意图词 → 函数名；行号请到下方「函数索引」按函数名取）

> 用法：拿用户/AI 口里的词在「想找什么」列 grep → 得函数名 → 到「函数索引」grep 该函数名 → 取行号区间 → read 该区间。
> 本节引用的函数名若不存在于索引，生成脚本会报 `[导航失效]`（防止入口过期）。

| 想找什么（含同义词/英文标识） | 文件 | 函数名 |
|:--|:--|:--|
| 闸门状态重置提醒（仅真人新消息步；上一窗口末态到初始态；无变化不注入） | index.js、lib/host/session-events.js、lib/gate-state-notice.js、lib/gate-decisions.js | appendGateStateNotices、hasAdmittedHumanMessage、gateStateNoticeTextsForEvents、gateStateNoticeMessage、deriveFlowStateResetChange |
| 双根路径策略／H-W 用途与 Other 拒绝／变量、drive-relative、链接与最近父级边界／只读能力和写入预检 | lib/path-policy.js | createPathContext、resolveWorkspacePath、resolveHostPath、assertAllowedPath、validateReadTarget、prepareWriteTarget |
| W 工作区／fixture、证据与隔离环境（结构锚、W-only、无用户目录探测） | pe-test/_shared/workspace-paths.mjs | getWorkspaceRoot、makeFixtureDir、resolveEvidencePath、createIsolatedEnv |
| 显式 Host 代码验证根／受控预加载／缺根拒绝（不回退 profile） | pe-test/_shared/host-preload.mjs | explicitInstallRoot |
| 闸门路线确认／目的确认／澄清／流程状态（route/purpose/clarified 三字段；route 取 none/main/executor/plan 四值；唯一推进源是 extra_plan_gate 的 tool/result 事件，含 run_code 内嵌套派发形态；outcome 四种） | index.js、lib/gate-decisions.js、lib/extra-plan-gate-tool.js | deriveFlowState、applyGateOutcome、mainGateReason、routeDenyReason、planDenyReason、executorDenyReason |
| 探查预算／额度／剩余次数／耗尽（exploreBudget/budget；剩余 ≤3 注入的提醒消息 source 用生产者自有 kind `plugin:dsh-extra-plan`——v4 行准入禁旧包裹 `plugin`） | lib/planner-budget.js、index.js | toolCallCount、toolCallsSinceUser、withPlannerPromptSuffix、budgetNoticeText、budgetReminderText、budgetReminderMessage、budgetReminderSent、budgetExhaustedReason、budgetExceeded |
| run_code 根级预审／普通工具逐个判定／不支持脚本套脚本／实际成员动态重入 | lib/gate-decisions.js、lib/run-code-static.js、index.js | decomposeRunCode、collectRunCodeSites、runCodeGroupDenyReason |
| run_code 多调用容错／教学文案（容错检查开关） | lib/run-code-static.js | runCodeCatchGateReason |
| 单实例根调用点上限／实际子调用与循环放大 | lib/run-code-static.js、lib/runtime-lifecycle.js | runCodeSiteCount、noteRunCodeSubCall、runCodeDispatchCapText |
| job_output 适用角色禁止前台等待；planner 非等待仍过通用额度，内容和作业状态交宿主 | lib/gate-decisions.js | jobOutputGateReason、plannerGateReason |
| job_kill 不受插件路线限制／main send_message 目标解析与方向限制／list_agents 同锚点防轮询／child send_message 硬拒 | index.js、lib/gate-decisions.js | mainGateReason、messageTargetIdOf、finish、childControlGateReason、pollGuardGateReason、recordPollGuardCall |
| 原始 child 预审／直呼与 run_code 成员控制拒绝（unknown/断链也覆盖） | index.js、lib/agent-session.js、lib/gate-decisions.js | apply、isSubagentChild、childControlGateReason、runCodeGroupDenyReason |
| 新派子代理 MCP 工具装配／作用域限制刷新／独立提示过滤 | lib/subagent-mcp-policy.js、lib/host/agent-identity.js | mountSubagentMcpPolicy、mcpAgentLineageFactsOf |
| 命令文本提取／写操作判定／只读角色 shell 拒绝文案／触发依据（write/拦截） | lib/shell-mutation.js、lib/gate-decisions.js、index.js、lib/run-code-static.js | commandTextOf、pwshCommandOf、bashCommandOf、mutationTextEvidence、pwshMutationEvidence、bashMutationEvidence、pwshMutationMatches、bashMutationMatches、withShellEvidence、shellMutationReason、runCodeTextOf、codeMutationHints |
| 锚定引导／F-L 首轮极简／bootstrap／HN-HB-HP／F 段 tool:read 手写文案（bootstrapReadHint）／首工具 durable 提交后的 step-end 同步交接下一步工具面（仍按真实快照判 F/L，只刷注册视图、不追加 SDK 或消息）／三路工具面裁剪诊断与即时失败 | index.js、lib/host/port.js、lib/assembly-presentation.js | subscribeAnchoredStepEnd、onCommittedStepEnd、isAnchoredContextGate、isBootstrapPhase、projectAssemblyForPresentation、anchoredDiagStateOf、toolRestrictionDiag、restrictionsSnapshotOf、armToolRestriction、releaseToolRestriction |
| 空白主会话预设原地切换／切走仅撤本插件自己的三个工具限制／当前预设在首轮快照前恢复（agent-preset/selected 与 agent/status） | index.js | apply、armPresetToolRestrictions、releaseToolRestriction |
| A/C/M 展示投影／C7 过滤／Pure PTC 手写 read（变量② bootstrapReadHint）／SDK 重建 | index.js、lib/assembly-presentation.js | projectAssemblyForPresentation、renderFilteredToolsSdk、resolveToolsSdkRenderer、filteredCordisSchemas、sdkSchemasForRendering、toolSdkSchemasOf |
| P2-2 SDK 文本复用／agent-only（仅 Agent）cache／F-L 分离／三元组失效／dispose-restart／失败不缓存／并发合并／计数硬门槛 | index.js、lib/assembly-presentation.js、lib/sdk-text-cache.js | createSdkTextCache、sdkSchemasFingerprint、sdkTextCacheEntryMatches |
| skill catalog 暂隐／普通 skill 保留／C 热读与 A/F 优先／展示隐藏不等绑定隔离／HP1 | index.js、lib/assembly-presentation.js | skillCatalogEntriesOf、renderSkillCatalogText、projectSkillCatalogDecision、shouldHideCreativeCatalog |
| durable context gate／F-L source 过滤／agent-instructions／skill-catalog／按 kind context 去重／Session surface | index.js、lib/gate-decisions.js | filterBootstrapContextDecision、dedupeProjectedContextDecision、isBootstrapPhase、isAnchoredContextGate |
| 方案/询问工具在未确认路由下的拒绝文案（plan route） | index.js | planDenyReason |
| 执行类委派只在 route=executor 时放行（未放行的拒绝文案） | lib/gate-decisions.js、index.js | executorDenyReason、mainGateReason |
| 规划子代理分支闸门（planner 写禁+预算） | index.js | plannerGateReason、shellMutationReason |
| 会话事件快照／角色常量与身份识别（ROLE_IDS/ROLE_ORDERS 只描述身份与顺序，不承载权限）／单次快照复用（execEvents）／planner descriptor 缓存 | lib/agent-session.js、lib/agent-runtime.js、lib/runtime-lifecycle.js、lib/role-contract.js、index.js | sessionEvents、isSubagentChild、isLiveDelegation、createAgentRuntime、applyChildPolicy、isChild、isPlannerChild、toolSchemasOf、childBaseline |
| 同步 usage 扫描/聚合/覆盖式更新／路径授权（同步入口 `scanUsageRows`/`archiveLedger`/`startupArchive`；扫描白名单、v4 多帧解压、九字段身份合并、单调性保护与单 archive temp→rename；`startupArchive` 先以日志 `mtime`→账本 `ts` 做增量判定裁定 changed，当轮内存模式/血缘识别由 `scanSessionPresets` 只对 changed 文件按递进窗口读首帧，白名单由 `startupArchiveUnsafe` 过滤后才解析，不读写持久 `session-presets`；默认 Host 账本为 `logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl`，错误诊断按需写 `logs/dsh-extra-plan/extra-plan-usage-errors.jsonl`（`ts`/`reason`/`message` 均为字符串），共享目录中的其他日志由各自功能独立管理，统计只读快照不负责归档事务） | lib/usage-ledger.js | enumerateSessionLogs、scanUsageRows、scanUsageRowsOf、scanSessionPresets、ensureLedgerDirectory、publishArchive |
| settings 启动 Worker 从会话日志扫描用量／按日志及归档候选的父索引归属根会话（一级直取父，深链缺失、自指、成环或超限时根留空），按预设确定角色／账本按九字段身份聚合四桶、重复扫描结果恒等、本次扫描小于现状保留旧值并告警一次、`archiveRowOf` 的 `ts` 取成功解析 session 文件 ISO 毫秒 mtime／后台 controller owner 单飞与同根串行、保留失败编号与正文、取消提交边界／共享内部协议版本、终态与能力快照（合法缺省用途不显式传 null） | lib/settings.js、lib/usage-ledger.js、lib/usage-ledger-background.js、lib/usage-ledger-worker.js、lib/usage-ledger-protocol.js | scanUsageRows、scanUsageRowsOf、rootSessionOf、mergedArchiveGroups、archiveRowOf、startUsageLedgerBackground、createWorkerHandle、settleAfterExit、validateAndRebuild、capabilitySnapshot |
| 启动归档／插件内置自动归档／H 默认账本唯一严格归档（默认账本为 `logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl`；诊断仅按需写 `logs/dsh-extra-plan/extra-plan-usage-errors.jsonl`，每行仅有字符串 `ts`/`reason`/`message`；共享目录可含其他日志，本模块只管理本人两目标与 temp/lock；settings 行 apply 期只注册调度，存在 appReady 时在单层 root `ctx.effect` 内 `onReady` 之后经 `setImmediate` 发起固定 Worker，缺失或无 `onReady` 时回落 apply 内直接发起；主线程只传 pathContext 快照，Worker 发送终态失败也关闭端口并由 error/exit 收敛，Worker 复用 `startupArchive` 完成扫描/解压/聚合/严格解析/序列化/发布，失败只 `failed`/warn 不回退；`archiveLedger`/`startupArchive` 仍可同步直调；先按日志当前 `mtime` 与账本 `ts` 做统一 ISO 毫秒增量比较裁定 changed（相同跳过完整用量重扫，变化/回退/未入账才解析），只对 changed 文件按 512、8192、65536、整份递进窗口读首帧并判白名单、命中才解析；模式/血缘结果仅当轮内存，成功记文件 mtime，失败批次不推进 archive 水位并重试；不读写持久 `session-presets`，健康 up-to-date 零锁零写；首次 archive rename 前可协作取消并清本人 temp/lock，提交后返回真实 archived；单 archive temp→rename，不是双文件事务；预算 STARTUP_ARCHIVE_BUDGET_MS=3000ms 只在 archive 阶段检查点生效，不是扫描期限；可捕获的后台错误只报告失败/跳过并按需诊断留痕，apply 不等待归档、不会回退主线程同步扫描；账本路径由启动归档固定拼接，不受配置项影响；首条非空说明行位置、物理错误行号、成品发布前的固定15键和身份校验由本实现负责；账本锁独立授权并确认归属，options.onCheck 仅测试探针） | lib/usage-ledger.js、lib/usage-ledger-background.js、lib/usage-ledger-worker.js、lib/usage-ledger-protocol.js | archiveLedger、startupArchive、startupArchiveUnsafe、parseStrictLedgerText、assertUniqueArchiveRows、archiveTextOf、publishArchive、reportFailure、recordDiagnostic、acquireArchiveLock、startUsageLedgerBackground、createWorkerHandle |
| 方案与验收落盘／save_plan：spec → 按命中行反查 → 双卷渲染 → 文本合同与源、证据核实 → 双写；可修失败（含实际摘要超限）留同对草稿并提示续修工具和两条路径 | lib/save-tool-factories.js、lib/save-source-verification.js、lib/save-contract.js、index.js | defineSavePlan、verifyPlanSources、applyToolSubset、saveArtifactBase |
| save_plan 结构化 spec／schema、任务早停、编号、独立默认组、检查引用、诊断与草稿分流 | lib/save-plan-spec.js | normalizeSpec |
| save_plan Markdown 渲染器／同一中间模型→两份工件正文（跨文档镜像一次派生、任务级与收尾级期望显式落行、字段前缀与顺序固定、渲染后文本才进合同校验） | lib/save-plan-render.js | renderPlanMarkdown、renderChecklistMarkdown |
| 落盘单次提交／有限清理（atomic/commit） | lib/save-persistence.js、index.js | atomicCommit |
| 线索落盘／save_probe／证据报告（probe/evidence；限制值唯一来自 `save-contract.js#PROBE_LIMITS`；step-00 PR23/PR34/PR35 回归；主会话侧放行条件保持现状——route=plan + 目的已定 + 澄清完成；证据预览中的含空格路径用单反引号包裹，复制后单条精确读取；旧裸路径与列表仍按原方式提取和去重） | lib/save-contract.js、lib/save-probe-validation.js、lib/save-tool-factories.js、index.js | validateProbe、renderProbeMarkdown、extractProbeEvidenceRefs |
| save_plan 限制值／内部确定性 summary／双路径 ContentBlock 投影（SAVE_PLAN_LIMITS；formatSavePlanSummary 保留内部摘要口径，renderSavePlan 只把 paths 投影为唯一 text ContentBlock；并保留 save_probe 合同） | lib/save-contract.js | sanitizeTaskName、timestamp、sessionTagOf、saveArtifactBase、formatSavePlanSummary、renderSavePlan、renderProbeMarkdown、renderSaveProbe、extractProbeEvidenceRefs |
| save_probe 校验／绝对路径无根只读核实／相对路径按工作区／聚合拒绝 | lib/save-probe-validation.js | validateProbe、probePathOf |
| save 工具工厂／严格校验顺序／paths-only | lib/save-tool-factories.js | createSaveToolFactories、defineSavePlan、resolveSaveContext、preparePlanDocuments、verifyPlanDocuments、defineSaveProbe |
| 保存与草稿共用核实／会话工作区上下文／源文件、证据引用、未探查标记／锚点反查回填修改位置 | lib/save-source-verification.js | cwdOf、pathContextOf、resolveWorkspaceEntry、anchorLookupPoint、verifyPlanSources、verifyProbeEvidenceRef、unexploredMarkerOf |
| edit_plan_draft／同一对 spec 待修区 JSON 复验与 jsonPath 续修（所有可修结构错在方案卷 JSON 待修区续修（含缺理由、超任务数），每次结构复验；正文与解析不一致按渲染器缺陷拒绝、不再落草稿，摘要超限仍按待修区保留；全链通过才转正清理）；error 为完整权威失败说明且工具名前缀至多一层，diagnostics 仅留 error 未含的独有明细（待修区 JSON 语法错误位置、未探查标记），spec 结构诊断不回显模型原始字符串 | lib/plan-draft-tool.js、lib/save-contract.js | createPlanDraftToolFactories、defineEditPlanDraft、applyJsonPathEdits、draftBaseOf、encodeSpecDraft、readSpecDraftPair |
| save_plan Markdown 解析／围栏、行号、卷首、文件点及合法长字段的裸续行诊断 | lib/save-plan-markdown-parser.js | parseTaskDocument、headingCandidate、fieldOf |
| save_plan 与草稿的共用诊断／任务、检查、收尾、全局与双卷修复建议 | lib/save-plan-validation-diagnostics.js | makeDiagnostic、diagnosticContext、defaultTemplate |
| save_plan 模式／任务块编号、字段与文件规则校验 | lib/save-plan-validation.js | validateIds、validateTaskShape |
| save_plan 引用路径／工作区相对或本机明确绝对路径（按平台拒绝环境变量、URI、UNC、盘符相对与错误绝对形式）／资源／文件所有权与组 DAG（initialState 仅静态资格）／文件点与定位摘要 | lib/save-plan-shared-checks.js、lib/save-plan-validation.js | referencePathIssue、isLocalAbsoluteFilePath、workdirIssue、parseResources、validatePlanRelations、buildInternalOrder、buildSummary |
| save_plan 源编码／修改文件 encoding 必填且为运行时 TextDecoder 支持的标签；解析并渲染源编码，按声明编码读源，按路径加规范化编码隔离缓存 | lib/save-plan-markdown-parser.js、lib/save-plan-render.js、lib/save-plan-shared-checks.js、lib/save-source-verification.js | canonicalEncodingOf、parseTaskDocument、renderPlanFileBlocks、sourceEncodingOf、sourceCacheKey、resolveWorkspaceEntry、strictTextEntry |
| save_plan 检查引用／验收组／收尾全局／早拒／双文档文件点映射 | lib/save-plan-validation.js | parseCheckRefs、validateChecks、validateClosure、validateGlobal、validateSavePlanContract |
| step-00／step-06 save_plan 通用合同回归覆盖（模式、任务/组 DAG、资源/检查引用、收尾/全局、摘要/早拒、paths-only 与零副作用） | pe-test/tools/step-00-全流程回归.mjs、pe-test/tools/step-06-线索落盘.mjs |  |
| 五份文档的通用派遣／验收边界（工件自包含；执行组与人数分离；执行者自检与 reviewer 验收分离；冻结、证据复用、失败复验、生产与 HUMAN 边界） | READAI.md、pe-test/docs/ai-概览.md、pe-test/docs/ai-机制设计.md、pe-test/docs/ai-流程备查.md、pe-test/docs/ai-维护手册.md |  |
| PTC F→L／native HN 与 ptc 聚合面实机取证 | pe-test/runbook/README.md |  |
| 实机子代理模型／提供商／planner 引导取证（A42/A43、C11/C12、HUMAN；显式 `--session`+`--sessions-dir`（宿主数据根加 `--host-root`、直接 child 加 `--discover-children`）+ 显式 `PLANNER_PROMPT_SUFFIX`；默认索引与 `--full` 原文/raw 分层；request/header attempted route（尝试路由） 与 assistant/message actual provenance（实际来源） 分栏；suffix 等级与 exact match；共享定位器显式有界选择只解析命中直接 child（上限 512 候选/单日志头 262144 字节）） | pe-test/tools/step-07-子代理模型与引导取证.mjs |  |
| 80格 A/C/M/F-L 路由与目录断言／显式 header catalog 取证 | pe-test/tools/step-04-路由与写闸门.mjs、pe-test/tools/step-04-工具清单查看.mjs |  |
| MJS 三模式输出合同／有限摘要／稳定 JSON／HUMAN 双通道 raw hash | pe-test/_shared/test-output.mjs、pe-test/tools/一键step测试.mjs |  |
| 探查者委派／禁止 planner 派探查（subagent_probe） | index.js、lib/model-routing.js | subagentProbeGateReason、resolveOtherAgentEntry |
| 只读子代理／reviewer 模型只读（验收者/readonly）；reviewer 宿主 workspace-write | index.js | childReadonlyGateReason、shellMutationReason、isReadOnlyChildByCatalog |
| 四角色 definition 工具面／main control 保留／Cordis 只读绑定 | assets/presets/extra-plan/agent.cordis.yml、assets/presets/extra-plan/preset-definition-<role>.generated.yml、index.js | roleDefinitionsWithPresentation、toolSchemasOf |
| child 控制矩阵与宿主角色工具面测试入口 | pe-test/tools/step-00-全流程回归.mjs、pe-test/tools/step-04-路由与写闸门.mjs、pe-test/tools/step-05-角色预设宿主回归.mjs |  |
| 子代理宿主 mode／四角色按本 child 绑定与显式 override 幂等 | lib/agent-runtime.js、index.js | createAgentRuntime、applyChildPolicy、childBaseline |
| 工具目录折叠／PTC 单入口（catalog/ptc） | index.js | catalogIsCollapsed |
| 诊断日志保留期裁剪／前缀边界算法（保留期/裁剪/过期清理/prune；指定 H 目录内的诊断 JSONL（不含 usage ledger 和 W 兜底日志） 统一按固定 UTC+8 北京时间昨日零点保留今天/昨天两个自然日；分界线=首个可解析且 cutoff<=ts<=now 的行；坏行/空行/未来行随前缀删除，从分界字节起原样保留尾部（含乱序过期行）；源版本变化则跳过替换；零写=文件0行或分界为0，全前缀候选清空为空文件；usage-ledger 归档链独立管理不在此裁剪） | lib/log-retention.js | pruneDiagnosticLogs、findPrefixBoundary、copyFromBoundary、sameSourceVersion、parsedTsOf、beijingYesterdayCutoffMs |
| 设置后端／唯一全局 owner／anchored 诊断清理唯一 owner／配置通知不重挂（13 项 volatile Config；adapter failure 独立；12 热读/1 需重启（toolPresentationMode）；gateWords restart；默认对象与 UI metadata 分源） | lib/settings.js、lib/settings-contract.js、lib/preset-settings.js、lib/preset-sync.js | apply、createDefaultSettings、effectiveRowConfig、resolveUnifiedConfig、restateSettingsConfig、findPluginsRow、backfillSettings、onBundleOperation、mountPresetSync、initialMount、settledSettingsUpdate、requestMount、diagnosticPruneKey、startupPruneDiagnosticLogsForApply |
| 设置值定位与捕获（preset-yaml 行定位与 raw 诊断；13 项全局行解析） | lib/preset-yaml.js | captureRowSettings、resolveSetting、findTextLocatorMatches |
| 配置生效／12 项热读无需重启；`toolPresentationMode` 是装载期值，切换须重启并新建会话（live-config/hot-read；增强 stamp dev/ino/size/mtimeNs/ctimeNs，兼容回退 ino/size/mtimeMs/ctimeMs；读失败按需限频重试；当前目标与 pathContext 分层） | lib/live-config.js、index.js | createLiveConfig、refresh、read、currentResolved、currentContext、readDiskValues、readStampedValues、statStamp、pick |
| 预设核对／纯 definition／首启只读注册／启用后自动补写／按需快照／同一 owner 保留已登记组 | lib/preset-sync.js | syncPreset、assetDefinition、definitionWithProjection、resolveUnifiedConfig、restateSettingsConfig、pluginRows、pluginRowIds、requireExecutorRow、activeSettingsRow、backfillSettings、onBundleOperation、structuralFingerprint、mountPresetSync、initialMount、settledSettingsUpdate、requestMount、reportSettledError |
| 同页双 Tab、切页丢草稿重读快照、仅保存本页实改字段／仅经 plugins.bundle.config（key=dsh-extra-plan）渲染于本包详情页「设置」页签（自绘标题；字段常量只来自生成器标记区块） | lib/client.js、scripts/generate-runtime-defaults.mjs | apply、SettingsCard、ExtraPlanForm、SettingsTabForm、savePage、BundleConfigSection、registerClientSurfaces |
| 四个同款自绘 combobox（两个模型框与两个推理等级框）共用通用 CatalogPicker，可手填、键入不区分大小写按 option.id 筛选、展开请求目录并显示 loading／目录不可用；模型框 Enter 关闭并保留手填，推理等级框（keyboardSelect）方向键选中候选后 Enter 确认该候选、仅键入时 Enter 保留手填；未确认时 Esc／失焦恢复进页值或本页最近保存值；外观与交互共用同一外壳，字段只差数据与位置，候选项悬停／活动项高亮统一为主标签色 12% 叠底（color-mix）；模型框空值占位符 modelDefault，推理等级框空值占位符 effortDefault／成对行提示跨整行 | lib/client.js | CatalogPicker、PickerCombobox、ModelSelect、ReasoningEffortSelect、loadModelCatalog、onInputKeyDown、onOutsideMouseDown、SettingsTabForm、savePage |
| 推理等级设置与派发通知（plannerReasoningEffort/otherAgentReasoningEffort 两项设置与 reasoning-effort 自绘 combobox，与模型框共用 CatalogPicker，可手填、键入不区分大小写按 option.id 筛选，选项每次展开按配对模型的 efforts 派生（值、显示均为 effort.id），空值占位符 effortDefault，确认切换配对模型时自动恢复跟随主会话，取消未保存模型并返回进页或最近成功保存的模型时只撤销同角色的自动清档，用户显式确认的档位优先，主动方向键选项后 Enter 确认候选、仅键入或继续键入时 Enter 提交手输值，展开经 onExpand 请求目录并显示 loading／目录不可用；主会话 pre-step 以 `plugin:dsh-extra-plan` 追加派发通知 user 消息，文案为「角色(id) 提供商:provider 模型:model 推理等级:effort」，角色按子会话 agentPreset 映射，effort 空串显示「默认」，同一 pre-step 多条合并为一条、每行一个；登记表跨 preset 进程级共享（`lib/host/dispatch-notice-bus.js` 的 `dispatchNoticeBusOf`，以宿主 agents（缺失退回 loader）服务经 Symbol.for('cordis.original') 解包后的稳定原对象为 WeakMap 键），主会话 pre-step 注入前用 `agents.list()` 兜底补齐 `header.parentSession` 为本主会话、`header.origin=subagent` 且尚未登记的驻留 startup 子代理；注入时字段按 child.model.current() → requestHeader().config → 登记值刷新，去重用 dispatchNoticeSent 全量扫描会话快照全部 EVENT.USER 的 texts、不设锚点（预算提醒 budgetReminderSent 仍按主会话锚点），待通知不因条数淘汰） | lib/settings-contract.js、lib/client.js、lib/planner-budget.js、lib/host/dispatch-notice-bus.js | isEffortSetting、CatalogPicker、ReasoningEffortSelect、dispatchNoticeSent、dispatchNoticeMarker、dispatchNoticeText、dispatchNoticeMessage、dispatchNoticeBusOf |
| 完整父链与整组回退／模型 ID 原样优先与唯一变体／跨提供商按优先级并发定胜 | lib/model-routing.js、lib/host/model-selection.js | readStartupRouteSources、resolveEntrySingleProvider、readMainModelSelection、preflightResolvedModelSelection、uniqueCaseVariant、collectStrictProbeCandidates |
| 十二个设置叶值 + 执行器行身份 → 13 项 DEFAULT_SETTINGS（12 项热读 + 1 项装载期）／兼容别名／消费者；纯 definition、四角色 definition 与 client 标记区块生成／last-known-good／事务发布（默认仓库七输出；自定义 client 默认关闭；--check 零写） | lib/preset-settings.js、lib/settings-contract.js、scripts/generate-runtime-defaults.mjs、lib/preset-defaults.generated.js、lib/client.js、assets/presets/extra-plan/preset-definition.generated.yml | resolveTemplateSettingDefault、runtimeDefaultsFromTemplate、renderRuntimeDefaults、renderClientFieldBlock、renderClientFields、renderPresetDefinition、topLevelRowsOf、generateRuntimeDefaults、normalizedOutputEntries、publishGeneratedOutputs、checkOutput |
| 闸门关键词单一来源／6 键唯一手工编辑位／prompt variable 注册／旧词拒绝／严格校验（gateWords/extra_plan_*） | assets/presets/extra-plan/agent.cordis.yml、lib/gate-words.js、index.js | validateGateWords、createGateRuntime、normalizeGateLabel、deriveFlowState、mainGateReason |
| gateWords 启动核对／厂商模板整组校验／settings 行内存回落与启用后补齐 | lib/preset-sync.js | syncPreset、readDefinitionGateWords、assertTemplateGateWords、backfillSettings |
| runtime-static 纯 helper（cause-chain；字符串根因） | lib/runtime-static.js | causeChainOf |
| extra_plan_gate 结果解码／gate 与 outcome 分派／状态推进（answered 推进、skipped 与 channel-error 不改字段、cancelled 清 route/purpose/clarified；取消判别含取消类错误码与 cancel/abort 文案） | lib/gate-decisions.js、lib/extra-plan-gate-tool.js | gateOfArgs、eventDtosOf、resultOfText、applyGateOutcome、deriveFlowState、isCancelError |
| 代码地图自身维护／口径／严格模式 | pe-test/tools/代码地图生成.mjs（不在索引范围，读文件头注释） |  |
| 新载体选型与 isolate 审计（纯 definition／官方 adapter／四组 isolate 名单：extra-plan-group.extraPlan · planning.planMode · compaction.compaction+toolResultPruner · delegation.subagentModelSelection） | assets/presets/extra-plan/agent.cordis.yml、assets/presets/extra-plan/preset-definition.generated.yml、READAI.md（「当前兼容与安全边界」「真相源短表」） |  |
| 创造 skill 静态注册／bundledSkillDir／物理技能静态检查：物理技能为 dsh-doc 与 dsh-upgrade-plugin（0.4.0-rc.1）；插件隐藏集合只有 dsh-doc 一名／C=0 与 C=1 的 catalog 语义／C 热读与 A/F 优先／展示隐藏不等绑定隔离 | assets/presets/extra-plan/agent.cordis.yml、lib/assembly-presentation.js、index.js | shouldHideCreativeCatalog、projectSkillCatalogDecision、skillCatalogEntriesOf、renderSkillCatalogText |
| ptcRuntime／SDK renderer 语言取值 | index.js、lib/assembly-presentation.js | apply、resolveToolsSdkRenderer、renderFilteredToolsSdk、sdkSchemasForRendering |
| tool-jobs 完成通知解除当前会话的列表守卫；同步 claimed 和 durable fallback 按消息 ID 幂等，锚点变化不清通知 ID，销毁才回收 | index.js | consumeToolJobsNotice、apply、pollGuardGateReason |
| agent/created 钩子（serial）／会话启动基线＋save_plan/save_probe 注册，整块吞错不阻断会话创建 | index.js（agent/created 调用点）、lib/agent-runtime.js（childBaseline/isPlannerChild 定义）、lib/agent-session.js（isSubagentChild 定义） | apply、childBaseline、isPlannerChild、isSubagentChild、applyToolSubset、toolNamesFor、probeClaimFor |
| 仅明确的工具输入 JSON 解析失败走限次兜底 retry／注入模型可读提示（source.kind 用生产者自有 `plugin:dsh-extra-plan`；developer/message 须自带 ≥1 的 turn/step，宿主 append 不补坐标；坐标缺失/非正整数 → 不注入但仍返回 retry） | index.js | malformedRecovery、recordRequestError |
| 诊断日志写不出／授权根与路径拒绝／目录创建与权限告警（缺根保持旧文案） | lib/runtime-diagnostics.js、index.js | diagnosticTargetOf、prepareDiagnosticPath、diagnosticPreparationError、appendDiagnostic、recordAgentError、recordRequestError |
| 会话日志格式 v4 代际／session.v4.jsonl.zstd／共享 session-finder/logPath 三代候选名并存（v4/v3/旧名，未知形状归 v0）；step-06/07 与 step-06-08-v4取证回归 只接受 session.v4.jsonl.zstd | pe-test/_shared/session-finder.mjs、pe-test/tools/step-07-子代理模型与引导取证.mjs |  |

- step-99 文件说明：只读 usage 统计 CLI；账本位置必须显式给定（普通相对路径固定为 W 目标，显式 Host 目标配 `--host-root` 与授权上下文；默认 Host 落点 `logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl`）；不取锁（写入侧单 archive temp→rename）、零写入，坏 JSON、非账本对象与说明行仅计数；`--compare` 额外跑现场扫描并按 role→model 只读对拍；`strict:true` 显式拒绝 `strict-parser-removed`，`--archive` 在 IO 前显式拒绝 `usage-removed`；错误诊断按需写 `logs/dsh-extra-plan/extra-plan-usage-errors.jsonl`（每行仅字符串 `ts`/`reason`/`message`），不读其他共享日志；归档事务只归 lib/usage-ledger.js，本工具只读统计，不读写持久 `session-presets`。
- step-99 统计关键符号（该测试工具不在生成根内，行号不在此维护；按函数名到源码定位；仅作统计说明来源）：`readSnapshots`、`parseLedgerText`、`summarizeSnapshotTexts`、`renderStats`、`statLedger`。
  - 统计读取与输出：`readSnapshots` → `summarizeSnapshotTexts` → `renderStats`；`parseLedgerText` 只做容错计数（badJson、非账本对象、说明行），是 step-99 自建解析与聚合副本、不 import lib 聚合实现，仅 `--compare` 才调 lib 的 `scanUsageRows` 取现场扫描。
  - CLI：`main` 只做统计用法并在 IO 前拒绝 `--archive`/`usage-removed`；`splitCliOptions(argv)` 拆出 `compare`、`compact` 与 `maintenanceArgv`，`parseMaintenanceArgs(maintenanceArgv)` 解析维护参数（`--compare` 走独立分支，要求显式 `--host-root` 与一份精确账本路径）；随后按 `compare` 选 `readLedgerReadOnly` 只读对拍或 `statLedger` 取账本状态。
  - 严格解析、首行位置、固定键与唯一性校验、归档序列化与发布全部归 lib/usage-ledger.js 的 `archiveLedger`/`startupArchive`，本段不维护机器行号，函数名按函数索引到源码定位。

> client.js 设置入口：`apply` 经 `registerClientSurfaces` 注册 `BundleConfigSection`；配置仅经 `plugins.bundle.config`（key=`dsh-extra-plan`）渲染于本包详情页「设置」页签，订阅与保存细则见 lib/client.js 行与函数索引。

## 文件总览

| 文件 | 行数 | 说明 |
|:--|--:|:--|
| index.js | 1782 | 核心入口：闸门状态与 extra_plan_gate 工具注册、预算、save 工具注册与生命周期；接线 planner/非 planner 路由、A/C/M 投影、P2-2 cache、usage 上下文与路径接线（启动扫描由 settings 调度 Worker）、v4 MALFORMED 自愈。gateWords 只来自 YAML，apply 先校验再副作用；tools/pre-execute 先用原始 `isSubagentChild` 预审 child 控制工具，再进入角色/root 闸门，main 控制与自动最终结果保持；诊断路径与回合错误写入由 lib/runtime-diagnostics.js 提供，入口保留 Hook 与授权事实；不负责诊断日志启动清理。 |
| lib/agent-runtime.js | 106 | 每次 apply 的角色识别、即时读取工具 schema、恢复为 root 的告警去重，以及四角色宿主 mode 基线与显式 override 幂等；不 import index.js |
| lib/agent-session.js | 82 | 会话事件与子代理识别的唯一来源：sessionEvents/sessionEventDtos/isSubagentChild/observeSessionLeaseOf 纯函数，只依赖 lib/host/contract.js、port.js、session-events.js；被 index.js、lib/model-routing.js、lib/agent-runtime.js 与 lib/gate-decisions.js 使用；不 import index.js |
| lib/assembly-presentation.js | 256 | A/C/M 与 skill catalog 的可见投影；SDK 按宿主 programFormat 重建，按 sandboxMode 投影参数；标准沙箱字段由宿主适配器提供。 |
| lib/client-carrier.js | 7 | settings 内部 Loader Group 的无副作用 Client carrier；不对应 bundle row/公开 export。 |
| lib/client.js | 750 | 客户端模块加载共享样式/词条和详情内通用/子代理双 Tab；设置表单仅经 plugins.bundle.config（key=dsh-extra-plan）渲染于本包详情页「设置」页签（自绘标题）；后端全局 settings API/Config 与 definition/adapter 由同一 owner 活动。 |
| lib/extra-plan-gate-tool.js | 391 | 闸门专用工具 extra_plan_gate：route/purpose 的选项文案由插件按 gateWords 生成，模型不得构造或改写；clarify 只透传问题；三支都收敛为 outcome 四值（answered/skipped/cancelled/channel-error），execute 从不向外抛错；结果 content 固定为单个 text ContentBlock、正文是返回值整体 JSON |
| lib/gate-decisions.js | 799 | 闸门状态推导（唯一推进源是 extra_plan_gate 事件）与角色分流判定纯函数集；含会话事件入参归一化 eventDtosOf/isSessionEventDtoSequence |
| lib/gate-state-notice.js | 20 | 闸门状态重置提醒纯函数模块：只消费 contract 事件 DTO，经 lib/gate-decisions.js 的 deriveFlowStateResetChange 取上一窗口末态复位为初始态的实际差量，有实际变化才转成一条 user 消息文本（固定前缀「闸门状态更新：」，只列实际变化字段的最终值并按 route、purpose、clarified 顺序合并，无变化返回空数组）；消息经 lib/host/llm-message.js 的 userMessageOf 构造，source.kind 固定 plugin:dsh-extra-plan；不持有宿主事件标识与 apply 状态。 |
| lib/gate-words.js | 108 | 闸门关键词共享契约（唯一值源是 YAML 的 config.gateWords）：字段规格 GATE_WORD_FIELDS/GATE_WORDS_GROUP_DEFINITION（6 键整组）+ 整组严格校验 validateGateWords（错误一律以 extra-plan: config.gateWords 开头）+ 运行时词表 createGateRuntime（显式入参严格校验，无默认词表）；纯模块：不含任何出厂词值、不读文件与环境变量，被 index.js（运行时）与 lib/preset-sync.js（装载期回落与启用后补写）共享；本函数只判定单次入参，持久值缺失/非法的回落补齐在 preset-sync |
| lib/host/agent-identity.js | 117 | 目标会话 AgentPreset 身份读取适配器（本项目读「某目标 Session 属哪个预设」的唯一入口）：驻留目标同步读 agent.session.header.agentPreset，未驻留走 sessionQuery.observeSession 冷读 observation.header.agentPreset 并在 finally 释放租约；只交出预设名或 null，判定归调用方，缺服务/观察抛错/无观察能力一律折叠 null |
| lib/host/agent-preset.js | 52 | 官方 AgentPreset adapter 动态加载的唯一出口：createRequire 与 @deepseek-ai/dsh-agent-preset 只在本文件出现，交出的是冻结的 {id, adapter} 描述对象、宿主模块本体不作外露；installAnchor 必须指向 @deepseek-ai/dsh 应用的 package.json，校验与加载失败一律带 cause 抛错，同一锚点只加载一次且失败不缓存。 |
| lib/host/assembly.js | 159 | 装配适配器：读取 PromptAssembly 形状并回填投影，通过安装锚点取得官方 SDK renderer 和沙箱标准字段；模型可见裁剪留在呈现层。 |
| lib/host/contract.js | 249 | 插件内部事件与会话 DTO 契约（唯一形状真源）：EVENT/SPEAKER/SESSION_ORIGIN/DESCRIPTOR_MODE 常量、SESSION_HEADER/USAGE/EVENT_FIELDS 键清单与纯校验函数（isSessionHeader/isUsage/isSessionEvent*）；不 import 宿主包、无副作用、不做业务判定，文件内不出现宿主事件标识。 |
| lib/host/dispatch-notice-bus.js | 49 | 派遣通知总线：主会话与子代理经各自 preset 的 apply 共用同一张「主会话 → 子会话」待通知表；以宿主 agents（缺失退回 loader）服务经 Symbol.for('cordis.original') 解包后的稳定原对象作模块级 WeakMap 键，同一键复用同一 Map，取不到可用键时每次新建（不共享）；只经 rawScopeOf(port) 读真作用域，不写宿主对象属性、不写全局对象、不用符号键，host 外只拿到待通知 Map；不跨进程、不是运行队列。 |
| lib/host/llm-message.js | 13 | dsh-llm 消息构造的唯一出口：宿主 createUserMessage／createDeveloperMessage 只在本文件引用，host 外不得 import @deepseek-ai/dsh-llm；两个封装原样透传实参、不裁剪不重包，消息对象形状与宿主工厂完全一致。 |
| lib/host/model-selection.js | 35 | 主会话选择态快照与精确模型配置预检的宿主适配。 |
| lib/host/paths.js | 174 | 宿主路径事实适配器：profile 事实与 hostCapabilities 的唯一实现；宿主服务读取一律经 ./services.js。 |
| lib/host/plugin-mount.js | 121 | 插件挂载与宿主 fiber 形状的唯一真源：交出的 handle 一律冻结且只有 dispose，fiber 不进任何签名或返回值；carrier 共享表与引用计数只在模块级、以宿主 loader 服务实例为 key，仅当 plugin 与 loader.builtins.group 是同一构造函数才共享，其余挂载逐次独立释放；disposePlugins 逆序释放、逐错回调后重抛首个错误；bindPresentationPolicy 经 scope-registry 由 port 反查真作用域再用其 fiber 调 settings.configure。 |
| lib/host/port.js | 110 | 宿主作用域入口：port 是项目自有冻结对象，host 外只持有它，方法集固定十项（get／service／serviceUncaught／serviceOrProperty／on／effect／onDispose／withScoped／promptVariable／rootToken），服务读取一律复用 lib/host/services.js；effect 立即执行 callback 并取其返回值为 disposer，onDispose 注册现成 disposer 且注册时不调用，两者不可互换；withScoped 有 inject 时透传 services、无 inject 时降级为根作用域受限 port 立即执行；另有独立导出 onCommittedStepEnd 复用 port.on，只把已提交 step/end 的对应 Session 同步交给业务回调，不改 port 方法集；port 上不放宿主作用域对象、真 root 或其它宿主句柄字段，root 能力只经 rootToken 交出。 |
| lib/host/prune-state.js | 18 | 诊断日志清理状态的唯一登记处：状态放模块级 WeakMap、key 是经 scope-registry 由 token 取到的真 root，随 root 生命周期自动回收；不在 root 或作用域上写任何属性、不用符号键，真 root 永不外泄，host 外只持不透明 token 经 pruneStateOf 取同一份状态实例。 |
| lib/host/schema.js | 67 | 宿主 schemastery 的唯一出口：宿主 z 本体不导出、不返回，业务层只见 F 构造器与 boxed 链式 API；boxed 只暴露 default／required／volatile／step／min／max／unwrap 七项，前六项各返回新 boxed、unwrap 取回宿主真节点；F 的七个构造器全部返回 boxed，objectOf／dictOf 先把 boxed 还原成宿主节点再交 z；fieldOf 承接 settings 描述符到字段的转换，integer 分支保留 step(1) 与 min(1)。 |
| lib/host/scope-registry.js | 56 | 作用域对象与真 root 的唯一登记处（lib/host 内部使用，host 外不得 import）：三份登记状态都只放模块级 WeakMap（port 到真作用域、真 root 到不透明 token、token 到真 root），不把状态挂到宿主对象或全局对象、不用符号键；token 是唯一的 root 出口且只是冻结的小壳对象，真 root 绝不作返回值交给 host 外；真 root 判定（作用域自带 root 就用它，否则用作用域自身）。 |
| lib/host/services.js | 110 | 宿主服务访问适配器：16 个服务键的唯一真源与统一 getter，读取异常折叠为 undefined，能力探测只做形状判定，降级分支与告警文案留在调用方。 |
| lib/host/session-events.js | 364 | 宿主会话事件行 → contract DTO 的唯一适配器：HOST_EVENT_KINDS 是全仓唯一宿主事件标识清单，各构造器只读 data.* 归一化、认不出的行落 unknown 并保留原下标；不丢弃/去重/排序，不写盘、不派生进程、不做闸门或预算判定。 |
| lib/host/tool-execution.js | 181 | ToolExecution 形状适配器：八个宿主字段名与 16 键 DTO 的唯一登记点，toolExecutionOf 把执行对象摊成纯数据（含 hasSubFlag 严格 sub===true、parentRef 原值、isSubCall 判据），任何输入都不抛错，闸门判定与 deny 文案全部留在调用方。 |
| lib/host/tool-subset.js | 84 | 自建工具子集 registry：鸭子类型对齐宿主 AgentToolRegistry（register／get／getAll／set／has／dispose），被 tools.include 收编的源；getAll 无参返回全量、带 scope 只返回该 scope 被 set 过的名，绝不回调宿主或持有作用域对象。 |
| lib/host/tools.js | 212 | 工具面（tools 服务方法面）访问适配器：方法名常量表只含 include 与 restrict 两项（方法清单与计数由同一常量推导），其它模块一律经常量取用；取数走宿主内部两条通路——registrations.getAll(scope) 供 toolSchemas／toolDefinitions（restriction 之后的定义列表），names(scope).restrictable 供 restrictableNamesOf（restriction 之前的可收窄名集），两者同为本文件私有常量、不进方法名常量表且不得互换；服务或方法缺失一律折叠为降级值不抛错；include 的注册顺序与失败分类（重名、inclusion cycle）、restrict 的 allow／deny 语义与 disposer 释放时机全部留在调用方；不 import 宿主包、不写盘、不 spawn、不做业务判定。 |
| lib/host/usage-log.js | 456 | 会话日志格式适配器：zstd 多帧解帧、帧边界切分、v4 JSONL 行识别、用量四桶、会话身份事实与错误诊断行三字段（ts/reason/message）的唯一真源；解析失败按明确降级值返回不抛错，账本聚合与归档决策不在本文件。 |
| lib/host/workspace-roots.js | 99 | （待补充） |
| lib/live-config.js | 315 | 配置热读：12 项运行时 getter；1 项装载期权威设置（toolPresentationMode）只读并派生到内存 definition，不暴露为 getter；构造期读盘一次，后续按增强 stamp（dev/ino/size/mtimeNs/ctimeNs，兼容 ino/size/mtimeMs/ctimeMs）重读；未读到正文时整组回退并限频按需重试，已读到的解析/校验结果按版本缓存，不读 DSH_HOME 旧目录 |
| lib/log-retention.js | 191 | 诊断日志保留期裁剪：只处理 <host 根>/logs/dsh-extra-plan 下 .jsonl 普通文件并排除 usage-ledger；该 H 目录下符合条件的诊断 JSONL（不含 W 兜底日志） 统一按固定 UTC+8 北京时间昨日零点保留今天/昨天两个自然日；前缀边界算法两遍式（分界扫描+自分界起字节流复制）经临时文件原子替换，支持背压且源版本变化时不覆盖，分界线=首个可解析且 cutoff<=ts<=now 的行，坏行/空行/未来行随前缀删除，按原始字节保留分界后尾部（含乱序过期行，随保留窗口自然收敛），零写=文件0行或分界为0，全前缀候选清空为空文件；不 import index.js。 |
| lib/model-routing.js | 577 | planner/非 planner 子代理模型路由：顶层纯判定函数 + createModelRouting per-apply 工厂（per-instance WeakMap、惰性 llm/agents getter；单 Provider 目录有截止，取消不缓存；不 import index.js） |
| lib/path-policy.js | 621 | 核心包双根路径策略入口：H/W 用途判定、变量与链接边界、只读能力与写入预检，供各工具复用 |
| lib/plan-draft-tool.js | 445 | edit_plan_draft 工具工厂：校验本次 save_plan 返回的成对 .md_mid 路径；只在方案卷的 spec JSON 待修区按 jsonPath + value 改字段，拒绝行级编辑，空 edits 只复验。可保留错误时写回有效编辑；复验通过时可先写回编辑，随后转正并尝试清理草稿；输出 not-saved、saved-with-errors、promoted。error 是完整权威失败说明（可多行），工具名前缀至多一层；error 已含同批明细的校验失败（spec 结构诊断、合同/源核实等 failures、转正失败）diagnostics=[]，仅待修区 JSON 语法错误位置与未探查标记这两类独有明细留在 diagnostics；spec 结构诊断不回显模型提交的原始字符串，只给字段路径与格式/取值要求（未声明键名路径除外）。 |
| lib/planner-budget.js | 177 | planner 工具计数、消息后缀/预算提示/耗尽文案；**预算提醒消息经宿主 createUserMessage 构造，source 用生产者自有 kind `plugin:dsh-extra-plan`（v4 行准入禁旧包裹 `plugin`，违者会话当场终止）**；默认预算由生成模块提供，FREE_TOOLS 定义在 lib/gate-decisions.js |
| lib/preset-defaults.generated.js | 19 | 由 YAML 模板生成的十三键 `DEFAULT_SETTINGS` 与兼容别名 runtime fallback（回退）常量；generated（生成）/do not edit（勿手改） |
| lib/preset-settings.js | 3 | 13 项设置描述与 YAML 定位；settings 行是权威值，声明行只投影 1 项装载期项（toolPresentationMode，靠 executor 行身份）；capture/投影读取、plugins 行整体重述。 |
| lib/preset-sync.js | 754 | 严格核对资产，从规范 settings 行合法值与默认值派生内存 definition 并顺序挂载官方 AgentPreset；settled 回调只交付快照；仅在宿主成功应用启用操作后独立通过 ConfigEditor 补写，卸载不等待。 |
| lib/preset-yaml.js | 305 | 预设 YAML 纯职责模块：解析、当前行定位与歧义分类、权威设置捕获与模板值诊断、规范文本定位。 |
| lib/role-contract.js | 13 | 冻结角色 ID/order 数组，并由同一 ROLE_IDS 数组派生 planner/reviewer/prober preset ID；只提供身份与装配顺序，不承载权限、沙箱或生命周期策略。 |
| lib/run-code-scanner.js | 345 | run_code 无宿主状态词法扫描器：字符串/注释遮蔽、括号配平、tools 调用点收集与动态访问判定。 |
| lib/run-code-static.js | 341 | run_code 纯静态解析/理由模块：安全 JSON/JS literal 解析、动态 argsText 瀑布兜底、写模式 hint、工具组拆解、调用点计数与当前 PTC dispatch cap；仅显式注入普通依赖，不持有宿主状态。 |
| lib/runtime-diagnostics.js | 123 | 经显式注入的路径事实和授权上下文选择诊断目标、同步预检与追加 JSONL；保留回合错误取证及入口模块实例内的一次性告警，不注册 Hook。 |
| lib/runtime-lifecycle.js | 144 | per-apply 运行时生命周期：save 工具注册、probe 名额认领与 run_code 子调用计数/拒绝记录，其余状态在闭包内并按会话清理；dispatchNotices 可经 options.dispatchNotices 注入进程级共享 Map（未传仍每次新建） |
| lib/runtime-static.js | 23 | 显式参数纯 helper：causeChainOf 解析 cause 链；不持有宿主状态 |
| lib/save-contract.js | 333 | save 合同唯一真源：任务名/sessionTag/base、SAVE_PLAN_LIMITS、SAVE_PLAN_SPEC_LIMITS 与内部确定性 summary、paths-only ContentBlock 投影、同对草稿待修区封装、PROBE_LIMITS、探查 Markdown 渲染与证据引用清洗；无宿主状态，运行时限制只在本文件维护。 |
| lib/save-persistence.js | 223 | 单次调用阶段感知提交：mkdir→临时文件逐项写入→逐项检查并顺序发布；失败保留首错/阶段，仅清理本次临时与已发布半套工件，清理失败附残留路径与原因，预存目标不覆盖；不创建/扫描/恢复跨调用 journal；末位 fs 依赖可注入。 |
| lib/save-plan-markdown-parser.js | 455 | 解析方案与验收 Markdown 的标题、字段、源编码、文件点及正文行号；合法长字段紧邻的顶格裸续行报诊断，不做语义校验。 |
| lib/save-plan-model-summary.js | 310 | save_plan 模型直通摘要：把 normalizeSpec 的 model 适配成 parseTaskDocument 的产出形状，复用 save-plan-validation.js 内唯一一份汇总本体，不复制第二份；方案 modify 文件把 encoding 带入源编码容器，供同一摘要口径汇总；须先加载该文件注入本体再调用。 |
| lib/save-plan-render.js | 179 | 从同一模型渲染两份 Markdown；整体收尾动作和任务/收尾期望先于文件块，点级内容单列；方案 modify 文件在修改点前落一条源编码；不读盘、不校验。 |
| lib/save-plan-shared-checks.js | 221 | save_plan 共享纯检查真源：工作区相对引用与本机明确绝对引用的路径校验、工作目录、源编码标签规范化、资源、依赖、检查引用、定位与编号常量的唯一实现；只做字符串判断与解析，不读盘、不渲染，供 spec 与校验两侧共同消费。 |
| lib/save-plan-spec.js | 943 | 结构化 spec 的 schema 与规范化：先检查任务上限，派生任务、执行组、M 编号和正式检查引用；方案 modify 必填受支持的 encoding 并规范化为 TextDecoder 编码名，文件、生成来源与工作目录接受工作区相对或本机明确绝对引用路径；失败返回字段路径与草稿分流类型。spec 结构诊断不回显模型提交的原始字符串，只给字段路径与格式/取值要求（未声明键名的字段路径除外）。规范化还把路径词法、点位语法、生成来源词法/自指与重复路径记录对按记录序号存入模型级旁路，供保存链路匹配抑制，不进入公开 model。 |
| lib/save-plan-validation-diagnostics.js | 70 | 解析器与校验器共享的诊断对象构造与默认修复模板；含修改文件源编码的填写提示，不控制输出顺序、截断或格式化。 |
| lib/save-plan-validation.js | 896 | save_plan 文本合同校验与统一编排：模式/任务/引用路径与源编码合同/路径所有权/依赖与执行组 DAG/资源/检查引用与验收组/收尾全局/摘要早拒；调用共享 Markdown 解析器，并兼容转发原解析导出；不启动代理或执行命令。 |
| lib/save-probe-validation.js | 165 | save_probe 参数校验：数组/条目/长度/总量/path 存在性/range/evidence 聚合拒绝 |
| lib/save-source-verification.js | 501 | 核实源文件、证据和路径上下文；读取支持工作区相对路径与本机明确绝对路径，按修改记录声明的编码解码，并在路径加规范化编码的缓存上反查与终检；锚点按修改范围首行核对并回填 L起-止，同一行重复不拦，已授权的同请求同编码源版本稳定才复用。源核实失败附结构化 kind 标记，锚点反查按点位记录失败 kind；提供读取/解码/NUL、编码不支持、resolve 阶段路径策略与位置格式的级联判定，并剔除未完成的缓存条目，使同根级联只报一次而独立错误继续核实。 |
| lib/save-tool-factories.js | 719 | 创建保存工具；规范化先于上下文，修改文件按声明的源编码解析锚点并核实，无效源编码不进入锚点读取与渲染；正式输出两路径，后段失败可写当次渲染草稿。保存前由规范层结构化失败事实构建账本级联抑制：规范层已记入点位语法事实的点位不再反查，锚点反查失败按点位 kind 记账；源核实按记录序号、点位或来源 id 与结构化 kind 只跳过同根级联（含重复路径同组更早目标、生成来源词法/自指与锚点已报失败），跳过后续核实后其余独立错误仍照报。 |
| lib/sdk-text-cache.js | 160 | apply 级 agent-keyed WeakMap SDK 文本缓存：完整 renderer 输入保守指纹、language/renderer 身份比较、并发 Promise 合并、reject/过期 Promise 不回写、dispose 回收；不持有 sessionId 或 PromptAssembly |
| lib/settings-contract.js | 183 | 服务端设置 descriptor 单一合同：13 项的类型/生成默认引用/校验/UI metadata 与权威-投影双定位器，并导出 `createDefaultSettings`、分组与投影遍历源 |
| lib/settings.js | 240 | 13 字段 volatile Config 与宿主行投影；settings apply 是诊断日志清理与用量归档的唯一 owner，按 root 与 hostDataRoot 去重、两类调度分离；apply 只经 root effect 注册调度：startupPruneDiagnosticLogsForApply 在 appReady 后 setTimeout(0) 调 lib/log-retention.js 的 pruneDiagnosticLogs，startupArchiveForApply 在 appReady 后 setImmediate 启 lib/usage-ledger-background.js 的 startUsageLedgerBackground（无 appReady 时在 apply 内调度），apply 不等待扫描或清理；设置读写与权威行落盘由宿主 ConfigForms 与 preset-sync 的 mountPresetSync 承担，本入口不自建 HTTP 端点。 |
| lib/shell-mutation.js | 671 | 跨平台命令文本解码与 pwsh/bash 写形态判定；纯函数、不持有 apply 状态 |
| lib/subagent-mcp-policy.js | 88 | 新派子代理的 MCP 作用域限制、提示过滤和装配失败保护；不新增执行闸门。 |
| lib/usage-ledger-background.js | 198 | 后台账本调度 controller：只快照可信 pathContext，按 owner 单飞与 hostDataRoot 串行创建固定 Worker，处理协议、协作取消和 exit 后终态；不复制扫描算法。 |
| lib/usage-ledger-protocol.js | 38 | 后台与 Worker 共用的私有传输协议：版本、终态、错误字段和能力快照；不访问宿主/文件系统。 |
| lib/usage-ledger-worker.js | 92 | 真实 Worker 入口：重建 pathContext 并复用同步 startupArchive 完成扫描、解析与发布，传递小型终态结果，响应共享取消位；即使终态发送抛错也关闭端口。 |
| lib/usage-ledger.js | 1126 | 账本唯一实现：默认 Host 目标为 `logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl`，诊断按需写 `logs/dsh-extra-plan/extra-plan-usage-errors.jsonl`；扫描聚合 + 覆盖式更新 + 启动入口（常量与身份键 → 扫描 %DSH_HOME%/sessions 下 v4 会话日志并按九字段身份聚合 → 按日志 mtime 与账本 ts 判定 changed、只对变化文件按递进窗口读首帧并判白名单才解析 → 读现有 archive 后覆盖式更新、单调性保护、说明行、单 archive temp→rename 原子发布 → startupArchive 启动入口）；固定15键（rootSessionId/agentPreset 可空）、四桶口径、严格白名单、一次 `O_EXCL` 简易互斥（拿不到即跳过、不接管不删他人锁），失败按需留痕，可处理异常返回结构化状态，正常由 settings Worker 调用；直调 API 仍同步，真实启动及内存风险需另行验证；共享目录中的其他日志不由本模块接管。 |
| pe-test/_shared/host-deps.mjs | 429 | 解析宿主依赖候选并注册隔离加载钩子 |
| pe-test/_shared/host-preload.mjs | 49 | 测试侧预加载：从显式安装根环境变量解析真实宿主根并导出，缺失或非法即抛错、不回退 profile。 |
| pe-test/_shared/plan-text.mjs | 27 | 测试侧：plan/checklist 渲染文本共享实现，step-00-全流程回归.mjs 消费拼装逻辑。 |
| pe-test/_shared/session-finder.mjs | 245 | 按会话ID或目录扫描定位日志并兼容三代命名 |
| pe-test/_shared/session-fixture.mjs | 117 | step-06-08-v4取证回归专用夹具：session/request-header/tool-call/tool-result 事件构造、session.v4.jsonl.zstd 落盘、zstd 帧与多帧/可跳过帧构造；11 项导出（canonicalResultMessage 私有未导出） |
| pe-test/_shared/test-cli-report.mjs | 192 | （待补充） |
| pe-test/_shared/test-output.mjs | 247 | 统一compact、verbose、full输出合同与raw证据哈希 |
| pe-test/_shared/v4-tool-result.mjs | 22 | 从 v4 事件提取 tool result（纯解析，无文件定位） |
| pe-test/_shared/workspace-paths.mjs | 688 | 测试侧工作区路径合同：结构锚定维护根、夹具与隔离环境构造、维护参数解析与目标授权视图。 |
| pe-test/_shared/zstd-frames.mjs | 126 | 解析zstd帧并解码会话文本 |
| scripts/generate-runtime-defaults.mjs | 826 | 从 agent.cordis.yml 校验并生成 runtime 默认常量、纯主/角色 definition 与 client 标记区块（顶层结构逐字平移并保留 group/isolate/!!js）；默认仓库七输出，自定义 client 默认关闭；支持 --check 且坏源不覆盖 last-known-good（上次已知良好版本） |

## 函数索引

| 文件 | 函数 | 行号 | 功能描述 | 备注 |
|:--|:--|:--|:--|:--|
| index.js | malformedRecovery | L212-252 | 仅明确的工具输入 JSON 解析失败按会话与回合步骤兜底一次；普通响应错误交宿主。命中时注入失败或坐标缺失仍可 retry。 |  |
| index.js | resolveDocumentTargetFor | L256-264 | 按配置文档事实解析精确宿主目标路径，事实非法或矛盾时抛错拒绝热读，缺路径返回空串 |  |
| index.js | sessionCwdOf | L266-270 | 从 agent 的会话头里取工作目录，缺失或非字符串时返回空串，供路径上下文现算使用 |  |
| index.js | additionalWorkspaceRootsForExec | L276-285 | 按原会话身份和信号现取额外根，经路径上下文筛选后返回；不缓存、不注册宿主目录。 |  |
| index.js | dispatchNoticeRoleOf | L288-297 | 派发通知的角色名：按子代理会话头 agentPreset 映射为规划者／执行者／验收者／探查者，预设未知或会话头缺失一律回落「子代理」；不读模型或提供商。 |  |
| index.js | apply | L309-1782 | 插件主入口：闸门词表先校验，再接线投影、路由与 save 工具注册（顺序以机制设计为准）；静态可解析 run_code 组在 next 前预审，动态或未解析成员交由实际 pre-execute 重入重新判定；不再接管诊断日志启动清理。 |  |
| index.js | getPathContext | L336 | 传给保存类工具工厂的取上下文回调：按 cwd 现算路径上下文，属宿主接线且不缓存 |  |
| index.js | getAdditionalWorkspaceRoots | L337 | （待补充） |  |
| index.js | getPathContext | L344 | 传给草稿修复工具工厂的取上下文回调：按 cwd 现算路径上下文，属宿主接线且不缓存 |  |
| index.js | getAdditionalWorkspaceRoots | L345 | （待补充） |  |
| index.js | resolveDocumentTarget | L355 | 传给配置热读器的文档目标回调：按 agent 现算精确宿主目标，属宿主接线不缓存 |  |
| index.js | getPathContext | L356 | 传给配置热读器的取上下文回调：按 agent 的会话工作目录现算路径上下文，属宿主接线 |  |
| index.js | plannerModel | L373 | 热读箭头 getter：规划者默认模型（liveConfig.plannerModel；消费点=model-routing 的 getPlannerModel） |  |
| index.js | otherAgentModel | L374 | 热读箭头 getter：其他子代理默认模型（消费点=model-routing 的 getOtherAgentModel） |  |
| index.js | plannerReasoningEffort | L375 | 热读箭头 getter：规划者默认推理等级（liveConfig.get('plannerReasoningEffort', agent)）；消费点=子代理创建期选路，planner 与跟随规划模型的 reviewer 取本值，空串时回落 agent.options.reasoningEffort，再回落直接父的推理等级。 |  |
| index.js | otherAgentReasoningEffort | L376 | 热读箭头 getter：其他子代理默认推理等级（liveConfig.get('otherAgentReasoningEffort', agent)）；消费点=子代理创建期选路，非 planner 且非跟随规划模型的 reviewer 取本值，空串时回落 agent.options.reasoningEffort，再回落直接父的推理等级。 |  |
| index.js | reviewerUsesPlannerModel | L377 | 热读箭头 getter：验收者是否复用规划模型，按 agent 现取并回退 apply 快照 |  |
| index.js | exploreBudget | L378 | 热读箭头 getter：规划者探查额度/单实例子调用上限（消费点=预算文案、noteRunCodeSubCall、plannerGateReason 与组判定） |  |
| index.js | plannerPromptSuffix | L379 | 热读箭头 getter：pre-step 拼接的额外引导后缀 |  |
| index.js | bootstrapOn | L380 | 热读箭头 getter：anchored 首轮引导开关；A/F gate 优先由 isAnchoredContextGate 与 pre-step 按当前 agent/events 判定，不把 C catalog 隐藏混入本 getter |  |
| index.js | runcodeCatchGateOn | L381 | 热读箭头 getter：PTC try/catch 闸门开关（消费点=planner/只读 child/主会话三处组判定传参） |  |
| index.js | crossProviderPlannerModel | L382 | 热读箭头 getter：跨 provider 规划模型开关，按 agent 现取配置值 |  |
| index.js | modelProbeTimeoutSeconds | L383 | 按调用 Agent 热读子代理选路的整数秒值，供新尝试冻结。 |  |
| index.js | creativeModeOn | L386 | 热读箭头 getter：C creativeMode 开关；C=0 时 shouldHideCreativeCatalog 供投影视图暂隐创造 skill，展示隐藏不改变 registry binding |  |
| index.js | getAgents | L403 | 惰性返回 ctx.get('agents') 服务；注入 createAgentRuntime，供判定子会话是否为其父代理下的活跃派发。 |  |
| index.js | warn | L405 | 把告警参数原样转发到 console.warn；注入 createAgentRuntime，作为缺父代理等异常情况的告警出口。 |  |
| index.js | getPlannerModel | L413 | 返回热读配置 plannerModel（planner 子代理所用模型名）；注入 createModelRouting 供 planner 模型路由决议。 |  |
| index.js | getOtherAgentModel | L414 | 返回热读配置 otherAgentModel（非 planner 子代理所用模型名，空串表示不覆盖）；供非 planner 路由决议。 |  |
| index.js | getCrossProviderPlannerModel | L415 | 返回热读布尔开关 crossProviderPlannerModel；决定 角色路由走跨提供商严格探针还是单提供商路径。 |  |
| index.js | getLlm | L417 | 返回 ctx.get('llm') 服务；供 model-routing 查 provider 模型目录（listModels）与真实探针调用。 |  |
| index.js | getAgents | L418 | 返回 ctx.get('agents') 服务（同名第 2 处，消费方为 model-routing）；供经 agents.get 回溯父会话链的 provider/model/maxTokens。 |  |
| index.js | getDiagPath | L419 | 返回诊断路径：诊断目录 host logs/dsh-extra-plan/ 或 W .extra-plan/logs/；供 planner 降级诊断。 |  |
| index.js | isAnchoredBootstrapPhase | L440 | 注入 runtime-lifecycle 的锚定引导相位判据：直接转调 isAnchoredContextGate（anchoredBootstrap 开启、Session 仍处 F、角色为 main 或 planner）；toolNamesFor 对其为真的 agent 返回空工具名集。 |  |
| index.js | noteRunCodeSubCall | L450 | 单实例子调用上限（planner）：按 sessionId→rootCallId 桶读计数、未超限则 +1；返回拒绝文案或 null；空 rootCallId 与 exploreBudget 文案保持 |  |
| index.js | consumeToolJobsNotice | L451-480 | tool-jobs 通知按 message.id 判重：首次有效通知仅解锁列表守卫。 | 消费与解锁语义见 ai-机制设计.md 六「session 生命周期与 usage 账本」的通知消费合同条。 |
| index.js | askGateUser | L491-510 | 闸门提问通道：缺 id 的提问补齐稳定 id 后交 userQuestions.ask；服务缺失抛 NO_PROVIDER，由工具层转 channel-error。 |  |
| index.js | registerInheritedToolDefinitions | L517-529 | 在 apply 期各注册一次四个工具定义（save_plan／save_probe／edit_plan_draft／extra_plan_gate）到自建子集，任一构造失败即 warn 并返回 false。 |  |
| index.js | selectChildModelOnCreate | L551-554 | 只在新建阶段按 Agent 复用模型决定；取消的尝试可在有效的新启动调用中重试，正常请求不重选。 |  |
| index.js | recordDispatchNotice | L558-586 | 派发通知登记（仅 startup 模型解析路径调用）：按主会话 sessionId → 子会话 sessionId 写入待通知表，条目含角色、会话 id、提供商、模型与推理等级；缺主会话 parentSession 或子会话 id 只告警跳过，异常只留痕、不阻断子代理创建；真正注入由主会话下一次 pre-step 完成。 |  |
| index.js | resolveChildModelOnCreate | L588-661 | 标准角色在创建期按角色解析并提交模型选择；取消不保存为失败，真正启动异常继续交给请求侧原失败合同。 |  |
| index.js | restrictableSnapshotOf | L685-688 | 把可收窄名集合转成排序数组供诊断落盘，null 原样透传 |  |
| index.js | toolRestrictionSlotOf | L690-697 | 取/建 per-agent 的 Map<source,{disposer,filter}> 槽位，供多路裁剪共存 |  |
| index.js | anchoredDiagStateOf | L701-716 | 按 agent 惰性建立 anchored 诊断状态，保存 first/later 装配标记与三路 source（anchored-bootstrap／cordis-presentation／wait-agent）最近的 arm/release/skip 快照，供内存摘要与即时失败落盘共用。 |  |
| index.js | toolRestrictionDiag | L718-745 | 三路裁剪共用诊断出口：按 agent/source 更新最近 arm/release/skip 快照；仅 arm-failed/release-failed 立即追加 extra-plan-anchored.jsonl，诊断写失败吞掉且不影响主流程。 |  |
| index.js | restrictionsSnapshotOf | L747-761 | 汇总三路裁剪的当前与最近诊断：active 是当前槽位保存的 filter 对象或 null（不是布尔标志），并带 arm/release/skip 最近快照。 |  |
| index.js | anchoredAllowNamesOf | L767-787 | 算引导期 allow：bootstrapShellTools ∪ bootstrapCommonTools ∩ 可收窄名，空集返回 [] 由调用方跳过 |  |
| index.js | armToolRestriction | L791-842 | 通用裁剪入口：校验 allow/deny filter、跳过/幂等/可收窄名后调用 tools.restrict；非法、空、缺名、非函数 disposer 或异常均落 arm-failed 并即时诊断。 |  |
| index.js | releaseToolRestriction | L845-858 | 通用释放入口：只释放槽位保存的 disposer；成功落 release-ok，disposer 异常落 release-failed 并即时诊断，不调用空 filter restrict。 |  |
| index.js | anchoredBootstrapArmOptionsOf | L861-900 | 算引导期 arm 选项：判定相位/角色等跳过条件并生成 allow filter 与诊断字段 |  |
| index.js | armAnchoredToolRestriction | L901-903 | 引导期 arm 薄适配：算 allow 后转调 armToolRestriction |  |
| index.js | releaseAnchoredToolRestriction | L904-906 | 引导期 release 薄适配：转调 releaseToolRestriction |  |
| index.js | armCordisPresentationRestriction | L910-913 | C=0 cordis deny 薄适配：算 deny 后转调 armToolRestriction |  |
| index.js | releaseCordisPresentationRestriction | L915-917 | C=0 cordis release 薄适配：转调 releaseToolRestriction |  |
| index.js | armWaitAgentRestriction | L919-922 | 按代理作用域拒绝继承的 `wait_agent`，保留其他控制工具 |  |
| index.js | armPresetToolRestrictions | L924-928 | 按原顺序应用三路限制；新建时和当前预设的首轮 running 共用，不重放创建期副作用。 | 切换只撤本 apply 的句柄 |
| index.js | shouldHideCreativeCatalog | L1007-1009 | C 热读判定：仅 creativeMode=false（C=0）返回 true，供调用方在 A/F 优先的投影视图隐藏创造 skill；本函数不检查 A/F、角色或 M，也不改变 registry binding |  |
| index.js | subscribeAnchoredStepEnd | L1016-1032 | 锚定 F 相位首次既有 gated=true 时按 apply 至多登记一次 onCommittedStepEnd；回调只按本 apply 的 Session→Agent WeakMap 取同一 agent.session，真实快照确认进入 L 后先移除登记，再释放锚定收窄并刷新工具子集；未登记、仍在 F、不同 Session 或非 step/end 不刷新，失败只留诊断不向宿主抛出。 |  |
| index.js | isAnchoredContextGate | L1035-1040 | 判定当前 agent 是否满足 anchored context gate：bootstrap 开启、Session 仍处 F，且角色为 main 或 planner（非 live child） | 只读 payload.agent；角色沿现有 isPlannerChild/isChild 语义，不使用 selfAgent 或父 Session 相位 |
| index.js | appendDispatchNotices | L1043-1125 | 从主会话通知分支提供的事件快照核对已通知 marker，登记与驻留兜底按子代理合并成一条消息。 | 调用方管理共享租约。 |
| index.js | appendGateStateNotices | L1128-1134 | 仅对最终批次没有真人输入的步骤，基于共享快照计算并追加未通知的闸门字段差量。 | 主会话派发之后调用；无快照或决策消息时保持输入。 |
| index.js | warnPreStepFailure | L1136-1140 | pre-step 可降级 C 投影/去重异常的一次性告警 helper；返回路径仍保留已经完成的 source 过滤副本，并保证 next 只调用一次 | 不得在关键 source gate/phase 失败时吞错后发送未过滤 decision |
| index.js | recordRequestError | L1279-1305 | 记录实际到达监听的 RC 请求失败与可用关联字段；快照无原始 cause 时链为空，不改变宿主 retry。 |  |
| index.js | messageTargetIdOf | L1693-1703 | send_message 目标回调：只认 args.agent 的字符串引用；命中本轮 messageTargetIds 即返回已解析的 Session ID，未命中登记进本轮待解析集合并返回 null；无该引用一律 null，不调用宿主、不跨调用缓存。 | 解析结果由本轮 resolveName 回填，仅在本轮 apply 内有效。 |
| index.js | targetPresetOf | L1706-1716 | 主闸门同步回调：先读本轮消息目标预取表，未命中再以 targetAgentPresetOf 兜底（驻留目标可同步判定）；冷目标未预取或异常按 fail-open 返回 null。 |  |
| index.js | finish | L1719-1729 | 本轮 apply 闸门唯一一次性收尾：拒绝先记 run_code deny；最终放行才记列表轮询计数并 next 一次；解析名称的匿名异步闭包复用此收尾，解析异常或取消原样传播。 | 同一 apply 内防重复调用，不把 resolveName 异常吞为 allow 或 deny。 |
| lib/agent-runtime.js | isLiveDelegation | L19-30 | 按父会话 registry 存活状态判定委托是否仍有效 |  |
| lib/agent-runtime.js | createAgentRuntime | L32-106 | 创建每次 apply 独立的角色判定、工具 schema 查询和子会话权限基线工厂 |  |
| lib/agent-runtime.js | isChild | L37-45 | 按显式 events 判定 live child 并发出恢复为 root 警示 |  |
| lib/agent-runtime.js | isPresetChild | L47-55 | 共用角色子代理判定：先检查会话头预设 ID，匹配后才调用 isSubagentChild 并转发 events。 | createAgentRuntime 内部闭包。 |
| lib/agent-runtime.js | isPlannerChild | L60-62 | 每次按当前 Agent 的 header.agentPreset 与 isSubagentChild 判定 planner 子会话；不共享跨 Agent 的预设名布尔缓存，缺失必要信息返回 false。 |  |
| lib/agent-runtime.js | isReviewerChild | L65-67 | 按当前 Agent 会话头的预设名与子会话判定验收者子代理，缺失必要信息或类型不符一律返回假。 |  |
| lib/agent-runtime.js | toolSchemasOf | L72-81 | 防御式取工具契约：agent 作用域 port 与工具服务形状双闸，经 lib/host/tools.js 的 toolSchemas 取 restriction 之后的定义列表，失败/非数组返回 undefined。 |  |
| lib/agent-runtime.js | applyChildPolicy | L83-94 | 仅按本 child 四角色 preset 追加 sandbox/mode，override 已是目标 mode 时幂等。 |  |
| lib/agent-runtime.js | childBaseline | L99-103 | 判定委派仍有效时，为当前子会话应用四角色宿主 mode 的幂等策略；返回是否为 live child。 | createAgentRuntime 内部闭包。 |
| lib/agent-session.js | sessionEvents | L21-29 | 取 agent.session 事件快照（缺失兜底空数组）；唯一来源 |  |
| lib/agent-session.js | sessionEventDtos | L35-37 | 对 sessionEvents 结果再走一次 DTO 归一化：形状由 lib/host/contract.js 定义、归一化只在 lib/host/session-events.js，长度与顺序与原始事件一一对应。 |  |
| lib/agent-session.js | observeSessionLeaseOf | L44-60 | sessionQuery 租约探测：能力缺失或异常返回 undefined，lease 由调用方 finally 释放。 |  |
| lib/agent-session.js | isSubagentChild | L68-82 | 判定会话属于子代理（header.origin/delegationDepth/descriptor 三路探测）；唯一来源，index.js 直接 import，另被 lib/model-routing.js 与 lib/agent-runtime.js 直接使用 |  |
| lib/assembly-presentation.js | sectionOf | L29-32 | 按名称取 PromptAssembly section |  |
| lib/assembly-presentation.js | skillCatalogEntriesOf | L36-44 | 校验并提取 skill catalog 的最小 name/description 条目，供 C=0 投影隐藏使用；普通 skill 条目保持，静态注册与 runtime binding 不在此注销。 |  |
| lib/assembly-presentation.js | renderSkillCatalogText | L46-68 | 按过滤后的条目重建系统 skill catalog 文本，普通 skill 保留；仅重写模型可见文本，不改静态注册或 runtime binding。 |  |
| lib/assembly-presentation.js | projectSkillCatalogDecision | L70-96 | 在当前消息副本中按 CREATIVE_SKILL_NAMES 暂隐创造 skill，不注销静态 binding；插件注册的 CREATIVE_SKILL_NAMES 仅含 dsh-doc 一名；路线只支持 0.4.0-rc.1，该版本创意技能静态集合为 dsh-doc（宿主物理目录另有 dsh-upgrade-plugin，不进创意集合），展示隐藏不等绑定隔离。 |  |
| lib/assembly-presentation.js | isCordisPresentationTool | L98-100 | 判断名称是否属于固定 1 项 Cordis 模型可见工具集合（cordis_inspect） | 模型可见投影；不改变 registry binding |
| lib/assembly-presentation.js | filteredCordisSchemas | L102-105 | 从 schema 数组排除固定 1 项 Cordis 工具（cordis_inspect），供 SDK 整体重建 |  |
| lib/assembly-presentation.js | hasSection | L107-109 | 判断 PromptAssembly 是否含指定命名 section |  |
| lib/assembly-presentation.js | hasNonEmptySection | L111-113 | 判断 tools:ptc-only 是否为有效非空 section，识别 Pure PTC |  |
| lib/assembly-presentation.js | projectAssemblyForPresentation | L118-143 | 创建不原地修改的模型可见 assembly：按当前 schema 交集过滤工具，替换 SDK 文本并隐藏 tool:cordis，另支持 Pure PTC 顶层单入口 | 不改变 registry/restrict/pre-execute |
| lib/assembly-presentation.js | omitCanonicalSandboxParameters | L149-167 | （待补充） |  |
| lib/assembly-presentation.js | sdkSchemasForRendering | L171-186 | 按 sandboxMode 决定是否成对隐藏标准沙箱升级字段；常量来自装配适配器，缺常量或同名自定义字段保留。 | 不读取原始 tools:sdk 文本 |
| lib/assembly-presentation.js | programFormatOf | L192-196 | （待补充） |  |
| lib/assembly-presentation.js | rendererForProgramFormat | L198-210 | （待补充） |  |
| lib/assembly-presentation.js | resolveToolsSdkRenderer | L214-217 | 按语言选官方渲染函数（0.4.0-rc.1 宿主 PTC 只有 typescript 版，其余语言抛 unsupported SDK renderer language），模块按锚点隔离缓存。 |  |
| lib/assembly-presentation.js | renderFilteredToolsSdk | L222-226 | 按 programFormat 调官方 renderer 整体重建 SDK；按 sandboxMode 投影 schema，不修改原输入。 |  |
| lib/assembly-presentation.js | toolSdkSchemasOf | L228-256 | 优先从工具定义取 schema，失败再回退 schema 列表；两种来源都过滤那一个固定内置呈现工具。 |  |
| lib/client-carrier.js | apply | L5-7 | 空实现的内部客户端入口：由设置组件经官方加载组动态挂载，真正加载交由客户端清单，无业务副作用。 |  |
| lib/client.js | factory | L7-749 | 客户端模块加载器工厂：包装生成物入口，返回 exports 并挂 apply 与 inject 依赖声明 |  |
| lib/client.js | pairedFieldKey | L122-127 | 按 FIELD_ROWS 成对表返回同行的配对字段键（plannerModel↔plannerReasoningEffort、otherAgentModel↔otherAgentReasoningEffort）；不在任何成对行中返回 undefined。 |  |
| lib/client.js | createClientHost | L176-187 | 客户端侧宿主适配：宿主作用域成员只在本函数内读取，返回冻结对象，八个方法全部同步、函数体内不做任何异步等待；客户端单入口不 import lib/host。 |  |
| lib/client.js | onDispose | L178 | 把现成释放函数原样转交宿主 ctx.effect(execute, label)，注册时不执行它。 |  |
| lib/client.js | translate | L179 | 按 namespace 取客户端翻译函数，等价 ctx.locale.bind(namespace)。 |  |
| lib/client.js | registerDictionary | L180 | 向客户端词表登记 namespace 与字典，透传 ctx.locale.register 的返回值。 |  |
| lib/client.js | formOf | L181 | 按 namespace 取已提供的客户端配置表单，未提供即 undefined。 |  |
| lib/client.js | whileServedForms | L182 | 在指定 namespace 的表单被服务期间执行 run，透传 ctx.configForms.whileServed。 |  |
| lib/client.js | slotInject | L183 | 按名称向槽位注入注册函数，透传 ctx.slots.inject。 |  |
| lib/client.js | slotRegister | L184 | 按 spec 向槽位注册组件，透传 ctx.slots.register。 |  |
| lib/client.js | remoteModels | L185 | 取远程模型目录命名空间：只读 remote:models 服务，缺失即 undefined，由调用方降级。 |  |
| lib/client.js | apply | L189-744 | 客户端生效入口：注入样式表、注册中英双语字典并登记详情设置区块，不触碰宿主其它槽位与表单实例 |  |
| lib/client.js | useSharedConfigForm | L203-215 | 订阅共享配置表单快照的 hook，返回只读 state 与转发 mutate 的包装函数 |  |
| lib/client.js | update | L206 | 内部快照刷新函数：重取共享表单快照写入组件状态，仅在初始化与订阅回调时调用，不参与写盘 |  |
| lib/client.js | read | L212 | 真实切页从共享服务读取当前宿主同步快照。 |  |
| lib/client.js | mutate | L213 | 把一组 set 操作与表单修订号原样转发给共享表单 mutate，不在本地合并或校验 |  |
| lib/client.js | optionLabel | L217-222 | 下拉选项显示文案：先查字段的语言键映射，布尔值取开启或关闭词，其余原样转成字符串返回 |  |
| lib/client.js | optionValue | L224-228 | 把下拉框回传的字符串值还原成字段声明的原始选项值，未命中任何选项时保留原串而不抛错 |  |
| lib/client.js | loadModelCatalog | L230-263 | 读取宿主远程模型目录：host.remoteModels().catalog() 缺失、ok 非 true 或 groups 非数组分别抛不可用或目录非法；汇总去重升序的模型 id、catalog.default.model 与按模型 id 聚合的 reasoning.efforts（同名 effort 去重，name 空时取 id）；id 为空且 catalog.failures 非空时抛不可用。 |  |
| lib/client.js | ReasoningEffortSelect | L266-280 | 推理等级选择器：loadOptions 以配对模型（空白串时回落目录默认模型）的 reasoning.efforts 派生选项，首项为空值 effortDefault、其余 id 与 label 都是 effort.id；以 CatalogPicker 渲染并开启 keyboardSelect（方向键选中候选后 Enter 确认）。 |  |
| lib/client.js | loadOptions | L267-274 | ReasoningEffortSelect 内的选项加载：配对模型取 model 去空白、空串回落 catalog.defaultModel，取该模型的 reasoning.efforts，前置空值项 effortDefault，其余 value 与显示都用 effort.id；目录无该模型时只有空值项。 |  |
| lib/client.js | CatalogPicker | L282-288 | 模型框与推理等级框共用的薄适配：把 placeholder、占位项、onExpand=loadOptions 与 keyboardSelect 透传给 PickerCombobox，自身不持状态、不读目录。 |  |
| lib/client.js | PickerCombobox | L291-466 | 模型框与推理等级框共用的自绘 combobox 外壳：管理开合与请求序号失效、键入不区分大小写按 option.id 过滤（空 id 项常驻）、活动项、键盘、框外点击与失焦撤销未确认手填、选中与关闭；keyboardSelect 开启时记录方向键选中的候选供 Enter 确认。 |  |
| lib/client.js | onOutsideMouseDown | L322-326 | 捕获框外主键点击，补足未必派发失焦的场景；仅取消已聚焦的未确认手填，保存按钮不豁免。 |  |
| lib/client.js | close | L332-338 | 幂等关闭列表并使在途目录回包失效，不改手填草稿。 |  |
| lib/client.js | expand | L340-358 | 首次展开请求一份新目录；同步挡住同轮重入，仅当次请求可提交结果。 |  |
| lib/client.js | clearManualEdit | L360-363 | 清除当前模型的本地编辑标记及表单待取消回调，不改草稿或焦点。 |  |
| lib/client.js | finishEdit | L365-373 | 结束手填并收起下拉；取消时写回进页值，按路径决定是否主动使输入框失焦。 |  |
| lib/client.js | select | L375-382 | 显式点选先结束手填标记，再将准确目录 ID 或空串回传草稿，关闭并聚焦输入，不写盘。 |  |
| lib/client.js | activateOption | L384-387 | 移动下拉高亮；推理等级选择器记住用户方向键选中的候选。 |  |
| lib/client.js | onInputKeyDown | L389-419 | 输入法合成期间（isComposing 或 keyCode 229）直接返回；Tab 结束手填并保留当前文本、不拦浏览器焦点导航；Enter 仅在 keyboardSelect、已展开且活动项等于方向键记录的候选时选中该候选（仅推理等级框），否则收起、失焦并保留/提交手填；编辑中 Esc 恢复进页值，未编辑时 Esc 只收起；收起态上下键展开并把活动项置 0（keyboardSelect 记录首项候选），展开态上下键移动活动项。 |  |
| lib/client.js | onChange | L432-442 | 标记并登记未确认手填，原样回传草稿；关闭态触发展开，已展开时只按 ID 忽略大小写过滤。 |  |
| lib/client.js | onClick | L443 | 鼠标点文本区在关闭时展开完整目录；已展开时不再请求或关闭。 |  |
| lib/client.js | onMouseDown | L450 | 箭头鼠标按下时防止夺走可编辑输入的焦点。 |  |
| lib/client.js | onClick | L451 | 箭头聚焦输入并开关下拉、打开时显示完整候选。 |  |
| lib/client.js | onMouseDown | L459 | 选择项鼠标按下保持输入焦点，随后点击再显式提交该选项。 |  |
| lib/client.js | ModelSelect | L469-479 | 原位可编辑模型下拉：管理目录和手填；确认键先清手填标记，离开控件的普通失焦只取消未确认手填。 |  |
| lib/client.js | loadOptions | L470-473 | ModelSelect 内的选项加载：加载模型目录，返回首项空值 modelDefault 加目录全部模型 id（去重升序）作为选项。 |  |
| lib/client.js | renderControl | L481-509 | 按字段控件类型分派渲染受控控件：多行文本域、数字框、下拉框与单行文本框，互斥只渲染其一 |  |
| lib/client.js | onChange | L487 | 文本域输入回调：直接回传当前文本给草稿。 |  |
| lib/client.js | onChange | L495 | 数字框输入回调：回传原始字符串，由字段取值函数转换数字。 |  |
| lib/client.js | onChange | L500 | 固定下拉回调：还原字段声明的原选项类型再交给草稿。 |  |
| lib/client.js | onChange | L507 | 单行文本框输入回调：直接回传当前文本，不作校验或转换。 |  |
| lib/client.js | ExtraPlanForm | L511-559 | 维护选中标签、切页读取与加载中的单飞保存；只挂载活动页表单。 |  |
| lib/client.js | selectTab | L518-522 | 仅实际切换时重读共享快照，旧页草稿由 tab key 卸载清理。 |  |
| lib/client.js | onTabKeyDown | L524-535 | 方向键、Home 与 End 选择并聚焦相应标签。 |  |
| lib/client.js | mutatePage | L537-543 | 防止重复写入，保存中锁定按钮和标签，结算后恢复。 |  |
| lib/client.js | ref | L551 | 保存标签按钮引用供键盘导航聚焦。 |  |
| lib/client.js | onClick | L552 | 激活相应标签。 |  |
| lib/client.js | SettingsTabForm | L561-712 | 初始化活动页草稿、配对模型与档位的确认/取消状态及保存反馈，随切页卸载。 |  |
| lib/client.js | updateDraft | L572-575 | 同步更新最新草稿引用和界面状态，确保保存不读取旧渲染的草稿。 |  |
| lib/client.js | changeField | L595-613 | 在最新草稿合并字段变更，区分自动清档与明确档位选择，模型取消时只恢复本角色的自动清档。 |  |
| lib/client.js | fieldValue | L615-622 | 从此次提交的草稿取字段值；数字控件保留原有有限数值转换。 |  |
| lib/client.js | savePage | L624-658 | 先撤销未确认模型手填；仅提交本页实际修改，无变更不写；保存成功后更新已提交模型的取消恢复值。 |  |
| lib/client.js | renderField | L660-676 | 渲染字段名、控件和说明；模型框接收进页原值和待取消登记，草稿变化时清空保存提示。 |  |
| lib/client.js | SettingsCard | L714-722 | 设置卡片外壳：拼装标题、描述文案与表单组件，只做组装不持有状态也不含业务判断逻辑 |  |
| lib/client.js | BundleConfigSection | L724-727 | bundle 配置视图：自取共享 ConfigForms，向 SettingsCard 传 configForm 与翻译函数；由 plugins.bundle.config 按包名 key 渲染 |  |
| lib/client.js | safeInject | L729-731 | 槽位注入包装：捕获注入过程异常并退回未定义值，不中断其余客户端界面登记与后续渲染 |  |
| lib/client.js | registerClientSurfaces | L733-740 | 在配置命名空间被服务期间按包名 key 登记 bundle 配置槽，返回注销函数供效果清理时调用，避免重复登记 |  |
| lib/extra-plan-gate-tool.js | isCancelError | L40-46 | 取消判别：AbortError 名、取消类错误码或含 cancel/abort 的文案算取消；通道码仍落 channel-error。 |  |
| lib/extra-plan-gate-tool.js | answersOf | L49-53 | 兼容宿主回传 { answers } 与直接回传数组两种 ask 成功形状，其余形状按空答复处理。 |  |
| lib/extra-plan-gate-tool.js | recommendValueOf | L56-60 | 推荐值归一：undefined/null 视为不标记返回空串，字符串 trim 后返回，非字符串原样返回交给校验。 |  |
| lib/extra-plan-gate-tool.js | askLabelOf | L63-65 | 选项展示标签：recommended 非空且与当前选项词全等时追加推荐后缀，其余原样返回，不改顺序也不改描述。 |  |
| lib/extra-plan-gate-tool.js | recommendedOrError | L69-84 | recommended 合法性判定：route 只认四个路线词、purpose 只认两个目的词，空串表示不标记；非法值不抛出也不弹卡，直接返回 INVALID_RECOMMENDED 的 channel-error 对象，gateOptions 取不到时提示里容忍为空串。 |  |
| lib/extra-plan-gate-tool.js | selectedLabelsOf | L87-92 | 取单条答复里字符串型 selected 标签，非数组或非字符串项一律丢弃。 |  |
| lib/extra-plan-gate-tool.js | customTextOf | L95-98 | 取单条答复的自定义文本原文（route 第二问其他说明），缺失返空串。 |  |
| lib/extra-plan-gate-tool.js | routeOptionsOf | L102-109 | 生成 route 四选项（main、executor、plan、none），label 只取词表，description 为固定提示语。 |  |
| lib/extra-plan-gate-tool.js | purposeOptionsOf | L112-117 | 生成 purpose 两选项（refine、redo），顺序即 ask 返回的序号口径。 |  |
| lib/extra-plan-gate-tool.js | pickBySelected | L120-124 | 按选中标签精确回查选项，未选中或标签不匹配返回 null。 |  |
| lib/extra-plan-gate-tool.js | failResult | L128-136 | 把 ask 异常收敛成取消或通道失败两种结果：取消保留已填字段，其余附 error.code，不向外抛错。 |  |
| lib/extra-plan-gate-tool.js | badAnswer | L138-140 | 提问通道返回的问题或选项无法匹配时，生成 BAD_ANSWER 结构结果。 |  |
| lib/extra-plan-gate-tool.js | boundGateTool | L144-380 | 校验词表与 ask 通道后绑定三支分支，返回冻结的 defineGateTool；依赖非法在创建期同步报错。 |  |
| lib/extra-plan-gate-tool.js | askRoute | L154-212 | 带稳定 ID 发路线和备注两问，按 ID 关联选项和自由文本；未选中为 skipped，不匹配为 BAD_ANSWER。 |  |
| lib/extra-plan-gate-tool.js | askPurpose | L215-267 | 仅在 plan 路线问目的，按问题 ID 匹配 refine/redo；未选中为 skipped，不匹配为 BAD_ANSWER。 |  |
| lib/extra-plan-gate-tool.js | askClarify | L270-281 | clarify 分支把 questions 原样透传宿主 ask、答复原样回传，插件侧不构造任何选项。 |  |
| lib/extra-plan-gate-tool.js | defineGateTool | L285-377 | 产出 extra_plan_gate 工具定义：gate 参数三值、输出 schema、render 输出返回值整体 JSON 与 execute 兜底。 |  |
| lib/extra-plan-gate-tool.js | render | L345-347 | 工具定义中的 render 回调：返回单个 text ContentBlock、正文为返回值整体 JSON；宿主按数组消费 content、状态机只解析该块，返回裸字符串或人类摘要都会打断闸门。 |  |
| lib/extra-plan-gate-tool.js | execute | L349-375 | 工具执行入口：按 gate 分派三支分支，非法 gate 与未预期异常都收敛成 channel-error 普通对象。 |  |
| lib/extra-plan-gate-tool.js | createGateToolFactories | L384-386 | 工具工厂：把本次 apply 的 gateRuntime 词表与 ask 通道绑定，返回 defineGateTool。 |  |
| lib/extra-plan-gate-tool.js | defineGateTool | L389-391 | 便捷出口：用同一绑定实现直取某个 agent 的闸门工具定义。 |  |
| lib/gate-decisions.js | isSessionEventDtoSequence | L26-34 | DTO 序列判别：数组非空且逐元素为普通对象、kind 属契约事件类型、index 为非负整数才判为已归一化 DTO 序列，原始宿主事件行返回 false。 |  |
| lib/gate-decisions.js | eventDtosOf | L37-45 | 会话事件入参归一化：原始宿主事件数组按数组引用缓存归一化为 DTO 序列，已归一化 DTO 序列原样返回，非数组返回空数组。 |  |
| lib/gate-decisions.js | routeDenyReason | L51-59 | 生成主会话写入的路线拒绝文案：规划态、执行者态与未确认态三种文案不同，带出工具名与各自的放行路径。 |  |
| lib/gate-decisions.js | planDenyReason | L60-71 | 按主会话执行态（route=main）、目的未确认、澄清未完成等分支生成规划工具拒绝文案，缺省给出统一提示文案。 |  |
| lib/gate-decisions.js | executorDenyReason | L72-74 | 执行类委派未走执行者路线时的拒绝文案，提示先调 extra_plan_gate 的 route 闸门选「执行者执行」。 |  |
| lib/gate-decisions.js | filterBootstrapContextDecision | L88-95 | 锚点引导期从注入决策里剔掉代理指令与技能目录消息，未做裁剪时原样返回同一个对象。 |  |
| lib/gate-decisions.js | projectedSkillCatalogSignature | L97-105 | 把技能目录消息压成名称加描述的可比对签名，结构不符或条目缺字段时返回 undefined。 |  |
| lib/gate-decisions.js | jsonShapeSignature | L107-139 | 递归生成 JSON 形状签名，非普通对象、循环引用或非有限数一律返回 undefined 不抛错。 |  |
| lib/gate-decisions.js | projectedAgentInstructionsSignature | L141-145 | 生成代理指令消息的内容签名，来源不是 agent-instructions 或内容为空时返回 undefined。 |  |
| lib/gate-decisions.js | projectedContextSignature | L147-154 | 按消息来源种类选择指令或技能目录签名，非投影来源返回 undefined 供调用方直接跳过。 |  |
| lib/gate-decisions.js | dedupeProjectedContextDecision | L156-177 | 对进入决策的投影消息按基线签名去重，重复项被剔除，无重复时原样返回同一个决策对象。 |  |
| lib/gate-decisions.js | typeArrayMentions | L180-187 | 历史防务形态专用：外层事件标识为字符串数组时，把每个成员交回适配器分类，判断是否存在指定 kind；本函数不持有宿主标识常量。 |  |
| lib/gate-decisions.js | isBootstrapPhase | L194-206 | 判断会话是否仍处锚点引导期，会话缺失或事件里已出现 tool/call 即判为非引导期。 |  |
| lib/gate-decisions.js | resetStageState | L214-217 | 把目的与澄清两个状态字段重置为初始值，路由字段保持不动，留给上层单独复位处理。 |  |
| lib/gate-decisions.js | resetRouteState | L219-222 | 把路由复位为未确认并连带重置目的与澄清，用于取消之后的状态回收。 |  |
| lib/gate-decisions.js | applyGateOutcome | L224-253 | 按 outcome 推进闸门状态：answered 按 gate 写入 route 或 purpose 或 clarified，cancelled 复位三字段，skipped 与 channel-error 不动既有字段。 |  |
| lib/gate-decisions.js | flowStateSnapshotOf | L269-271 | 取闸门状态三字段（route/purpose/clarified）快照，供前后差量比较。 |  |
| lib/gate-decisions.js | changedFlowFieldsOf | L273-279 | 按 route、purpose、clarified 固定顺序比较前后快照，返回 Object.is 判定有变化的字段名数组。 |  |
| lib/gate-decisions.js | replayGateState | L285-361 | 从最近真人锚点回放直呼与 PTC 闸门结果；未订阅差量或结果不晚于过滤下界时只更新状态，不生成前后快照。 |  |
| lib/gate-decisions.js | gateOfArgs | L300-309 | 从 tool 调用参数（JSON 字符串或已解析对象）取 gate 值，解析失败或非字符串返回 null。 |  |
| lib/gate-decisions.js | resultOfText | L311-316 | 闸门结果文本取 JSON：空串或非字符串返回 null，解析失败返回 null，解析结果非对象也返回 null。 |  |
| lib/gate-decisions.js | applyAndReport | L318-329 | replayGateState 的单条结果处理：解析结果文本、快照前态、套用 applyGateOutcome，再按需交回前后差量与实际变化字段。 |  |
| lib/gate-decisions.js | rememberGateCall | L330-334 | 校验闸门工具名和字符串引用，从参数取 gate 值，按引用写入直呼与嵌套共用的调用表。 |  |
| lib/gate-decisions.js | replayMatchedResult | L335-338 | 只处理引用已在调用表登记的结果；交由 applyAndReport 推进状态，并按结果的 DTO 原始下标决定是否记录差量。 |  |
| lib/gate-decisions.js | deriveFlowState | L363-365 | 自最近一条用户消息起回放 extra_plan_gate 的 tool/result 事件（含嵌套派发形态）推导 route/purpose/clarified 三字段，没有用户消息时返回初始状态。 |  |
| lib/gate-decisions.js | deriveFlowStateChanges | L372-378 | 返回本轮状态实际变化的结果及前后值；可选下标下界只过滤差量，不过滤参与末态回放的旧结果。 |  |
| lib/gate-decisions.js | deriveFlowStateResetChange | L383-389 | 复位差量：before 取上一窗口末态（deriveFlowState），after 固定初始态（route=none、purpose=none、clarified=false），按 route、purpose、clarified 顺序返回实际变化字段，无变化返回 null。 |  |
| lib/gate-decisions.js | catalogHasWriteTools | L399-404 | 判断工具目录是否含 write 或 edit，兼容字符串与对象两种元素形状，非数组返回 false。 |  |
| lib/gate-decisions.js | isReadOnlyChildByCatalog | L407-409 | 按目录判定只读子代理：目录非空且不含写工具才算只读，空目录与非数组都不算作只读。 |  |
| lib/gate-decisions.js | schemasHasWriteTools | L414 | 判断真实工具集是否含写工具，目录折叠时用它替代目录信号，非数组返回 false。 |  |
| lib/gate-decisions.js | schemasHasTool | L418-423 | 判断真实工具集是否含指定工具名，兼容字符串与对象两种形状，非数组返回 false。 |  |
| lib/gate-decisions.js | catalogIsCollapsed | L432-437 | 判断 ptc 目录是否折叠成仅 run_code，折叠后目录信号不可用需改看真实工具集。 |  |
| lib/gate-decisions.js | subagentProbeGateReason | L443-454 | 限制探查者委派只能由主会话发起，规划子代理与其它只读子角色各自返回专属的拒绝文案。 |  |
| lib/gate-decisions.js | withShellEvidence | L460-464 | 把 shell 命中的规则与取值追加到拒绝文案尾部，证据为 null 时原样返回传入文案。 |  |
| lib/gate-decisions.js | shellMutationReason | L466-482 | 对规划者、探查者与验收复核者的 pwsh/bash 写命令生成拒绝文案，其余角色返回 null。 |  |
| lib/gate-decisions.js | childControlGateReason | L485-489 | 仅允许 main 使用 `send_message`；child 直呼统一返回硬拒文案，供 planner/只读 child/执行者/unknown child 与 run_code 组判定复用。 | 纯函数；mainGateReason 不经此拒绝。 |
| lib/gate-decisions.js | plannerGateReason | L493-513 | 规划者独立限制优先（控制、写入、前台等待）；其后所有非免计直呼含正常 job_output 共用额度判定，脚本成员不重复扣本轮额度。 |  |
| lib/gate-decisions.js | childReadonlyGateReason | L517-528 | 只读子代理的写工具、shell 写命令与 job_output 闸门，按探查者或复核者挑选文案。 |  |
| lib/gate-decisions.js | jobOutputGateReason | L531-540 | job_output 禁止适用角色前台等待；不单独限制同 ID 非等待读取；planner 额度由独立分支计算。 |  |
| lib/gate-decisions.js | pollGuardGateReason | L546-560 | 同锚点周期内第二次调用 list_agents 即拒绝，无会话上下文时跳过查重。 |  |
| lib/gate-decisions.js | recordPollGuardCall | L562-573 | 放行后把 list_agents 记入会话集合，参数不全时返回 false 且无副作用。 |  |
| lib/gate-decisions.js | probeDisposalWarning | L576-579 | 正整数时报告尚未通过计数回退路径认领的记录，不推断探查者或后台任务状态；非正整数返回 null。 |  |
| lib/gate-decisions.js | mainGateReason | L590-675 | 主会话工具闸门：普通 ask 直接放行；工作区写入按 main 路线，宿主权限独立；另判规划、委派和轮询。send_message 经可选回调取得目标 ID，已知 running 目标拒绝，已知执行者预设目标须 executor 路线；无目标 ID 不执行该目标判定。 | 目标回调只读本轮解析结果，身份无法判定时不以此拒绝。 |
| lib/gate-decisions.js | runCodeGroupDenyReason | L687-756 | 根级脚本只拆一次，普通成员逐个判定，静态内层保留名明确拒绝；按成员、容错、调用点上限、预算聚合，满额复用原始根拆解；普通动态工具仍过实际 pre-execute。 |  |
| lib/gate-decisions.js | aggregateRunCodeDenyReason | L762-774 | 把成员与拒绝项拼成统一的组拒文案，首行给组规模与放行语义，后续逐行列出成员与原因。 |  |
| lib/gate-state-notice.js | gateStateNoticeTextsForEvents | L11-15 | 取上一窗口末态到初始态的复位差量（deriveFlowStateResetChange），有实际变化才格式化为一条文本，只列 changedFields 并保持 route、purpose、clarified 顺序；无变化返回空数组。 |  |
| lib/gate-state-notice.js | gateStateNoticeMessage | L18-20 | 经 userMessageOf 生成提醒 user 消息：source.kind 固定 plugin:dsh-extra-plan、单个 text 块。 |  |
| lib/gate-words.js | fail | L30-32 | 以 extra-plan: config.gateWords 前缀同步抛出整组校验错误，供各字段分支统一复用。 |  |
| lib/gate-words.js | normalizeGateLabel | L35-37 | 去掉标签首尾空白与保留的推荐后缀（中英文圆括号），只做归一不做子串匹配，也不改词值。 |  |
| lib/gate-words.js | validateGateWords | L45-72 | 严格校验 6 个闸门词字段的齐全、非空、无空白、无保留后缀与两两不同；合法即返回冻结副本。 |  |
| lib/gate-words.js | bracketed | L74-76 | 把词数组渲染成逐词加中文直角引号并拼接的选项文案，供确认话术插值，空数组返回空串。 |  |
| lib/gate-words.js | createGateRuntime | L86-108 | 由显式入参派生运行时词表：分组数组、集合、确认文案与 prompt variable 映射，无参不给默认词表。 |  |
| lib/host/agent-identity.js | presetOfHeader | L18-22 | 从 host header 取 agentPreset 字段：非对象/非字符串/空串一律返回 null，纯取字段不做判定。 |  |
| lib/host/agent-identity.js | presetOfAgent | L24-31 | 从驻留 agent.session.header 派生预设名：取会话头抛错折叠为 null。 |  |
| lib/host/agent-identity.js | residentAgentOf | L34-38 | 经 services 取 agents.get(targetId) 判断目标是否驻留：服务或方法缺失返回 undefined，由调用方转冷路径。 |  |
| lib/host/agent-identity.js | releaseLease | L41-49 | 释放观察租约：优先 [Symbol.dispose]，兼容老形状 dispose 兜底，释放失败不抛错、不改变已读到的身份结论。 |  |
| lib/host/agent-identity.js | coldPresetOf | L51-64 | 冷路径：observeSession(targetId, { projectionMode: 'none', signal }) 读 observation.header.agentPreset，finally 内释放租约，服务缺失或抛错折叠 null。 |  |
| lib/host/agent-identity.js | targetAgentPresetOf | L66-76 | 唯一导出：目标 ID 为空非字符串即 null；驻留目标同步返回 string 或 null，未驻留返回 Promise<string 或 null>（调用方必须 await），异常一律折叠 null。 |  |
| lib/host/agent-identity.js | committedPresetOf | L79-96 | 优先取当前已提交预设，其次按已提交选择事件和会话头补足。 |  |
| lib/host/agent-identity.js | mcpAgentLineageFactsOf | L98-117 | 沿驻留委派父链读当前预设，区分完整链、缺失与循环，不观察冷会话。 |  |
| lib/host/agent-preset.js | errorWithCause | L14-18 | 把 message 与 cause 组装成带原因链的 Error。 |  |
| lib/host/agent-preset.js | assertInstallAnchor | L20-35 | 校验 installAnchor：绝对路径且文件名是 package.json、文件存在、manifest.name 为 @deepseek-ai/dsh；各失败有专属错误文案，读盘或解析失败带 cause，通过则原样返回锚点。 |  |
| lib/host/agent-preset.js | loadAgentPresetAdapter | L37-52 | 按 installAnchor 加载官方 adapter：同一锚点命中缓存直接返回，加载后取 default 导出并冻成 {id, adapter}；导出为空或任何失败都包成带 installAnchor 的原因链错误，失败不写缓存。 |  |
| lib/host/assembly.js | assemblyPresentationInputOf | L32-40 | 把宿主 PromptAssembly 的 sections／contexts／tools 数组与 variables 映射契约化成平坦 DTO，字段缺失或类型不符一律折 null，assembly 不是对象返回 null。 |  |
| lib/host/assembly.js | withPresentationParts | L44-52 | 只回填 sections 与 tools 两项，null 表示保持宿主原值，其余字段与非数组形态的原始值保留原引用。 |  |
| lib/host/assembly.js | toolRegistryOf | L56-62 | 经 toolsServiceOf 取作用域工具服务；作用域缺失、无 ctx.get、get 抛错或取到的服务不是对象，一律返回 undefined。 |  |
| lib/host/assembly.js | toolSchemaSourceOf | L67-74 | 工具契约来源：definitions 优先、schemas 回落，返回来源标记与宿主数组原样（不拷贝不裁剪不排序）。 |  |
| lib/host/assembly.js | errorWithCause | L76-80 | 构造携带 cause 的 Error，供 installAnchor 校验与 SDK 渲染模块导入失败时保留原始异常。 |  |
| lib/host/assembly.js | assertInstallAnchor | L82-97 | 校验 installAnchor 是绝对路径、以 package.json 结尾、文件存在且清单 name 为 @deepseek-ai/dsh，任一不符即抛错。 |  |
| lib/host/assembly.js | escalationSchemaFieldsOf | L102-115 | 从可信安装锚点读取官方沙箱标准字段，按锚点缓存；不可用时返回 undefined，不在本地复制字段。 |  |
| lib/host/assembly.js | dshToolsEntryPath | L118-125 | 从 installAnchor 单候选解析 @deepseek-ai/dsh-tool-registry-ptc 的入口路径，解析失败带 cause 抛错。 |  |
| lib/host/assembly.js | loadSdkRendererModule | L128-148 | 按 installAnchor 缓存动态 import 的 SDK renderer 模块 Promise，导入失败带 cause 抛错并删除缓存不留失败态。 |  |
| lib/host/assembly.js | pending | L136-146 | loadSdkRendererModule 内部按入口路径动态 import 的 async 包装，失败时构造带 cause 的 Error。 |  |
| lib/host/assembly.js | sdkRenderFunctionOf | L154-159 | 按 language 取宿主 renderer 函数引用（仅 typescript 取 renderToolsSdk，其它语言取不到即抛 unsupported SDK renderer language）。 |  |
| lib/host/contract.js | isPlainRecord | L103-105 | 形状校验公共前置：非 null、typeof object 且非数组的普通对象判定。 |  |
| lib/host/contract.js | isFiniteCount | L107-109 | 非负有限数判定，用于用量四桶与非负计数位。 |  |
| lib/host/contract.js | isDepth | L111-113 | 非负整数判定，用于血缘深度与事件原始下标。 |  |
| lib/host/contract.js | isText | L115-117 | 字符串判定。 |  |
| lib/host/contract.js | isTextOrNull | L119-121 | 可空标识字段判定：null 或字符串。 |  |
| lib/host/contract.js | isIntOrNull | L123-125 | 可空整数判定，用于 developer 事件的 turn/step。 |  |
| lib/host/contract.js | isArgumentCarrier | L128-130 | 工具入参槽位判定：只排除函数，undefined、null 与原样对象均合法。 |  |
| lib/host/contract.js | isSessionHeader | L134-143 | 会话头 DTO 校验：id 非空串、parentSession 可空串、origin/agentPreset/cwd 字符串、delegationDepth 非负整数。 |  |
| lib/host/contract.js | isUsage | L146-152 | 用量 DTO 校验：USAGE_KEYS 四桶齐备且均为非负有限数。 |  |
| lib/host/contract.js | checkEventField | L154-214 | 事件字段校验分派器：index/results/布尔位/引用位/args/texts/usage/turn·step/speaker 各有口径，其余按字符串，问题累积进 problems。 |  |
| lib/host/contract.js | requireText | L155-157 | checkEventField 内部的字符串兜底闭包：非字符串记一条问题。 |  |
| lib/host/contract.js | sessionEventProblems | L217-235 | 单事件 DTO 的问题清单：kind 在常量表内、index 非负整数、按 EVENT_FIELDS 逐键存在并校验；空数组即合规。 |  |
| lib/host/contract.js | isSessionEvent | L238-240 | 单事件 DTO 合规布尔，等价于 sessionEventProblems 为空。 |  |
| lib/host/contract.js | isSessionEventSequence | L243-249 | 事件 DTO 序列合规：数组且逐项合规，与顺序无关。 |  |
| lib/host/dispatch-notice-bus.js | usableKey | L11-13 | 判定值能否作 WeakMap 键：非 null 的对象或函数。 |  |
| lib/host/dispatch-notice-bus.js | stableKeyOf | L15-24 | 取稳定宿主键：可用键先经 Symbol.for('cordis.original') 解包，解包结果可用才采用；读取抛错或结果不可用都原样返回入参。 |  |
| lib/host/dispatch-notice-bus.js | hostKeyOf | L26-39 | 按 port 经 rawScopeOf 取真作用域（不可用返回 null），依次尝试 agents 与 loader 服务（serviceGetOrProperty，读取异常跳过），首个可用服务过 stableKeyOf 作宿主键，都取不到返回 null。 |  |
| lib/host/dispatch-notice-bus.js | dispatchNoticeBusOf | L41-49 | 按 hostKeyOf 的宿主键从模块级 WeakMap 取或建待通知 Map：同一键返回同一份，取不到可用键时返回新建的独立 Map（不共享）；不写宿主对象属性。 |  |
| lib/host/llm-message.js | userMessageOf | L7-9 | 宿主 createUserMessage 的原样透传：实参不裁剪、返回值不重包。 |  |
| lib/host/llm-message.js | developerMessageOf | L11-13 | 宿主 createDeveloperMessage 的原样透传：实参不裁剪、返回值不重包。 |  |
| lib/host/model-selection.js | selectionOf | L2-9 | 提取完整 provider/model；用空串表达未指定档位。 |  |
| lib/host/model-selection.js | readMainModelSelection | L11-20 | 优先用宿主当前选择；读取不到时才用请求头，去除适配器物化默认档位。 |  |
| lib/host/model-selection.js | preflightResolvedModelSelection | L22-35 | 不发生成流，区分精确组合成功、档位不支持和无法确认，传播请求取消。 |  |
| lib/host/paths.js | rootFact | L12-16 | 把带存在标记的根路径归一为 missing、invalid、valid 三态事实，present 非 true 直接按缺失处理。 |  |
| lib/host/paths.js | documentFact | L19-23 | 把配置文档路径归一为 missing、invalid、valid 三态事实，未标记存在或空值一律按缺失，再走根路径规范化。 |  |
| lib/host/paths.js | sameRoot | L27-32 | 比较两个绝对根是否指向同一目录，任一侧为 null 即否，Windows 下按小写路径比较。 |  |
| lib/host/paths.js | pathRootsOverlap | L35-43 | 判定两个路径根是否重叠：去尾分隔符并转小写后任一方向前缀包含即重叠，任一侧为空即否。 |  |
| lib/host/paths.js | profileFacts | L53-103 | profile 事实的唯一实现：汇总 profile、configEditor 与 dshHomePath；H 仅由宿主已解析的 profileContext.home 和 dshHomePath() 决议，产出 hostDataRoot/hostState/profilePatch/documentState/documentPath/documentCapability/installAnchor；判定优先级 invalid 高于 conflict、conflict 高于 editorDocument、editorDocument 高于 profilePatch、最后 missing；editorGate 非 true 时使用已解析句柄，等于 true 时只有非空且与传入 editor 同一对象才读取 documentPath。 |  |
| lib/host/paths.js | has | L55 | profileFacts 内部局部谓词：profile 为对象且自有该键，用于区分字段缺失与显式空值，不抛错。 |  |
| lib/host/paths.js | hostCapabilitiesOf | L112-131 | 构造基础 Host 能力；安装根与主工作区、有效宿主数据根或最终额外根均不重叠时才登记只读引用能力。 |  |
| lib/host/paths.js | pathContextFor | L137-157 | 规范化额外根，逐项排除非法及与主工作区、宿主数据根或安装根重叠者，再折叠仍受保留父根覆盖的子根。 |  |
| lib/host/paths.js | settingsPathContext | L162-169 | lib/settings.js 口径的路径上下文：不注册 workspaceRoot 与 installRoot，editor 参与 editorDocument 判定，空值只看 hostDataRoot 与 capabilities。 |  |
| lib/host/paths.js | installAnchorOf | L172-174 | 按默认选项构造完整 profile 事实，再返回其中的 installAnchor。 |  |
| lib/host/plugin-mount.js | loaderOf | L15-22 | 取作用域的 loader 服务，缺失、空值或读取抛错一律折叠为 undefined。 |  |
| lib/host/plugin-mount.js | groupOf | L24-28 | 从 loader.builtins 取 group 构造函数，loader 或 builtins 缺失即 undefined。 |  |
| lib/host/plugin-mount.js | registeredOf | L30-33 | 调用作用域的 plugin 方法挂载插件；作用域没有可调用的 plugin 抛 TypeError，config 为 undefined 时按单参挂载。 |  |
| lib/host/plugin-mount.js | disposeRegistered | L35-39 | 释放宿主返回的句柄：空值直接跳过，句柄没有 dispose 方法抛 TypeError，否则返回其释放结果。 |  |
| lib/host/plugin-mount.js | handleOf | L41-43 | 把释放函数冻成只含 dispose 一项的句柄，fiber 与其它宿主对象不进句柄。 |  |
| lib/host/plugin-mount.js | carrierOf | L45-51 | 按 loader 实例取或建共享 carrier：首次调用即登记插件并起 refs 计数，命中则复用同一份。 |  |
| lib/host/plugin-mount.js | independentHandleOf | L53-60 | 为本次独立挂载创建冻结句柄；首次释放置本柄为已释放并交给宿主卸载，后续调用返回 undefined。 |  |
| lib/host/plugin-mount.js | sharedCarrierHandleOf | L62-75 | 为同一 loader 的共享载体增加引用并创建冻结句柄；每柄仅扣一次，非末次不卸载，末次先删共享表项并清空旧句柄，再调用宿主释放。 |  |
| lib/host/plugin-mount.js | mountPlugin | L77-88 | 挂载插件并交出冻结 handle：插件为空或 port 未登记抛 TypeError；plugin 与 loader.builtins.group 同一构造函数时走 carrier 共享并计数、引用归零才释放，其余一次一挂各自释放；dispose 幂等，重复调用不再释放。 |  |
| lib/host/plugin-mount.js | disposePlugins | L90-110 | 按数组逆序释放句柄：单项失败先 onError(handle, error) 再继续释放其余（报告自身失败不改判），全部结束后重抛首个错误。 |  |
| lib/host/plugin-mount.js | bindPresentationPolicy | L112-121 | 经 scope-registry 由 port 反查真作用域，用其 fiber 调 settings 服务的 configure；settings 服务不可用、port 未登记或作用域缺 fiber 各抛 TypeError。 |  |
| lib/host/port.js | memberOf | L22-30 | 按名取作用域成员：只有函数才绑回该作用域，成员缺失或读取抛错一律 undefined。 |  |
| lib/host/port.js | createPort | L32-86 | 在宿主作用域上造冻结 port：allowed 为 null 表示不限制，否则按名单收窄服务读取；方法集固定十项，造好即以自身登记作用域。 |  |
| lib/host/port.js | permitted | L34 | createPort 内的服务名准入谓词：无名单或名单命中才放行。 |  |
| lib/host/port.js | get | L36-39 | 公开服务读取入口：不在准入名单直接 undefined，否则复用 services.js 的 serviceGet。 |  |
| lib/host/port.js | service | L40-42 | get 的等价包装，读取与异常折叠语义完全一致。 |  |
| lib/host/port.js | serviceUncaught | L43-46 | 不折叠异常的服务读取：不在准入名单直接 undefined，否则交给 serviceGetUncaught。 |  |
| lib/host/port.js | serviceOrProperty | L47-50 | 先服务后属性的读取：按名单放行后交给 serviceGetOrProperty，用于 loader 这类同名服务或属性。 |  |
| lib/host/port.js | on | L51-55 | 订阅宿主事件：作用域无 on 方法返回 undefined，options 为 undefined 时按两参订阅。 |  |
| lib/host/port.js | effect | L56-61 | 注册并立即执行回调，callback 返回值即 disposer；非函数抛 TypeError，作用域无 effect 返回 undefined。 |  |
| lib/host/port.js | onDispose | L62-67 | 注册现成 disposer（等价宿主 effect(() => disposer)），注册时不调用它；非函数抛 TypeError，作用域无 effect 返回 undefined。 |  |
| lib/host/port.js | withScoped | L68-74 | 收窄服务集执行 run：宿主有 inject 时原样透传 services、等 deps 就绪后以注入子作用域包出的 port 调 run；无 inject 时降级为根作用域受限 port 立即执行；run 非函数抛 TypeError，run 拿到的是 port 而非宿主子作用域。 |  |
| lib/host/port.js | promptVariable | L75-79 | 取 systemPrompt 服务的变量登记能力（15 键表尚未收录，只在本模块按服务名读取一次），交出冻结的 variable(name, provider)；服务或方法缺失返回 undefined。 |  |
| lib/host/port.js | rootToken | L80-82 | 交出本 port 的不透明 root token，真 root 不返回。 |  |
| lib/host/port.js | createHostPort | L89 | 宿主插件上下文转 port：不限服务名单的根 port。 |  |
| lib/host/port.js | onCommittedStepEnd | L93-99 | 独立提交后步收尾适配器：经 port.on 订阅 post-commit session/event，只认 event.type 严格等于 step/end，把对应 Session 同步交给业务 listener；不读 event.data、不做异步续接、不增删 port 方法；listener 非函数抛 TypeError。 |  |
| lib/host/port.js | createScopedPort | L102-104 | 子作用域转 port；allowed 只供 withScoped 内部收窄服务集。 |  |
| lib/host/port.js | scopedPortOf | L107-110 | agent 句柄转 port：agent 的作用域只在入口读一次（agent 为空时取 undefined），随后一律交 createScopedPort。 |  |
| lib/host/prune-state.js | pruneStateOf | L10-18 | 按 token 取真 root 的诊断清理状态 Map：token 无效返回 null，首次访问新建并登记到模块级 WeakMap。 |  |
| lib/host/schema.js | boxed | L12-22 | 包装宿主 schema 节点，只暴露 default／required／volatile／step／min／max／unwrap 七项；前六项各返回新 boxed（复制式链式语义），unwrap 取回宿主真节点。 |  |
| lib/host/schema.js | default | L14 | boxed 的链式默认值设置，返回新 boxed、不改原节点。 |  |
| lib/host/schema.js | required | L15 | boxed 的链式必填设置，返回新 boxed。 |  |
| lib/host/schema.js | volatile | L16 | boxed 的链式易变标记，返回新 boxed。 |  |
| lib/host/schema.js | step | L17 | boxed 的链式步长设置，返回新 boxed。 |  |
| lib/host/schema.js | min | L18 | boxed 的链式下界设置，返回新 boxed。 |  |
| lib/host/schema.js | max | L19 | boxed 的链式上界设置，返回新 boxed。 |  |
| lib/host/schema.js | unwrap | L20 | 取回宿主真 schema 节点，是 boxed 唯一的出口。 |  |
| lib/host/schema.js | numberWith | L24-31 | 建宿主数字节点并按 min、max、step 顺序逐项透传，缺省选项跳过。 |  |
| lib/host/schema.js | shapeOf | L33-36 | 把 boxed 映射还原成宿主节点映射供 z.object 使用，空值按空对象处理。 |  |
| lib/host/schema.js | string | L39 | F.string：宿主字符串节点，返回 boxed。 |  |
| lib/host/schema.js | boolean | L40 | F.boolean：宿主布尔节点，返回 boxed。 |  |
| lib/host/schema.js | number | L41 | F.number：宿主数字节点，min／max／step 选项逐项透传，返回 boxed。 |  |
| lib/host/schema.js | stringArray | L42 | F.stringArray：字符串数组节点，返回 boxed。 |  |
| lib/host/schema.js | stringDict | L43 | F.stringDict：字符串字典节点，返回 boxed。 |  |
| lib/host/schema.js | objectOf | L44 | F.objectOf：接受 boxed 映射，先还原成宿主节点再造对象 schema，返回 boxed。 |  |
| lib/host/schema.js | dictOf | L45 | F.dictOf：接受 boxed 项，还原宿主节点后造字典 schema，返回 boxed。 |  |
| lib/host/schema.js | fieldOf | L48-60 | 把 settings 字段描述符转成 boxed 字段：scalarType 分 boolean、integer 与其余字符串，integer 保留 step(1) 与 min(1) 并以 ui.max 作可选上界，最后统一补默认值与 volatile；非对象描述符抛 TypeError。 |  |
| lib/host/schema.js | toHostSchema | L62-67 | 把 boxed 还原成宿主真 schema（等价 unwrap），供 Config 导出点使用；非 boxed 抛 TypeError。 |  |
| lib/host/scope-registry.js | usableKey | L11-13 | 判定能否作 WeakMap key：非 null 的对象或函数。 |  |
| lib/host/scope-registry.js | rootOfScope | L16-24 | 求作用域的真 root：作用域自带可用 root 就用它、否则用作用域自身；属性读取抛错时回落到作用域自身。 |  |
| lib/host/scope-registry.js | registerScope | L26-31 | 登记 port 对应的真作用域并回传 port；port 非对象或作用域为空抛 TypeError。 |  |
| lib/host/scope-registry.js | rawScopeOf | L33-37 | 按 port 取已登记的真作用域，port 不可用或未登记返回 null。 |  |
| lib/host/scope-registry.js | rootTokenOf | L39-50 | 由 port 逐级取真 root 并交出冻结的不透明 token：同一 root 复用同一 token，同时登记 token 到 root；作用域或 root 不可用返回 null。 |  |
| lib/host/scope-registry.js | rootOfToken | L52-56 | 按 token 取回真 root（只供 lib/host 内部使用），token 不可用或未登记返回 null。 |  |
| lib/host/services.js | serviceGet | L33-39 | 安全读取宿主服务：ctx 缺失、无 get 方法或取值抛错一律返回 undefined，绝不外抛。 |  |
| lib/host/services.js | serviceGetUncaught | L43-45 | 读取宿主服务但不吞错，仅 ctx 缺失或无 get 方法时返回 undefined，用于需要保留原始抛错的读取点。 |  |
| lib/host/services.js | serviceGetOrProperty | L49-53 | 从 child 或 agent 句柄取值：有 get 方法就调用，否则读同名属性，不吞错。 |  |
| lib/host/services.js | probeService | L57-60 | 通用能力探测：present 只判非 undefined 且非 null，value 原样返回，不替调用方合并形状判定。 |  |
| lib/host/services.js | hasService | L63-66 | 布尔能力探测：服务存在且非 null 即 true，等价 probeService 结果的 present。 |  |
| lib/host/services.js | configEditorOf | L69-72 | 取 configEditor 句柄，需同时具备 configuration 与 edit 两个函数成员，否则返回 null。 |  |
| lib/host/services.js | dshHomeProviderOf | L75-78 | 取 dshHomePath 提供者，仅函数形态可用，否则返回 null。 |  |
| lib/host/services.js | appReadyOf | L82-85 | 取 appReady 句柄，需具备 onReady 函数成员，否则返回 null。 |  |
| lib/host/services.js | userQuestionsOf | L92-110 | 两级探测：agent 作用域优先、apply 级 ctx 兜底；需具备 ask 函数成员，不可用返回 undefined 供判 NO_PROVIDER。 |  |
| lib/host/session-events.js | isPlainRecord | L28-30 | 本文件内的普通对象判定，不复用契约文件，保持适配器自足。 |  |
| lib/host/session-events.js | textOf | L32-34 | 字符串归一：非字符串一律取 ''。 |  |
| lib/host/session-events.js | textOrNull | L36-38 | 可空字符串归一：非字符串一律取 null。 |  |
| lib/host/session-events.js | intOrNull | L40-42 | 可空整数归一：非整数一律取 null。 |  |
| lib/host/session-events.js | finiteCountOrZero | L44-46 | 非负有限数归一：非法值一律取 0，用于用量四桶。 |  |
| lib/host/session-events.js | textsOf | L50-57 | 内容块数组里的全部文本块文本，按原顺序，只收 type=text 且 text 为字符串；无文本块返回 []。 |  |
| lib/host/session-events.js | firstTextOf | L60-63 | 首个文本块文本；无文本块返回 ''，即既有消费方的口径。 |  |
| lib/host/session-events.js | errorTextOf | L66-70 | 事件级错误文本：字符串原样、对象取 message、其余取 ''。 |  |
| lib/host/session-events.js | speakerOf | L73-80 | 宿主来源标签转 SPEAKER 常量：user/agent-message/tool/system-prompt 或 system/developer，认不出落 other。 |  |
| lib/host/session-events.js | hasAdmittedHumanMessage | L83-86 | 判定已进入该步的消息批次是否含真人消息：仅当 messages 为数组、存在 role 为 user 的对象消息、其 source 为对象且 source.kind 经 speakerOf 归一为 HUMAN（即 user）时为真；否则为假。 |  |
| lib/host/session-events.js | hostKindOf | L88-91 | 取原始事件的 type 作为宿主事件标识，非对象行返回 ''。 |  |
| lib/host/session-events.js | userEventOf | L96-108 | user/message 转 USER DTO：speaker 与 label 取 source.kind，text/texts 取 content，nested 标出消息信封形态差异。 |  |
| lib/host/session-events.js | toolCallEventOf | L110-119 | tool/call 转 TOOL_CALL DTO：name、callRef 取 callId、args 原样保留。 |  |
| lib/host/session-events.js | toolResultPairsOf | L125-148 | 提取工具结果配对：拒绝或 content 非数组时返回空列表；信封字符串 ID 优先，否则逐块按原序保留结果，以首个合格块决定顶层 callRef 和 succeeded。 |  |
| lib/host/session-events.js | toolResultEventOf | L150-166 | tool/result 转 TOOL_RESULT DTO：两种既有形态归一到 results（信封 toolCallId 记单条，content 内 tool-result 块逐块记）；事件级 error 记 refused 且 results 置空。 |  |
| lib/host/session-events.js | subCallStartEventOf | L168-179 | tool/ptc-dispatch-start 转 SUB_CALL_START DTO：name、subCallRef、root/parentCallRef 与 args。 |  |
| lib/host/session-events.js | subCallResultEventOf | L181-194 | tool/ptc-dispatch 转 SUB_CALL_RESULT DTO：subCallRef、name、血缘引用、isError 与 succeeded、text。 |  |
| lib/host/session-events.js | messageSubjectOf | L198-200 | 取消息信封：外层 message 为对象则用它，否则退回外层本身。 |  |
| lib/host/session-events.js | usageOf | L202-207 | usage 转用量 DTO：按 USAGE_KEYS 四桶取值、非法归 0；非对象返回 null。 |  |
| lib/host/session-events.js | assistantEventOf | L209-224 | assistant/message 转 ASSISTANT DTO：speaker 恒为 agent，label 取 source.kind，text/texts 取 content，另带 usage 与 model/provider。 |  |
| lib/host/session-events.js | systemEventOf | L226-238 | system/message 转 SYSTEM DTO：speaker 恒为 system，label 取 source.kind，text/texts 取 content。 |  |
| lib/host/session-events.js | developerEventOf | L240-254 | developer/message 转 DEVELOPER DTO：speaker 恒为 developer，text/texts 取 content，另带可空 turn 与 step。 |  |
| lib/host/session-events.js | descriptorEventOf | L256-263 | subagent/descriptor 转 DESCRIPTOR DTO：mode 归一为字符串。 |  |
| lib/host/session-events.js | turnEndEventOf | L265-274 | turn/end 转 TURN_END DTO：turnEndReason 取 reason.kind，errorText 取 reason.error。 |  |
| lib/host/session-events.js | unknownEventOf | L276-282 | 认不出的行转 UNKNOWN DTO：只记原始下标与原标识字符串，不猜语义。 |  |
| lib/host/session-events.js | toSessionEventDto | L286-304 | 单行归一化入口：按 HOST_EVENT_KINDS 查表分派构造器，非对象行与数组形态标识等一律落 unknown，非法下标按 0。 |  |
| lib/host/session-events.js | toSessionEventDtos | L307-314 | 核心入口：数组进、DTO 序列出，长度与顺序与入参一一对应，不去重、不排序、不丢弃，非数组返回 []。 |  |
| lib/host/session-events.js | sessionEventDtosOfLease | L317-320 | 租约快照来源：取 lease.events 走同一条归一化路径，非对象入参返回 []。 |  |
| lib/host/session-events.js | sessionEventDtosOfSnapshot | L323-325 | 同步快照来源：快照（snapshotEvents() 返回值）走同一条归一化路径。 |  |
| lib/host/session-events.js | filterSessionEventDtos | L328-332 | 按 DTO 类型筛选：kinds 可为单值、数组或 Set，非数组入参返回 []。 |  |
| lib/host/session-events.js | countSessionEventDtos | L334-343 | 按 DTO 类型计数：全部已知 kind 预置 0，未知 kind 不计。 |  |
| lib/host/tool-execution.js | isExecObject | L85-87 | 宿主执行对象的普通对象判定：非 null、typeof object 且非数组，数组按非法输入处理。 |  |
| lib/host/tool-execution.js | stringOf | L89-91 | 字符串提取，非字符串一律返回空串，不做真值折叠。 |  |
| lib/host/tool-execution.js | argsOf | L94-113 | arguments 两态摊平：字符串态保留原文并尝试 JSON.parse（失败置 parseFailed 不抛），对象态保留原引用，缺失与非字符串非对象分别落 missing 与 other。 |  |
| lib/host/tool-execution.js | toolExecutionOf | L135-162 | 唯一入口：宿主执行对象转 16 键 DTO，含 args 两态、agentRef 与 hasAgent、rootId 空串回落、parentRef 原值与 hasSubFlag 严格判据，非法输入返回固定空 DTO 不抛错。 |  |
| lib/host/tool-execution.js | toolNameOf | L165-167 | 经 toolExecutionOf 取工具名，工具名为非字符串时为空串。 |  |
| lib/host/tool-execution.js | toolArgsOf | L169-172 | 经 toolExecutionOf 取 args 四字段快照（state／text／value／parseFailed），不二次直读宿主形状。 |  |
| lib/host/tool-execution.js | toolCallIdsOf | L174-177 | 经 toolExecutionOf 取 callId、rootCallId 与回落后的 rootId 三项。 |  |
| lib/host/tool-execution.js | isSubToolCall | L179-181 | 经 toolExecutionOf 取 isSubCall，判据是 sub 严格为 true 或 parent 已提供。 |  |
| lib/host/tool-subset.js | createToolSubset | L12-84 | 创建工具子集 registry：definitions 为注册序 Map、scopeNames 为 Agent→名字集 WeakMap，disposed 后拒绝注册与 set。 |  |
| lib/host/tool-subset.js | live | L17-19 | 存活断言：已 dispose 时抛错，供 register 与 set 前置调用。 |  |
| lib/host/tool-subset.js | register | L22-36 | 登记一个定义（要求对象且 name 非空串），同名重复即抛；返回幂等 disposer。 |  |
| lib/host/tool-subset.js | getAll | L39-45 | 全量取数：无参返回按注册序的全量定义数组；带 scope 时只返回该 scope 被 set 过的名，从未 set 过返回空数组。 |  |
| lib/host/tool-subset.js | get | L48-55 | 单名取数：无 scope 给注册视图；带 scope 仅当该 scope 被 set 过且含此名时返回，否则 undefined。 |  |
| lib/host/tool-subset.js | set | L58-69 | 整体替换该 scope 的名字集；含未注册名时整次抛错并列出全部未知名。 |  |
| lib/host/tool-subset.js | has | L71-75 | 该 scope 是否被 set 过；已 dispose 或 scope 非对象一律 false。 |  |
| lib/host/tool-subset.js | dispose | L77-81 | 清空全部注册与存活标记；此后 register／set 抛错、取数为空。 |  |
| lib/host/tools.js | warnToolPathOnce | L58-64 | 通路一次性告警：同一 key 只写一条 extra-plan 前缀 warn，console 不可用时静默，不影响取数返回值。 |  |
| lib/host/tools.js | warnTextOf | L67-74 | 告警文案的错误摘要：取 Error.message 或 String(error)，读取抛错时返回占位文本。 |  |
| lib/host/tools.js | registrationsListOf | L78-83 | 取 registry.registrations.getAll 并绑定到 registrations：字段缺失、非对象或 getAll 非函数一律返回 null。 |  |
| lib/host/tools.js | registeredDefinitionsOf | L88-106 | restriction 之后的定义列表：只经 registrations.getAll(scope)，四种失效路径都折叠 undefined 并各触发一次旁路告警。 |  |
| lib/host/tools.js | namesRestrictableOf | L111-133 | restriction 之前的可收窄名集：只经 names(scope).restrictable，须为 Set；四种失效路径折叠 null 并各触发一次旁路告警。 |  |
| lib/host/tools.js | toolsServiceOf | L139-149 | 作用域→工具服务解析的唯一入口：接受 agent（持 ctx）或 ctx（持 get），options.scopeProperty 时先读 scope.tools 属性再回落 get；服务未注入、无 get、get 抛错一律折叠 undefined，不判定可用分支。 |  |
| lib/host/tools.js | methodOf | L152-155 | 方法取用：只判存在且为函数，返回绑定到服务句柄的函数，不可用返回 null，不替调用方决定分支。 |  |
| lib/host/tools.js | hasToolsMethod | L158-161 | 单方法探测：等价 typeof tools[method] === 'function'，服务缺失或方法名非法返回 false。 |  |
| lib/host/tools.js | toolSchemas | L165-168 | 工具契约取用：与 toolDefinitions 同一通路，只经 registrations.getAll(scope) 取 restriction 之后的定义列表；数组原样返回，取不到折叠 undefined 不抛错。 |  |
| lib/host/tools.js | toolDefinitions | L172-175 | SDK 定义取用：与 toolSchemas 同一通路，只经 registrations.getAll(scope)；数组原样返回，取不到折叠 undefined 不抛错。 |  |
| lib/host/tools.js | restrictableNamesOf | L182-185 | 可收窄名快照（restriction 之前语义）：只经 names(scope).restrictable，须为 Set 才返回，其余折叠 null；不得与 toolSchemas／toolDefinitions 的数据源混用。 |  |
| lib/host/tools.js | restrictTools | L191-196 | 工具面裁剪：{ allow } 或 { deny } 原样透传，宿主 disposer 原样交调用方不调用不释放；服务/方法缺失降级 null，宿主 restrict 自身抛出原样上抛不吞错。 |  |
| lib/host/tools.js | includeRegistry | L202-212 | 把自建子集 registry 交给宿主 tools.include 收编，返回 { ok, reason, value, error }：服务缺失 no-service、方法缺失 no-method、宿主抛出折叠 threw 不向上抛。 |  |
| lib/host/usage-log.js | noCancelCheck | L109 | 未注入 checkCancel 时的空取消检查，恒返回 undefined。 |  |
| lib/host/usage-log.js | cancelCheckOf | L111-113 | 从 options 取 checkCancel 函数，非普通对象或非函数时回落到空检查。 |  |
| lib/host/usage-log.js | zstdFrameEndAt | L116-144 | 从帧起始偏移按 zstd 帧头与块结构算出该帧结束偏移，缺损或非法块边界返回 null，不调用外部解码器。 |  |
| lib/host/usage-log.js | logLinesOf | L148-201 | 多帧 zstd 按帧边界逐帧解压并逐行产出，帧间 skippable frame 跳过，UTF-8 跨帧用流式解码器续接；取消检查点在进循环、每帧前后、每 32 行与收尾。 |  |
| lib/host/usage-log.js | firstFrameRangeWithin | L205-217 | 首帧窗口判定：short 表示窗口不足需扩窗，invalid 表示结构非法直接降级，frame 表示窗口已含完整首帧。 |  |
| lib/host/usage-log.js | emptySessionIdentityOf | L220-222 | 首帧身份 DTO 的空值：会话 id 取目录名，预设与父会话为空串，血缘深度 0。 |  |
| lib/host/usage-log.js | firstFrameSessionOf | L225-265 | 只解首帧取会话 id／预设／血缘，session 事件优先、agent-preset/selected 覆盖预设、request/header 兜底父会话与深度，任何异常折叠为空身份不抛错。 |  |
| lib/host/usage-log.js | isPlainObject | L268-270 | 非 null、typeof object 且非数组的普通对象判定。 |  |
| lib/host/usage-log.js | hasOwn | L272-274 | 自有属性判定，走 Object.prototype.hasOwnProperty.call，不触碰原型链。 |  |
| lib/host/usage-log.js | finiteNumberOrZero | L276-278 | 非负有限数取值，类型不符或负数一律折 0。 |  |
| lib/host/usage-log.js | stringOrEmpty | L280-282 | 字符串取值，非字符串一律折空串。 |  |
| lib/host/usage-log.js | intOrNull | L284-286 | 非负整数取值，类型不符或负数返回 null。 |  |
| lib/host/usage-log.js | isoTimestampOf | L288-291 | 毫秒时间戳转 ISO 字符串，非有限数回落当前时间。 |  |
| lib/host/usage-log.js | sessionFactsOf | L294-311 | 单条 session 事件的会话身份事实：id 缺省用目录名，深度缺省 0 并标记 hasExplicitDepth，isChild 与 role 留给合并步判定。 |  |
| lib/host/usage-log.js | resolvedSessionFactsOf | L315-326 | 会话身份合并：预设取最后一次选择，父会话与深度由 request/header 兜底，再派生 isChild 与 role（预设映射不到角色时落 child）。 |  |
| lib/host/usage-log.js | usageRowOf | L330-359 | assistant/message 事件转用量行 DTO：四桶摊成 tokens 数组与同名映射，形状不符或四桶全 0 返回 null，时间戳与事件下标一并带上。 |  |
| lib/host/usage-log.js | presetOfSelectedEvent | L362-369 | agent-preset/selected 事件取预设名，兼容顶层与 data 内多种载荷形状，取不到返回空串。 |  |
| lib/host/usage-log.js | lineageOfRequestHeader | L372-380 | request/header 事件取父会话与血缘深度，两者都缺失返回 null，供 session 事件缺项时兜底。 |  |
| lib/host/usage-log.js | parseSessionLogText | L384-445 | 单文件解析唯一入口：按标记子串预筛后逐行识别 session／用量／预设／血缘，非 JSON 行计入 parseErrors 后丢弃，收尾合并身份并只对四桶非 0 的用量事件产出 DTO 行（键为 session／selectedPreset／lineage／usageRows／parseErrors）。 |  |
| lib/host/usage-log.js | usageErrorRowOf | L449-451 | 错误诊断行三字段 ts／reason／message 的唯一构造点，ts 取当前时间 ISO。 |  |
| lib/host/usage-log.js | usageErrorLineOf | L454-456 | 诊断文件单次 append 载荷，把错误行序列化并补行尾换行，写盘动作留在调用方。 |  |
| lib/host/workspace-roots.js | releaseLease | L16-24 | （待补充） |  |
| lib/host/workspace-roots.js | physicalDirectoryOf | L27-40 | （待补充） |  |
| lib/host/workspace-roots.js | within | L43-46 | （待补充） |  |
| lib/host/workspace-roots.js | usableRoots | L49-66 | 逐项核实可用物理目录，去重并剔除主根及其子目录；保留其他显式子根供后续筛选。 |  |
| lib/host/workspace-roots.js | additionalWorkspaceRootsOf | L69-99 | 观察当前会话关联环境并交出额外目录候选；缺服务或观察失败降级为空，已取得的租约恰释放一次。 |  |
| lib/live-config.js | textOf | L37-39 | 把配置项原始值收敛为非空字符串并去掉首尾空白，非字符串或空白串返回空字符串且不抛错 |  |
| lib/live-config.js | envConfigPath | L41-43 | 读取环境变量里的显式配置路径文本并去空白，未设置或空白时返回空字符串表示未指定路径 |  |
| lib/live-config.js | sameAbsolutePath | L45-49 | 把两侧路径先解析为绝对路径再判等，Windows 下按小写比较，避免同一路径不同写法误判 |  |
| lib/live-config.js | exactHostCapabilities | L51-61 | 筛出与目标路径精确相等的 config-editor 文件能力，profilePatch 优先排序，其余按名称排 |  |
| lib/live-config.js | rank | L58 | 能力排序权重：profilePatch 最优先、editorDocument 次之、其余能力排最后，供排序时逐对比较 |  |
| lib/live-config.js | exactHostTarget | L63-67 | 在精确命中的宿主能力下解析配置目标，未命中任何可信能力时立即抛错，不做宽松路径回退 |  |
| lib/live-config.js | resolveAbsoluteTarget | L69-78 | 绝对路径配置目标的两级解析：preferHost 直取宿主，否则先工作区再宿主，失败抛最后错误 |  |
| lib/live-config.js | contextFrom | L80-87 | 按 agent 取路径上下文，其次取预设上下文，都不可得时返回空值，不抛错交由调用方判空 |  |
| lib/live-config.js | targetFromValue | L89-101 | 把配置源值归一为可信目标：字符串按绝对或相对分流，带分类对象按 kind 解析，非法即抛错 |  |
| lib/live-config.js | targetOf | L103-108 | 结合路径上下文与两个解析器取出配置目标，并据是否用文档解析器判定按文档或工作区解析 |  |
| lib/live-config.js | statStamp | L110-125 | 生成由 dev、ino、size、mtime、ctime 拼成的读盘戳，stat 失败时只返回不可用原因而不抛错 |  |
| lib/live-config.js | pick | L127-131 | 按设置定义校验单个取值，不合法时回退到传入默认值，合法则归一化后返回，全程不抛错 |  |
| lib/live-config.js | describeProblems | L133-135 | 把缺键、歧义、非法等问题列表拼成「键 = 状态」的一行告警文案，便于日志单行呈现 |  |
| lib/live-config.js | normalizedFallback | L137-142 | 以 apply 期配置快照补齐全部热读键，缺失或非法键回退到内置默认值，保证读取始终有值 |  |
| lib/live-config.js | createLiveConfig | L152-315 | 创建配置热读器：构造期读盘建基线并严格校验，运行期回退不向调用方抛错，读失败按需限频恢复 |  |
| lib/live-config.js | warnOnce | L167-171 | 热读降级只告警一次的提示，带回落原因与配置路径，避免每次取值都重复刷屏污染运行日志 |  |
| lib/live-config.js | currentResolved | L173-186 | 按显式路径、环境变量、文档解析器三段取当前配置目标，失败时返回空路径与原因不抛错 |  |
| lib/live-config.js | currentContext | L188-190 | 取当前调用方的路径上下文并原样透传，供授权校验与目标解析复用，过程中不做任何缓存 |  |
| lib/live-config.js | readDiskValues | L192-220 | 校验目标并读正文，读失败标记可重试；已读后单独解析 settings 行，按键回退，整行缺席静默 |  |
| lib/live-config.js | readStampedValues | L222-232 | 共用启动和刷新读入流程；只为已读到正文的版本提交 stamp，未读到则记录待重试版本和单调冷却截止 |  |
| lib/live-config.js | refresh | L254-294 | 目标或版本变更时立即读；同版本未读到正文时仅在冷却后、再次取值时重试，成功后命中缓存 |  |
| lib/live-config.js | read | L296-299 | 取某个热读键的当前值：先按需刷新配置再读缓存，键不存在时返回 undefined 而不抛错 |  |
| lib/live-config.js | get | L302 | 按键热读配置值，接收 agent 以取得按会话隔离的结果，非法值在读取前已回退默认值 |  |
| lib/live-config.js | anchoredBootstrap | L303 | 热读箭头 getter：anchored 首轮引导开关，每次取值先刷新磁盘配置，失败回退快照 |  |
| lib/live-config.js | creativeMode | L304 | 热读箭头 getter：创造模式开关，取值即刷新配置，读盘失败按键回退到 apply 期快照 |  |
| lib/live-config.js | runcodeCatchGate | L305 | 热读箭头 getter：PTC try/catch 闸门开关，取值即刷新并按键校验，非法值回退快照 |  |
| lib/live-config.js | crossProviderPlannerModel | L306 | 热读箭头 getter：跨 provider 规划模型开关，取值即刷新配置，失败回退 apply 快照 |  |
| lib/live-config.js | plannerModel | L307 | 热读箭头 getter：规划者默认模型，取值即刷新并做键值校验，非法值回退 apply 快照 |  |
| lib/live-config.js | plannerPromptSuffix | L308 | 热读箭头 getter：pre-step 追加的引导后缀，取值即刷新配置，缺失时回退快照值 |  |
| lib/live-config.js | exploreBudget | L309 | 热读箭头 getter：规划者探查额度，取值即刷新配置，非法或缺失回退到内置默认额度 |  |
| lib/live-config.js | modelProbeTimeoutSeconds | L310 | 读取选路超时时长；权威行缺此键时用生成默认 3。 |  |
| lib/live-config.js | otherAgentModel | L311 | 热读箭头 getter：其他子代理默认模型，取值即刷新配置，失败时回退 apply 期快照 |  |
| lib/live-config.js | reviewerUsesPlannerModel | L312 | 热读箭头 getter：验收者是否复用规划模型，取值即刷新配置，失败回退快照布尔值 |  |
| lib/log-retention.js | beijingYesterdayCutoffMs | L19-21 | 把当前时间换算为固定 UTC+8 的北京时间昨日零点毫秒 cutoff，供全部诊断 JSONL（usage ledger 除外）统一保留今天/昨天两个自然日。 |  |
| lib/log-retention.js | parsedTsOf | L23-33 | 行级 ts 解析：空行、解析失败、非对象、ts 非字符串或非法时间一律返回 null，分界扫描据此把不可解析行留作前缀候选（不作分界） |  |
| lib/log-retention.js | closeInput | L36-45 | 显式 destroy 读流并等 close 后 resolve：Windows 上 rename 覆盖要求目标文件不再被任何句柄持有 |  |
| lib/log-retention.js | diagnosticReadTarget | L47-50 | 按 diagnostics 用途复核 H 内读取目标，返回授权后的真实路径与类型。 |  |
| lib/log-retention.js | sourceVersion | L52-61 | 从已授权的真实路径取得 dev/ino/size 与高精度 mtime/ctime；源消失或不再是文件返回 null，其他失败传播。 |  |
| lib/log-retention.js | sameSourceVersion | L63-68 | 比对扫描时与当前真实路径及文件身份、大小和时间版本。 |  |
| lib/log-retention.js | findPrefixBoundary | L70-116 | 只扫描源快照范围，按 Buffer 识别换行与候选行；返回首条可保留行的字节起点和前缀行数，命中即停；无分界时返回空位置和全前缀行数，退出时关闭读流。 |  |
| lib/log-retention.js | canKeepLine | L77-82 | 只解码当前候选行用于 ts 判定，检查 cutoff<=ts<=now，不解码保留尾部。 |  |
| lib/log-retention.js | copyFromBoundary | L118-149 | 从字节起点无解析复制到同目录独占临时文件，全前缀时写空文件；pipeline 承担背压及两端错误。关闭流后同一同步执行段复核版本和写入授权，未变才替换；失败或变更只清理本次临时文件。 |  |
| lib/log-retention.js | pruneDiagnosticLogs | L151-191 | 枚举指定 H 诊断日志（排除 usage-ledger 与 W 兜底），按北京时间昨日零点进行前缀裁剪；空文件或分界为首行零写。源变更跳过，仅统计实际替换；返回 skipped/up-to-date/pruned 与原计数结构。 |  |
| lib/model-routing.js | isExplicitRoute | L13-19 | 比较请求路由与直接父快照，供正式请求的额度判断；四标准角色的创建不据此跳过选路。 |  |
| lib/model-routing.js | isExplicitEffort | L23-25 | 显式 effort 判定：仅非空字符串且与父值不同才算显式，空串与 undefined 一律不算 |  |
| lib/model-routing.js | requestConfigSnapshot | L28-41 | 请求配置快照：从会话 header 取 provider、model 与 maxTokens，取不到即返回 null |  |
| lib/model-routing.js | agentFromRegistry | L43-46 | 注册表取 Agent：agents 无 get 或抛异常一律回 undefined，绝不上抛中断父链上溯 |  |
| lib/model-routing.js | readStartupRouteSources | L49-68 | 沿会话父链迭代定位可信顶层，检查断链与循环，分别读取当前选择和额度快照。 |  |
| lib/model-routing.js | resolveAgentRouteSources | L71-102 | 保留正式请求的历史额度快照来源；创建期当前路线独立由 readStartupRouteSources 读取。 |  |
| lib/model-routing.js | catalogModelIds | L104-107 | 读取目录中的非空字符串模型 ID，保留实际拼写。 |  |
| lib/model-routing.js | uniqueCaseVariant | L110-120 | 排除原样 ID 后查折叠大小写的唯一真实拼写，同 ID 重复不冲突。 |  |
| lib/model-routing.js | matchCatalogModelId | L122-125 | 先查原样 ID，未命中才查唯一大小写变体；不使用模型名称。 |  |
| lib/model-routing.js | decidePlannerModelUse | L128-140 | 原样或唯一变体算模型命中；目录空、异常或不可用是未获确认，区别于目录未命中。 |  |
| lib/model-routing.js | comparePlannerText | L150-154 | 候选文案比较：两侧非字符串一律当空串，再按字典序给出 -1、0、1，供候选排序使用 |  |
| lib/model-routing.js | plannerProviderRank | L156-160 | 官方为 2、与顶层主会话提供商一致为 1、其余为 0。 |  |
| lib/model-routing.js | sortPlannerCandidates | L162-173 | 按 rank 0→1→2 排序，只有其他提供商按名称比较，同等再按 ID。 |  |
| lib/model-routing.js | plannerAbortError | L175-178 | 中断错误归一：signal 的 reason 为 Error 就原样返回，否则造固定文案的新错误 |  |
| lib/model-routing.js | throwIfRouteAborted | L180-182 | 检查调用者 signal，向上抛对应的取消错误。 |  |
| lib/model-routing.js | awaitRoutePending | L184-216 | 按调用者 signal 等待同一挂起结果；次调用取消只终止等待，验收者可用回调删除自己的待定项。 |  |
| lib/model-routing.js | cleanup | L192-194 | 取消监听清理：移除父 signal 上的 abort 监听，重复调用安全，不触碰 pending 本体 |  |
| lib/model-routing.js | onAbort | L195-201 | 中断回调：只生效一次，先清监听再注销挂起项并拒绝，迟到结果被 done 标志拦住 |  |
| lib/model-routing.js | resolveCachedRoute | L219-244 | 在两层路由入口复用该 Agent 的决定；取消只作废尝试自己的项，成功和真正失败继续缓存。 |  |
| lib/model-routing.js | createModelRouting | L248-577 | 各角色解析、独立缓存，严格探针按选用优先级启动与定胜。 |  |
| lib/model-routing.js | snapshotProbeTimeoutMs | L253-256 | 仅在新尝试读取和校验热读秒值并转成毫秒；后续枚举、候选、排队及变体共用该快照。 |  |
| lib/model-routing.js | withPlannerProbeDeadline | L260-296 | 探针截止封装：本地 AbortController 覆盖本次选路冻结的时长与父 signal，超时返回标记不抛错 |  |
| lib/model-routing.js | probePlannerRoute | L301-343 | 原样轮先记目录快照，原样和唯一变体均用正式候选档位以 1 token prepareCall 并收流。 |  |
| lib/model-routing.js | probePlannerCandidates | L347-376 | 按优先级并发；已失败前缀后的首个通过者胜出，停止补位，不主动取消或等待在途请求。 |  |
| lib/model-routing.js | launch | L354-372 | 领取一个按优先级排列的候选；推进失败前缀后先判断胜者，再补空位。 |  |
| lib/model-routing.js | uniqueProviderCandidates | L378-387 | 候选去重：跳过缺 id 或重复 id 的 provider，缺名时用 id 顶替名称 |  |
| lib/model-routing.js | collectStrictProbeCandidates | L390-409 | 先验证原样模型；原样全败才从本轮已知目录验证唯一变体，不重复查目录。 |  |
| lib/model-routing.js | resolveEntrySingleProvider | L411-462 | 用主选择逐项补空，同提供商在一个截止内校验目录与配置，失败整组回主会话。 |  |
| lib/model-routing.js | resolvePlannerEntryStrict | L465-483 | 顶层当前路线作为排序基准与整组继承来源，目标通过则保持验证档位；规划者额度仍来自直接父。 |  |
| lib/model-routing.js | resolvePlannerEntry | L486-493 | 规划者入口：共享同一 Agent 的待定尝试及稳定决定，取消可重试。 |  |
| lib/model-routing.js | startupRouteSources | L495-499 | 读取代理注册表，失败则返回无可确认的启动路由来源。 |  |
| lib/model-routing.js | startupFallbackEntry | L502-505 | 顶层当前三元组整体继承；探查者用顶层额度，其他角色用直接父额度。 |  |
| lib/model-routing.js | resolveOtherAgentEntryStrict | L509-523 | 严格非规划者缺可信主路由时拒绝；空模型或全败整组继承顶层，候选通过沿用验证档。 |  |
| lib/model-routing.js | resolveOtherAgentEntry | L526-533 | 非规划子代理入口：按 Agent 复用待定和稳定决定，仅取消的尝试可重试。 |  |
| lib/model-routing.js | resolveReviewerEntry | L538-575 | 验收者使用规划者设置而独立选路；跨关整体回退，跨开保留有效档位；同 Agent 同信号合并。 |  |
| lib/model-routing.js | removePending | L549-551 | 只删除该验收者、该 signal 下仍属于当前尝试的待定项。 |  |
| lib/path-policy.js | policyError | L14-19 | 核心包错误工厂：生成携带 code 与冻结 details 的 TypeError，前缀统一便于上层按码分类 |  |
| lib/path-policy.js | isObject | L21-23 | 核心包内类型判定：仅非 null 且非数组的普通对象为真，数组、函数与类实例一律返回假值 |  |
| lib/path-policy.js | isOther | L25-27 | 核心包保留类别判定：字符串转小写后等于 other 才为真，其它类型与非字符串直接返回假 |  |
| lib/path-policy.js | rejectOther | L29-34 | 核心包保留类别拒绝：五个身份字段任一取 Other 即抛 OTHER_REJECTED，非对象跳过 |  |
| lib/path-policy.js | rejectOtherOptions | L36-41 | 核心包选项级 Other 拒绝：在对象检查外追加 capability 字段，命中保留类别即抛错 |  |
| lib/path-policy.js | isFullyQualifiedAbsolute | L43-46 | 核心包绝对路径判定：Windows 认盘符与 UNC 前缀，POSIX 只认斜杠开头，不做归一化 |  |
| lib/path-policy.js | rejectVariable | L48-58 | 核心包变量拒写：%VAR%、$VAR、~ 三种字面量均抛 VARIABLE_PATH，绝不展开变量 |  |
| lib/path-policy.js | lexicalPath | L60-74 | 核心包词法路径校验：拒绝空串、NUL、变量、drive-relative、URI 与歧义绝对路径，原样返回 |  |
| lib/path-policy.js | rootPath | L76-83 | 核心包根解析：必须显式传入明确绝对路径，归一化后返回，缺失或相对即抛 ROOT_REQUIRED |  |
| lib/path-policy.js | keyOf | L85-88 | 核心包路径键：归一化后 Windows 转小写用于比较，不修改调用方持有的原字符串 |  |
| lib/path-policy.js | samePath | L90-92 | 核心包同一路径判定：两侧路径键完全相等即真，只做词法比较且不解析链接与真实大小写 |  |
| lib/path-policy.js | directoryKeyOf | L95-101 | 平台归一化后仅去普通目录尾分隔符，保留卷根及 UNC 共享根；不改变落盘路径或精确文件比较。 |  |
| lib/path-policy.js | isWithin | L103-109 | 核心包隶属判定：用目录比较键判等或核对相对路径：拒绝父级和绝对结果，纯词法，不读取磁盘 |  |
| lib/path-policy.js | assertLexicalWithin | L111-115 | 核心包越界断言：候选超出授权根时抛 ROOT_ESCAPE，附带 root 与 candidate 便于定位 |  |
| lib/path-policy.js | normalizeAdditionalWorkspaceRoots | L119-131 | （待补充） |  |
| lib/path-policy.js | additionalWorkspaceRootsOf | L135-139 | （待补充） |  |
| lib/path-policy.js | readOnlyCapabilityForLogicalPath | L141-148 | 核心包只读能力词法匹配：文件能力要求相等、目录能力要求包含，未命中返回 null |  |
| lib/path-policy.js | readOnlyCapabilityForRealPath | L150-159 | 核心包只读能力真实匹配：realpath 失败的能力跳过，其余按文件或目录比对真实路径 |  |
| lib/path-policy.js | rejectReadOnlyCapability | L161-163 | 核心包只读拒绝：描述符非空即抛 HOST_RESOURCE_READONLY，为空则静默返回 |  |
| lib/path-policy.js | purposeOf | L165-171 | 核心包用途取值：非空字符串且非 Other、不含 NUL，未指定时回退 fallback |  |
| lib/path-policy.js | capabilityName | L173-179 | 核心包能力名校验：null 与 undefined 归一为 null，非空字符串方合法，拒绝 Other |  |
| lib/path-policy.js | normalizeCapabilities | L181-204 | 核心包能力表归一：数组与对象皆可，逐项校验 name、type、access 并冻结，重名即抛错 |  |
| lib/path-policy.js | createPathContext | L206-226 | 核心包上下文创建：归一化 workspaceRoot、hostDataRoot 与能力表，三者全空即拒绝 |  |
| lib/path-policy.js | ensureContext | L228-239 | 复核上下文对象、可用根和能力表的基本形状，不检查对象是否由指定构造器创建。 |  |
| lib/path-policy.js | capabilityOf | L241-247 | 核心包能力查询：名称为空返回 null，未注册能力抛 CAPABILITY_UNKNOWN 而非 undefined |  |
| lib/path-policy.js | relativeInput | L249-255 | 核心包路径归一：明确绝对路径归一化返回，相对路径拼授权根，歧义绝对路径直接拒绝且不猜 |  |
| lib/path-policy.js | makeTarget | L257-326 | 核心包目标装配：定根、核能力用途与范围、校验精确文件能力，产出冻结目标并缓存用途来源 |  |
| lib/path-policy.js | absoluteRoot | L330-337 | 宿主无关的绝对根规范化：非字符串或空白返回 null，其余走 createPathContext 的 workspaceRoot 口径，抛错折叠为 null；只做规范化、不接触宿主事实，故不 import lib/host。 |  |
| lib/path-policy.js | resolveAbsoluteReadTarget | L341-359 | 无根绝对路径解析：词法拒绝变量/URI/NUL/drive-relative，要求明确绝对路径后归一化返回无根目标，不访问磁盘 |  |
| lib/path-policy.js | resolveWorkspacePath | L361-365 | 核心包工作区入口：固定 workspace 类别，携带 capability 参数即判非法 |  |
| lib/path-policy.js | resolveHostPath | L367-371 | 核心包宿主入口：固定 host 类别，能力缺失报 ROOT_REQUIRED，不回退工作区根 |  |
| lib/path-policy.js | targetInput | L373-397 | 核心包入参归一：裸值走指定类别，已解析目标复用其类别、能力与用途，类别缺失即抛错 |  |
| lib/path-policy.js | assertAllowedPath | L399-405 | 核心包放行断言：仅做词法与能力校验不探磁盘，返回附 allowed 标记的冻结目标 |  |
| lib/path-policy.js | isMissing | L407-409 | 核心包缺失判定：仅 ENOENT 与 ENOTDIR 算不存在，其余错误码一律不算缺失 |  |
| lib/path-policy.js | sameOrChildReal | L411-413 | 核心包真实越界断言：真实路径不隶属根即抛 REALPATH_ESCAPE，堵住链接逃逸 |  |
| lib/path-policy.js | physicalRoot | L415-430 | 核心包物理根：realpath 后必须是目录，区分不可解析、不可读取与非目录三类错误码 |  |
| lib/path-policy.js | inspectChain | L432-478 | 核心包父链探查：自目标逐级回溯至授权根（根的尾分隔符不影响身份），收集候选与最近父级真实路径，写模式拒绝非根链接 |  |
| lib/path-policy.js | expectedType | L480-484 | 核心包期望类型：file、directory、any 之外取值抛 TYPE_INVALID，缺省用调用方回退值 |  |
| lib/path-policy.js | checkType | L486-490 | 核心包类型核对：any 跳过，file 与 directory 不符时抛 TARGET_TYPE 并附目标路径 |  |
| lib/path-policy.js | validateAbsoluteReadTarget | L494-555 | 无根只读核实：lstat、realpath、stat 和类型核对；普通文件实际只读打开并关闭，不读取正文，不检查授权根。 |  |
| lib/path-policy.js | validateReadTarget | L557-586 | 核心包读校验：目标缺失即 TARGET_MISSING，读后核对类型，返回含真实路径的只读快照 |  |
| lib/path-policy.js | prepareWriteTarget | L588-621 | 核心包写校验：宿主写须显式用途且能力可写，目标不得是符号链接，目录缺失时不隐式创建 |  |
| lib/plan-draft-tool.js | pathKey | L26-29 | 仅用于白名单比较的平台归一化键：反斜杠转正斜杠，Windows 下再转小写；落盘路径一律取 resolveWorkspacePath 的 target.path，不用此 key。 |  |
| lib/plan-draft-tool.js | draftBaseOf | L32-41 | 归一化绝对路径还原成草稿 base：父目录须等于期望草稿目录、后缀恰为 .md_mid、去掉 方案-/验收- 前缀后非空，任一不符返回 null 由调用方一律拒绝。 |  |
| lib/plan-draft-tool.js | readText | L43-49 | 按 utf8 读取文件，失败统一改抛「edit_plan_draft: 文件读取失败」并附错误文本，供上层转成可读诊断。 |  |
| lib/plan-draft-tool.js | splitLines | L52-61 | 行级编号基线：识别 CRLF、LF、CR，逐行保留换行符和有无文件终止换行，不制造虚拟末行。 |  |
| lib/plan-draft-tool.js | joinLines | L63-65 | 按各行的原换行符回拼，保持有无终止换行的约定；空数组返回空串。 |  |
| lib/plan-draft-tool.js | jsonErrorOf | L67-73 | 把 JSON 语法错误折算为方案草稿物理行号。 |  |
| lib/plan-draft-tool.js | savedWithErrors | L75-77 | 构造 saved-with-errors 返回值五字段（status/paths/lineCount/diagnostics/error），仅用于草稿已写回但未转正，修改保留可继续编辑；error 承载完整失败说明，diagnostics 仅放 error 未含的独有明细（如待修区 JSON 语法位置、未探查标记）。 |  |
| lib/plan-draft-tool.js | notSaved | L79-81 | 构造缺稿或受阻标记的 not-saved 五键结果，不表示已经写回。 |  |
| lib/plan-draft-tool.js | jsonPathSegmentsOf | L91-124 | 把 spec 字段路径解析成键与下标段：允许省略 spec. 前缀、点号键与 [下标]；非法写法返回 null。 |  |
| lib/plan-draft-tool.js | isWordStart | L93 | 判断键名起始字符：必须是 ASCII 字母、数字、下划线或 $，且首字符不能是数字。 |  |
| lib/plan-draft-tool.js | readWord | L96-100 | 从当前位置连续读取键名字符，返回切出的词并推进游标。 |  |
| lib/plan-draft-tool.js | jsonPathChild | L128-137 | 按段取下一层容器：键必须已存在、下标不得越界，父级类型不符即抛错整批不生效。 |  |
| lib/plan-draft-tool.js | declaredFieldAt | L140-156 | 按 specToolParameters.properties.spec 沿 properties 与 items 逐段下降，判断末段键是否在 spec JSON schema 已声明，供 applyJsonPathEdits 末段补写白名单 |  |
| lib/plan-draft-tool.js | applyJsonPathEdits | L160-206 | 按 jsonPath 批量修复待修区叶子字段：先整批预审（line/text/drop/insert 一律拒绝、路径越界、路径重复或存在严格父子关系、缺 value），末段键缺失时按 schema 白名单补写、未声明字段拒绝，全部通过才赋值，任一非法整批不写。 |  |
| lib/plan-draft-tool.js | authorizeDraftFile | L209-212 | 删草稿前的授权：与 save-persistence 内部 authorizeFile 同形，先 resolveWorkspacePath 再 prepareWriteTarget，越界即抛错。 |  |
| lib/plan-draft-tool.js | createPlanDraftToolFactories | L214-445 | 按 savePlanDir 与 atomicCommit/atomicReplace 显式依赖构造 edit_plan_draft 工具工厂（内部定义超时 60s），不持有宿主会话状态。 |  |
| lib/plan-draft-tool.js | expectedDraftDirOf | L217-223 | 由可配置的 savePlanDir 推导期望草稿目录 <savePlanDir>/draft 的归一化绝对路径；推导失败返回 null 让调用方按非白名单拒绝，绝不回退硬编码目录。 |  |
| lib/plan-draft-tool.js | writeDraftFiles | L230-233 | 依草稿授权用 atomicReplace 单卷写回或成对原位换写。 |  |
| lib/plan-draft-tool.js | defineEditPlanDraft | L235-442 | 组装 edit_plan_draft 工具定义：path/edits 参数合同、promoted、saved-with-errors、not-saved 三态五键输出 schema 及 jsonPath 待修区执行体；输出合同规定 error 为完整权威失败说明、工具名前缀至多一层，diagnostics 仅留 error 未含的独有明细。 |  |
| lib/plan-draft-tool.js | render | L277-279 | 结果渲染：把返回值整体 JSON 串成恰一个 text ContentBlock，裸字符串会崩宿主。 |  |
| lib/plan-draft-tool.js | execute | L282-440 | 校验参数、cwd、白名单并读草稿应用编辑；前置错误可抛出；缺稿、待修区格式/JSON 语法错误或受阻标记返回 not-saved 且不写回（JSON 语法位置与未探查标记明细留在 diagnostics）。允许后先写回再校验并尝试转正；spec 结构诊断、合同/源核实等 failures、转正失败写入完整 error 且 diagnostics=[]，失败明细自带的一层工具名前缀先剥离，回执前缀至多一层；失败保留草稿并返回 saved-with-errors；转正后才尝试删除草稿，删除失败随 promoted 报告残留。 |  |
| lib/plan-draft-tool.js | stripToolLabel | L286 | 失败明细去前缀助手：仅剥离开头一层 edit_plan_draft: 或 save_plan: 前缀，避免回执外层统一加 edit_plan_draft: 时出现双前缀。 |  |
| lib/plan-draft-tool.js | readPair | L335 | 按请求卷别重组成对正文并核对原状态。 |  |
| lib/plan-draft-tool.js | reject | L338 | 返回当前路径和修改前行数，error 为外层统一加 edit_plan_draft: 前缀的拒绝原因；diagnostics 仅放 error 未含的独有明细。 |  |
| lib/plan-draft-tool.js | writeSpecPair | L368-377 | 在草稿替换前检查取消，再写回两卷待修区；已开始的写入不新增事务回滚。 |  |
| lib/plan-draft-tool.js | keepSpecEdits | L378-382 | 仍有可修错误但本次确有改动时保留修改：写回待修区 JSON 并返回 saved-with-errors，标注未转正；校验失败明细由 error 完整承载，diagnostics 为空数组。 |  |
| lib/plan-draft-tool.js | rejectMarker | L384-390 | 未探查标记按 spec 字段路径定位后拒绝：带命中标记与位置，并说明本次修改未写回草稿。 |  |
| lib/planner-budget.js | countToolCallsOfDtos | L17-37 | 计数内核（消费 DTO 序列）：先收结果 DTO 的成功配对引用再扫调用 DTO；事件级 refused 整体跳过、被拒结果不配对、按外层容器计、子调用不计入。 |  |
| lib/planner-budget.js | toolCallCount | L41-44 | 统计成功配对的工具调用次数，按调用方传入的 skipNames 跳过豁免名（现为 FREE_TOOLS 两项：save_plan 与 edit_plan_draft），事件非数组直接返回 0。 |  |
| lib/planner-budget.js | lastMainSessionAnchorIndex | L48-56 | 从消息序列尾部反向定位最近一条主会话锚点的索引；供 toolCallsSinceUser 与 budgetReminderSent 复用同一遍历，避免两处各写一遍反向查找逻辑。 |  |
| lib/planner-budget.js | toolCallsSinceUser | L59-65 | 只统计最近一条用户或代理消息锚点之后的成功工具调用，无锚点时退回与全量口径一致。 |  |
| lib/planner-budget.js | appendSuffixBlock | L67-84 | 把文案追加到首个文本块末尾并补换行，空文案、非用户来源或已含该文案时原样返回消息。 |  |
| lib/planner-budget.js | withPlannerPromptSuffix | L86-93 | 追加探查后缀并为非结尾文本块补换行，非文本首块或单块消息时只做追加、不改动结构。 |  |
| lib/planner-budget.js | budgetNoticeText | L98-100 | 生成仅包含本轮探查预算上限次数的告知文案，不读会话状态。 |  |
| lib/planner-budget.js | withBudgetNotice | L102 | 把预算说明追加进用户消息的首个文本块，纯文案拼接，消息形状不合法时原样返回消息。 |  |
| lib/planner-budget.js | budgetReminderText | L104-108 | 按剩余次数生成提醒文案，预算不高于阈值或剩余次数不在提醒窗口内时一律返回空字符串。 |  |
| lib/planner-budget.js | budgetReminderMessage | L115-117 | 把提醒文案包成带插件自有来源标识的用户消息，规避宿主新格式的来源校验被当场拒收。 |  |
| lib/planner-budget.js | dispatchNoticeMarker | L120-122 | 派发通知去重标记：返回由子会话 id 包成的标记，用于在会话全文里判断该子代理是否已注入通知。 |  |
| lib/planner-budget.js | dispatchNoticeText | L124-128 | 组装通知文案「角色(id) 提供商:provider 模型:model 推理等级:effort」；role 非非空字符串回落「子代理」，effort 为 null 或空串显示「默认」。 |  |
| lib/planner-budget.js | dispatchNoticeMessage | L130-132 | 把通知文案包成 source.kind 固定为本插件自有 `plugin:dsh-extra-plan` 的用户消息，复用 lib/host/llm-message.js 的 userMessageOf。 |  |
| lib/planner-budget.js | userDtoContainsMarker | L134-141 | 只在单条 USER DTO 的全部 texts 中按顺序查找标记，首个匹配即返回；不决定扫描窗口。 |  |
| lib/planner-budget.js | dispatchNoticeSent | L144-151 | 派发通知去重：先把事件归一到 DTO，不设锚点扫描全部 USER DTO 的 texts，任一文本含 marker 即返回 true；非数组或无命中返回 false。 |  |
| lib/planner-budget.js | budgetReminderSent | L160-169 | 判定最近主会话人类或代理锚点之后是否已发过含标记的提醒消息；无锚点从开始扫，事件非数组或无该标记返回 false。 |  |
| lib/planner-budget.js | budgetExhaustedReason | L171-173 | 生成含已用次数、上限及落盘或申请继续探查两个分支的耗尽提示，不判定是否耗尽。 |  |
| lib/planner-budget.js | budgetExceeded | L175-177 | 预算超限判定：已用严格大于上限才为真，相等不算超限，也不负责计数增删与文案生成。 |  |
| lib/preset-sync.js | loadOfficialAgentPreset | L36-38 | 按 installAnchor 加载官方 preset adapter 并按锚点缓存，失败包成带 cause 的错误 |  |
| lib/preset-sync.js | assetReadTarget | L65-71 | 把预设资产相对路径在只读能力上下文里解析并校验为文件，返回绝对路径，越界或缺失即抛错 |  |
| lib/preset-sync.js | readAssetBytes | L73-82 | 读取预设资产文件字节，目标缺失时改抛带 label 的中文错误，其它异常原样上抛 |  |
| lib/preset-sync.js | resourceReadTarget | L84-98 | 按 kind 分流 host 或 workspace 解析资源路径并校验为文件，缺上下文或 kind 非法即抛错 |  |
| lib/preset-sync.js | readResourceBytes | L100-107 | 读取自定义资源字节，目标缺失时返回 null 而不抛错，其它异常照常上抛给调用方 |  |
| lib/preset-sync.js | contentHash | L109-126 | 对预设两个核心文件按顺序累加做 sha256 摘要，任一文件缺失返回 null 而不抛错 |  |
| lib/preset-sync.js | pluginRows | L129-141 | 按当前数组顺序深度优先展开 group 子行，非数组或非对象行跳过且不改变原数组 |  |
| lib/preset-sync.js | visit | L131-138 | 插件行遍历内部函数：跳过非对象项，遇 config 数组继续下钻递归，不做过滤也不复制行 |  |
| lib/preset-sync.js | pluginRowIds | L143-145 | 从展开后的插件行里挑出非空字符串 id 组成列表，无 id 或非字符串的行被丢弃 |  |
| lib/preset-sync.js | plainObject | L149-151 | 预设合并侧判据：确认 config、override、inherited 各层为可叠加普通映射，排除数组与空值。 |  |
| lib/preset-sync.js | effectiveRowConfig | L163-174 | 按继承配置、本轮配置与 override 三层依次合并出行生效配置，全无时返回 null |  |
| lib/preset-sync.js | validDefinitionValue | L179-181 | 直接用设置定义校验传入值是否合法，只返回布尔值，既不抛错也不做任何归一化与改写处理 |  |
| lib/preset-sync.js | resolveUnifiedConfig | L197-229 | 按当前 settings 行值解析 13 项与 gateWords；缺失/非法普通项取新默认，缺失或非法词表都回落当前资产默认并进 patch 补齐（回落原因进 diagnostics），资产自身损坏仍抛错。 |  |
| lib/preset-sync.js | restateSettingsConfig | L235-273 | 合并当前与继承配置后按 patch 重述全局设置行并整组删旧键：patch 内 13 项逐键严格校验（非法键或非法值直接抛错、不落盘），gateWords 经 validateGateWords 校验后优先采用；无 gateWords patch 时，源里存在该键则取源值、仅源值非法才回落当前资产默认，源里不存在则不补；13 项取源值中的合法项。 |  |
| lib/preset-sync.js | assertPresetDefinition | L275-290 | 校验主 definition 的身份、plugins 数组、四组及实际执行器行恰一；先于缓存。 |  |
| lib/preset-sync.js | parsePresetDefinition | L292-294 | 把 YAML 文本解析成 definition 并套用主预设契约校验，失败时向外抛错 |  |
| lib/preset-sync.js | assetDefinition | L299-304 | 读取生成的主 definition 并缓存，缓存对象视为只读，后续调用直接返回不再校验 |  |
| lib/preset-sync.js | assertRoleDefinition | L307-319 | 校验角色 definition 的 id、名称与固定首两行，不套用主预设顶层契约 |  |
| lib/preset-sync.js | roleDefinitionOf | L321-326 | 按角色 id 取对应 definition 文件解析并校验，未知角色直接抛错不兜底 |  |
| lib/preset-sync.js | assetDefinitions | L329-331 | 返回主 definition 加四个角色 definition 的有序列表，主定义在前角色在后 |  |
| lib/preset-sync.js | requireExecutorRow | L334-344 | 展开插件行，按两个执行器 ID 实际计数；恰一则返回该行，否则报出定义标识、总数及 native/PTC 分项。 |  |
| lib/preset-sync.js | roleDefinitionsWithPresentation | L347-365 | 从主 definition 的唯一执行器推断呈现模式；投影失败沿用生成物，五项装配前仍复核实际行数。 |  |
| lib/preset-sync.js | readDefinitionGateWords | L367-371 | 从 definition 的词表行取出词表并校验，缺该行或格式非法时直接抛错，不做默认兜底 |  |
| lib/preset-sync.js | projectHostRow | L374-382 | 只处理合法的 toolPresentationMode；要求执行器行恰一，重述 id/name 并去掉 config；词表独立。 |  |
| lib/preset-sync.js | cloneDefinitionWithProjection | L384-395 | 深克隆 definition，分别投影工具执行器与词表；执行器缺失或重复时严格抛错。 |  |
| lib/preset-sync.js | definitionWithProjection | L397-399 | 以资产 definition 为底克隆并套用给定投影，返回新的 definition 副本 |  |
| lib/preset-sync.js | publicConfigOf | L401-404 | 取行或配置对象的公开 config，取值非对象或取不到时一律返回空对象而不抛错，不做克隆 |  |
| lib/preset-sync.js | assertTemplateGateWords | L408-412 | 校验厂商模板文本里的 gateWords 能被解析且合法，任何不符情形都立即抛错 |  |
| lib/preset-sync.js | syncPreset | L417-442 | 核对模板词表与当前资产；完整配置仍检查唯一执行器并返回 idle；缺项生成补齐计划与投影，只有显式传 apply 才应用。 |  |
| lib/preset-sync.js | findSettingsRow | L444-447 | 只认唯一 ID 且规范名称匹配的 settings 行，重复 ID 或非规范名称不作为值源。 |  |
| lib/preset-sync.js | activeSettingsRow | L449-453 | 仅接受唯一规范 id/name 且未禁用的 settings 行，用于注册与锁内写入重查。 |  |
| lib/preset-sync.js | editSettingsConfig | L455-464 | 显式保存：通过官方 ConfigEditor 锁内核对唯一规范当前行，重述配置并保留自有非管理字段。 |  |
| lib/preset-sync.js | backfillSettings | L468-491 | 锁外先只读判断是否需要补齐；官方写锁内重查同一行和有效值，空变更或过期时写前取消。 |  |
| lib/preset-sync.js | trustedProfileContextOf | L494-497 | 优先取 ctx.profileContext，缺失时退回 ctx.get 读取，两者都不可得返回 undefined |  |
| lib/preset-sync.js | settingsValuesFromRows | L501-504 | 只读取唯一 ID 且名称为 dsh-extra-plan/settings 的全局设置行生效配置；缺失、旧别名或重复 ID 返回 undefined |  |
| lib/preset-sync.js | projectedAssetDefinition | L509-515 | 只按当前 settings 行值解析并投影 definition，不读取 raw patch 或历史声明。 |  |
| lib/preset-sync.js | structuralValue | L517-528 | 把值归一成可比对结构，函数转标记、环转占位并跳过 fiber 与 entry 键 |  |
| lib/preset-sync.js | rowStructureRecord | L530-549 | 把一行归一成 id、name、disabled 与 config 结构记录，设置行返回 undefined |  |
| lib/preset-sync.js | structuralFingerprint | L552-570 | 遍历非 settings 行生成结构指纹 JSON（跳过设置行与 fiber/entry 键，函数与环各有占位）；当前仅为对外导出，无生产消费方。 |  |
| lib/preset-sync.js | visit | L554-567 | structuralFingerprint 内部函数：展开嵌套 config 行收集结构记录，跳过非数组与无效行。 |  |
| lib/preset-sync.js | installAnchorOf | L572-575 | 取 profileContext 的 installAnchor，缺失时回退到 options 里传入的取值 |  |
| lib/preset-sync.js | mountPresetSync | L577-751 | 首挂准备并顺序交付五份预设给官方 adapter；同一 owner 的配置通知不触发替换，独立处理订阅与启用补写，返回幂等释放。 |  |
| lib/preset-sync.js | disposeAdapterHandles | L591-593 | 本 owner 的 adapter 句柄释放链，统一委托 lib/host/plugin-mount.js 的 disposePlugins（逆序释放、逐错回调、结束后重抛首个错误）。 |  |
| lib/preset-sync.js | reportSettledError | L594-601 | 上报落定设置回调的错误，上报回调自身再失败时只打印控制台告警，不阻断流程也不重抛 |  |
| lib/preset-sync.js | reportAdapterError | L602-610 | 组装 phase 与消息成诊断对象并转交错误回调，上报器自身抛错时降级为控制台告警 |  |
| lib/preset-sync.js | readRows | L611-616 | 经 port.serviceOrProperty 取 configEditor，有 configuration 函数就调用取当前配置行，否则返回空数组；不读原始 patch。 |  |
| lib/preset-sync.js | onBundleOperation | L617-634 | 只处理本 bundle 成功启用的 settled 通知，合并在途补写，不返回写入 Promise，报告结局与耗时。 |  |
| lib/preset-sync.js | snapshotOf | L635-643 | 仅向订阅路径提供当前 13 项 values 与 6 键 gateWords 快照，不写入。 |  |
| lib/preset-sync.js | enqueueSettled | L644-656 | 串行交付独立的通知快照；失败转给诊断并保留后续通知。 |  |
| lib/preset-sync.js | settledSettingsUpdate | L657-666 | 没有订阅时直接返回；有订阅才构造快照并入队，错误按通知顺序上报。 |  |
| lib/preset-sync.js | mountOfficialAdapter | L668-701 | 预检五项 ID、执行器及官方模块后依序挂载；失败只清理已获句柄，诊断 initialMount 含失败 ID，清理异常为 rollback:<id>。 |  |
| lib/preset-sync.js | initialMount | L702-712 | 读取唯一活动设置行，按合法配置或默认值准备 definition；订阅和后台补写都不阻塞挂载。 |  |
| lib/preset-sync.js | requestMount | L713-719 | 未开始注册且无在途时才请求首挂；缺活动行或预检错误等待下一次通知，注册结果不确定不自动重试。 |  |
| lib/preset-sync.js | dispose | L737-748 | 停止监听并等待在途首挂和订阅，逆序释放既有句柄且保留首错；不等待后台补写。 |  |
| lib/preset-yaml.js | loadYaml | L4-7 | 按本模块地址创建 require 并加载 js-yaml，只在模块初始化时调用一次。 |  |
| lib/preset-yaml.js | resolve | L12 | 作为 !!js 标量类型的 resolve 回调，只判断解析值是否为字符串，不做其它校验。 |  |
| lib/preset-yaml.js | construct | L13 | 作为 !!js 标量类型的构造回调，把原文包成带 __jsExpr 的对象而不执行。 |  |
| lib/preset-yaml.js | predicate | L14 | 作为 !!js 标量类型的判定回调，只认带字符串 __jsExpr 字段的对象。 |  |
| lib/preset-yaml.js | represent | L15 | 作为 !!js 标量类型的序列化回调，输出 __jsExpr 原文而不额外加引号。 |  |
| lib/preset-yaml.js | parsePresetYaml | L29-32 | 解析多文档 YAML 只取第一文档，空流返回 undefined，不抛错也不做结构校验。 |  |
| lib/preset-yaml.js | hasOwn | L34-36 | 判断对象自身是否含有指定键，用与原型链无关的自有属性检查，非对象或空值入参一律返回假。 |  |
| lib/preset-yaml.js | pathParts | L38-40 | 把点分路径拆成非空段数组，空段与连续的点被忽略，不解析转义符也不做数组下标扩展。 |  |
| lib/preset-yaml.js | readPath | L42-49 | 逐段读取对象路径上的值，任一段缺失即返回 exists 为假，不抛错也不回退默认值。 |  |
| lib/preset-yaml.js | rowsById | L52-63 | 深度优先收集指定 ID 的行对象，按对象身份去重，不生成数据路径。 |  |
| lib/preset-yaml.js | visit | L55-60 | 递归遍历数组及对象值，跳过已经访问的对象，按原顺序收集匹配行。 |  |
| lib/preset-yaml.js | resolveLocator | L65-92 | 按单个定位器解析行与叶值：零命中为 missing、多命中为 ambiguous、否则 ok。 |  |
| lib/preset-yaml.js | locatorFor | L94-99 | 取描述符的 sourceLocator，无该字段时把入参当作裸定位器原样返回，不校验形状。 |  |
| lib/preset-yaml.js | aliasesFor | L101-106 | 取描述符的别名定位器数组，缺该字段或不是数组时一律返回空数组，不回退到主定位器。 |  |
| lib/preset-yaml.js | resolveSetting | L115-128 | 依次试主定位器与别名定位器，多命中或任一歧义即判 ambiguous，全空判 missing。 |  |
| lib/preset-yaml.js | resolveTemplateSettingDefault | L130-152 | 从模板解析单项默认值并校验归一，缺描述符、YAML 解析失败、定位或校验失败均抛错；非法值提示实际类型或整数范围，不回退默认。 |  |
| lib/preset-yaml.js | captureRowSettings | L163-179 | 按权威 settings 行捕获各设置并附 rowPresent 标志，只认规范 name 的行。 |  |
| lib/preset-yaml.js | findPluginsRow | L182-193 | 在插件行中按 id 深度优先查子行，含 group 行子行数组，未命中返回 null。 |  |
| lib/preset-yaml.js | inlineCommentIndex | L196-214 | 在引号态之外找行内注释起点，引号内的井号不算注释，未找到时返回 -1 而不抛错。 |  |
| lib/preset-yaml.js | lineIndent | L216-219 | 量出行首空格的个数作为缩进量，只认空格字符，制表符与其它空白字符一律不计入其中。 |  |
| lib/preset-yaml.js | withoutCr | L221-223 | 只去掉行尾的一个回车符，没有回车时原样返回同一字符串，不处理行中间出现的回车符。 |  |
| lib/preset-yaml.js | parseRowId | L225-237 | 从行里解出行 id 标量，支持单双引号与行内注释，非 id 行返回 null 不抛错。 |  |
| lib/preset-yaml.js | parseMapKey | L239-243 | 解出映射行的键名与缩进，列表项行或非键行返回 null，遇到引号包裹的键也不展开。 |  |
| lib/preset-yaml.js | rowEnd | L245-253 | 找出某个行块的结束下标，跳过空行与注释行，遇到首个同级或更浅缩进的非空行即停止。 |  |
| lib/preset-yaml.js | findDirectKey | L255-273 | 在行块内找指定键的直接子行下标，层级不符或未命中均返回 null，不做模糊匹配。 |  |
| lib/preset-yaml.js | textPathLine | L275-287 | 按点分路径逐层下钻查找文本行下标，任一层缺失即返回 null，不回头猜测近似行。 |  |
| lib/preset-yaml.js | findTextLocatorMatches | L289-305 | 在原文里按定位器查找行匹配，返回每项的行起止与叶行下标，无匹配时返回空数组不抛错。 |  |
| lib/run-code-scanner.js | isIdentifierStart | L4 | 判断单字符能否作为标识符首字符，仅接受 ASCII 字母、下划线、美元符，其余一律返回假 |  |
| lib/run-code-scanner.js | isIdentifierPart | L5 | 判断单字符能否作为标识符后续字符，在首字符集基础上额外接受十进制数字，其它字符返回假 |  |
| lib/run-code-scanner.js | maskCodeLiteralsAndComments | L7-198 | 把代码里的字符串、模板、正则与注释按原长度抹成空格，保留全部 JavaScript 行结束字符及 UTF-16 偏移，不改变其它字符 |  |
| lib/run-code-scanner.js | blank | L16-20 | 把区间内字符抹为空格但跳过换行与回车，用于遮蔽字面量而不破坏原有行结构与行号对应 |  |
| lib/run-code-scanner.js | scanString | L21-32 | 从起始引号扫到配对收尾引号，正确处理反斜杠转义，未闭合或到文本末尾则返回文本长度 |  |
| lib/run-code-scanner.js | scanRegex | L33-53 | 扫描正则字面量：跳过字符类内的斜杠，遇换行即止，收尾一并吃掉后续修饰符字母与标志 |  |
| lib/run-code-scanner.js | scanTemplate | L54-70 | 扫描模板字符串：遇反引号收尾，遇美元花括号插值则递归扫描内部代码块，返回结束位置 |  |
| lib/run-code-scanner.js | scanCode | L71-195 | 主扫描循环：区分块与对象字面量、推断正则起点，遇字符串模板正则与注释即遮蔽后前进 |  |
| lib/run-code-scanner.js | sliceBalancedArgs | L204-220 | 自调用左括号配平圆括号、方括号与花括号取参数切片，返回闭括号位置与未遮蔽的参数字面原文 |  |
| lib/run-code-scanner.js | skipWhitespace | L222-226 | 两个扫描入口及工具名解析共用的空白跳过器，返回首个非空白字符下标，只用于定位不改动传入文本 |  |
| lib/run-code-scanner.js | bracketEndOf | L228-238 | 两个扫描入口共用的方括号配平，返回配对右括号下标；未闭合返回 -1 |  |
| lib/run-code-scanner.js | readRunCodeBracketLiteral | L241-257 | 按遮蔽后的方括号配平并回读原始单引号或双引号键；跳过键前后注释，返回闭合位置和可确认的字面量。 |  |
| lib/run-code-scanner.js | skipRunCodeTrivia | L259-277 | 跳过空白和块或行注释，保留 UTF-16 原始位置；未闭合的块注释结束于文本末尾。 |  |
| lib/run-code-scanner.js | isStaticToolKey | L279 | 确认字面量键符合扫描器既有工具名字符集，不改变动态访问分类。 |  |
| lib/run-code-scanner.js | hasDynamicRunCodeAccess | L282-301 | 判断代码里是否存在无法静态解析的工具下标访问，静态调用内的访问仍继续扫描不提前返回假 |  |
| lib/run-code-scanner.js | collectRunCodeSites | L303-344 | 收集全部工具取用调用点，输出调用起止、括号内参数原文与可静态解析的工具名，顺序按出现先后 |  |
| lib/run-code-static.js | runCodeTextOf | L24-30 | 从执行参数里取 run_code 的 code 文本，非字符串一律返回空串而不抛错 |  |
| lib/run-code-static.js | collectStaticRiskModules | L43-59 | 在遮蔽文本中定位原有模块引用形式，只在已定位的原始字面量位置读取模块名。 |  |
| lib/run-code-static.js | readModule | L47-51 | 读取对应的原始带引号模块名；直接 require 还核验闭合括号。 |  |
| lib/run-code-static.js | collectMutationHints | L61-64 | 合并遮蔽文本的方法名命中与模块来源命中，按既有 ID 顺序去重。 |  |
| lib/run-code-static.js | codeMutationHints | L67-70 | 不执行脚本；识别既有方法名和静态模块来源特征，忽略普通说明文字并保持提示顺序。 |  |
| lib/run-code-static.js | parseStaticLiteral | L74-200 | 一次解析并校验安全 JSON/JS 字面量子集；完整消费才返回值，失败保留原有失败形状。 |  |
| lib/run-code-static.js | fail | L79 | 字面量解析失败时抛出固定的 not a static literal 错误，由外层统一收敛为解析失败结果 |  |
| lib/run-code-static.js | skipWhitespace | L80-82 | 解析器内的辅助闭包：把游标下标前移跳过空白字符，到源串末尾即停，不返回新下标也不报错 |  |
| lib/run-code-static.js | isIdentifierChar | L83 | 判断字符是否可作标识符后续字符，字母数字下划线与美元符为真，未定义字符判假，用于边界判定 |  |
| lib/run-code-static.js | parseString | L85-125 | 解析单双引号字符串字面量并还原常见转义，遇换行、未闭合或非法转义立即抛出失败，不返回半成品 |  |
| lib/run-code-static.js | parseValue | L127-190 | 递归解析字面量值：对象、数组、字符串、布尔、空值与数字，并拦截原型污染键和重复键 |  |
| lib/run-code-static.js | createRunCodeStatic | L202-341 | 装配 run_code 静态预审闭包：拆解、独立容错、调用点与子调用识别和次数上限共用一套纯函数 |  |
| lib/run-code-static.js | decomposeRunCode | L214-252 | 当前脚本只拆根级去重成员并标记动态访问；已识别但参数不可解析时保留原文，保留名不展开 |  |
| lib/run-code-static.js | addMember | L221-230 | 按调用名称与参数序列化拼成去重键后追加成员，同名同参合并去重，同名不同参分别保留为两条 |  |
| lib/run-code-static.js | markRange | L231-233 | 在占用位图上把已识别调用点覆盖的字符区间逐位标记为已占用，供后续裸写扫描跳过这些文本 |  |
| lib/run-code-static.js | runCodeCatchGateReason | L257-305 | 只扫描当前脚本的容错闸门：根调用点达两个且未逐个独立 try/catch 时返回拒绝文案，单调用豁免 |  |
| lib/run-code-static.js | within | L266 | 判断调用点起始位置是否落在给定起止区间内，供 try 块内调用点归属与保护计数使用，含两端 |  |
| lib/run-code-static.js | runCodeSiteCount | L308-313 | 统计当前脚本文本的工具调用点数，不递归参数中的子脚本；能计数不代表工具可执行 |  |
| lib/run-code-static.js | isRunCodeSubCall | L319-324 | 判定执行是否为子调用：带 sub 标记或有 parent 即为真，直呼与根调用为假 |  |
| lib/run-code-static.js | runCodeDispatchCapText | L327-329 | 生成子调用超上限的固定告警文案，含实例 ID、实际计数与额度上限三项，供运行时与纯函数共用 |  |
| lib/runtime-diagnostics.js | resolveAbsoluteLogTarget | L9-16 | 绝对诊断路径先按宿主根解析再按工作区根解析；皆失败时优先报告已有授权根的拒绝原因 |  |
| lib/runtime-diagnostics.js | diagnosticPreparationError | L18-35 | 保留准备失败阶段、原因码和 cause；警告文案不拼接原始路径、堆栈或错误正文 |  |
| lib/runtime-diagnostics.js | createRuntimeDiagnostics | L38-123 | 经入口模块实例装配，显式注入路径事实和默认文件名；不缓存路径上下文，回合错误告警位随此实例共享 |  |
| lib/runtime-diagnostics.js | diagnosticTargetOf | L50-69 | 选择诊断落点：裸文件名优先宿主根，仅根事实缺失可回退工作区，非法或冲突则拒绝；相对路径走工作区，绝对路径先宿主后工作区 |  |
| lib/runtime-diagnostics.js | prepareDiagnosticPath | L71-94 | 依次解析目标、预检父目录、建目录及预检文件目标；默认失败返回空串，显式取因且非缺根时抛分阶段错误 |  |
| lib/runtime-diagnostics.js | appendDiagnostic | L96-101 | 以 UTF-8 同步追加一行 JSONL；转发显式取因选项，默认准备失败返回假，序列化与追加异常仍传播 |  |
| lib/runtime-diagnostics.js | recordAgentError | L103-120 | 同步追加 agent/error 回合错误及其 cause 链；失败吞错，按准备原因每个入口模块实例最多告警一次 | 与 recordRequestError 同诊断模式 |
| lib/runtime-lifecycle.js | createRuntimeLifecycle | L10-144 | 按 apply 建立运行时生命周期，集中工具注册、prober 认领与 run_code 拒绝记录；除 dispatchNotices 可经 options.dispatchNotices 注入进程级共享 Map（未传仍每次新建）外，其余状态不跨实例共享。 |  |
| lib/runtime-lifecycle.js | toolNamesFor | L33-42 | 按相位与角色产出该 agent 此刻应见的插件工具名集：仅当锚定判据为真（`bootstrapOn && isBootstrapPhase && (isPlannerChild 或 !isChild(live delegation))`，与 `isAnchoredContextGate` 同源，仅 A=1 且 bootstrapOn 的 main/planner）才返回空数组 `[]`；否则按角色给名单：`save_plan`/`edit_plan_draft` 给规划者或非子代理，`save_probe` 给非子代理或已认领/精确 prober，`extra_plan_gate` 只给非子代理。 |  |
| lib/runtime-lifecycle.js | applyToolSubset | L47-54 | 把 toolNamesFor 的结果写入该 agent 的名字集，失败只 warn 不向钩子抛出。 |  |
| lib/runtime-lifecycle.js | probePresetStateOf | L57-65 | 单次读取原始预设，区分精确探查者、明确其他角色、缺失字符串身份和读取异常 |  |
| lib/runtime-lifecycle.js | probeClaimFor | L67-85 | 精确 prober 直接放行；明确非探查者及身份读取异常不补认领；缺失身份才查 sticky 或按同父名额和无写工具条件首次扣减。 |  |
| lib/runtime-lifecycle.js | recordProbeClaim | L87-89 | 为父会话累加待认领探查配额，配额留在 per-apply 映射，父实例写入子实例读不到。 |  |
| lib/runtime-lifecycle.js | noteRunCodeSubCall | L91-98 | 按 rootCallId 累计 run_code 子调用并返回 null，超上限或 id 为空直接返回超限文案。 |  |
| lib/runtime-lifecycle.js | recordRunCodeDeny | L100-114 | 记录 run_code 子调用的拒绝原因，非子调用、原因为空或缺会话 id 时静默跳过。 |  |
| lib/runtime-lifecycle.js | takeRunCodeDenyRecords | L116-124 | 取出并移除某 root 的拒绝原因集合，会话或 root 无记录时返回 undefined 不抛错。 |  |
| lib/runtime-lifecycle.js | disposeSession | L126-134 | 会话结束时清掉该会话的全部计数与记录映射，只清内存表，不触碰持久化数据与其它会话。 |  |
| lib/runtime-lifecycle.js | pendingProbeCount | L142 | 读取会话剩余待认领探查配额数，无记录时返回 0 而不是 undefined，也不抛错。 |  |
| lib/runtime-static.js | errorCodeOf | L3-5 | 取错误对象上的字符串 code，非对象或 code 非字符串一律返回空串；纯函数，不含业务判定。 |  |
| lib/runtime-static.js | errorText | L7-9 | 把任意异常收敛成可读文本：Error 取 message，其它值直接 String 转换，不抛错也不返回空；usage-ledger 以 import { errorText as errorMessageOf } 别名复用 |  |
| lib/runtime-static.js | causeChainOf | L11-23 | 沿 cause 链最多取指定层数的 name、message 与 code；字符串层保留为 message，消息前 400 字符单元。 |  |
| lib/save-contract.js | sanitizeTaskName | L4-12 | 净化任务短名：接受 ASCII 字母数字、下划线、连字符和 U+4E00–U+9FFF；其余字符折为连字符。按短名合同限长、去首尾连字符，非字符串返回空串。 |  |
| lib/save-contract.js | timestampOf | L15-18 | 把 Date 格式化为本地秒级时间戳文本，仅供内部拼接，不做时区换算与同秒唯一承诺。 |  |
| lib/save-contract.js | pad | L16 | 时间戳拼接用的两位补零本地闭包，不导出、不校验入参，超出两位时按原值输出不做截断。 |  |
| lib/save-contract.js | timestamp | L20-22 | 返回当前本地时间戳文本（秒粒度），不承诺同秒唯一，唯一性交由工件 base 负责。 |  |
| lib/save-contract.js | stampBackupDir | L26-35 | 备份目录时间戳补齐：只在转正落盘时调用，把本地时间戳以连字符追加到 dir 并回填 stamp 后返回补齐结果；入参非对象返回空串，dir 为空原样返回，stamp 已存在即幂等不再改动。 |  |
| lib/save-contract.js | sessionTagOf | L39-41 | 取会话 id 去掉分隔符后的前 8 位字母数字作标识段，id 非字符串时返回空串。 |  |
| lib/save-contract.js | saveArtifactBase | L47-62 | 工件 base 唯一真源：任务短名、会话段、毫秒时间、进程号与进程内序号拼接，同毫秒也不碰撞。 |  |
| lib/save-contract.js | specDraftHeader | L86-88 | 以 base 和卷别构造待修区固定首标记。 |  |
| lib/save-contract.js | encodeSpecDraft | L90-97 | 在方案卷封存可序列化原值，验收卷只保存编辑说明。 |  |
| lib/save-contract.js | readSpecDraftPair | L100-115 | 按固定首尾、base 与卷别区分普通正文、合法待修区、错配或封装损坏。 |  |
| lib/save-contract.js | isTag | L103 | 识别预留的待修区标记行。 |  |
| lib/save-contract.js | summaryList | L117-119 | 把数组字段拼成顿号分隔文本，非数组或空数组返回空串，元素统一字符串化且不做转义。 |  |
| lib/save-contract.js | summaryBool | L121-123 | 只有严格等于 true 才输出「是」，其余含真值型字符串与数字一律输出「否」，不抛错。 |  |
| lib/save-contract.js | formatSavePlanSummary | L126-181 | 把保存摘要渲染成确定性派遣正文，逐任务、逐检查分行输出，不写本次生成的落盘路径。 |  |
| lib/save-contract.js | renderSavePlan | L188-191 | 把落盘路径列表包成 ContentBlock 文本块，缺失或非数组按空列表处理，绝不返回裸字符串。 |  |
| lib/save-contract.js | renderProbeMarkdown | L228-269 | 渲染探查线索或证据报告 Markdown；证据卷首说明含空格引用方式，第五节仅证据模式追加。 |  |
| lib/save-contract.js | trimProbeEvidenceDecor | L296-307 | 由外向内反复剥除成对的外层装饰符号，单侧装饰一律保留，避免误删路径文件名的首尾字符。 |  |
| lib/save-contract.js | extractProbeEvidenceRefs | L308-324 | 从证据标记提取单反引号包裹的含空格路径或旧裸路径/列表，按出现顺序去重。 |  |
| lib/save-contract.js | renderSaveProbe | L328-333 | 把探查落盘路径投影为单个文本块；证据模式的可界定含空格路径用单反引号包裹，结构化路径不变。 |  |
| lib/save-persistence.js | fsOpsOf | L10-13 | 合并注入的 fs 操作与默认实现；入参非对象时直接返回冻结的默认操作集，供测试注入隔离。 |  |
| lib/save-persistence.js | policyOf | L15-17 | 把可选策略参数规整为对象，非对象入参返回空对象，避免调用方到处判空与取属性报错。 |  |
| lib/save-persistence.js | authorizeDirectory | L19-23 | 无路径上下文时返回 null；有则解析工作区目录并以任意类型准备写目标，越界即抛错。 |  |
| lib/save-persistence.js | authorizeFile | L25-29 | 无路径上下文时返回 null；有则准备文件写目标，允许目标不存在，越界或非法路径抛错。 |  |
| lib/save-persistence.js | cleanupCreated | L31-42 | 逐个授权并删除本次创建的文件，逐项收集失败为路径加原因文本，不中断整次清理流程。 |  |
| lib/save-persistence.js | commitError | L44-50 | 把失败阶段、原始错误与清理失败明细合成一个带 cause 的错误，用于上报提交失败。 |  |
| lib/save-persistence.js | atomicCommit | L55-105 | 单次提交：建目录、逐个写临时文件、逐个检查并顺序发布；失败只清理本次临时与已发布件。 |  |
| lib/save-persistence.js | replaceError | L107-112 | atomicReplace 专用错误包装：用 cause 保留原始错误，消息标出失败阶段，并分列恢复失败与临时清理失败 |  |
| lib/save-persistence.js | sameFile | L114-117 | 比较两次 bigint stat 的 dev 与 inode，确认文件仍是本轮自己写入的那个；任一侧非普通文件、ino 为 0 或身份不一致都判否，供回滚与清理前自卫。 |  |
| lib/save-persistence.js | stagePairFile | L119-132 | 成对覆盖的临时文件落盘：wx 独占创建、先登记路径再记 bigint stat 身份、随后写正文；写入失败不吞原始错误，关闭句柄异常仅在未失败时抛。 |  |
| lib/save-persistence.js | atomicReplace | L135-223 | 覆盖语义落盘：成对覆盖先保留原字节或缺席状态；普通失败时只恢复能确认由本轮发布的目标，并分列恢复和清理失败。单文件覆盖语义不变；不承诺崩溃或跨进程原子性 |  |
| lib/save-plan-markdown-parser.js | newFileRecord | L69-71 | 解析期新建文件记录，保存路径、角色、操作、源编码与修改点容器，当前修改点初始为空以约束字段顺序。 |  |
| lib/save-plan-markdown-parser.js | newTask | L73-85 | 按任务编号与标题创建任务结构，一次性预置全部字段数组与空文件集合，供解析器逐行填充。 |  |
| lib/save-plan-markdown-parser.js | newBackup | L87-92 | 解析期新建备份文件块记录：记下块首行行号，预置备份目录与备份文件两个容器并各配一个空集合供去重，供解析器逐行填充。 |  |
| lib/save-plan-markdown-parser.js | newClosure | L94-105 | 创建收尾块结构，携带收尾文件、收尾依赖与动作容器及空文件集合，并记录块首行行号。 |  |
| lib/save-plan-markdown-parser.js | newCheck | L108-114 | 创建检查块结构，预置验收组、取证方式、工作目录与覆盖标记，供验收侧校验与汇总复用。 |  |
| lib/save-plan-markdown-parser.js | newGlobal | L116-118 | 创建全局验收块结构，只含期望、禁止与正式验收引用容器，不带任务级文件与修改点字段。 |  |
| lib/save-plan-markdown-parser.js | normalizeText | L120-122 | 把输入文本统一成 LF 换行，非字符串一律归一为空串，避免跨平台换行符导致切分错行。 |  |
| lib/save-plan-markdown-parser.js | fieldOf | L124-129 | 按字段前缀表匹配行首标签，命中时返回键名、中文标签与去空白后的值，未命中返回 null。 |  |
| lib/save-plan-markdown-parser.js | headingCandidate | L134-148 | 按正则识别任务、检查、收尾与全局验收标题，格式写错的候选标题单独归类，全不匹配返回 null。 |  |
| lib/save-plan-markdown-parser.js | pushEmptyFieldDiagnostic | L150-154 | 仅在字段值为空时生成结构字段不能为空的诊断，非空则返回 undefined 由调用方自行跳过。 |  |
| lib/save-plan-markdown-parser.js | parseTaskDocument | L164-453 | 以具名阶段逐行解析双卷；候选标题先关闭前一块，错误标题不打开新块；按字符与长度跳过顶层围栏，收集实际语法行与检查字段行，并为方案文件记录累积源编码。 |  |
| lib/save-plan-markdown-parser.js | flush | L181-189 | 把当前结构块按类型归入任务、检查、收尾或全局列表并清空游标，遇到新标题前必先调用。 |  |
| lib/save-plan-markdown-parser.js | report | L191-194 | parseTaskDocument 内的诊断出口：把字段名、取值、消息、纠正模板与行号交给 makeDiagnostic 后压入 diagnostics，仅任务块带任务编号。 |  |
| lib/save-plan-markdown-parser.js | pushField | L196-206 | 把字段值追加到所属结构块的同名数组，值为空时顺带压入一条空字段诊断后继续解析剩余行。 |  |
| lib/save-plan-markdown-parser.js | requireFile | L208-212 | 要求文件级字段紧跟主文件、关联文件或收尾文件之后，否则记诊断并返回 null 表示缺失。 |  |
| lib/save-plan-markdown-parser.js | requirePoint | L214-220 | 要求定位字段之前已声明对应修改点，缺失时报错并返回 null，避免字段挂到错误的层级。 |  |
| lib/save-plan-markdown-parser.js | wrongHeading | L258 | 以空任务编号记录标题错位诊断，只携带文档名与原始行文本，不中断后续逐行解析流程。 |  |
| lib/save-plan-model-summary.js | isModelSpec | L9-14 | 判定入参是否为 normalizeSpec 产物：有 tasks/checks 数组且不带解析产物必有的 isPlan，用于区分 model 与解析结果。 |  |
| lib/save-plan-model-summary.js | parsedText | L18-20 | 单行化口径与渲染层 textOf 一致：换行压成空格再 trim，保证 model 摘要与「渲染两卷后解析」等价。 |  |
| lib/save-plan-model-summary.js | parsedTextList | L22-24 | 对数组逐项套用同一单行化口径；非数组返回空列表。 |  |
| lib/save-plan-model-summary.js | parsedOperationLabel | L26-29 | 把模型里的操作名映射为渲染用中文标签，未知操作返回空串。 |  |
| lib/save-plan-model-summary.js | adaptModelFileRecords | L32-69 | 按渲染口径重建文件记录：角色决定主/关联/收尾字段，操作决定是否带定位、锚点、生成来源与产物；方案 modify 文件把 encoding 收进源编码容器，其余留空。 |  |
| lib/save-plan-model-summary.js | fileKeysOfRecords | L71-73 | 抽文件记录的归一化路径键集合，与解析侧 fileKeys 同口径。 |  |
| lib/save-plan-model-summary.js | fileSetOfRecords | L75-77 | 抽文件记录的原始路径集合，与解析侧 fileSet 同口径。 |  |
| lib/save-plan-model-summary.js | splitMainAndRelated | L79-87 | 按角色把文件记录拆成主文件与关联文件两个路径列表，收尾不计入。 |  |
| lib/save-plan-model-summary.js | taskRefText | L90-92 | 按渲染口径把依赖 id 升序写成 [任务N] 列表，空列表写「无」。 |  |
| lib/save-plan-model-summary.js | resourceFieldsOf | L95-99 | 按渲染口径生成独占资源字段：空串不出行，出现恰好一条，再用 parseResources 取回 id。 |  |
| lib/save-plan-model-summary.js | formalAcceptanceOf | L102-105 | 把模型里已解析的验收标签拼成「[检查N]、[检查M]」文本，再交 parseCheckRefs 取回 id。 |  |
| lib/save-plan-model-summary.js | adaptModelToParsed | L109-294 | 把 normalizeSpec 的 model 适配成方案卷与验收卷两份解析形状：任务、检查覆盖位、收尾依赖与全局验收按解析器字段名重建。 |  |
| lib/save-plan-model-summary.js | attachCoverage | L201-209 | 按 validateChecks 同口径挂检查覆盖：任务引用记覆盖任务 id，收尾与全局引用置对应覆盖位。 |  |
| lib/save-plan-model-summary.js | bindSummaryBuilder | L299-301 | 接收并保存 save-plan-validation.js 注入的唯一汇总本体，非函数时置空。 |  |
| lib/save-plan-model-summary.js | buildSummaryFromModel | L304-308 | 模型直通摘要入口：先适配成解析形状，再交由注入的同一份 buildSummary 生成本次摘要。 |  |
| lib/save-plan-render.js | textOf | L9-11 | 渲染侧的文本单行化：null/undefined 变空串，其它值 String 后把换行与回车压成空格并 trim，保证每个字段恰落一行。 |  |
| lib/save-plan-render.js | listOf | L13-15 | 取数组本身，非数组一律当空数组返回，让渲染器遍历时无需判空，也不校验元素类型。 |  |
| lib/save-plan-render.js | objectList | L18-20 | 在 listOf 基础上滤掉 null 与非对象条目，只留 object，保证渲染器对任何 normalize 输出都不抛错。 |  |
| lib/save-plan-render.js | renderBackupBlock | L23-32 | 向渲染行缓冲追加备份文件块：目录与文件清单都齐全时才输出块标题、目录行并逐条列备份文件；backup 非对象、目录为空或清单为空时原样返回入参行，不抛错。 |  |
| lib/save-plan-render.js | fileLabel | L34-38 | 把文件角色译成解析器认的中文标签：main 主文件、related 关联文件，其余角色一律落到收尾文件。 |  |
| lib/save-plan-render.js | operationLabel | L40-42 | 按操作名查 OPERATION_LABELS 取中文标签，未登记的操作返回空串，不抛错也不回退成原值。 |  |
| lib/save-plan-render.js | taskRefList | L45-50 | 把依赖任务编号转数字后升序排，逐项拼成 [任务N] 用顿号连接；列表为空时返回「无」而不是空串。 |  |
| lib/save-plan-render.js | acceptanceLabels | L53-57 | 取正式验收的检查标签：入参本身是数组原样返回，是带 labels 数组的对象取 labels，其余返回空数组，不做 id 解析。 |  |
| lib/save-plan-render.js | checkRefList | L59-63 | 把检查标签逐项转成字符串后用顿号拼成一行，空列表返回空串（不写「无」），供正式验收字段落行。 |  |
| lib/save-plan-render.js | acceptanceOf | L65-67 | 取修改点的 acceptance 对象，缺失或不是对象时返回空对象，让后读 location 与 expectations 不抛错。 |  |
| lib/save-plan-render.js | renderPlanFileBlocks | L71-91 | 往方案行缓冲追加文件块：文件角色、文件操作；modify 在修改点前落源编码，每个修改点写修改点编号，仅 modify 落修改位置与锚点，generate 落来源/命令/产物，每点最后落动作行（收尾块名「收尾动作」否则「修改」）。 |  |
| lib/save-plan-render.js | renderChecklistFileBlocks | L94-105 | 往验收行缓冲追加文件块：文件角色、文件操作，逐点落对应修改点编号、验收定位与每条期望，字段序与解析器验收块一致。 |  |
| lib/save-plan-render.js | renderPlanMarkdown | L107-134 | 把中间模型渲染成方案工件正文：卷首派遣说明与备份块、逐任务标题与文件块（含回填后的修改位置）、执行组/依赖/依赖理由/分组理由、自检与独占资源，以及收尾块；全局验收块只在验收卷渲染；不读盘、不校验、不做行号反查。 |  |
| lib/save-plan-render.js | renderChecklistOwnerBody | L136-142 | 为任务或收尾依次追加整块期望、文件块、禁止与正式验收引用；整体期望置于文件块之前，不归入最后一个修改点。 |  |
| lib/save-plan-render.js | renderChecklistMarkdown | L144-179 | 把同一中间模型渲染成验收工件正文：任务级与点级期望分别落行、禁止、正式验收引用、收尾级期望与检查/全局块；任务级与收尾级期望必须显式渲染，否则合同校验必失败。 |  |
| lib/save-plan-shared-checks.js | isPlaceholderAnchor | L15-17 | 判断锚点是否只是整个文件、相关逻辑、执行时再找、待确认、待定、占位、TODO/TBD、省略号这类空泛写法，命中即不可用；全串锚定、去首尾空白。 |  |
| lib/save-plan-shared-checks.js | isAcceptancePlaceholder | L19-22 | 先剥掉尾部标点，再判断验收定位是否只是同方案、同上、同前、按方案、见方案、纯 M 编号、略/从略/略过或省略号这类占位写法；全串锚定。 |  |
| lib/save-plan-shared-checks.js | parseLineRange | L24-32 | 按指定格式解析行号端点；格式不符、非安全正整数或倒序返回 null。 |  |
| lib/save-plan-shared-checks.js | parseLocation | L34-36 | 解析修改位置的 L 行号写法，单点与起止区间都认；端点非安全正整数或倒序时返回 null 不抛错。 |  |
| lib/save-plan-shared-checks.js | parseAnchorRange | L38-40 | 解析 modify 的修改范围输入（宽松：首端 L 可省、止端可带 L），与严格修改位置 parseLocation 共用数值校验；spec 层另要求起止两端并归一化回填。 |  |
| lib/save-plan-shared-checks.js | pointIdentity | L42-44 | 取修改点编号文本，修改点缺失或编号为空时返回空串，避免集合比较与正则校验抛错。 |  |
| lib/save-plan-shared-checks.js | isMarkdownWrapped | L46-57 | 判断路径是否被反引号、成对括号与引号、加粗/斜体或 Markdown 链接包裹，用于拒绝 Markdown 化路径。 |  |
| lib/save-plan-shared-checks.js | pathSegmentIssue | L59-64 | 纯字符串路径段检查：先拒绝空段，再拒绝点段，合法返回 null。 |  |
| lib/save-plan-shared-checks.js | pathIssue | L66-78 | 校验工作区相对路径：空值、行号拼入、盘符、绝对路径、反斜杠、尾斜杠、空段、点段与 Markdown 包裹各返回文案，合法返回 null。 |  |
| lib/save-plan-shared-checks.js | isWindowsPlatform | L80-83 | 判断是否按 Windows 路径规则处理：显式 options.platform 字符串优先判定 win32，否则回退当前进程平台。 |  |
| lib/save-plan-shared-checks.js | isLocalAbsoluteFilePath | L85-90 | 判断是否为当前平台的本机明确绝对文件路径：Windows 认盘符后接正反斜杠，其他平台认单个正斜杠开头；UNC、盘符相对、非字符串或空串不算。 |  |
| lib/save-plan-shared-checks.js | referencePathIssue | L92-131 | 校验方案引用的路径词法：拒绝空串、控制字符、拼接行号、Markdown 包裹、环境变量字面量、家目录、UNC/网络路径与协议 URI；按平台接受工作区相对路径或本机明确绝对路径，并拒绝盘符相对、错误绝对形式、尾斜杠、空段与点段。合法返回 null，只做词法判断不读盘。 |  |
| lib/save-plan-shared-checks.js | canonicalEncodingOf | L133-140 | 规范化源编码标签：仅接受非空字符串，交给 TextDecoder 校验并返回其规范编码名；空值、非字符串、运行时不支持或非法的标签返回 null。 |  |
| lib/save-plan-shared-checks.js | workdirIssue | L142-146 | 按目标平台校验工作目录词法，允许单点、本地根目录和段内字面美元字符；目录以外的路径规则不放宽。 |  |
| lib/save-plan-shared-checks.js | platformIsCaseInsensitive | L148-152 | 判定路径比较是否忽略大小写：优先取显式 platform 或 caseInsensitive，缺省回退当前进程平台。 |  |
| lib/save-plan-shared-checks.js | pathKey | L154-157 | 把路径统一成正斜杠，大小写不敏感平台再转小写，作为文件集合去重与跨文档比对的键。 |  |
| lib/save-plan-shared-checks.js | workdirKey | L159-164 | 有明确工作区根时按目标平台归一相对与绝对目录身份；无根不预设相对基准。 |  |
| lib/save-plan-shared-checks.js | parseDependencies | L166-175 | 解析依赖字段：写「无」得空列表，否则必须是 [任务N] 列表且不得重复，问题以文案返回不抛错。 |  |
| lib/save-plan-shared-checks.js | parseResources | L177-185 | 解析独占资源为逗号分隔的稳定标识：「无」得空列表，空项、含「无」项或重复项返回问题文案。 |  |
| lib/save-plan-shared-checks.js | parseCheckRefs | L187-195 | 解析正式验收引用为 [检查N] 列表：空值、非法写法与重复检查编号各返回问题文案。 |  |
| lib/save-plan-spec.js | isPlainObject | L35-37 | 判断取值为对象且既非 null 也不是数组，作为 spec 各层结构的形状闸门，不区分普通对象与类实例。 |  |
| lib/save-plan-spec.js | textOf | L39-41 | spec 侧的文本取值：只认字符串并 trim，非字符串一律返回空串（不 String 化数字），好让类型错误落到各自的非空诊断上。 |  |
| lib/save-plan-spec.js | textList | L44-64 | 把 spec 里的字符串数组逐项 trim 收集；整体非数组、条目非字符串或为空串都向 report 报诊断并跳过，不静默吞用户输入。 |  |
| lib/save-plan-spec.js | findCycle | L67-95 | 在给定节点集与邻接函数上做深度优先找环，返回首尾同点的节点序列，无环返回 null；边指向集合外节点直接忽略。 |  |
| lib/save-plan-spec.js | visit | L72-90 | findCycle 的递归访问器：灰白黑三色沿边下探，撞回灰节点即从栈中截出环并终止，走完置黑弹栈，找到环后逐层提前返回。 |  |
| lib/save-plan-spec.js | normalizePoint | L239-294 | 规范化单个修改点：按文件操作校验动作、锚点与行号范围，非 modify 清空锚点与范围，generate 收来源/命令/产物，验收定位与期望缺一即报诊断；行号范围不符只报字段路径与格式要求，不回显模型原始字符串。 |  |
| lib/save-plan-spec.js | normalizeFile | L296-336 | 规范化单个文件：校验路径与操作合法性；modify 必填受支持的 encoding 并规范化为 TextDecoder 编码名，缺值、非法标签或给其他操作填 encoding 都报字段路径诊断；逐点调 normalizePoint，按顺序派生 M1、M2 编号；非 modify 操作强制恰一个修改点；非法操作只报字段路径与可选值要求，不回显模型原始字符串。 |  |
| lib/save-plan-spec.js | normalizeFiles | L338-351 | 逐项规范化文件数组并按位置派角色：收尾卷统一 closure，任务卷首个 main、其余 related；非数组或缺失报诊断后返回空数组。 |  |
| lib/save-plan-spec.js | unknownSpecDiagnosticOf | L359-361 | 按诊断数组和索引读取未知字段的内部父路径与字面键。 |  |
| lib/save-plan-spec.js | specFailureFactsOf | L364-366 | 读取规范化阶段的模型级旁路事实：按文件记录序号返回路径词法、点位语法、生成来源词法/自指与重复路径记录对；无记录时返回共享空账本，不写入公开 model。 |  |
| lib/save-plan-spec.js | finalizeSpecFailureFacts | L369-411 | 把规范化收集的对象引用事实落成序号账本：先按任务卷、收尾卷顺序为文件记录及其点位登记序号，再归并为每记录的路径词法、点位语法、生成来源事实与重复路径记录对。 |  |
| lib/save-plan-spec.js | registerFile | L373-381 | finalizeSpecFailureFacts 的内部登记闭包：为单个文件对象分配递增记录序号，并把其对象引用与各点位 id、下标登记到 WeakMap，供后续事实定位到记录。 |  |
| lib/save-plan-spec.js | reportModificationRangeOverlaps | L414-446 | 同一任务同一文件的 modify 点位按已解析修改范围两两比较，相交即报可修诊断（指明两点编号与首个相交行）；不要求升序、不跨任务，收尾文件同样受检。 |  |
| lib/save-plan-spec.js | normalizeSpec | L448-943 | 前置判任务上限并规范化结构化输入、编排与检查引用，错误以字段路径返回；spec 结构诊断不回显模型提交的原始字符串，只给字段路径与格式/取值要求（未声明键名的字段路径除外）。 |  |
| lib/save-plan-spec.js | report | L451-463 | normalizeSpec 的诊断出口：把「结构路径：说明」压入 diagnostics 并记下 draftKind（默认 spec，reject 表示输入不可用），不抛错。 |  |
| lib/save-plan-spec.js | checkShape | L491-516 | 按同一参数 schema 核对声明键及值类型，防止错误原值在渲染时丢失。 |  |
| lib/save-plan-spec.js | resolveAcceptanceRefs | L591-622 | 把正式验收引用的检查 id 解析成 {ids, labels}：查 checkTable 换序号标签，去重去空并登记引用者，非法引用只报诊断不抛错。 |  |
| lib/save-plan-spec.js | collectBackupFile | L899-907 | 备份派生用的收集闭包：只收操作是修改或删除且路径非空的文件，按归一化路径去重并保持首次出现顺序，其余条目静默跳过。 |  |
| lib/save-plan-validation-diagnostics.js | makeDiagnostic | L1-14 | 组装诊断对象，保留主体与行号性质；未指定建议时按字段和文档提供有限建议。 |  |
| lib/save-plan-validation-diagnostics.js | diagnosticContext | L16-26 | 生成保存和草稿共用的文档名、真实主体及实际或参考位置文案 |  |
| lib/save-plan-validation-diagnostics.js | withId | L19 | 诊断主语的编号拼接助手：id 为整数时给「任务」「检查」补编号，否则只留裸标签，避免收尾、全局与文档级报错出现空号。 |  |
| lib/save-plan-validation-diagnostics.js | defaultTemplate | L28-68 | 按字段和文档提供可用片段或修复建议，不猜测实际文件、修改点和验收引用。 |  |
| lib/save-plan-validation.js | validateIds | L30-42 | 校验任务或检查编号不重复、从 1 连续且按升序出现，每种违反情形各记一条编号诊断。 |  |
| lib/save-plan-validation.js | subject | L31 | 构造 makeDiagnostic 的上下文对象：把块类型映射为 task 或 check 主语，带条目编号与 actual/reference 行类型，决定报错指向哪一行。 |  |
| lib/save-plan-validation.js | addPathDiagnostics | L44-49 | 逐条校验路径或工作目录并按需选用目录规则，把每个违反项压成带字段名的一条诊断后继续处理。 |  |
| lib/save-plan-validation.js | validatePathSet | L51-65 | 校验主文件与关联文件写法并检测同任务内重复，同时把原始集合与归一化键集写回任务对象。 |  |
| lib/save-plan-validation.js | validateResourceField | L67-75 | 限制独占资源为可选单值字段，重复声明或解析失败时记诊断，并回填解析出的资源标识列表。 |  |
| lib/save-plan-validation.js | validatePointIds | L77-85 | 校验同一文件内修改点编号形如 M 加非零正整数且互不重复，每种违规各记一条对应诊断。 |  |
| lib/save-plan-validation.js | validatePlanFileRecord | L87-139 | 校验单个方案文件记录：引用路径、文件操作唯一性、源编码（modify 必填、至多一条且须为受支持标签，其他操作不得填写）、修改点数量及按操作类型分派的字段要求。 |  |
| lib/save-plan-validation.js | validatePlanFileRecords | L141-146 | 校验任务或收尾的文件记录数量与主文件、关联文件、收尾文件逐一对应，再逐个下钻校验。 |  |
| lib/save-plan-validation.js | validateAcceptanceFileRecord | L148-164 | 校验验收侧文件记录：操作唯一、对应修改点齐全，验收定位须是条件描述而非旧行号占位。 |  |
| lib/save-plan-validation.js | validateAcceptanceFileRecords | L165-170 | 校验验收文件记录数量与文件清单一一对应，缺记录或数量不符即记一条文件记录诊断，再逐项校验。 |  |
| lib/save-plan-validation.js | validateTaskShape | L172-209 | 校验任务外形：标题、主文件唯一、执行组与依赖理由成对，并按方案或验收分支追加各自要求。 |  |
| lib/save-plan-validation.js | graphCycles | L211-232 | 用三色标记做深度优先遍历求有向图环，按首次出现去重后返回成环节点序列，无环时得空数组。 |  |
| lib/save-plan-validation.js | visit | L216-229 | 图遍历的递归访问器，发现指向栈内节点的边即截取成环，回溯时把节点标记为已完成状态。 |  |
| lib/save-plan-validation.js | groupSort | L234-238 | 按执行组名去掉前缀后数值升序排序，数值相同时退化为字符串比较以保证输出顺序稳定。 |  |
| lib/save-plan-validation.js | firstTaskForGroup | L240-243 | 返回指定执行组内首个任务的编号，组内没有成员时返回 null 而不是抛出异常中断流程。 |  |
| lib/save-plan-validation.js | validatePlanRelations | L245-317 | 校验任务依赖存在性、自依赖与依赖环，并核对执行组环、文件独占、分组理由与资源归组。 |  |
| lib/save-plan-validation.js | fileRecordKey | L319-321 | 生成文件记录比对键：角色加归一化路径，使方案与验收能按同一键配对到同一个文件记录上。 |  |
| lib/save-plan-validation.js | pointIdSet | L323-325 | 收集某个文件下全部修改点编号组成集合，供方案与验收的修改点集合精确比对，缺失记为内置空串。 |  |
| lib/save-plan-validation.js | equalStringSets | L327-331 | 比较两个字符串集合是否完全相等，元素数量不同直接返回 false，不会抛出错误。 |  |
| lib/save-plan-validation.js | validateFileRecordMapping | L333-356 | 按记录键配对方案与验收的同名文件，比对文件操作与修改点编号集合并报出缺失的一侧。 |  |
| lib/save-plan-validation.js | validateCrossDocument | L358-382 | 跨文档校验任务编号、主文件、文件集合与收尾是否成对一致，并逐任务下钻文件记录映射。 |  |
| lib/save-plan-validation.js | blockDiagnosticReporter | L384-392 | 为指定区块生成诊断写入函数，有字段行则用实际位置，仅有标题则注明参考 |  |
| lib/save-plan-validation.js | attributeBlockDiagnostics | L395-404 | 为本次通用字段校验新增的文档级诊断补所属区块和标题参考 |  |
| lib/save-plan-validation.js | validateClosure | L406-459 | 校验收尾块：收尾文件不重复、依赖恰好覆盖全部任务且不与任务文件重叠，验收侧另查期望禁止。 |  |
| lib/save-plan-validation.js | validateGlobal | L461-472 | 校验全局验收的期望与禁止非空、正式验收引用唯一，并把解析结果回填到检查引用列表。 |  |
| lib/save-plan-validation.js | validateChecks | L474-536 | 校验检查定义的编号、验收组、取证方式、工作目录与证据，并统计覆盖后清出孤儿检查。 |  |
| lib/save-plan-validation.js | attachRefs | L514-527 | 把任务、收尾或全局的正式验收引用回挂到检查的覆盖统计，引用不存在时报诊断并跳过该条。 |  |
| lib/save-plan-validation.js | sortIds | L538-540 | 对编号数组先去重再按数值升序排序，返回新数组且不改动入参的原始顺序与长度，空数组原样返回。 |  |
| lib/save-plan-validation.js | buildInternalOrder | L542-566 | 按任务依赖在组内做拓扑排序，成环导致排序不完整时回退为编号升序输出以保持稳定顺序。 |  |
| lib/save-plan-validation.js | summarizeFileRecord | L568-590 | 压缩文件记录；有合法源编码时带规范化值，只填该卷适用的修改或验收定位，另一位置保留空字段。 |  |
| lib/save-plan-validation.js | buildSummary | L592-716 | 汇总方案与验收为交付摘要：任务、执行组、检查、覆盖关系与文件计数，供保存结果回显。 |  |
| lib/save-plan-validation.js | formatDiagnostic | L721-725 | 用共享主体和位置格式，输出字段值、原因和修复建议；超长值截断。 |  |
| lib/save-plan-validation.js | finalizeFailure | L727-733 | 把诊断整理成失败结果：按 MAX_DIAGNOSTICS（当前 40）截断并统计省略条数，同时给出含总数与省略提示的错误文本。 |  |
| lib/save-plan-validation.js | collectBackupExpectation | L739-758 | 汇总备份期望集合：取方案各任务与收尾文件里操作含修改或删除且路径非空的条目，先任务后收尾、按归一化键去重，返回 {key, path} 数组。 |  |
| lib/save-plan-validation.js | collect | L742-754 | collectBackupExpectation 内的内部收集器：遍历单个区块的文件，筛出操作命中修改或删除且路径非空的记录，去重后把 {key, path} 压入共享结果；区块非对象或无文件数组时直接返回。 |  |
| lib/save-plan-validation.js | dedupeBackupPaths | L760-771 | 把字符串路径数组归一化去重：逐条取去空白后的路径与归一化键，按首次出现保留并返回 {key, path} 数组；非数组按空数组处理，不改动入参。 |  |
| lib/save-plan-validation.js | sameBackupKeys | L773-776 | 按顺序比较两个键序列是否完全相等：长度不同直接返回 false，逐位比较，不排序也不去重。 |  |
| lib/save-plan-validation.js | validateBackupBlock | L778-853 | 备份块合同校验：以操作是修改或删除的文件为期望集，逐条点名方案缺块、目录行数量不符或备份目录不是工作区内相对路径（复用 pathIssue 拒盘符、绝对路径、反斜杠、点段）、清单缺多，以及验收缺块、目录与清单不一致；诊断写入 diagnostics 而不抛错。 |  |
| lib/save-plan-validation.js | validateSavePlanContract | L855-894 | 对外校验入口；解析双卷后优先判断每卷任务数，超限先提示拆分，再对未超限输入校验其余合同。 |  |
| lib/save-probe-validation.js | contextOf | L9-13 | 优先用传入的路径上下文，否则以当前目录建工作区上下文；两者都缺时返回 null 不抛错。 |  |
| lib/save-probe-validation.js | resolveProbeTarget | L15-22 | 非字符串即抛错；绝对路径走无根只读解析（不按授权根划界）；相对路径按工作区解析 |  |
| lib/save-probe-validation.js | pathViolation | L24-39 | 解析探查路径后按类别做读校验：绝对路径走无根只读校验、工作区路径走根内读校验；失败归为路径不可用、路径不存在或路径不可读取；成功返回 null |  |
| lib/save-probe-validation.js | validateAndRegisterPath | L41-46 | 只检查条目 path 字段的类型和长度，通过时登记字段、索引和值；不读盘。 |  |
| lib/save-probe-validation.js | validateProbe | L48-158 | 先校验结构、容量、区间端点顺序及证据字段，再逐个核对路径。 |  |
| lib/save-probe-validation.js | probePathOf | L161-165 | 无上下文只做词法拼接；有上下文时走与校验同源的路径解析（绝对路径无根、相对路径按工作区） |  |
| lib/save-source-verification.js | markSourceFailure | L11-16 | 给源核实错误附加冻结的 sourceFailure 结构化标记，并把字符串 kind/encoding 同步到错误自身；返回同一错误，不改对外文案。 |  |
| lib/save-source-verification.js | probeRefDecorationHint | L22-24 | 证据引用疑似含 Markdown 装饰时的附加提示，裸路径引用返回空串不阻断校验 |  |
| lib/save-source-verification.js | cwdOf | L27-33 | 只读会话头部的 cwd 字符串，缺失或非字符串一律返回空串，不计算目录、短名与工件基准 |  |
| lib/save-source-verification.js | pathContextOf | L41-60 | 优先使用注入的路径上下文，合并已筛选的额外根；无可用注入值时按会话 cwd 构建工作区上下文。 |  |
| lib/save-source-verification.js | resolvePlanDirectoryIdentity | L63-81 | 按原路径策略只读验证目录；目标尚不存在时基于最近可核实的祖先推导目录身份。绝对目录使用真实路径比较别名。 |  |
| lib/save-source-verification.js | targetOf | L64 | （待补充） |  |
| lib/save-source-verification.js | sourceVersion | L84-92 | 核实普通文件身份和版本，不能确认时不复用。 |  |
| lib/save-source-verification.js | sourceEncodingOf | L94-99 | 从可选参数读取声明的 encoding：可规范化为受支持标签时返回规范编码名，否则原样返回字符串，非字符串返回空串；不抛错、不读文件。 |  |
| lib/save-source-verification.js | sourceCacheKey | L101-103 | 读取缓存键同时区分授权路径类别、按平台归一的目标路径和规范编码。 |  |
| lib/save-source-verification.js | discardIncompleteSourceEntry | L107-119 | 从本地缓存与共享 prior 中删除目标条目，以及同路径、同声明编码且仅有身份尚无正文的未完成条目，防止被跳过的读取、解码或 NUL 失败残留被后续证据核实复用。 |  |
| lib/save-source-verification.js | resolveWorkspaceEntry | L121-159 | 按原路径类别核实文件身份和存在性；未创建目标取父目录身份。仅同策略、同真实路径、同编码与稳定源版本复用反查正文。 |  |
| lib/save-source-verification.js | strictTextEntry | L161-187 | 按需读已授权源文件：用条目声明的编码按 fatal 解码，缺省或不支持时报错、不回退 UTF-8，拒非法字节序列与 NUL，去 BOM 并归一化换行；可选记住读前读后一致的源版本。 |  |
| lib/save-source-verification.js | createSourceEntryResolver | L189-200 | 按路径上下文建一个带 Map 缓存的解析器，暴露 resolve 与 verify：前者按请求路径与声明编码取只含身份与存在性的条目，后者按同一缓存复核方案源，同路径同编码不重复读盘；缓存键区分编码。 |  |
| lib/save-source-verification.js | resolve | L192-194 | 单行转发：把请求路径、闭包共享缓存与可选编码选项交给 resolveWorkspaceEntry，返回含存在性、身份与声明编码的条目，自身不读正文。 |  |
| lib/save-source-verification.js | verify | L195-198 | 终检重新授权并带摘要中的声明编码复核，路径、编码与版本稳定才复用本次反查内容。 |  |
| lib/save-source-verification.js | recordAnchorLookupFailure | L203-214 | 把锚点反查失败整理成带 kind、点位 id 与相对路径的结构化事实，可合并附加字段；按收集器形状交给函数、数组或带 record/push/add 的对象。 |  |
| lib/save-source-verification.js | anchorLookupPoint | L217-266 | 按修改范围首行核对锚点并回填 L起-止 修改位置；首行不匹配、范围缺失或无效只报路径与点位且不回填；空文件以“空文件”为锚点直接回填「空文件」，不反查。 |  |
| lib/save-source-verification.js | verifyModificationPoint | L268-285 | 按修改位置解析出的修改范围核对首行是否含定位锚点原文（不计数命中行），并校验越界、非安全区间与锚点非空单行；空文件例外要求源文件为 0 行。 |  |
| lib/save-source-verification.js | verifyPlanSources | L288-290 | 逐个文件记录校验存在性与操作合法性，并拦下多个记录指向同一真实目标，返回共享读缓存 |  |
| lib/save-source-verification.js | anchorKindObserved | L300-303 | 查询账本记录是否在任一点位上观察到指定 kind 的锚点失败：遍历各点位的失败 kind 集合，命中即返回 true。 |  |
| lib/save-source-verification.js | isResolveStagePathPolicyError | L306-309 | 判定错误是否为 resolve 阶段原生路径策略拒绝：错误没有 sourceFailure 包裹标记且可读出非空错误码；用于与校验层重包的失败区分。 |  |
| lib/save-source-verification.js | isSourceTextLoadCascade | L311-315 | 判定源核实的文本加载失败是否为锚点阶段已报的级联：错误须带 READ_FAILED、DECODE_FAILED、NUL_FOUND 或 UNSUPPORTED_ENCODING 类 sourceFailure.kind，且该记录任一点位已观察到同一 kind。 |  |
| lib/save-source-verification.js | isLocationFormatCascade | L318-326 | 按结构化账本抑制同记录同点的派生位置格式错误；范围越界只抑制该点的空位置提示，保留原始范围诊断。 |  |
| lib/save-source-verification.js | verifyPlanSourcesWithEntries | L328-427 | 核实任务和收尾目标的身份、存在性与内容；缺失或不支持编码只跳过正文核实，已知级联按账本压缩并保留独立错误。 |  |
| lib/save-source-verification.js | verifyFile | L333-423 | 新建、删除和生成只核对存在及身份；修改记录在声明编码有效时按需严格核对正文；生成来源不得指向实际产物；修改记录声明编码无效时直接跳过，由合同诊断负责。 |  |
| lib/save-source-verification.js | isProbeEvidenceReport | L432-441 | 只以文首一级标题判断报告类型，不校验作者身份或结论。 |  |
| lib/save-source-verification.js | readProbeEvidenceReport | L443-459 | 通过只读描述符最多读取文件前 4096 字节，利用同一描述符区分完整末行和截断，最后关闭描述符。 |  |
| lib/save-source-verification.js | verifyProbeEvidenceRef | L461-491 | 每次先授权再查询本阶段独立的证据分类缓存，按文首报告标题核实，缺失、不可读、缺标题分开报。 |  |
| lib/save-source-verification.js | unexploredMarkerOf | L497-501 | 方括号包裹的未探查/待确认标记判定：非字符串返回 null，命中返回匹配文本；save_plan 与 edit_plan_draft 共用同一判定与同一时机（合同校验之前），否则草稿工具会旁路未探查拒绝 |  |
| lib/save-tool-factories.js | specDiagnosticsMessage | L16-38 | 格式化 spec 结构诊断：按说明原文全等分组，组与组内条目均按首次出现顺序渲染；单条原样输出；同说明多条折叠为组标题加两空格缩进子行（父路径：字段列表，字段按首次出现顺序去重），相邻子行父路径形状与字段列表相同且仅一个下标位数值不同时合并为并列下标，标题注明方括号内为并列的多个下标、逐个各一条；组内含下标末段或根 spec 条目时整组退回逐条原样；只折叠文案，不动 model.diagnostics。 |  |
| lib/save-tool-factories.js | parseSpecDiagnostic | L41-46 | 把 spec 诊断串按第一个全角冒号切成字段路径与说明原文；非字符串或切不出时返回 null，由调用方按行原样输出。 |  |
| lib/save-tool-factories.js | foldSpecDiagnosticGroup | L49-98 | 同说明组的折叠判定与渲染：单条、不可解析、任一条末段是下标或父路径为根 spec 时返回 null，由调用方整组逐条原样输出；否则父路径按首次出现顺序分组、字段去重，相邻父路径形状与字段列表相同且仅一个下标位数值不同时合并为并列下标，并生成组标题及两空格缩进子行。 |  |
| lib/save-tool-factories.js | specDiagnosticShapeOf | L101-108 | 把父路径中的数字下标位抽象为 [] 得到形状骨架，并记录各下标位数值，供相邻子行判断是否仅一个下标位不同。 |  |
| lib/save-tool-factories.js | sameSpecFieldList | L110-112 | 按顺序全等比较两个字段列表，供折叠子行判断字段列表是否相同。 |  |
| lib/save-tool-factories.js | renderSpecDiagnosticParent | L114-121 | 渲染折叠子行的父路径：无并列下标时原样返回，有则只把合并位置的下标替换为 [a,b] 形式，其余下标保持原值。 |  |
| lib/save-tool-factories.js | messageOf | L123-125 | 错误转文本的一行兜底：Error 实例取 message，其它抛出值直接 String，不抛错也不加前缀，供失败说明与详情拼接。 |  |
| lib/save-tool-factories.js | verifyPlanDocuments | L128-154 | 工厂内部文本层复核：复用文本合同、源文件与证据核实；返回失败阶段，不写文件。 |  |
| lib/save-tool-factories.js | walkModelText | L157-172 | 深遍历中间模型的文本：排除根层派生 diagnostics，数组按 [i]、普通对象按 .键 递归拼字段路径；Map 等非 Object 原型与其它标量跳过。 |  |
| lib/save-tool-factories.js | modelFileEntries | L175-189 | 拍平模型文件条目：任务卷附 spec.tasks[i].files[j]、收尾卷附 spec.closure.files[j] 字段路径，供锚点诊断定位。 |  |
| lib/save-tool-factories.js | modelMarkerHits | L191-198 | 扫描模型文本的未探查/待确认标记，不重扫根层 diagnostics；保留命中原文和真实 spec 字段路径。 |  |
| lib/save-tool-factories.js | modelEvidenceRefs | L200-206 | 从模型文本抽取探查证据引用，不重扫根层 diagnostics；按首次出现顺序去重，渲染前逐条核实。 |  |
| lib/save-tool-factories.js | buildSuppressionLedger | L209-276 | 从规范层结构化失败事实构建按文件记录序号索引的抑制账本：记录路径词法、已拦点位、生成来源词法/自指下标并预留锚点失败字段；重复路径记录对用并查集归组，把组内每个更早成员记入后序成员的 duplicateOwners，供源核实只抑制同根重复并保留独立错误。 |  |
| lib/save-tool-factories.js | findDuplicateRoot | L238-247 | buildSuppressionLedger 内部的并查集查找闭包：沿 duplicateParent 追到根并对查找路径做压缩，用于合并重复路径记录对和归组。 |  |
| lib/save-tool-factories.js | anchorResolveFailureOf | L279-291 | 把 resolver.resolve 的失败归一为 {kind, code, stage}：带 sourceFailure 标记时取标记字段并给缺省值（kind 缺省 PATH_POLICY）；否则有非空错误码判为 resolve 阶段 PATH_POLICY，其余判为 TARGET_RESOLVE_FAILED。 |  |
| lib/save-tool-factories.js | recordAnchorPointFailure | L293-301 | 把锚点反查失败的 kind 记入账本记录的点位失败集合：按点位 id 取或新建 Set，仅接受 kind 为字符串的失败。 |  |
| lib/save-tool-factories.js | checkWorkdirDiagnostics | L303-332 | 按每条检查的原路径策略只读核实目录身份，定位类型失败，并拒绝上下文中等价目录的重复检查签名。 |  |
| lib/save-tool-factories.js | preparePlanDocuments | L337-438 | 共享锚点反查、工作目录及源和证据核实、双卷渲染与终检；有效声明编码用于正文核实，无有效编码时仍核实文件目标；只准备不落盘。 |  |
| lib/save-tool-factories.js | fetchAdditionalRoots | L441-449 | 调用前后检查原取消信号；额外目录只查一次，取消原因原样退出，不进入落盘。 |  |
| lib/save-tool-factories.js | resolveSaveContext | L452-463 | 用已取的额外根和主工作区构建会话标识、路径上下文、落盘目录与工件基名；相对路径仍锚主根。 |  |
| lib/save-tool-factories.js | createSaveToolFactories | L466-719 | 按显式目录与持久化依赖构造两个保存工具定义，不持有宿主会话状态，失败只抛错不落盘 |  |
| lib/save-tool-factories.js | replaceFiles | L469-472 | 草稿写盘的依赖选择：有 atomicReplace 走其覆盖语义，缺省回落 atomicCommit；两者签名不同，按各自形状调用 |  |
| lib/save-tool-factories.js | dumpDrafts | L477-492 | 可修失败写成对草稿前检查取消；无合法目录只提示，不启动写入。 |  |
| lib/save-tool-factories.js | relativeOf | L490 | 草稿提示用的展示路径：把 <savePlanDir>/draft/<name> 拼成反斜杠转正斜杠的串，只出现在提示文案里，不参与白名单或落盘判定 |  |
| lib/save-tool-factories.js | defineSavePlan | L494-597 | 组装保存方案工具定义：参数合同、路径数组输出渲染与严格落盘执行体，成功只回传文件路径 |  |
| lib/save-tool-factories.js | render | L506-508 | 方案工具结果渲染：把落盘路径数组交给方案渲染器输出可读文本，不改动结果值与调用参数 |  |
| lib/save-tool-factories.js | execute | L511-595 | 方案工具执行体：校验参数与合同、核实源文件与证据后原子双写，成功只回传两个落盘路径 |  |
| lib/save-tool-factories.js | defineSaveProbe | L599-716 | 一次调用取得目录规则并复用；校验后单写报告并返回路径。 |  |
| lib/save-tool-factories.js | render | L687-689 | 探查工具结果渲染：按是否带证据选择证据报告或线索形态，只影响正文不影响文件名前缀 |  |
| lib/save-tool-factories.js | execute | L692-714 | 探查工具执行体：先校验参数与路径再落盘线索文件，避免非法调用消耗工件基准序号与目录 |  |
| lib/sdk-text-cache.js | isWeakKey | L7-9 | 判定值能否作为 WeakMap 键：非空对象或函数为真，原始值与 null 一律为假。 |  |
| lib/sdk-text-cache.js | numberTag | L11-14 | 除负零单独标记外，使用 String 生成稳定数值标签，保留 NaN、正负无穷等数值的区分。 |  |
| lib/sdk-text-cache.js | isArrayIndexKey | L16-20 | 判定字符串是否为合法数组下标键：非负整数、小于 4294967295 且字符串形式与原值一致。 |  |
| lib/sdk-text-cache.js | encode | L25-88 | 把渲染输入编码成保序签名；只为当前 realm 的普通数组签名，遇访问器、symbol、循环引用或不支持的对象形状则放弃。 |  |
| lib/sdk-text-cache.js | sdkSchemasFingerprint | L90-98 | 对 schema 生成保守指纹字符串，编码失败或抛错时返回 undefined，调用方据此走无缓存路径。 |  |
| lib/sdk-text-cache.js | sdkTextCacheEntryMatches | L100-106 | 判断缓存条目是否命中：指纹、language 与 renderer 三者全等才算命中，条目缺失即未命中。 |  |
| lib/sdk-text-cache.js | renderUncached | L108-118 | 渲染但不写缓存：渲染函数不是函数或返回非字符串时抛类型错误，供无法缓存时直接回退。 |  |
| lib/sdk-text-cache.js | createSdkTextCache | L120-160 | 创建 apply 级按 agent 分键的内存缓存，只暴露读取与释放方法，不持有会话标识或装配对象。 |  |
| lib/sdk-text-cache.js | dispose | L123-125 | 释放指定 agent 的缓存条目：仅在键可入 WeakMap 时删除，非法键静默忽略不报错。 |  |
| lib/sdk-text-cache.js | getOrCreate | L127-157 | 同指纹、同语言、同渲染函数的条目返回缓存 Promise，否则合并并发渲染，失败即删除条目不回写。 |  |
| lib/settings-contract.js | isString | L5 | 设置标量校验：仅原始字符串判真，其余类型含 String 包装对象一律返回 false。 |  |
| lib/settings-contract.js | isPositiveInteger | L6 | 设置标量校验：仅大于零的整数判真，小数、NaN、字符串与布尔值一律判否，不抛错。 |  |
| lib/settings-contract.js | isBoolean | L7 | 设置标量校验：仅布尔原始值判真，字符串 true 与 0/1 之类的近似值一律判否。 |  |
| lib/settings-contract.js | isMode | L11 | 呈现模式校验：仅 native 与 ptc 两个冻结选项判真，其余字符串含大小写变体一律判否。 |  |
| lib/settings-contract.js | isEffortSetting | L12 | 推理等级设置值判定：空串合法；否则须为长度不超过 64 且仅含 ASCII 字母、数字与 `.` `_` `:` `-` 的字符串。 |  |
| lib/settings-contract.js | setting | L35-58 | 冻结单条设置 descriptor：保留 scalarType 并复制各定位器，别名与 UI 选项一并深冻结。 |  |
| lib/settings-contract.js | settingsRowLocator | L64-68 | 权威值落点定位：settings 行 id 加规范行名双条件，路径固定为 config 下的键名。 |  |
| lib/settings-contract.js | sourceLocator | L69 | 当前模板源定位器：extra-plan 行 config 下按键取值，供默认生成与模板校验使用，不读取历史行值。 |  |
| lib/settings-contract.js | validator | L131 | modelProbeTimeoutSeconds 的取值校验：必须是正整数且不超过 30 秒，与 UI 控件的 1~30 范围一致，越界即判非法值。 |  |
| lib/settings-contract.js | createDefaultSettings | L159-161 | 按 descriptor 键集合从生成常量取默认值，键序与定义表一致，不读运行期配置。 |  |
| lib/settings-contract.js | getSettingDefinition | L173-175 | 按键查设置 descriptor，未注册的键返回 undefined，不做默认值兜底。 |  |
| lib/settings-contract.js | validateSettingValue | L177-179 | 用 descriptor 校验器判定设置入参，descriptor 缺失或校验器非函数时返回 false，不抛错。 |  |
| lib/settings-contract.js | normalizeSettingValue | L181-183 | 有 normalize 就调用它归一，否则原值返回，不做类型转换、校验与默认值兜底。 |  |
| lib/settings.js | mountClientCarrier | L31-42 | Loader Group 缺失时告警并跳过 carrier；正常共享挂载和引用计数释放交给宿主挂载模块。 |  |
| lib/settings.js | schemaField | L45-47 | 把设置描述符转成 schemastery 字段，区分布尔、整数与字符串三类并带上默认值与 volatile。 |  |
| lib/settings.js | diagnosticPruneKey | L54-57 | 将 hostDataRoot 规范化为 root 去重键，Windows 转小写，供同一 root 的 settings owner 共享一次清理调度。 |  |
| lib/settings.js | startupPruneDiagnosticLogsForApply | L59-141 | settings 唯一诊断裁剪 owner：由宿主令牌取同 root 的状态，按 hostDataRoot 去重。无有效根或 effect 未进入同步回调时告警跳过；定时、清理失败不阻断启动，卸载按状态等待或取消。 |  |
| lib/settings.js | run | L84-97 | 诊断清理的定时执行闭包：仅当前记录仍处于 scheduled 时开始清理并保存 promise；完成或失败均置 done，失败保留告警。 |  |
| lib/settings.js | scheduleFailed | L98-102 | 调度失败时置状态 done、删除该 key 的当前记录并告警，不阻断启动，也不保存错误副本。 |  |
| lib/settings.js | schedule | L103-110 | 安排一次清理任务：记录未变、仍 scheduled 且无挂起定时器时 setTimeout(run, 0)，定时器 unref 不拖住进程，失败转 scheduleFailed。 |  |
| lib/settings.js | startupArchiveForApply | L143-214 | 独立的启动用量归档入口：按 appReady 时序调度后台账本 Worker，缺少宿主根或 effect、取消与归档异常只告警并不阻断插件启动；不负责诊断日志裁剪。 |  |
| lib/settings.js | startBackground | L155-181 | 创建账本后台句柄并返回可取消的 dispose，异常只告警不阻断启动。 |  |
| lib/settings.js | dispose | L159-166 | root effect disposer：请求后台账本任务协作取消并等待 done，卸载不强杀或提前释放活 Worker。 |  |
| lib/settings.js | apply | L216-240 | 设置插件入口：先注册诊断日志清理唯一 owner，再启动独立用量归档，随后挂载新派子代理 MCP 装配策略、客户端载体、设置接口与预设同步并注入生命周期。 |  |
| lib/shell-mutation.js | commandTextOf | L40-47 | 从执行参数里取命令文本：兼容 JSON 字符串与对象两种形态，缺失或非法返回空串 |  |
| lib/shell-mutation.js | pwshCommandOf | L49 | PowerShell 侧的命令取文本入口，直接复用通用取文本逻辑，不额外解析也不做参数校验 |  |
| lib/shell-mutation.js | bashCommandOf | L50 | bash 侧的命令取文本入口，与 PowerShell 侧共用同一取文本实现不另设规则 |  |
| lib/shell-mutation.js | shellWords | L57-103 | 把单段命令切成词元，记录是否被引号包裹并处理反引号转义，供命令位状态机判定裸写动词 |  |
| lib/shell-mutation.js | pwshCommandSegmentsText | L109-141 | 为 PowerShell 扫描排除注释并合并显式续行 |  |
| lib/shell-mutation.js | bashCommandSegmentsText | L144-168 | 剔除 Bash 词首行注释，保留引号和参数中的普通文字 |  |
| lib/shell-mutation.js | hasPwshDownloadOutput | L170-185 | 检查当前 PowerShell 下载命令的顶层 `OutFile` 参数 |  |
| lib/shell-mutation.js | splitShellSegments | L187-226 | 按分号、换行与与或管道把命令切段，引号内分隔符不切段，仅做切分不改变每段的原词序 |  |
| lib/shell-mutation.js | shellParenEnd | L228-264 | 自左圆括号配平到配对右括号，跳过引号与转义，未闭合时返回文本末尾交由调用方自行兜底 |  |
| lib/shell-mutation.js | executableShellSubexpressions | L266-308 | 提取可执行的美元括号与数组子表达式内层文本，双引号内与反引号转义按可执行内容处理 |  |
| lib/shell-mutation.js | shellSyntaxText | L310-335 | 生成只留语法符号的镜像文本，引号内容与转义一律抹为空格，供语法级写形态正则做匹配 |  |
| lib/shell-mutation.js | isInnerShellWord | L339-341 | 判断词元是否为内层 shell 命令名，含 cmd.exe 路径形态，比较前统一转小写 |  |
| lib/shell-mutation.js | innerShellScript | L342-363 | 按受支持解释器识别内层脚本参数，无法确定则交由上游保守处理 |  |
| lib/shell-mutation.js | isEnvAssignment | L365-367 | 判断词元是否为环境变量赋值前缀，形如标识符紧跟等号的裸赋值开头，参数位不参与判定 |  |
| lib/shell-mutation.js | redirectEvidence | L375-384 | 裸写重定向判定：引号内、箭头左邻与右侧流合并豁免，其余判 PWSH_MUTATION。 |  |
| lib/shell-mutation.js | syntaxRuleOf | L391-395 | 把语法级写形态正则映射回规则标识，非已知正则返回空而不臆造规则名，供拒绝文案取用 |  |
| lib/shell-mutation.js | bareRuleOf | L397-401 | 把裸写动词正则映射回规则标识，未知正则返回空值，以免产出无主证据与错误的拒绝文案 |  |
| lib/shell-mutation.js | mutationTextEvidence | L403-661 | 命令位状态机：保留跨段块状态，递归子表达式与内层 shell；脚本边界不明时给出不确定证据 |  |
| lib/shell-mutation.js | nestedEvidenceOf | L416-428 | 对子表达式内层依次跑当前平台、PowerShell 与 bash 三套规则，返回首个命中证据 |  |
| lib/shell-mutation.js | mutationEvidence | L663-666 | 按传入的取文本函数取命令后再判定，空命令直接返回空值，不进入命令位状态机也不报错 |  |
| lib/shell-mutation.js | pwshMutationEvidence | L668 | PowerShell 入参的写判定，命中产出规则与词元组成的拒绝证据，本身不执行任何命令 |  |
| lib/shell-mutation.js | bashMutationEvidence | L669 | bash 入参的写判定，命中产出拒绝证据对象，仅用于拦截与留证而不落实任何执行动作 |  |
| lib/shell-mutation.js | pwshMutationMatches | L670 | PowerShell 侧的布尔写判定包装，等价于证据非空判定，不给调用方额外产出拒绝文案 |  |
| lib/shell-mutation.js | bashMutationMatches | L671 | bash 侧的布尔写判定包装，供只关心是否拦截的调用方使用，不改变底层证据判定语义 |  |
| lib/subagent-mcp-policy.js | isMcpTool | L8 | 只匹配 MCP 规范命名和三个资源入口。 |  |
| lib/subagent-mcp-policy.js | isMcpSection | L9 | 识别 MCP 服务器、工具目录及资源提示段。 |  |
| lib/subagent-mcp-policy.js | refresh | L11-26 | 给目标 Agent 同步刷新持久继承工具限制，新句柄生效后释放旧句柄。 |  |
| lib/subagent-mcp-policy.js | mountSubagentMcpPolicy | L28-88 | 登记新派目标和刷新/销毁钩子，装配期过滤 MCP 提示并阻止未隔离的目标请求。 |  |
| lib/subagent-mcp-policy.js | refreshTracked | L33-51 | 同步处理工具变化，以去重和重入复核收敛，不阻断无关调用。 |  |
| lib/subagent-mcp-policy.js | untrack | L53-58 | 移除目标记录并释放自己的限制句柄。 |  |
| lib/subagent-mcp-policy.js | remains | L75 | 检查快照或定义数组是否仍含应隔离的 MCP 工具。 |  |
| lib/usage-ledger-background.js | isObject | L11-13 | 判定 owner/pathContext 是否可作为对象键，函数也视为对象。 |  |
| lib/usage-ledger-background.js | normalizedRootOf | L15-20 | 规范化 hostDataRoot 为跨 owner 串行键，Windows 转小写；缺失归空根键。 |  |
| lib/usage-ledger-background.js | pathContextSnapshot | L22-29 | 从可信 pathContext 提取 workspaceRoot/hostDataRoot/hostCapabilities 快照，不传 ctx、函数或宿主对象。 |  |
| lib/usage-ledger-background.js | normalizedResult | L31-42 | 把 Worker 终态限制为小型结构化结果，成功态去掉 error，其他状态收敛为 failed。 |  |
| lib/usage-ledger-background.js | protocolFailure | L44-46 | 构造协议或退出类 failed 结果。 |  |
| lib/usage-ledger-background.js | createWorkerHandle | L48-161 | 按固定包内 URL 创建 Worker，校验 ready/running/result 协议，监听 error/messageerror/exit，并让 done 在 exit 后结算。 |  |
| lib/usage-ledger-background.js | send | L60-63 | 向未终态 Worker 发送协议消息，发送异常登记为失败。 |  |
| lib/usage-ledger-background.js | markProtocolFailure | L64-68 | 标记协议错误、置共享取消位并请求 Worker 结束。 |  |
| lib/usage-ledger-background.js | settleAfterExit | L69-84 | 仅在 Worker exit 后按错误、退出码或终态结算 done，覆盖无结果退出。 |  |
| lib/usage-ledger-background.js | startUsageLedgerBackground | L163-198 | 按 owner WeakMap 单飞、按 hostDataRoot 尾链串行调度 Worker，返回 done/cancel；等待期取消不创建 Worker。 |  |
| lib/usage-ledger-background.js | cancel | L184-189 | 幂等设置共享取消位并向已启动 Worker 发送 cancel，不 terminate 或 unref 活任务。 |  |
| lib/usage-ledger-protocol.js | isNonFailureStatus | L5-7 | 判断归档已写、无需更新、取消或跳过四种非失败终态。 |  |
| lib/usage-ledger-protocol.js | isTerminalStatus | L9-11 | 判断消息协议认可的全部终态：非失败终态及 failed。 |  |
| lib/usage-ledger-protocol.js | errorDetails | L14-20 | 将异常归一为可传输的 code/message，保留实际诊断文本。 |  |
| lib/usage-ledger-protocol.js | capabilitySnapshot | L23-38 | 只投影名称、路径、类型、访问级别与显式字符串用途；内部缺省用途不传 null，Worker 仍经路径策略重建。 |  |
| lib/usage-ledger-worker.js | resultOf | L13-25 | 将 startupArchive 结果投影为可传输的标量终态，禁止发送会话正文或账本内容。 |  |
| lib/usage-ledger-worker.js | post | L27-30 | 向主线程发送带 version/id 的 ready/running/result 协议消息。 |  |
| lib/usage-ledger-worker.js | close | L32-34 | 关闭 parentPort，使 Worker 在终态退出。 |  |
| lib/usage-ledger-worker.js | finish | L36-44 | 仅发送一次 result；finally 关闭 parentPort，发送异常走 Worker error/exit。 |  |
| lib/usage-ledger-worker.js | cancellationRequested | L46-48 | 读取共享 Int32 取消位，供 startupArchive 的 shouldCancel 检查。 |  |
| lib/usage-ledger-worker.js | validateAndRebuild | L50-62 | 校验 workerData 的 version/id/cancelBuffer/pathContext，并用 createPathContext 重建授权上下文。 |  |
| lib/usage-ledger.js | isSchemaDocRow | L97-99 | 说明行判定：kind=「账本说明」且说明/键均为字符串，三字段全形才算，避免把垃圾行当说明行吞掉。 |  |
| lib/usage-ledger.js | archiveError | L111-115 | 构造带 code 字段的 Error（new Error(message) 后挂 code），归档/统计失败统一经它抛错 |  |
| lib/usage-ledger.js | checkArchiveCancellation | L117-121 | 在扫描、解析、合并和发布前检查 shouldCancel，统一抛出 archive-cancelled。 |  |
| lib/usage-ledger.js | isPlainObject | L123-125 | 判入参是非 null 对象且非数组 |  |
| lib/usage-ledger.js | bytesOf | L127-131 | 入参归一为 Buffer：Buffer 复制、Uint8Array 转换、其余按 UTF-8 编码字符串（null/undefined 当空串） |  |
| lib/usage-ledger.js | textOfBytes | L133-135 | 先经 bytesOf 归一，再按 UTF-8 解码为字符串 |  |
| lib/usage-ledger.js | isSessionDirectoryName | L138-142 | 判目录名去掉 session- 前缀后是否匹配 UUID 模式，用于筛出会话目录 |  |
| lib/usage-ledger.js | sessionReadPath | L144-147 | 按 usage-ledger 用途复核每级目录或日志文件的读取授权并返回真实路径。 |  |
| lib/usage-ledger.js | sessionPathMissing | L149-152 | 仅判断文件或目录实际消失的错误，权限、输入输出及授权错误不归为空。 |  |
| lib/usage-ledger.js | listEntries | L154-161 | 预检读取授权后列举真实目录；确认缺失返回空数组，其它错误抛给上层。 |  |
| lib/usage-ledger.js | enumerateSessionLogs | L164-207 | 枚举明确 H 的 sessions 下获准读取的 v4 会话日志；跳过非目标项和消失的日志。 |  |
| lib/usage-ledger.js | isoOf | L213-216 | 毫秒时间戳转 ISO 字符串，非法值用 Date.now() 兜底 |  |
| lib/usage-ledger.js | identityValueOf | L224-228 | 身份键归一：delegationDepth 只收非负整数、schemaVersion 原样、其余只收字符串 |  |
| lib/usage-ledger.js | identityKeyOf | L230-234 | 按 IDENTITY_KEYS 顺序取归一值，JSON.stringify 成九字段身份键 |  |
| lib/usage-ledger.js | rootSessionOf | L238-254 | 沿 parentById 链上溯求血缘根：depth 1 直接取 parent，更深逐级上溯，链路缺失或成环返回空串 |  |
| lib/usage-ledger.js | emptyGroup | L256-275 | 按身份建零值聚合组：四桶与 calls 归零、seq 为 null、ts 空串 |  |
| lib/usage-ledger.js | compareValues | L277-281 | 两值转字符串后比较（null/undefined 视作空串），返回 -1/0/1 |  |
| lib/usage-ledger.js | compareIdentityThen | L283-291 | 参数化比较器工厂：先按 IDENTITY_KEYS 逐键调用 compareValues，再按 tailKey 比较（null 视空），供行排序与合并组排序共用。 |  |
| lib/usage-ledger.js | addUsageToGroups | L293-315 | 按身份键累加进 groups：四桶与 calls 累加，seq/ts 只在本次 seq 不小于既有水位时更新 |  |
| lib/usage-ledger.js | allowedOf | L317-321 | 白名单归一：未传用 ALLOWED_PRESETS，Set 转数组，数组原样，其余回落 ALLOWED_PRESETS |  |
| lib/usage-ledger.js | scanUsageRowsOf | L323-413 | 按白名单解码日志、校验读取指纹、解析 usage 并按九字段聚合；可追踪整批失败以阻止水位推进。 |  |
| lib/usage-ledger.js | markFailed | L330-334 | 把单个日志失败原因登记到 scanOutcome，供整批失败重试判定。 |  |
| lib/usage-ledger.js | fingerprintStable | L335-352 | 读后重新 stat 比对 size/mtime，文件缺失或变化即登记失败。 |  |
| lib/usage-ledger.js | checkCancel | L360 | 账本扫描中断检查点的局部闭包，转调 checkArchiveCancellation，供解码与解析两条消费路径共用。 |  |
| lib/usage-ledger.js | scanUsageRows | L416-425 | 公开同步全量扫描：枚举并 stat 会话日志后调用 scanUsageRowsOf，返回扫描 rows/stats（按选项可附 scanOutcome），不在此执行归档单调性保护。 |  |
| lib/usage-ledger.js | readWindowOf | L431-435 | 从文件偏移 0 读取指定长度窗口，返回实际读到的前缀字节。 |  |
| lib/usage-ledger.js | firstFrameSessionByPath | L437-460 | 对已授权日志按 512、8192、65536 和整份窗口读取首帧；结构无效为空身份，缺失返回 null，其它读取异常为 scan-failed。 |  |
| lib/usage-ledger.js | scanSessionPresets | L463-476 | 只对 changed 文件按 512、8192、65536、整份递进窗口读首帧，未变化文件零字节读取、size 与 mtime 复用枚举结果，在本轮内存收集身份/预设/父链供白名单与血缘使用，白名单由 `startupArchiveUnsafe` 过滤，不读写持久缓存。 |  |
| lib/usage-ledger.js | mergedFsOps | L479-481 | 把注入的 fs 与默认实现合并，供夹具替换单点文件操作。 |  |
| lib/usage-ledger.js | nowOf | L483-493 | 取当前毫秒时间：clock 可传函数或带 now() 的对象，非法值回落 Date.now() |  |
| lib/usage-ledger.js | hostRootOf | L495-501 | 从 pathContext 取 host 数据根；空根即跳过本次启动扫描。 |  |
| lib/usage-ledger.js | tokenNumber | L502-504 | 读组内 token 字段的非负有限数，非法归零 |  |
| lib/usage-ledger.js | validationIssue | L507-526 | 单行 15 键与身份字段合法性检查，返回问题文本供严格解析组错误码。 |  |
| lib/usage-ledger.js | parseStrictLedgerText | L529-563 | 严格解析既有 archive：坏 JSON、说明行位置、non-v2 与 15 键合法性逐行校验，不合法即拒绝发布。 |  |
| lib/usage-ledger.js | identityOf | L565-569 | 按 IDENTITY_KEYS 从行抽出九字段身份对象 |  |
| lib/usage-ledger.js | emptyGroupOf | L571-582 | 按九字段身份建立聚合组：四桶归零、maxSeq 为 null、latestTs 为空串。 |  |
| lib/usage-ledger.js | groupFromArchiveRow | L585-591 | 账本行转合并组：四桶取行内值，maxSeq 与 latestTs 直接取已通过 validationIssue 的账本行。 |  |
| lib/usage-ledger.js | groupFromScanRow | L594-604 | 扫描行转合并组：四桶与 calls 取扫描行值，seq 有效时保存水位并复制扫描行 ts；日志扫描行的 ts 为成功解析文件的 ISO 毫秒 mtime。 |  |
| lib/usage-ledger.js | tokenTotalOf | L606-610 | 合并组四桶求和，用于单调性比较 |  |
| lib/usage-ledger.js | mergedArchiveGroups | L615-658 | archive 现有行与本次扫描行按身份合并：覆盖式更新 + 单调性保护（小于现状保留旧值并记告警）。 |  |
| lib/usage-ledger.js | finalizedGroups | L660-662 | 合并组按 compareIdentityThen('maxSeq') 排序，供归档序列化读取。 |  |
| lib/usage-ledger.js | assertUniqueArchiveRows | L664-672 | 同一完整身份出现多条累计行即报 duplicate-archive，发布前拒绝。 |  |
| lib/usage-ledger.js | archiveRowOf | L674-692 | 把聚合身份投影为固定 15 键数据行（`ts` 取成功解析 session 文件的 ISO 毫秒 mtime、`seq` 取会话内事件序号且不作主键）。 |  |
| lib/usage-ledger.js | archiveTextOf | L694-710 | 说明行（首行唯一）+ 数据行的序列化，归档文本唯一来源。 |  |
| lib/usage-ledger.js | ensureLedgerDirectory | L712-719 | 上下文缺失直接返回；否则先授权再递归建账本目录，随后按目录类型回读校验，失败即抛错。 |  |
| lib/usage-ledger.js | authorizeWriteTarget | L721-723 | 写目标 H/W 双根授权（prepareWriteTarget，含用途与期望类型）。 |  |
| lib/usage-ledger.js | authorizeReadIfPresent | L725-731 | 读目标存在时做只读授权复核，缺失不报错。 |  |
| lib/usage-ledger.js | optionalRead | L733-741 | 容错读：ENOENT 视为不存在，其它错误转 read-failed。 |  |
| lib/usage-ledger.js | recordDiagnostic | L743-755 | 仅在原调用需要留痕时向 Host `logs/dsh-extra-plan/extra-plan-usage-errors.jsonl` 按需追加一行 JSONL；字段恰为字符串 `ts`、`reason`、`message`，`ts` 为诊断发生时间；写失败静默忽略，不阻断启动。 |  |
| lib/usage-ledger.js | reportFailure | L757-767 | 失败统一出口：warn + 写诊断行 + 返回 { status:'failed', reason, error }。 |  |
| lib/usage-ledger.js | quarantineCorruptArchive | L770-789 | 启动归档持锁后复核坏旧账本：缺失或复核通过则不改名；仍坏则把坏账本改名留档为 .corrupt-，按复核错误码写诊断；随后由 archiveLedger 按缺账本路径全量重扫重建并发布。 |  |
| lib/usage-ledger.js | publishArchive | L793-810 | 单目标原子发布：写同目录临时文件 → 预算检查 → rename 覆盖 archive；失败清理临时文件、既有账本原样保留。 |  |
| lib/usage-ledger.js | acquireArchiveLock | L815-835 | 一次 O_EXCL 创建 <archive>.lock 的简易互斥；拿不到即返回未获取，不等待、不接管死锁、不删他人锁。 |  |
| lib/usage-ledger.js | releaseArchiveLock | L838-845 | 仅 unlink 本次 O_EXCL 创建的锁文件，失败只在 try/finally 内忽略，不抛给启动路径。 |  |
| lib/usage-ledger.js | archiveLedger | L853-930 | 直调入口：给定 archive 路径的「聚合 + 覆盖式更新 + 原子发布」，不承担进程互斥。 |  |
| lib/usage-ledger.js | checkBudget | L874-882 | 预算与 onCheck 阶段探针：超时抛 budget-timeout，阶段名供 step-00 M6 断言。 |  |
| lib/usage-ledger.js | skipWithDiagnostic | L933-941 | 可预期跳过（无 host 根/锁忙/扫描失败）时返回 skipped，并仅在原 `recordDiagnostic` 需要留痕时按需写 usage 错误 JSONL；取消不记失败。 |  |
| lib/usage-ledger.js | upToDateArchiveResult | L946-960 | 构造日志 mtime 与账本 ts 无变化的健康终态，报告 archive 现有行/字节并标记零完整用量扫描。 |  |
| lib/usage-ledger.js | startupArchiveUnsafe | L962-1105 | 启动路径主体：host 根判定 → 路径解析与双根授权 → 枚举会话日志只做 statSync → 读旧账本建 sessionId 到 ts 索引并判 changed（目录名命中即跳过，查不到才用首帧 sessionId 兜底）→ 只对 changed 读首帧判白名单 → 命中才解析用量 → 简易锁 → 调 archiveLedger；旧账本严格解析或唯一性校验失败时按全量重扫处理：取锁后先在锁内复核，仍坏则把坏账本改名留档为 .corrupt- 并写原错误码诊断，随后 archiveLedger 按缺账本路径以本轮全量扫描结果重建发布；直调 archiveLedger 仍以原错误码失败且不改写账本；失败转结构化结果，取消按 archive rename 提交边界处理。 |  |
| lib/usage-ledger.js | identityOf | L1015-1020 | 按日志路径缓存首帧身份，同一轮扫描不重复读同一文件头。 |  |
| lib/usage-ledger.js | ledgerHasTimestamp | L1021-1024 | 账本中该会话是否已有与文件 mtime 相等的 ts，用于跳过未变化文件。 |  |
| lib/usage-ledger.js | startupArchive | L1109-1126 | 同步启动归档入口：捕获可处理异常并返回结构化状态，正常由 settings Worker 调用；不作无条件绝不阻断保证。 |  |
| pe-test/_shared/host-deps.mjs | samePath | L15-17 | 测试侧：以 relative 结果为空判定两条路径同指一处，不做大小写归一与真实路径解析。 |  |
| pe-test/_shared/host-deps.mjs | isWithinRoot | L19-23 | 测试侧：判定候选绝对路径是否位于根内（可等于根），非绝对或越界返回假，只做词法比较。 |  |
| pe-test/_shared/host-deps.mjs | explicitPath | L25-31 | 测试侧：以显式安装根构造路径上下文并返回规范化根，失败转成带标签的说明性错误文本。 |  |
| pe-test/_shared/host-deps.mjs | assertWithinRoot | L33-37 | 测试侧：根缺失或候选落在根外即抛错，根内则原样返回候选，供后续探查前统一拦截把关。 |  |
| pe-test/_shared/host-deps.mjs | physicalRoot | L39-51 | 测试侧：对显式根取 realpath 并校验为可读目录，无法证明真实路径即抛错，不探测其它根。 |  |
| pe-test/_shared/host-deps.mjs | proveCandidate | L53-90 | 测试侧：从候选沿父链逐级 lstat 与 realpath，证明每级都在真实根内，并返回候选路径证据。 |  |
| pe-test/_shared/host-deps.mjs | checkHostResolvedResult | L92-103 | 测试侧：要求宿主解析结果为 file URL、落在显式根内且指向真实文件，否则抛出说明性错误。 |  |
| pe-test/_shared/host-deps.mjs | isHostSpecifier | L105-107 | 测试侧：判定请求说明符是否属于宿主包（js-yaml 或 @deepseek-ai 作用域），其余视为普通模块。 |  |
| pe-test/_shared/host-deps.mjs | explicitInstallRoot | L109-113 | 测试侧：读取并规范化安装根环境变量，缺失即抛错，不探测 profile、全局前缀或家目录。 |  |
| pe-test/_shared/host-deps.mjs | anchorCandidates | L115-127 | 生成宿主依赖锚点目录候选并去重 |  |
| pe-test/_shared/host-deps.mjs | exportTarget | L129-146 | 从依赖入口导出目标包的指定绑定 |  |
| pe-test/_shared/host-deps.mjs | manifestState | L148-155 | 测试侧：以 proveCandidate 证明清单路径，缺失或非普通文件返回「缺少 package.json」；读文件并 JSON.parse 一次，读或解析异常返回「清单 JSON 解析失败」，解析结果为空或 typeof 不是 object 时返回「清单不是 JSON 对象」（数组不被此判断排除），成功则返回解析对象与空原因。 |  |
| pe-test/_shared/host-deps.mjs | locateEntry | L157-174 | 测试侧：经 exportTarget 按清单 exports/main 定位入口，根入口未声明时回退 index.js；候选经 proveCandidate 校验存在且为普通文件才返回入口路径与空原因，根入口候选缺失或不合格时再试 index.js，仍失败则返回空入口与失败原因文本。 |  |
| pe-test/_shared/host-deps.mjs | entryOf | L176-180 | 解析宿主依赖导出入口并校验路径 |  |
| pe-test/_shared/host-deps.mjs | findHostAnchor | L182-204 | 选择可用宿主包锚点并报告候选来源 |  |
| pe-test/_shared/host-deps.mjs | scopedEntryOf | L206-216 | 解析scoped包的本地入口路径 |  |
| pe-test/_shared/host-deps.mjs | buildAsyncHookSource | L218-365 | 构造异步import钩子源码供隔离宿主依赖 |  |
| pe-test/_shared/host-deps.mjs | registerHostDeps | L369-429 | 注册测试所需宿主依赖并校验实际版本 |  |
| pe-test/_shared/host-deps.mjs | resolveScoped | L384-390 | 解析scoped宿主包候选路径 |  |
| pe-test/_shared/host-deps.mjs | resolveBare | L391-397 | 解析非scoped宿主包候选路径 |  |
| pe-test/_shared/host-deps.mjs | resolveOne | L399-411 | 按包名统一尝试scoped与bare解析 |  |
| pe-test/_shared/host-preload.mjs | preloadError | L6-11 | 构造带 host-preload 前缀、错误码与冻结明细的错误对象，供预加载各失败分支统一抛出。 |  |
| pe-test/_shared/host-preload.mjs | isAbsolute | L13-16 | 按当前平台判定绝对路径：win32 兼容盘符与 UNC 前缀，其它平台要求前导斜杠，不做存在性检查。 |  |
| pe-test/_shared/host-preload.mjs | explicitInstallRoot | L18-44 | 测试侧：校验安装根环境变量，拒绝空值、变量、家目录缩写、URI 与盘符相对路径，再取真实目录。 |  |
| pe-test/_shared/plan-text.mjs | renderPlanFile | L3-17 | 测试侧：逐点拼装派遣方案正文（修改点、位置/锚点、生成来源命令产物、动作），只做 lines.push 拼接不改文案。 |  |
| pe-test/_shared/plan-text.mjs | renderChecklistFile | L19-27 | 测试侧：逐点拼装验收清单正文（对应修改点、验收定位、期望），只做 lines.push 拼接不改文案。 |  |
| pe-test/_shared/session-finder.mjs | errorCodeOf | L13 | 取出异常的 code 字符串，非对象或无 code 时返回空串，供上层按错误码分流处理 |  |
| pe-test/_shared/session-finder.mjs | errorMessageOf | L14 | 把异常收敛为可读消息文本，Error 取 message，其它值直接转字符串且不抛错 |  |
| pe-test/_shared/session-finder.mjs | isMissingTarget | L15 | 判断异常是否为目标缺失或类型不符，仅这两种错误码返回真，其它错误码一律返回假，不抛错 |  |
| pe-test/_shared/session-finder.mjs | isAbsolute | L16 | 判断传入值是否为非空字符串且属于绝对路径，非字符串直接返回假，不做路径解析也不抛错 |  |
| pe-test/_shared/session-finder.mjs | pathKindOf | L17-20 | 按显式 kind 选项决定路径分类，未指定时绝对路径返回未定、相对路径按工作区处理 |  |
| pe-test/_shared/session-finder.mjs | contextOf | L22-35 | 把调用选项归一为带 pathContext 的维护上下文，缺上下文时按维护参数现建，缺字段抛错 |  |
| pe-test/_shared/session-finder.mjs | hasHostRoot | L37 | 判断上下文是否带非空 hostDataRoot 字符串，用于决定是否再尝试宿主根解析 |  |
| pe-test/_shared/session-finder.mjs | readTarget | L38-41 | 按分类解析目标并做真实根与链接校验，校验失败抛错，成功时返回含真实路径的可读视图 |  |
| pe-test/_shared/session-finder.mjs | tryReadTarget | L42-44 | 读目标的宽松版：目标缺失或类型不符时返回 null，其它错误照常向上抛出，不吞掉权限类错误 |  |
| pe-test/_shared/session-finder.mjs | authorizedAnyPath | L45-58 | 按候选分类顺序尝试授权解析，目标缺失类错误依次降级，根逃逸类错误立即上抛，不越权兜底 |  |
| pe-test/_shared/session-finder.mjs | authorizedLogPath | L59-71 | 在授权目录内按候选日志名逐个探测，命中即返回，全部缺席时返回 null 而不抛错，供上层判空 |  |
| pe-test/_shared/session-finder.mjs | authorizedSessionLogPath | L72-75 | 对外导出的会话日志定位入口：缺少 pathContext 直接抛错，其余委托授权探测 |  |
| pe-test/_shared/session-finder.mjs | logPath | L76-79 | 在目录中按v4、v3、旧名顺序寻找会话日志 |  |
| pe-test/_shared/session-finder.mjs | incompleteError | L83 | 构造带 INCOMPLETE 错误码的会话头不可判定异常，供上层归一为 incomplete 结果 |  |
| pe-test/_shared/session-finder.mjs | insideRealRoot | L84-87 | 判断目标真实路径是否落在给定真实根内，相等或为其子路径为真，越根或跨盘为假，不抛错 |  |
| pe-test/_shared/session-finder.mjs | isLinkPath | L88-97 | 三重判定路径是否为链接：真实路径不等、lstat 判符号链接、readlink 成功，异常吞掉 |  |
| pe-test/_shared/session-finder.mjs | normalize | L91 | 按平台归一化路径：Windows 下转小写，其余只归一分隔符，供链接判定时逐对比较使用 |  |
| pe-test/_shared/session-finder.mjs | validatedView | L98-103 | 把视图对象校验成可信读目标：策略目标直接校验，分类路径走授权解析，非法返回 null |  |
| pe-test/_shared/session-finder.mjs | readDiscoveryHead | L104-140 | 测试侧：只打开已定位的 log.realPath，在字节上限内一次读满日志头并用严格解码器从字节 0 起解帧，逐行取首个 type 含 session 的元数据；空文件、首帧前坏字节、坏帧、非法 UTF-8、坏 JSON、无元数据或超限均抛 INCOMPLETE。 |  |
| pe-test/_shared/session-finder.mjs | metaOf | L111-116 | 从已解析行提取会话元数据，仅当类型含 session 时返回，否则返回 null 不做猜测 |  |
| pe-test/_shared/session-finder.mjs | idVariants | L141 | 由会话 ID 派生带前缀、裸名与补前缀三种写法，返回集合供宽松匹配与去重时使用，不校验合法性 |  |
| pe-test/_shared/session-finder.mjs | sameId | L142 | 判断两个 ID 字符串是否属同一会话，任一侧非字符串即为假，否则比较派生出的变体集合 |  |
| pe-test/_shared/session-finder.mjs | byName | L143 | 按目录名或会话ID匹配候选 |  |
| pe-test/_shared/session-finder.mjs | directChildren | L144-165 | 枚举主会话目录的直接子目录，按链接、越根、候选上限逐项拦截；每个候选只定位一次日志，同一 log 交给读头并按父会话 ID 过滤。 |  |
| pe-test/_shared/session-finder.mjs | selectedGroup | L166-171 | 装配显式选择结果：以主会话目录为基，按开关追加直接子目录，并带上路径分类与根路径 |  |
| pe-test/_shared/session-finder.mjs | explicitPathResult | L172-178 | 把显式路径参数转成选择结果，目录内无会话日志时返回未找到，且不从其子孙目录枚举会话 |  |
| pe-test/_shared/session-finder.mjs | looksLikePath | L179-183 | 判断参数是否形似路径：绝对路径、分隔符、盘符、URL、环境变量与波浪号开头均算路径 |  |
| pe-test/_shared/session-finder.mjs | sessionRootTarget | L184-187 | 取上下文里的会话根目标并校验为可读目录，不可用或类型不符时返回 null，不向上抛错 |  |
| pe-test/_shared/session-finder.mjs | exactIdResult | L188-213 | 按 ID 模式在会话根内匹配变体目录并定位日志；多候选命中返回 ambiguous 及 candidates。缺 ID 模式所需显式选项等无效选择、ID 目标为链接时返回带 `inputError: true` 的 unavailable，真实会话根不可用则不带该标记；未命中返回 notfound 并区分“未找到匹配会话 ID 的目录”与“匹配的会话目录缺少可读取的会话日志”，位置参数与公共 `--session` 不一致也返回 notfound 并注明原因。 |  |
| pe-test/_shared/session-finder.mjs | contextSelectionResult | L214-225 | 按上下文里的会话模式分发选择：none 直接返回不探测，id 精确匹配，dir 校验单目录 |  |
| pe-test/_shared/session-finder.mjs | findSession | L226-245 | 返回显式或自动会话定位结果及关联子会话；公共会话选项与位置参数冲突返回 conflict，歧义由 exactIdResult 返回 ambiguous。裸 ID 未显式配 `--session`/`--sessions-dir`、上下文或参数解析异常等无效显式选择返回带 `inputError: true` 的 unavailable，真实根/目标不可用不带该标记；notfound 保留定位器的区分原因（显式目标不是会话目录、显式单会话目录缺少会话日志、未找到匹配 ID 的目录、匹配目录缺少可读日志、位置参数与公共 `--session` 不一致），INCOMPLETE 单列，缺失目标异常按错误消息归 notfound。 |  |
| pe-test/_shared/session-fixture.mjs | hostTypeOf | L21-25 | 按 DTO kind 反查唯一宿主事件 type，映射缺失或非唯一即抛错，避免静默写出错形状的行。 |  |
| pe-test/_shared/session-fixture.mjs | hostEvent | L41 | 宿主事件行信封，产出 { type, data }，键序固定，落盘字节依赖该顺序。 |  |
| pe-test/_shared/session-fixture.mjs | session | L43 | 入参 id 与可选 fields，返回 session 事件对象 |  |
| pe-test/_shared/session-fixture.mjs | descriptor | L44 | 无入参，返回 subagent/descriptor 事件（continuable） |  |
| pe-test/_shared/session-fixture.mjs | call | L45 | 入参 name/callId/argumentsValue，返回 tool/call 事件，arguments 已序列化 |  |
| pe-test/_shared/session-fixture.mjs | canonicalResultMessage | L48-55 | 私有未导出，被 result/inboxResult/badIdentityResult 复用，产 tool 角色规范消息 |  |
| pe-test/_shared/session-fixture.mjs | result | L56 | 入参 callId/isError/text，返回 tool/result 事件 |  |
| pe-test/_shared/session-fixture.mjs | inboxResult | L57 | 入参 callId/text，返回 agent/inbox/spliced 事件，isError 固定 true |  |
| pe-test/_shared/session-fixture.mjs | badIdentityResult | L58 | 入参 callId/text，返回 source.callId 故意错配（other- 前缀）的 tool/result，用于身份非法取证 |  |
| pe-test/_shared/session-fixture.mjs | writeSession | L60-64 | 入参目录/文件名/事件数组，mkdirSync 后 zstdCompressSync 写盘，无返回值 |  |
| pe-test/_shared/session-fixture.mjs | replayJsonl | L66-85 | 入参压缩文件路径，用 decodedJsonlLines 流式严格解码并统计物理行与非法 JSON 行，返回 { file, frameCount, rowCount, invalid, invalidRows }，解码异常补文件路径。 |  |
| pe-test/_shared/session-fixture.mjs | syntheticFrame | L87-97 | 入参 block 数组与 contentSize，手工拼 zstd 帧头与 3 字节 block header，返回 Buffer |  |
| pe-test/_shared/session-fixture.mjs | g5MultiFrame | L99-108 | 入参 raw Buffer 与切点数组，按切点分帧压缩拼接，cuts 末项必须为 raw.length 否则抛错，返回单 Buffer。 |  |
| pe-test/_shared/session-fixture.mjs | skippable | L109-115 | 入参 payload，写 0x184d2a50 魔数与长度，返回可跳过帧 Buffer |  |
| pe-test/_shared/test-cli-report.mjs | clean | L16 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | brief | L17 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | firstLine | L18 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | reportTarget | L20-22 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | newReportDirectory | L24-35 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | writeTestReport | L37-41 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | testRawEnv | L44-49 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | captureTestInvocation | L51-76 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | legacyAnomaly | L78-84 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | collectTestAnomalies | L86-114 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | items | L87 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | h1DeferredNotice | L116-120 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | formatTestSummary | L122-131 | 格式化公开摘要；可在报告路径前追加单条 H1 跳过提示，提示不进入异常计数。 |  |
| pe-test/_shared/test-cli-report.mjs | writeStream | L133-137 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | combinedState | L139-141 | （待补充） |  |
| pe-test/_shared/test-cli-report.mjs | enterTestCli | L144-192 | 公开分项报告包装；AUTO 可信原始失败兜底退出，H1 未启动提示仅展示，保留子进程事实及取证原口径。 |  |
| pe-test/_shared/test-output.mjs | digest | L14-16 | 计算UTF-8文本SHA-256摘要 |  |
| pe-test/_shared/test-output.mjs | normalize | L18-38 | 递归稳定化值并处理循环引用与特殊类型，以无原型对象保留 __proto__ 等自有键。 |  |
| pe-test/_shared/test-output.mjs | stableStringify | L40-44 | 按键排序序列化断言值 |  |
| pe-test/_shared/test-output.mjs | parseOutputMode | L48-71 | 解析 compact、verbose、full 模式及优先级；--output-mode 至多出现一次，每个值逐次校验。 |  |
| pe-test/_shared/test-output.mjs | setExplicit | L52-58 | parseOutputMode 内部辅助：逐项校验显式输出模式值、拒绝重复并记录最终显式值。 |  |
| pe-test/_shared/test-output.mjs | summarizeValue | L73-85 | 将成功大对象压缩为类型、键数和预览摘要，超长键名截断并附长度与摘要。 |  |
| pe-test/_shared/test-output.mjs | createBoundedEmitter | L88-108 | 创建有界诊断输出 emitter：每个实例独立计数，默认（或非法上限回落）单次最多输出 200 条普通行、单行最多 1000 字符，超长截断并加省略号；普通行经 sink 输出并返回 true，超过行数上限后首次再调用仅向该 sink 输出一条 OUTPUT-LIMIT 提示，后续静默并返回 false，不改全局状态或退出码。 |  |
| pe-test/_shared/test-output.mjs | assertionLine | L110-115 | 按模式渲染断言并始终保留失败差异 |  |
| pe-test/_shared/test-output.mjs | createOutput | L117-157 | 创建统一断言、结构化输出与统计接口 |  |
| pe-test/_shared/test-output.mjs | emit | L122-125 | 将普通行或错误行写入对应通道 |  |
| pe-test/_shared/test-output.mjs | assertion | L126-131 | 输出断言行并返回布尔结果 |  |
| pe-test/_shared/test-output.mjs | structured | L132-137 | 按模式输出完整值或稳定摘要 |  |
| pe-test/_shared/test-output.mjs | detail | L138-140 | 仅在full或强制条件下输出细节 |  |
| pe-test/_shared/test-output.mjs | marker | L141-148 | 输出SKIP、HUMAN等结构化状态标记 |  |
| pe-test/_shared/test-output.mjs | summary | L149-155 | 输出统一通过失败及扩展状态统计 |  |
| pe-test/_shared/test-output.mjs | recordTestAnomaly | L166-183 | （待补充） |  |
| pe-test/_shared/test-output.mjs | workspaceTarget | L185-188 | 测试侧：把输出相对路径按工作区策略解析为受控目标，空串或非字符串直接抛错，不做兜底。 |  |
| pe-test/_shared/test-output.mjs | workspacePathOf | L190-192 | 测试侧：返回工作区受控目标的绝对路径字符串，供证据读取与写盘复用，越界时直接抛错。 |  |
| pe-test/_shared/test-output.mjs | prepareOutputDirectory | L194-202 | 测试侧：准备输出目录，目标缺失时按文件语义重试准备，仅吞目标缺失一类错误，其余抛出。 |  |
| pe-test/_shared/test-output.mjs | prepareOutputFile | L204-207 | 测试侧：在工作区策略下准备输出文件目标，路径越界或非法即抛错，不做静默回退或兜底。 |  |
| pe-test/_shared/test-output.mjs | contentEvidence | L209-211 | 统计文本 UTF-8 字节数、CRLF/LF 行数与 SHA-256，供 fileEvidence 与合并 raw 证据共用。 |  |
| pe-test/_shared/test-output.mjs | fileEvidence | L213-218 | 读取文件并计算 bytes、lines、SHA-256，只接收单参路径。 |  |
| pe-test/_shared/test-output.mjs | writeRawEvidence | L220-238 | 保存 stdout、stderr 并返回合并证据统计，与 fileEvidence 共用 contentEvidence。 |  |
| pe-test/_shared/test-output.mjs | bytesOf | L227 | （待补充） |  |
| pe-test/_shared/test-output.mjs | byteEvidence | L240-243 | （待补充） |  |
| pe-test/_shared/test-output.mjs | sha256Text | L245-247 | 对文本返回SHA-256用于raw复核 |  |
| pe-test/_shared/v4-tool-result.mjs | isObject | L2 | 判定非空普通对象 |  |
| pe-test/_shared/v4-tool-result.mjs | isToolResultType | L4-6 | 判定事件是否为tool/result类型 |  |
| pe-test/_shared/v4-tool-result.mjs | toolResultOf | L8-22 | 从v4事件提取调用ID、错误标记和文本 |  |
| pe-test/_shared/workspace-paths.mjs | factoryError | L11-16 | 构造带 code 与冻结 details 的 TypeError，统一夹具错误形状，不包装原始错误。 |  |
| pe-test/_shared/workspace-paths.mjs | isAbsolute | L18-22 | 按平台判定路径是否绝对：Windows 认盘符与 UNC 前缀，其它平台只认斜杠开头。 |  |
| pe-test/_shared/workspace-paths.mjs | lexical | L24-35 | 词法审查路径串：空值、NUL、变量、drive-relative 与 URI 一律拒绝，不查文件系统。 |  |
| pe-test/_shared/workspace-paths.mjs | keyOf | L37-40 | 把路径归一化为比较键，Windows 下额外转成小写，只做字符串层面的归一，不访问磁盘。 |  |
| pe-test/_shared/workspace-paths.mjs | within | L42-48 | 判断候选路径是否位于根内或与根相同，相对化后拒绝越界结果与绝对结果，不访问磁盘。 |  |
| pe-test/_shared/workspace-paths.mjs | requireAbsoluteRoot | L50-56 | 先做词法审查再要求给出显式绝对路径，不满足即抛错，通过时返回归一化后的绝对路径。 |  |
| pe-test/_shared/workspace-paths.mjs | assertExistingChain | L58-82 | 从候选路径开始逐级上溯校验父链的真实性与符号链接，越界、链接或缺失锚点一律抛错。 |  |
| pe-test/_shared/workspace-paths.mjs | repoRoot | L84-108 | 由模块位置推出维护根并校验 pe-test 目录与根包身份锚点（读根 package.json 的 name 为 dsh-extra-plan，且根 index.js 与 cordis.patch.yml 为文件），结构不符即抛错。 |  |
| pe-test/_shared/workspace-paths.mjs | fixtureLabel | L110-116 | 校验夹具标签：缺省值为 fixture，含路径分隔符、上跳点或空白字符一律抛错。 |  |
| pe-test/_shared/workspace-paths.mjs | getWorkspaceRoot | L118-120 | 返回由结构锚定的工作区根，它同时也是维护根的唯一定义来源，也不读取任何环境变量。 |  |
| pe-test/_shared/workspace-paths.mjs | makeFixtureDir | L122-161 | 在 test-tmp 下创建唯一夹具目录树并返回冻结句柄，目录重名时自动重试，最多五次。 |  |
| pe-test/_shared/workspace-paths.mjs | cleanup | L150-153 | 夹具句柄上的清理闭包，先复验父链再递归删除整个夹具根，绝不触碰夹具以外的任何路径。 |  |
| pe-test/_shared/workspace-paths.mjs | resolveEvidencePath | L163-195 | 把相对证据路径解析到证据根内并返回候选路径；证据根默认在工作区内，非法路径、词法越界或最终路径越界均抛错。随后从候选路径上溯到最近存在项（候选本身或其父级）做真实路径核验：探查失败、父链未到达工作区、真实路径解析失败或真实链路越出工作区均抛错。 |  |
| pe-test/_shared/workspace-paths.mjs | fixtureRootOf | L197-204 | 校验 fixture 句柄并取出工作区根与夹具根，非对象、缺字段或越界一律抛错。 |  |
| pe-test/_shared/workspace-paths.mjs | createIsolatedEnv | L206-242 | 由夹具句柄构造冻结的隔离环境变量，家目录、临时目录与各类缓存目录都指向夹具内部。 |  |
| pe-test/_shared/workspace-paths.mjs | isRecord | L255-257 | 判断入参是否为非空且非数组的普通对象，只用于选项形状校验，不检查具体的键名与值。 |  |
| pe-test/_shared/workspace-paths.mjs | strictMaintenancePath | L259-263 | 维护类路径串校验：必须是非空字符串且没有首尾空白，通过后再交给严苛的词法审查流程。 |  |
| pe-test/_shared/workspace-paths.mjs | strictAbsoluteMaintenancePath | L265-268 | 在严格路径校验之上再要求显式绝对路径，通过时返回归一化后的绝对结果，不满足即抛错。 |  |
| pe-test/_shared/workspace-paths.mjs | strictMaintenanceSegment | L270-276 | 要求单段名称：拒绝点、路径分隔符与空白字符，专门用于 profile 与会话标识。 |  |
| pe-test/_shared/workspace-paths.mjs | strictSessionScopePath | L278-282 | 会话作用域路径校验，会在严格路径校验之上额外拒绝当前目录与父目录这两类相对写法。 |  |
| pe-test/_shared/workspace-paths.mjs | nextMaintenanceValue | L284-290 | 取选项之后的紧邻下一个参数作为该选项的值，值缺失或误以双横线开头都会抛出缺值错误。 |  |
| pe-test/_shared/workspace-paths.mjs | markMaintenanceOption | L292-295 | 登记已经出现过的选项，同一选项重复出现时立即抛错，防止后者静默覆盖前一次给出的值。 |  |
| pe-test/_shared/workspace-paths.mjs | sameStringArray | L297-299 | 逐项比较两个字符串数组是否等长而且顺序一致，任何一侧不是数组的情形都直接返回假。 |  |
| pe-test/_shared/workspace-paths.mjs | parseMaintenanceArgs | L301-408 | 把维护命令行参数解析为冻结结构，校验会话与账本的互斥组合，其余参数留存为域参数。 |  |
| pe-test/_shared/workspace-paths.mjs | rejectOtherCategory | L410-412 | 拒绝保留类别 Other，只做与大小写无关的字符串比较，不做其它类型或语义校验。 |  |
| pe-test/_shared/workspace-paths.mjs | rejectUnknownKeys | L414-421 | 检查记录中是否存在白名单之外的键，先判定该值是否保留类别，再抛出未知选项的错误。 |  |
| pe-test/_shared/workspace-paths.mjs | contextOptionsOf | L423-443 | 校验维护上下文的选项：禁止覆盖工作区根与宿主数据根，出现任何未知键一律予以拒绝。 |  |
| pe-test/_shared/workspace-paths.mjs | chooseContextValue | L445-450 | 在嵌套值与顶层值之间取值，若两者同时出现而且彼此并不相等，就立即抛出冲突错误而不取其一。 |  |
| pe-test/_shared/workspace-paths.mjs | normalizeSessionOptions | L452-481 | 归一化会话选项并校验互斥与必配的搭配关系，模式与实际字段不一致时立即抛出明确错误。 |  |
| pe-test/_shared/workspace-paths.mjs | normalizeLedgerOptions | L483-504 | 把账本选项归一化为活动路径与模式两项，模式非法或与路径不一致时就会立即抛出错误。 |  |
| pe-test/_shared/workspace-paths.mjs | normalizeRequestTrace | L506-512 | 归一化请求追踪路径，接受字符串或带 path 字段的对象，空值返回 null 而不抛错。 |  |
| pe-test/_shared/workspace-paths.mjs | normalizeDomainArgv | L514-525 | 归一化领域参数数组，argv 与 domainArgv 不一致即抛错，每项都须为字符串，通过后返回冻结副本。 |  |
| pe-test/_shared/workspace-paths.mjs | policyTargetFor | L527-536 | 按目标类别走路径策略解析目标，并把策略异常转成夹具错误码、保留原始原因后再抛出。 |  |
| pe-test/_shared/workspace-paths.mjs | targetView | L538-555 | 把策略目标封装为只读视图，标注可写性与物理证明方式，其中写权限只授予工作区目标。 |  |
| pe-test/_shared/workspace-paths.mjs | targetForInput | L557-576 | 按绝对性与根归属选择工作区或宿主目标，越界、缺宿主根或落在双根之外时都抛出错误。 |  |
| pe-test/_shared/workspace-paths.mjs | createMaintenanceContext | L578-688 | 组装维护上下文：归一全部选项、定位会话与账本目标，最后输出授权矩阵与各用途能力表。 |  |
| pe-test/_shared/zstd-frames.mjs | frameEndAt | L9-37 | 在已验证 magic 的帧起点解析 FCS/字典/checksum 与 raw/RLE/compressed 块，只返回当前帧结束位置；不完整或非法块边界返回 null。 | 私有边界算法由 framesOf 与严格逐帧解码复用，不扫描后续帧。 |
| pe-test/_shared/zstd-frames.mjs | framesOf | L39-58 | 容错扫描完整 zstd 普通帧边界，按声明长度整体跳过合法 skippable 帧，截断或不完整处停止；不返回 skippable 帧。 |  |
| pe-test/_shared/zstd-frames.mjs | decompressedFrameBytes | L60-88 | 逐帧计算一次边界并解压，边界解析次数随帧数线性增长；按长度跳过 skippable 载荷，产出每帧的 { bytes, frameNo, byteOffset }，截断/非法 magic/无完整帧抛出不完整错误。 | skippable 载荷内的 zstd magic 不作为真实帧。 |
| pe-test/_shared/zstd-frames.mjs | decodedJsonlLines | L90-126 | 以 fatal UTF-8 TextDecoder 跨帧累积并按物理换行 yield { lineNo, line }，保留 CR/空行/末行无换行；UTF-8 异常附帧序号、压缩字节偏移与行号，分行保留 searchFrom 避免重扫前缀。 |  |
| scripts/generate-runtime-defaults.mjs | repositoryRootFromKnownLayout | L18-32 | 从脚本位置向上推导仓库根，package.json、index.js 与 cordis.patch.yml 缺任一或包名不符即返回 null 不抛错。 |  |
| scripts/generate-runtime-defaults.mjs | roleDefinitionFile | L58-60 | 按角色 id 拼出角色 definition 产出文件名，只做路径拼接不校验目录是否存在。 |  |
| scripts/generate-runtime-defaults.mjs | runtimeDefaultsFromTemplate | L62-67 | 按设置合同逐键调用模板 resolver 读取默认值；模板字段缺失、歧义或值不合法时报错。 |  |
| scripts/generate-runtime-defaults.mjs | renderRuntimeDefaults | L69-79 | 渲染 preset-defaults 产物文本，冻结默认设置并导出探索预算与规划者后缀两个别名。 |  |
| scripts/generate-runtime-defaults.mjs | clientFieldMetadata | L85-98 | 抽取设置项的客户端字段元数据，缺 ui 元数据即抛错，只搬运白名单内的可选键与控件类型。 |  |
| scripts/generate-runtime-defaults.mjs | clientFieldLines | L100-106 | 把一组设置项渲染成冻结数组的源码行，逐项 JSON 序列化后按固定缩进拼接为一行声明。 |  |
| scripts/generate-runtime-defaults.mjs | renderClientFieldBlock | L108-119 | 渲染客户端字段生成块，分组必须恰为 12 项 extra-plan 加 1 项 host-rows 否则抛错。 |  |
| scripts/generate-runtime-defaults.mjs | markerMatches | L121-124 | 找出整行只含指定注释标记的行，标记先做正则元字符转义再逐行匹配，不做任何模糊匹配。 |  |
| scripts/generate-runtime-defaults.mjs | clientFieldMarkerRange | L126-134 | 定位客户端源里两处字段生成标记的区间，标记缺失、重复或逆序均抛错并识别换行风格。 |  |
| scripts/generate-runtime-defaults.mjs | renderClientFields | L136-141 | 用生成的字段块替换客户端源中两标记之间的内容，非字符串入参抛错，保留原文件换行风格。 |  |
| scripts/generate-runtime-defaults.mjs | separatorIndexOf | L146-148 | 返回首个顶格 YAML 文档分隔行的下标，找不到时返回 -1 而不抛错，也不改动入参。 |  |
| scripts/generate-runtime-defaults.mjs | topLevelRowsOf | L151-161 | 抽取模板第一文档的顶层条目区间，缺根级条目即抛错，保留注释与 group 原文。 |  |
| scripts/generate-runtime-defaults.mjs | secondDocumentOf | L164-169 | 抽取模板第二文档分隔行之后的全部原文行，缺分隔行即抛错，不做任何解析、也不做形状校验。 |  |
| scripts/generate-runtime-defaults.mjs | indentBlock | L171-174 | 给整块文本的每一行统一增加缩进量，默认两空格，空行保持为空不加空格，返回新数组。 |  |
| scripts/generate-runtime-defaults.mjs | indentOf | L176-180 | 数出行首连续空格的数量作为缩进量，只认空格字符，制表符与其它空白字符一律不计入。 |  |
| scripts/generate-runtime-defaults.mjs | shiftBlock | L182-190 | 把整块文本按指定缩进量整体平移，返回新数组而不改动原块，平移后缩进为负即抛错终止。 |  |
| scripts/generate-runtime-defaults.mjs | rawBlockFrom | L196-207 | 从起始行起取其下更深缩进的连续行组成整块，遇同级行即结束，尾部空行一律剔除干净。 |  |
| scripts/generate-runtime-defaults.mjs | quoteYamlSingle | L209-211 | 用单引号包裹 YAML 标量并转义内部单引号，不做双引号或其它引号形态的判断与回退。 |  |
| scripts/generate-runtime-defaults.mjs | assertDefinition | L213-229 | 校验主 definition 结构：id、名称、插件及 delegation 组 7 子行，不符即抛错。 |  |
| scripts/generate-runtime-defaults.mjs | renderPresetDefinition | L231-233 | 渲染并校验主预设 definition；公开入口仅返回文本。 |  |
| scripts/generate-runtime-defaults.mjs | renderMainDefinition | L235-255 | 单次解析 preset.yml 与生成的主 definition，校验结构后返回文本及已解析对象。 |  |
| scripts/generate-runtime-defaults.mjs | mainExtraPlanRowBlock | L258-269 | 从主 definition 取出 extra-plan 子行的原文块与 config 块，缺行或缺 config 抛错。 |  |
| scripts/generate-runtime-defaults.mjs | personaPrefixBlock | L272-298 | 在角色源里找解析值逐字相等的 personaPrefix 折叠块，多个候选逐个试，找不到抛错。 |  |
| scripts/generate-runtime-defaults.mjs | roleToolsBlock | L301-312 | 按角色序号取出对应 tools 列表的原文行，tools 行数与角色数不符即抛错。 |  |
| scripts/generate-runtime-defaults.mjs | findRowById | L315-326 | 深度优先递归查行 id，含 group 行的子行数组，未命中返回 null 而不抛错。 |  |
| scripts/generate-runtime-defaults.mjs | presentationModeFromDefinition | L333-339 | 根据已解析主 definition 的 executor 行判定 native/ptc，缺失或冲突回落设置合同默认。 |  |
| scripts/generate-runtime-defaults.mjs | mainToolPresentationMode | L341-344 | 由主 definition 的 executor 行判定 native 或 ptc，缺行、多行或解析异常回落合同默认。 |  |
| scripts/generate-runtime-defaults.mjs | assertRoleSource | L346-370 | 校验角色源的行数与顺序、必填字段，手写 gateWords 或 executor 行一律抛错。 |  |
| scripts/generate-runtime-defaults.mjs | assertRoleDefinition | L372-392 | 校验生成的角色 definition：首两行固定，末行恰一行 executor 且不带 config，不符即抛错。 |  |
| scripts/generate-runtime-defaults.mjs | renderRoleDefinitions | L399-401 | 渲染全部角色 definition，逐字复制主预设 extra-plan 行 config 并回读逐条比对。 |  |
| scripts/generate-runtime-defaults.mjs | renderRoleDefinitionsWithMode | L403-447 | 按已解析主 definition 所选执行模式渲染角色产物，逐条验证字段和复制的配置。 |  |
| scripts/generate-runtime-defaults.mjs | parseGeneratorYaml | L449-452 | 解析带标签的 YAML，失败时保留原始 cause。 |  |
| scripts/generate-runtime-defaults.mjs | checkOutput | L454-470 | 授权只读路径后比对产物字节；分别返回缺失与过期，授权和内容读取错误保留原始 cause。 |  |
| scripts/generate-runtime-defaults.mjs | assertOutputsCurrent | L472-480 | 按目标顺序汇总只读检查中的缺件和过期，抛出带逐目标问题和 cause 的聚合错误。 |  |
| scripts/generate-runtime-defaults.mjs | publishFsOpsOf | L485-488 | 用调用方传入的覆盖项逐键覆盖默认文件操作集合，覆盖项非对象时整体退回默认集合，不抛错。 |  |
| scripts/generate-runtime-defaults.mjs | uniquePaths | L490-492 | 按出现顺序对路径列表去重，既不解析也不校验路径合法性，且不改变元素的原始字符串。 |  |
| scripts/generate-runtime-defaults.mjs | cleanupPublishFiles | L494-502 | 按路径去重清理本次拥有的辅助文件；不存在不算失败，单条失败保留原始异常并继续清理。 |  |
| scripts/generate-runtime-defaults.mjs | inspectPublishResidue | L504-513 | 核验本次辅助文件，分别列出确实存在与无法核验的路径。 |  |
| scripts/generate-runtime-defaults.mjs | restorePublishedEntry | L515-528 | 按备份还原单条已发布产物，原本无文件则删除目标文件，失败只返回描述字符串而不抛错。 |  |
| scripts/generate-runtime-defaults.mjs | publishFailure | L530-542 | 构造区分未提交和已提交清理异常的错误，保留阶段、原始原因、恢复与残留明细。 |  |
| scripts/generate-runtime-defaults.mjs | describe | L533-534 | 格式化本次清理失败记录：保留目标路径与原始错误摘要。 |  |
| scripts/generate-runtime-defaults.mjs | normalizedOutputEntries | L544-553 | 把各产出条目的路径解析为绝对路径并查重，重复目标即抛错，并报出冲突的两个来源标签。 |  |
| scripts/generate-runtime-defaults.mjs | publishGeneratedOutputs | L555-605 | 七产物替换并确认就位后提交；提交前出错尝试逆序恢复，提交后清理异常不回滚。 |  |
| scripts/generate-runtime-defaults.mjs | registerPublishPath | L607-614 | 登记本事务的辅助文件；独占创建发生重名冲突时不把他方路径纳入清理。 |  |
| scripts/generate-runtime-defaults.mjs | generatorPathContext | L617-624 | 复用显式路径上下文；未传时由 createPathContext 校验并创建，只默认仓库工作区，H 与能力须明示。 |  |
| scripts/generate-runtime-defaults.mjs | inputPathSpec | L626-633 | 归一化输入类别与权限选项，类别非 workspace 或 host 即抛错，缺省按 workspace。 |  |
| scripts/generate-runtime-defaults.mjs | readGeneratorInput | L635-641 | 按输入类别解析路径并做只读文件校验，返回校验后的规范路径，不读取也不返回文件内容。 |  |
| scripts/generate-runtime-defaults.mjs | pathEntryExists | L643-651 | 判断路径是否存在，ENOENT 与 ENOTDIR 视为不存在，其余错误照原样抛错。 |  |
| scripts/generate-runtime-defaults.mjs | ensureWorkspaceOutputParent | L653-667 | 逐级补建缺失父目录，创建后复验类型；失败抛错，不回滚之前已创建的目录。 |  |
| scripts/generate-runtime-defaults.mjs | generatorOutputTarget | L669-677 | 解析生成输出目标，非 check 模式强制工作区类，缺省用途为 generator-output。 |  |
| scripts/generate-runtime-defaults.mjs | outputEntryTarget | L679-689 | 按条目类别与用途解析单条产出目标路径，补齐缺省值后再走宿主或工作区的路径解析分支。 |  |
| scripts/generate-runtime-defaults.mjs | authorizeOutputEntries | L691-700 | 发布模式仅授权工作区目标，并预建缺失父目录后复验；只读检查另行授权。 |  |
| scripts/generate-runtime-defaults.mjs | outputMetadata | L702-709 | 提取已启用产出目标的类别、能力与用途元数据。 |  |
| scripts/generate-runtime-defaults.mjs | generateRuntimeDefaults | L720-805 | 渲染并校验产物；检查模式只读汇总缺件与过期，发布模式区分提交前故障和提交后清理异常。 |  |
| scripts/generate-runtime-defaults.mjs | invokedAsMain | L807-810 | 判断本脚本是否被直接执行，进程参数缺失时返回假，只做路径比较，不去改变进程状态。 |  |

---

*本文件由脚本增量维护；直接编辑功能描述/备注列是安全的。*
