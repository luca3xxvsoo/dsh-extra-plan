# 维护手册（备份、修改、回归与交付）

> 本文回答“怎么安全改、改完跑什么”。机制理由读 [ai-机制设计](ai-机制设计.md)，流程交接读 [ai-流程备查](ai-流程备查.md)。

## 动手前

1. **先读与登记**：先读方案和验收文件，再读所有目标文件；按原章节建立迁移矩阵。没有矩阵证据的段落默认保留。维护 dsh-extra-plan 项目时，每次派遣执行者或验收者都要让 prompt、方案和验收工件显式携带项目专属当前态/历史归档约束及适用范围。
2. **唯一备份**：修改前把实际改动文件按原目录镜像到唯一 `.extra-plan/backup-dsh-extra-plan-<任务名>-<YYYYMMDDHHMMSS>/`；同一任务续跑沿用对应目录，不覆盖原始镜像。文件镜像和子块独立回退是人工纪律，不声称已有自动闸门。
3. **范围**：仅修改用户真实需求对应且已批准方案列明的工作区文件；根 `README.md`、官方 dsh/官方预设、生产环境、profile、`$DSH_HOME`、真实会话、reports、backup 与 context fixture 不作源改动。`agent.cordis.yml` 的非引导词说明/工具行仅在用户明确授权且批准方案列明时有限修改；persona、四角色 personaPrefix、bootstrapPersona/bootstrapReadHint/plannerPromptSuffix、gateWords 与其它引导词原文同样仅在用户明确授权且批准方案列明时修改，两者均单次授权不延续，其他文件按任务批准范围执行。不得执行 `git reset`、`git checkout`、`git clean`。
4. **备份后再改**：改预设时只改作者源并由生成器重建，生成物不得手改；作者源非引导词与引导词一律仅在用户明确授权且批准方案列明时修改（单次授权不延续），改完全部引导词逐字对拍。生产部署由用户执行，仓库验收不是部署许可。
5. **嵌套命令纪律**：涉及 `run_code`/PowerShell/字符串拼接时，先按最终语言写正确文本，再逐层转义，写后解析回放；Markdown 不伪造代码语法结果。

## save_plan 并行交接、冻结与复验

- 续跑先沿用对应任务的既有增量备份目录；原始镜像及 manifest 不覆盖。失败修复另建独立 checkpoint，不能把失败版本写回原镜像，也不能用回滚删除此前已存在的 validator 或保留的未提交实现。
- `SAVE_PLAN_LIMITS` 的唯一限制真源是 [save-contract.js](../../lib/save-contract.js)；本文只引用真源，不复制运行时限值。方案/验收工件自身携带模式、任务/组、检查与交接约定，某次任务的任务、检查、文件数量不作为未来模板。
- 正文格式和字段关系以 [save-plan-validation.js](../../lib/save-plan-validation.js) 为真源，保存与草稿修复共用的源文件和证据核实以 [save-source-verification.js](../../lib/save-source-verification.js) 为准；这里不复制另一张硬限制数值表。
- **save_plan 调用**：见 [save_plan 工具规格](../../lib/save-plan-spec.js)。modify 的每个修改点必填起止两端的 `range`（段写 `L41-43`，单行写 `L41-41`），锚点须逐字复制自修改范围首行原文；重复文本不再靠 `range` 缩小查找，同一行内的重复不妨碍定位。反查只核对修改范围首行，命中即回填该范围（归一化为修改前 L起-止 行号），首行不匹配、范围缺失或无效只报路径与点位且不回填。单点跨度上限与同任务同文件区间不得相交，上限只读 [save-contract.js](../../lib/save-contract.js)；验收定位仍写修改后的符号、结构或行为。空文件以“空文件”为锚点，免填 `range`，填写合法 `range` 时被忽略、不写入方案；新建、删除、生成仍不填 `range`。具体改哪处写入动作。
- **备份目录与备份范围**：备份目录统一放 `.extra-plan/` 下，目录名由 `spec.backupFolder` 加转正落盘时追加的 14 位时间戳构成；方案含 operation 为 `modify` 或 `delete` 的文件时该字段必填，名称净化与字符集复用 `sanitizeTaskName`、长度上限只读 [save-contract.js](../../lib/save-contract.js)；备份范围是该方案内所有 operation 为 `modify` 或 `delete` 的文件按 pathKey 去重后按首次出现顺序（任务文件顺序再接收尾文件顺序）；备份是本批开工前状态，不是 git 提交内容。
- 验收按同文件、同操作、对应 `M` 点、修改后新定位和客观期望核对，不要求改后行号等于改前；取证写当前真实行号，原方案不回写追坐标。
- **工件字段（不是工具输入）**：以下 `M` 编号与修改位置为正式卷的输出；草稿修复只对本次方案卷的 `spec` 待修区使用 `jsonPath` + `value`，不按行编辑。
  - 方案段：`主文件：src/example.js` → `文件操作：修改` → `修改点：M1` → `修改位置：L12-20` → `定位锚点：function buildConfig` → `修改：删改……`
  - 验收段：`同文件/操作：src/example.js / 修改` → `对应修改点：M1` → `验收定位：buildConfig 及行为用例` → `客观期望：……` → `禁止/正式验收：……`
- 执行者回报任务/文件范围、自检和阻塞；自检不等于正式验收。需要写临时产物的执行取证由获批执行者或直行主会话运行并保存原始 stdout/stderr/退出码，reviewer 保持只读并独立读取；同一公共检查只由一个领取者运行，其他任务/收尾/全局复用同一冻结轮证据。
- 各组产出稳定后可先记录组级快照并开始对应组验收；所有数字任务与收尾完成后再记录最终冻结状态并做全局收口。源文件、检查条件、授权范围或源版本发生变化，受影响共享证据（同轮证据亦然）不可跨相关源变化复用并立即失效；重跑受影响任务、依赖消费者及共享检查，影响不能证明时按固定顺序从头复验。正式失败最多两轮，分类原样保留。
- 只读复核、执行取证、静态检查和用户实机分别记录 PASS/FAIL/INCOMPLETE/NOT-RUN/SKIP/HUMAN；命令退出 0 不替代期望/禁止核对。字符测量使用 `String.length`，token 只有真实同口径数据才记录，否则 `NOT-RUN`。
- 固定回归顺序仍按本手册“验收顺序”部分逐项执行；一键 runner 内部重跑既有收口命令必须如实注明，不能声称共享检查从不复跑。简单未来方案可按实际改动域取对应检查，不因任务规模强制完整矩阵。

- **双根维护与命令/参数前缀**：维护 W 取可信源树布局，不能以 `process.cwd`、插件安装目录或普通文件 `dirname` 授根；部署/会话 W 取 `session.header.cwd`。维护数据 H 仅由本次显式 `--host-root` 加精确 `--profile`/`--file`/会话目标授权；`DSH_HOME`、`DSH_PROFILE`、`SESSION_ID` 的存在不授根，非法原始根在任何扫描前拒绝，H/W 重叠按用途分类且 Host 资源只读。会话选择只能是 `--session-dir`，或 `--session`+`--sessions-dir`；默认不读兄弟，`--discover-children` 必须显式绑定会话，最多 512 候选、每个日志头最多 262144 字节，坏头/超限为 `INCOMPLETE`；必填 suffix 必须显式提供，空串合法。纯 W 工具直接 `node`；需要 Host 代码的测试须先显式设置 `DSH_INSTALL_ROOT=<本次真实代码依赖前缀>` 再用 `node <分项脚本>` 或一键，两个入口按需对子进程预加载；该依赖前缀不授权数据 H。fixtures、temp、capture、home、cache、report、测试输出、生成暂存与 W 快照均在 W；Host archive/清理 `--apply` 提前拒绝且零写，W 功能/备份/回滚保留。

- **installRoot 只读代码根与引导收窄回归**：运行时 `pathContextFor` 在可信 `installAnchor` 非空时注册 `installRoot`（形态与注册条件见 [ai-机制设计](ai-机制设计.md) 双根合同 B1a），供 `save_probe` 引用宿主源码；回归入口为 `step-00` 的 PR36 至 PR39 与 `step-04` 的 R15 至 R18。引导期工具面收窄（`ctx.tools.restrict`）只在真实宿主 Session（具备 `session.append`）上 arm，角色工具面夹具不 arm（路线 A）——不得因此改写 `step-05` 的角色工具面期望。

## MJS 测试输出合同与 HUMAN 取证分层

- 一键和独立分项分别执行、分别留报告。默认公开终端只给状态/计数、每条实际异常的编号、定位与短因，以及一个完整报告绝对路径。普通成功细节不逐条打印；预期 SKIP、HUMAN、NOT-RUN 合并计数但报告保留原因。不设异常条数或总物理行上限。
  - 预设完整性的 H1 缺包负例仍实际启动，仅在确切 `spawnSync EPERM` 且子进程未启动时自动记一条 SKIP，无需设置变量。独立分项和一键回归在各自默认摘要末尾提示一次，不计异常。见此提示，先记录该项未验收，继续本轮可做的工作，轮末向用户汇报；不为此主动申请沙箱外权限或停等。报告只说明启动被拒，不据此断定具体沙箱规则。
- `pe-test/_shared/test-cli-report.mjs` 负责公开输出和保真捕获；`test-output.mjs` 保留内部 `compact`/`verbose`/`full` 格式与旧结构化计数，先记录异常再做普通行限量。显示不能改变断言、分类、计数、退出码和运行顺序。AUTO 同时读取原始诊断索引中的结构化 FAIL；普通输出和旧文本补录只展示，不参与这条判定。独立 AUTO 因该索引判失败、子进程原退出 0 时包装退出 1，既有非零原码保留；原统计、原退出码和 raw 保真，取证不使用这条规则。单条短因可缩写，长值、validator 原文、deny reason、stage/cause、清理错误留在 W 报告；不把真实会话正文当成诊断。
- `step-07-子代理模型与引导取证.mjs` 在原始输出和报告中包含 A42/A43 索引：SESSION_ID、父 `subagent_plan` 关联、父子行号、attempted route、actual provenance、首个 planner 文本块摘要、suffix 等级与 exact match；`--full` 才输出 prompt/event/text 原文。`step-04-工具清单查看.mjs` 内部默认摘要保留精确工具名，但不消费请求 trace；`--messages` 严格模式保留消息 ID/角色/source/行号，INBOX_ONLY 只引用已输出 MESSAGE；仅在该模式提供合法的 `--request-trace <工作区trace>` 时输出 `REQUEST_EXACT`；`step-05-会话解码.mjs` 内部默认保留 plan/mode 行号与计数摘要。
- `一键step测试.mjs` 主报告只做索引；人眼工具按能力传参：step-04/05/07 追加 `--full`，人眼 step-06 真实会话查看不加 `--full`；`step-06-08-v4取证回归` 使用 W 内隔离夹具作为 AUTO，覆盖 v4 与旧名负例，不接收真实会话。每批报告在 W 的独立目录，完整 stdout/stderr 写入双通道 raw，元数据登记实际命令、状态、bytes、lines、SHA-256 和逐条异常；原文指当前授权运行产生的证据，不是整份源会话的复制；step-07 完整前置为显式 `--session`+`--sessions-dir`（会话在宿主数据根加 `--host-root`，取直接 child 加 `--discover-children`）与显式存在的 `PLANNER_PROMPT_SUFFIX`（空串也算）；独立 step-07 无选择时记 `NOT-RUN`（exit 0），已选择而缺 suffix 时输入错误（exit 1）。一键预检无选择或缺少 step-07 的 suffix 时，相关人眼项记 `NOT-RUN`，子进程未启动（状态为 null）。一键公共参数在初始化失败（如只给 `--session`）时运行器将参数错误写入 stderr 并退出 1，不生成该次人眼 raw；仅报告流程已生成的 raw 由索引引用。`SESSION_ID` 只作报告/输出字段。`pe-test/reports/` 的 raw/Markdown 是临时证据，不纳入源改动；报告中的 HUMAN、SKIP、NOT-RUN、INCOMPLETE 均不计 AUTO PASS。
- 内部原始摘要与关联协议（不限制公开异常索引）：`step-04-工具清单查看.mjs`、`step-05-会话解码.mjs`、`step-06-真实会话查看.mjs` 的 compact/默认摘要经 `pe-test/_shared/test-output.mjs` 的 `createBoundedEmitter({ maxLines: 200, maxLineLength: 1000 })` 输出普通诊断行，每次运行单实例最多 200 条、单行最多 1000 字符（超长截断并加省略号）；超过行数上限后仅追加一条 `OUTPUT-LIMIT` 提示，其余普通诊断静默，截断不影响后续解析、断言、计数或退出码。源异常在截断前逐条登记，原始摘要用于既有取证校验，不得拿它补收异常。`step-04`/`step-05` 的 `--full` 原文输出不经该 emitter，`step-06` 没有 `--full`。错误行与关联字段：`step-05` 的 `INCOMPLETE` 原因单条最多 300 字符并带当前会话目录，每个目录的解析原因汇总最多显示 50 条，超出时注明另有未显示条数；`step-06` 的 `CALL`/`PWSH-CALL`/`BASH-CALL` 调用摘要在 `callId` 非空时于行尾追加 `callId=`，失败结果保留原 `TOOL-ERROR` 回显并另起一行 `RESULT-ID` 写入该 `callId`（成功、身份不匹配或无 `callId` 不追加）。会话定位返回 `inputError: true` 的显式选择错误，在 `step-05`、`step-06` 与 `step-04` 默认摘要中按“输入错误：”写入 stderr 并退出 1；`step-04` 的 `--messages` 严格模式将 unavailable（含 `inputError: true` 的输入型与不带 `inputError` 的真实根/目标不可用）统一作为 `INCOMPLETE` 写入 stderr 并退出 1，该模式只有 `none` 输出 `NOT-RUN` 并退出 0；`step-05`、`step-06` 与 `step-04` 默认摘要对不带 `inputError` 的真实根/目标不可用保留 `NOT-RUN` 并退出 0。
- 一键脚本正常生成报告时，进程退出码只取决于 AUTO 失败数；人眼脚本的非零退出只计入该人眼项和 raw 索引。退出 0 不证明全部执行；目录不完整时仍须看未执行状态，运行器自身异常可另行非零。
- 回看 raw 时按摘要中的相对路径逐字读取，并用 SHA-256、字节数、行数三项核对；摘要或 hash 不能替代原文，也不能把真实宿主、GUI、生产 profile 或会话结论改写为 PASS。

### 真实宿主与 provider 的 HUMAN 取证

以下各项不在合成夹具可机械化范围，只能由真实 provider / 真实宿主产生；不写成 AUTO 断言，也不得改写为 PASS：

- **S05-2 宿主 sandbox/mode**：需在直接 child 会话逐帧只读取证。取证前提是当前 `step-06-真实会话查看.mjs` 不打印 sandbox/mode 的 data 与 seq，须先扩查看器，或按 [实机流程 C14 取证口径](../runbook/refs/evidence.md#C14) 的 C14 四栏口径逐帧解码；判据是最终实际 mode 等于角色目标（planner/prober→read-only、reviewer/executor→workspace-write），且存在一条 `source='delegation'`、mode 等于目标 mode 的 `sandbox/mode` 事件，其 seq 小于首个 `turn/start` 与首个 `tool/call` 的 seq；当前宿主继承事件也可能带 `source='delegation'`，不得按第一条 delegation 事件或事件条数认定纠正（C14 按目标 mode 事件判读）。`step-05-会话解码.mjs` 默认只统计事件类型，不能用其计数代替 mode 值与 seq。
- **S06-6 usage**：需真实 assistant/message 且 data.usage 四桶有限非负、不全零，source.kind=model。过滤与四桶取值以宿主 usage-ledger 的 assistant/message 段为真源（按包名+包内相对路径+符号名定位，不记固定行号），source.kind=model 判定同 S07-4 的 actual provenance。
- **S07-5 模型路由**：需对拍同次 provider/目录与设置快照：读取对应角色的 plannerModel/otherAgentModel 原值，与 attempted route、actual provenance 的准确 ID 分开记录。原样优先；无可用原样时允许唯一大小写变体，实际请求应为目录拼写，设置不回写。空模型继承或候选回退时对拍顶层主会话当前提供商、模型和推理档位（含默认），成功候选单独核对验证所用档位；证据缺失不得判通过。
- **设置页复测（部署后 HUMAN）**：打开包详情，确认显示精简诊断日志说明、无长版的「安装及卸载方式」且无 Retry；默认显示「通用设置」，两个横排标签选中状态清晰。仅在用户授权测试配置上，从每页修改未保存字段后切出再切回，原值应保持、无提示；分别保存单项，另一页已保存值不变。验证浅/深色、窄屏和键盘可操作性；浅色主题下重点观察候选列表的悬停高亮与键盘活动项（`data-active`）高亮清晰可辨（主标签色 12% 叠底 `color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent)`），深色主题同样对照。
- **模型框复测（部署后待 HUMAN 复测）**：在「规划者」和「其他子代理」两个模型框各测一次；仅在用户授权的测试配置上执行保存。
  - 分别手输新值后按 `Enter`、`Tab`、`Shift+Tab`：草稿保留且下拉收起，不自动点选或保存；确认 Tab 两方向分别将焦点移到相邻控件。
  - 再手输未确认的新值，分别按 `Esc`、点框外或让输入框普通失焦：恢复进页时的值，或本页最近一次保存成功的模型值。未确认时直接点「保存」也恢复该模型，但改过的其它设置仍保存。核对：原值 A，保存 B 后再次手输未确认的 C，按 Esc 应显示 B，不写回 A。
  - 明确点选候选（含「默认」）后再失焦或保存：保留所选项，不按手输取消。
- **推理等级框复测（部署后待 HUMAN 复测）**：在「规划者」和「其他子代理」两个推理等级框各测一次；仅在用户授权的测试配置上执行保存。
  - 空值显示占位符「默认（跟随主会话）」（effortDefault）；推理等级框为可手填的自绘 combobox，与使用模型框共用 `CatalogPicker`、行为与外观一致。点箭头或点输入框展开即请求模型目录并显示 loading，失败显示目录不可用；就绪后列出配对模型的 efforts（值、显示均为 effort.id，配对模型为空串时取目录默认模型的 efforts）。键入时按 `option.id` 不区分大小写筛选候选；方向键移动活动项，Enter 关闭并保留手填，Esc／框外／失焦恢复进页值或本页最近保存值；禁用时输入与箭头均禁用。
  - 手填新的非空值后按 Enter／Tab／Shift+Tab 确认：草稿保留，不自动点选或保存；再手填未确认的值后按 Esc／框外失焦，或未确认时直接点「保存」：恢复进页值或本页最近一次保存成功的值。明确点选候选后失焦或保存则保留所选项。核对最终草稿与保存值：空值跟随主会话，非空按所选或手填值生效。
- **派发通知复测（部署后待 HUMAN 复测）**：重装插件并重启 DSH 后，先按 7.1「派发通知三方核对」现场读取配置快照（跨提供商开关、两个模型、两个推理力度与验收者来源开关），再对实际派发的各角色子代理逐条核对主会话注入通知与子会话日志；同一子代理只出现一条通知，会话推进多个回合后也不重复出现（出现第二条或重复行即为失败），未出现即为失败。Native 与 PTC 两轮的具体核对点分别见 3.2 与 3.4 的委派步骤。

本节待核状态统一由[宿主耦合台账 HUMAN 待核清单](ai-宿主耦合台账.md#⑧-human-待核清单全部未销账)登记；SKIP、INCOMPLETE、HUMAN、NOT-RUN 单列且不计 PASS。

## G3 行为回归与夹具边界

- 设置页回归复用实际 factory/React/slot/ConfigForms 执行；完整性回归从完整正确基底逐字段变异，覆盖 source locator、默认链、客户端标记和七产物事务；全流程/路由回归观察真实状态、通知、生命周期、缓存和写闸门结果。
- 正夹具验证等价格式/注释/私有命名仍通过，反夹具验证缺少呈现选项、漏保存键、错误 YAML、逐项发布/恢复故障被识别；expected 必须独立，不得由被测实现同时生成。
- 这些是隔离内存/受控宿主边界的行为证据，不等于真实 GUI、provider、重启、生产 profile 或部署通过；适用项缺失、超时、SKIP、INCOMPLETE、HUMAN、NOT-RUN 均单列。

## Web 所有权与部署边界

| profile | 当前职责 | 本仓库 AI 边界 |
|:--|:--|:--|
| web | 直接安装核心包；由 `dsh-extra-plan-settings` 唯一全局 owner 启动内部同步、承载 13 项配置与官方 adapter | 不删除核心包/预设，不写生产 profile |

### settings-only 保存与 AgentPreset 生命周期（硬合同）

- **首次启动**：唯一规范 settings 行提供合法设置或默认值，整组五份 definition 和官方 adapter 在任何注册前先预检，之后按主 1 份、角色 4 份顺序取得句柄，不阻塞或写入 ConfigEditor。五个句柄不等于宿主健康；宿主不允许同 ID 并挂，也不提供整组原子替换。
- **已注册 owner 不重挂**：显式保存仍由 ConfigEditor 写盘。设置通知和无关结构通知都不替换现有五份，adapter register/dispose 增量为 0/0；后台启用补写独立进行，卸载不等补写。只有绑定了订阅回调才解析、复制并串行交付完整 13 项与 6 键词表，订阅失败不挡注册。
- **首挂失败**：缺活动行或注册调用前的失败可由后续通知补试，同一时间只做一次，不自循环。发生注册错误后只逆序清理本轮已获句柄，不猜测受影响 ID 的归属或在当前 owner 自动重试，留待正规重载。诊断阶段为 initialMount，单项注册错误的消息为 mount <presetId> failed: <detail>，此时清理异常阶段为 rollback:<presetId>；正规卸载逆序尝试并保留首错。
- 12 项（`anchoredBootstrap`、`creativeMode`、`runcodeCatchGate`、`crossProviderPlannerModel`、`plannerModel`、`plannerReasoningEffort`、`plannerPromptSuffix`、`exploreBudget`、`modelProbeTimeoutSeconds`、`otherAgentModel`、`otherAgentReasoningEffort`、`reviewerUsesPlannerModel`）保持同进程热读；仅 `toolPresentationMode` 是 1 项在 settings owner 真正重载时应用的装载期投影（用户正常路径为重启）（`modelProbeTimeoutSeconds` 保存后仅供下一次新选路取值）；toolPresentationMode 切换后必须新开会话，原会话不可继续（见台账 ⑭）。完整 6 键 `gateWords` 立即持久化，但当前 apply 词表不原地替换，需重启后由 HUMAN 验证新词/旧词拒绝/非法词按同口径回落资产默认并补齐。配置本身同进程热读，但模型/路由类开关对已存在的子代理不重算，故 UI 标注「新会话/新子代理生效」。生成器按[验收顺序](#验收顺序)中的 `DSH_INSTALL_ROOT`+`host-preload` 前缀运行（缺 js-yaml 即表示未带依赖前缀前置）；仅在无法使用 host-preload 前缀时，才用 `NODE_PATH` 指向 profile 的 `node_modules` 兜底。
- **同源检查项**：改动 `anchoredBootstrap` 或 `creativeMode` 任一路的可见面裁剪逻辑，必须同步核对另一路，并跑 step-04 的同源结构断言（`index.js` 的 `restrictTools(` 调用点恰 1 处且只位于 `armToolRestriction` 内、`tools.restrict(` 无 arm 外调用、两个开关（`anchoredBootstrap`/`creativeMode`）的 arm 均调用 `armToolRestriction`）。
- 自动结果必须分别记录 PASS/FAIL/SKIP/INCOMPLETE/HUMAN/NOT-RUN；SKIP、HUMAN 不销账，真实 Harness 重启、消息链、生产 profile 与 adapter 完整工具图保持 HUMAN。

### 生产注入与证据范围

- `settings.js` 在 `ctx.inject(['configEditor'])` 的 child 上挂 `mountPresetSync`，同步器读取 `child.configEditor`；可选 `onSettledSettings` 未由生产入口绑定。get-only 不等于挂载成功。
- 设置页脚本使用受控 host-proxy：正常态必须记录外层 without-inject 门槛、ctx.get、child 身份、effect/cleanup、adapter 顺序；get-only/no-op-inject、inject-throws、child-missing-configEditor 保留结构化断言与失败定位，get-only 不得按挂载成功计账。
- 保存证据对拍合并后的完整 13 项 values 和 6 键 gateWords，不拿活动页稀疏操作当成完整配置；有订阅者时另外对拍独立通知快照。当前生产入口未订阅，已挂组收到通知不构造快照。既有 throw/reject/hang/no-remount 合同继续执行。
- 证据按静态/自动/实机分层记录；缺少真实宿主、生产 profile、GUI、消息链和重启一律是 HUMAN，不能改写为 PASS。旧证据只读对拍。

## 唯一 settings 行与保存终态维护规则

- 只允许 canonical `id=dsh-extra-plan-settings/name=dsh-extra-plan/settings` 作为新写入目标；两个历史配置 ID 不读取、不一次性迁移、不回退、不判旧 owner、不承诺旧值，也不编辑/删除真实旧行；`rawRowCount/canonicalNameCount` 任一不满足唯一条件时，本次写入必须拒绝，不得以任何旧行数据或缓存放行。
- canonical 重复行规划器只在临时 fixture 执行，不用于两个历史配置 ID 迁移；必须保留无关注释、`!!js` 和用户字段，并给出 before/after bytes/SHA 与唯一 rollback bytes；生产 duplicate 行清理、部署和重启由 HUMAN 执行。
- 单字段 UI 测试同时核对单条 set 与合并后的完整 13 项 values + 6 键 gateWords；`creativeMode` 属 12 项热读，自动通过只证明 patch 已立即持久化，真实可见面裁剪效果与实机表现仍按 HUMAN/实机核验，不因自动通过销账。

## 主预设工具挂载硬性合同

挂载对齐仅检查 extra-plan 主预设的插件声明，不用宿主全局挂载、模型可见工具目录或子代理预设代替主预设。下列三类是**同时必须满足**的要求：

1. **宿主标准包**：对应宿主只读安装根中 `dsh-web-app/presets/standard.patch.yml` 的实际插件包必须全部出现在主预设。按完整包名逐包比较启用规则：省略 `disabled` 与 `false` 均视为开启，继承结构组禁用规则，`!!js` 按原文比较、不执行。
2. **本插件固定必挂包**：下表 9 个包不依赖宿主 `standard` 是否包含；两边都有时仍核对标准启用规则。这里的「本插件必挂」指 extra-plan 的功能和角色合同需要，不是包的发布归属。
3. **设置选中的挂载包**：设置页「工具执行器」（`toolPresentationMode`）选择 Native 时必须有行 `tool-executor-native`、包 `@deepseek-ai/dsh-tool-registry-native`；选择 PTC 时必须有行 `tool-executor-ptc`、包 `@deepseek-ai/dsh-tool-registry-ptc`。按实际插件叶行计数，两种候选合计恰一行，且 id 和完整包名均对应所选值。两种都不挂、同时挂、同模式重复或错配均为失败，不能把候选允许集合当存在性检查。

| 分类 | 完整包名 | 必挂理由与角色边界 |
|:--|:--|:--|
| 插件自身需要 | `dsh-extra-plan` | 承载 extra-plan 核心流程和角色策略。 |
| 插件自身需要 | `@deepseek-ai/dsh-tool-cordis` | 提供只读 `cordis_inspect`；创造模式只控制可见性，不决定是否挂包。 |
| 主会话有，四角色不挂整包 | `@deepseek-ai/dsh-tool-subagent-control` | 主会话保留 `send_message` 和 `list_agents`，独立 `list-agents` 子入口不作必挂。 |
| 主会话有，四角色不挂整包 | `@deepseek-ai/dsh-tool-subagent` | 由主会话派遣各角色，四角色不承担派遣。 |
| 主会话有，四角色不挂整包 | `@deepseek-ai/dsh-tool-ask-user` | 主会话向用户提问和确认。 |
| 主会话有，四角色不挂整包 | `@deepseek-ai/dsh-tool-todo` | 主会话维护待办。 |
| 主会话有，四角色不挂整包 | `@deepseek-ai/dsh-progress-updates` | 主会话进度更新；无 config。 |
| 主会话有，四角色按角色裁剪包内工具 | `@deepseek-ai/dsh-tool-fs` | 规划者、探查者、验收者保留读文件并关闭 `write`、`edit`；执行者保留写和编辑。 |
| 主会话有，四角色按角色裁剪包内工具 | `@deepseek-ai/dsh-tool-web` | 主会话 `fetch:true`；四角色保留网页搜索且 `fetch:false`。 |

- 其余主预设多挂包不得超出宿主标准、固定 9 包和设置候选的并集；仅在主预设出现不等于本插件固定必挂，`dsh-tool-ralph` 不在固定名单。若宿主标准与执行器互斥约束发生冲突，应报告失败，不擅自放宽任一条。
- 挂载对齐命令只读生成主资产和生成设置默认值，不读实际 profile；隔离回归通过生产投影分别取证 Native 和 PTC。四角色的整包禁挂、包内工具裁剪及运行时权限由角色完整性与宿主回归核查，不从主预设的包列表推导权限。
- 无显式宿主根直接运行为 `SKIP`、退出 0；有根但无有效 `standard` 为 `INCOMPLETE`、退出非零，一键归部分执行；基准可用后的实际不一致为 `FAIL`、退出非零。
- **变更纪律：固定名单与设置挂载规则是用户确认的硬性合同，不是示例。** 增删包、改分类、将必挂降为仅允许或改执行器互斥规则，必须先取得用户明确确认，再同步脚本、独立回归期望和本节。不得因宿主版本清单变化、开关显隐、已有测试通过、从主子预设自动取差集或重构而自行改名单。

## 验收顺序

1. 逐文件对实际修改的全部 JS/MJS 执行 `node --check`；`package.json` 执行 `JSON.parse`。嵌套生成的 host-deps hookSource 必须展开成 data URL 后做 ESM 解析回放，不能只检查外层；涉及宿主样本时，针对每个待验证版本，分别从对应 dsh 命令或安装 `package.json` 只读取得依赖前缀，分别设置 `DSH_INSTALL_ROOT=<本次真实代码依赖前缀>`，并使用 `node --import ./pe-test/_shared/host-preload.mjs`，只读核对各自声明根内的 manifest/adapter，禁止借用 profile/全局宿主或串用另一版本前缀。
2. 严格按验收顺序运行（纯 W 工具直接 `node`，需要 Host 代码的测试才显式设置依赖前缀与 host-preload）：
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-01-设置迁移.mjs`
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-01-设置页配置.mjs`
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-01-预设完整性.mjs`（H1 正式验收须两个声明版本逐根实际通过缺包负例与真根正例，可加 `--full` 核对原文；负例 SKIP 或退出 0 不代替 PASS。遇该 SKIP 继续其余检查，轮末说明未验收，由用户另行安排补测，不主动提权。）
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-01-宿主工具挂载对齐.mjs`（只读；三类挂载要求、角色分工与 SKIP/INCOMPLETE/FAIL 见[主预设工具挂载硬性合同](#主预设工具挂载硬性合同)）
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-00-全流程回归.mjs`
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-00-跨平台写拦截.mjs`
   - `node pe-test/tools/step-00-宿主耦合边界围栏.mjs`（纯 W：不带 DSH_INSTALL_ROOT 与 host-preload）
   - `node pe-test/tools/step-00-报告输出回归.mjs`（纯 W：不带 DSH_INSTALL_ROOT 与 host-preload）
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-04-路由与写闸门.mjs`
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-04-context-gate宿主回归.mjs`
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-05-角色预设宿主回归.mjs`（角色预设机械契约：roster/assertProvider/header.agentPreset/工具面/persona 渲染/旧值回落）
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node pe-test/tools/step-06-08-v4取证回归.mjs`（同样只需显式设置安装前缀；内部执行自动预加载宿主依赖）
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-06-线索落盘.mjs --full`（完整 P 取证仅由批准窗口执行；需保留完整 stdout/stderr 时使用 `--full` 或 `--output-mode full`，或分别捕获到文件；输出模式不补依赖、不改变断言；脚本以 `process.exitCode` 收尾，退出码 0/1 以模块汇总计数为准）
   - `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node --import ./pe-test/_shared/host-preload.mjs scripts/generate-runtime-defaults.mjs --check`（生成器经 preset-settings 静态 import preset-yaml 顶层加载 js-yaml，本仓及祖先目录无 node_modules，裸 node 必 MODULE_NOT_FOUND；缺 js-yaml 即表示未带依赖前缀前置）
   - 扫描根内代码改动时冻结前完成代码地图生成与人工描述复核；纯文档改动不生成正式地图，正式阶段只运行 `node pe-test/tools/代码地图生成.mjs --check`，避免普通生成改时间戳，再执行最后一键 step。
3. 自动测试不得执行真实 PowerShell 重定向写；测试前后 `pe-test/reports/_s4b_pwsh.txt` 必须不存在。常规回归命令退出码必须为 0，输出不得有 FAIL、SyntaxError、UnhandledPromiseRejection；runner 的 ETIMEDOUT 明确归失败而非环境未执行，普通说明含 FAIL/Error/导航失效不单独判失败，必须以退出码、结构化统计或原始诊断索引中的确切 FAIL 为准；context-gate 独立脚本若有 INCOMPLETE 必须非零，一键结果结构化标为部分执行而不计 PASS。缺少 js-yaml、dsh-llm 或其它模块导致 `MODULE_NOT_FOUND` 只记 `INCOMPLETE`；真实断言失败、`TypeError`、超时仍按 `FAIL`，不因 `--full`、文件捕获或 exit 0 改写。SKIP/INCOMPLETE/HUMAN/NOT-RUN 单列且不计 AUTO PASS。
   - **usage 后台专项门（AUTO/W）**：在隔离 fixture 与模拟安装布局中，Worker 正在忙算时主线程仍须完成 HTTP 响应；settings 行 apply 期只注册调度：存在 appReady 服务时在单层 root `ctx.effect` 内 `onReady` 之后经一个 `setImmediate` 宏任务才发起真实 Worker，appReady 缺失或无 `onReady` 时回落 apply 内直接发起，Worker 完成当轮模式/血缘首帧识别、mtime→ts 增量筛选、扫描/解压/聚合、严格解析与单 archive temp→rename 发布，失败只 `failed`/warn 且不回退同步主线程；owner 单飞、同根串行及 `scanUsageRows`/`archiveLedger`/`startupArchive` 同步 API 保持。模式/血缘识别仅保留当轮内存，首帧识别按 512 字节、8192 字节、65536 字节、整份递进窗口读取，仅结构非法时降级为空身份；判定顺序为先 `statSync` 比 mtime、仅对变化文件读首帧判白名单、命中白名单才全量解析；相同 ISO 毫秒 mtime/ts 跳过完整用量重扫，变化/回退/未入账才解析，成功 ts 记文件 mtime，失败不推进；无持久 `session-presets` 读写、无说明行检查点或全量重扫替代。共享 `logs/dsh-extra-plan/` 只管理本人 `extra-plan-usage-ledger.jsonl`、按需 `extra-plan-usage-errors.jsonl` 与本人 temp/lock；错误 JSONL 每行可解析且仅含字符串 `ts`、`reason`、`message`，目录可同时含其他 owner 日志/文件，专项门不得按“仅两文件”误判、改名、合并或清理他人日志。协作取消只在首次 archive rename 前安全退出，要求清理本人 temp/lock 且既有 archive 字节与 mtime 零变化；rename 后视为已提交并返回真实 `archived`。不对真实并发日志 mtime 绝对不变作承诺；三秒预算仅为 archive 检查点，不是全部扫描期限。
   - **权限与部署分层（HUMAN/NOT-RUN）**：Host 权限、真实安装/启动/HMR、生产会话和大日志内存仍待用户复测；缺少这些条件不得销 AUTO，静态/隔离结果不写成实机通过。
4. 当前声明仅支持 dsh `0.4.0-rc.2 || 0.4.0-rc.1`（最新版在前；不含正式版、其它 RC 或更旧版本）：版本真源为核心插件以[核心插件 package.json](<../../package.json>)中的 `engines.dsh` 与三项 @deepseek-ai peer 为准，`schemastery` peer 为 `~3.21.0`。按 rc.2、rc.1 顺序，分别用与本轮实际版本相符的只读前缀设置 `DSH_INSTALL_ROOT`，独立保留结果，证据等级见[宿主耦合台账](ai-宿主耦合台账.md#当前验证状态)，不把本机盘符写进通用文档；历史版本见[宿主耦合历史归档](ai-宿主耦合历史归档.md)。生产部署及真实 provider、GUI、重启和台账所列 HUMAN 待办项由用户另行复测；静态/隔离 PASS 不替代 HUMAN，未执行项保持 `NOT-RUN`。
5. **部署前预检与版本迁移测试要求**（不等于部署许可）：
   - **当前宿主契约**：在两个声明版本各自的只读依赖前缀下核对当前 `dsh-doc` 单一技能名和 `send_message` 的 `agent` / `subagents.resolveName` 合同。升级版本须单独授权；按新版本真源重跑本节 1 至 3 步，不按标签或字符串批量删除。JSON 保持合法、不加注释；生产边界与根 `README.md` 冻结规则不变。
   - **何时必做**：任何插件代码改动的交付前，以及宿主版本升级（含 `engines.dsh` 与三项 @deepseek-ai peer 更新精确版本）时，必须按声明版本逐根完整重跑本节 1 至 3 步，不得以「仓库验收已完成」代替。
   - **版本不一致时用新版本环境测**：当新版本代码环境与实际生产环境版本不一致（典型：仓库已收口到新版本、生产仍跑旧版本）时，必须先在**新版本代码环境**显式设置 `DSH_INSTALL_ROOT=<新版本真实依赖前缀>`（从该 `dsh` 命令或其安装 `package.json` 只读取得）跑通全套；不得改在旧版本生产环境里跑，否则版本门控直接拒绝，且无法暴露新版本的 API 漂移。该场景下旧版本生产环境的结果不能作为新版本代码的验收依据。
   - **升级后重跑**：生产升级完成后，必须用**升级后的真实依赖前缀**再跑一次同一套预检；两次均退出 0 且无 FAIL 才具备部署条件。
   - **失败即停止**：任一项失败、或 `engines.dsh` 与目标宿主版本不匹配，一律停止部署，不得降级记为 HUMAN/NOT-RUN 后继续。
   - **边界**：`DSH_INSTALL_ROOT` 只是只读**依赖前缀**（须能从该前缀解析 `node_modules/@deepseek-ai/*`）（常见形态为 npm 全局前缀，含 node_modules/@deepseek-ai/dsh/package.json），不是 `node_modules/@deepseek-ai/dsh` 应用包根，也不是数据根 `DSH_HOME`；数据侧验证另需显式 `--host-root` 加精确 `--profile`/会话目标。两个声明版本的前缀分别取证，不借用另一版本结果，不把本机盘符写进通用文档。既有安装专用说明中的 `--dsh-root` 若表示应用包根，不得与 `DSH_INSTALL_ROOT` 混用。该预检不写生产目录、不代替用户部署；若把应用包根误作依赖前缀，`installAnchor` 会解析失败。
   - **预检范围**：本条预检覆盖待验证目标版本在对应代码前缀上的自动回归；兼容声明不代表预检已运行，缺少对应安装根或完整证据的项目分别记 `NOT-RUN` 或 `INCOMPLETE`，不得借用另一版本结果（本节第 1 至 3 步，全部命令仅需对应 `DSH_INSTALL_ROOT`）；`--host-root` 数据侧项、`step-99` 实账统计与 HUMAN 人眼项不属本预检范围，按本节第 4 条与[实机闸门测试流程（结构化入口）](../runbook/README.md)单列执行，不得因未执行而判为预检失败。

## 改动域 → 唯一检查入口

| 改动域 | 主要检查 |
|:--|:--|
| 闸门（含 send_message/list_agents 限制与 job_kill 透传对照）、route/purpose、A/C/M、PTC 呈现 | `step-00-全流程回归.mjs`、`step-04-路由与写闸门.mjs` |
| save_plan/save_probe、单次失败清理、证据合同 | `step-00-全流程回归.mjs`、`step-06-线索落盘.mjs`；save_plan 按逐文件操作/M点和真实源核实合同执行，验收按新定位取证；限制以 `lib/save-contract.js` 为准；失败保留首错/阶段并由 AI 主动重试，不扫描旧 journal |
| 预设默认、settings、profile patch 自愈 | 对应 step-01 脚本；生成器与产物 `--check` 只读验证 |
| 模型路由、usage、会话形状 | step-00、step-04 P4、step-07 HUMAN 取证；静态结果不替代实机 |
| 代码地图 | W 内运行 `node pe-test/tools/代码地图生成.mjs` → 人工描述复核 → `node pe-test/tools/代码地图生成.mjs --check`；纯文档改动不生成正式地图，一键测试也内置 `--check` |
| 宿主升级 | [ai-宿主耦合台账](ai-宿主耦合台账.md) 的当前 checklist（核对清单）；SKIP 不销账，HUMAN 不伪造通过 |
| 宿主工具行对齐 | `step-01-宿主工具挂载对齐.mjs`；见[主预设工具挂载硬性合同](#主预设工具挂载硬性合同) |
| 子代理 MCP 隔离 | `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-05-子代理MCP隔离回归.mjs`（双版独立专项，不计入固定矩阵及 AUTO）；核对 Native/PTC 实际模型请求、限制后的调用查找与主会话、无关树对照，不连接真实 MCP |
| 报告输出与隔离夹具 | `node pe-test/tools/step-00-报告输出回归.mjs`；复核 compact / full、真实错误、完整 raw 与一键接入 |
| 宿主耦合边界 | `step-00-宿主耦合边界围栏.mjs`（纯 W 直接 node）；改围栏基线必须同改台账 ⑯ 节 |
| 实机闸门 | [实机闸门测试流程（结构化入口）](../runbook/README.md)；结构化清单为唯一真源，原编号/语义不得静默修正；校验命令 `node pe-test/tools/实机流程清单校验.mjs --check` |

**诊断落盘契约**：`agent/error` 与 `agent/request-finish` 失败分支（仅 `reason.kind` 为 `error`/`aborted`）各自向诊断目录追加一份 jsonl 诊断（裸文件名时写 host 侧 logs/dsh-extra-plan/，H 缺失时改用工作区 .extra-plan/logs/），写入整体吞错；成功及其余原因只 `return next()` 一次，不写诊断、不注入；usage 账本默认写 Host `logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl`，按需诊断写 `logs/dsh-extra-plan/extra-plan-usage-errors.jsonl`，每行恰为字符串 `ts`、`reason`、`message`，无 Host 根不落 W 回退且不取代既有 agent/error、request-finish 失败分支与 anchored 三类日志；记录存在不等于宿主重试已通过——诊断只用于定位根因，不是 retry 或恢复的证据。
- `agent/error` 侧写 `extra-plan-agent-errors.jsonl`，行字段为 `ts`、`sessionId`、`turn`、`step`、`chain`（无 `role`）；写入失败由模块级标志保证每进程只告警一次。
- `agent/request-finish` 失败分支（仅 `reason.kind` 为 `error`/`aborted`；成功及其余原因只 `return next()` 一次、不写诊断不注入）侧写 `extra-plan-request-errors.jsonl`（路径可经 `cfg.diagFile` 覆盖），行字段为 `ts`、`sessionId`、`role`、`turn`、`step`、`provider`、`message`、`code`（仅 `failure.code` 存在时带）、`causeChain`；其中 `provider` 来自 `config.provider`，`message`/`code`/`causeChain` 来自 `reason.failure`；写入失败由实例内标志保证每实例只告警一次。
- anchored 诊断入口为 `extra-plan-anchored.jsonl`；其正常装配摘要与即时失败规则、settings 全局清理入口见 [ai-机制设计](ai-机制设计.md)；以上 `agent/error` 与 `agent/request-finish` 失败分支（仅 `reason.kind` 为 `error`/`aborted`；成功及其余原因只 `return next()` 一次，不写诊断不注入）的路径、字段及写入失败吞错规则以本节为准。

## 代码地图维护规则

- `## 意图速查`、`## 文件总览`、`## 函数索引` 和原表头必须保留。先 grep 意图词得到函数名，再按函数名读机器行号。
- 运行地图生成器负责路径、函数名、行号区间、增删和漏检；人工只改意图、文件说明、功能描述与备注。机器生成的行数/行号不能手填冻结。
- 稳定匹配键是“相对路径 + 函数名 + 同名出现顺序”。函数候选由 `DEF_FN_LINE`/`DEF_CONST_LINE`/`DEF_PROPERTY_LINE`/`DEF_METHOD_LINE` 四个 `DEF_*` 候选正则经 `collectDefCandidates` 收集，同名条目按地图内出现顺序逐个配对；维护时按当前源码实际同名条目及顺序核对，不写死历史次数；`--check` 不覆盖人工描述/固定尾部的全文比较，所以需另做结构键对拍。
- 描述必须保留当前行为关键词：证据引用成对剥除与单侧不剥、`atomicCommit` 阶段语义、`syncPreset` 以当前 settings 补齐 patch 为空为 idle（空闲稳态），但不因 idle 跳过资产校验与新资产挂载、P2-2 agent-only（仅 Agent）cache、usage 启动扫描与覆盖式更新（幂等）、单调性保护、模式白名单预筛与文件 mtime 水位、同步 API 与 Worker 调度边界、失败批次持续重试、提交前后协作取消 等。
- 地图生成器是源码/测试索引，不是历史归档；无函数文件或纯描述变化不能只靠 `--check` 判定。
- 扫描根 = `代码地图生成.mjs` 的 `--roots` 默认 `index.js,lib,scripts,pe-test/_shared`（不含 pe-test/tools）。仅扫描根内 .js/.mjs 增删或行号漂移、或地图人工描述需维护时运行普通生成；纯文档、pe-test/docs、pe-test/tools、pe-test/reports 改动不触发地图更新，收尾与验收只运行 `--check`。

## 交付格式与回滚

交付汇报不超过 15 行：

1. **完成清单**：逐项写文件/动作与关键结果值；
2. **自验证结论**：逐项写通过/不通过，并给一行证据；
3. **越界需求**：列出命令、目标路径、用途、预期内容；没有则写“无”。

回滚只能从唯一备份按文件/子块恢复，删除该维护任务新增归档，再运行地图 `--check`、step-00、step-04、step-06；不使用 Git 破坏性命令。`pe-test/reports/` 是临时产物，不纳入源改动。

## P2-4 生成链

作者值在 `assets/presets/extra-plan/agent.cordis.yml`；`runtimeDefaultsFromTemplate` 按十三项 sourceLocator 完整解析并由 `renderRuntimeDefaults` 生成 `DEFAULT_SETTINGS` 与兼容别名，运行时不解析作者 YAML。迁移顺序固定为：先改/校验生成器并生成新导出，再切换 settings-contract、Config/fallback、快照、同步和 client 消费者；未确认新导出前不得切消费者。

`client.js` 的 `EXTRA_FIELDS`/`HOST_ROW_FIELDS`/`ALL_FIELDS` 只允许生成器替换成对标记区块，标记内只派生 UI metadata，不带默认值、validator 或宿主对象，禁止手工编辑。默认仓库路径一并发布七个输出（运行时常量、主 definition、四角色 definition、client）；自定义 source/output 默认关闭仓库 client，显式 client source/output 才启用。

生成器先 parse/validate/编译 client，再进入同目录暂存、备份、顺序发布与逆序有限回滚；任一失败不得留下新版本，恢复失败保留首错、阶段、备份和残留。`--check` 只读比较并零写；该生成链不等同于 `save-persistence.js` 的方案工件落盘责任，生成物不得手改。

## 单一来源提醒

`gateWords` 只改 YAML；`SAVE_PLAN_LIMITS` 与 save_plan 限制数值只读 [lib/save-contract.js](../../lib/save-contract.js)，正文格式与字段关系以 [lib/save-plan-validation.js](../../lib/save-plan-validation.js) 为真源，真实源和证据核实以 [lib/save-source-verification.js](../../lib/save-source-verification.js) 为准；`PROBE_LIMITS` 同样只读 save-contract 源码，文档不维护第二份运行时限值表。模型/usage/投影细节分别以对应 lib 与 step 脚本为准；历史故障、旧宿主面、77/217/209 等历史统计读[归档](ai-宿主耦合历史归档.md)，不作为当前值。

## 已知限制与遗留项

本清单分两组登记「有意保留的未修项」「方案级缺口」，每条都写清**是什么**、**为什么不修**、**如何判断它不是新 bug**；本章只登记当前状态与判定口径，不改变任何既有结论与数值。已修的无效断言与历史审计工具口径见[历史故障与机制归档](ai-历史故障与机制归档.md)。

### 一、已知未修项（有意保留，不视为缺陷）

- **`toolSdkSchemasOf` 与 `sdkSchemasForRendering` 双重投影**：是什么——同一份 schema 存在两条投影路径。为什么不修——合并会改取数口语义，风险高于收益。如何判断不是新 bug——两条投影的输出结构一致即正常；某一侧字段缺失或结构不同才是新 bug。
- **agent-session 未传 `projectionMode` 选项**：是什么——会话侧未显式传投影模式，走默认路径。为什么不修——需真实宿主验证 events 完整性，静态改可能把性能问题换成功能问题。如何判断不是新 bug——只有真实宿主观察到 events 缺失或重复才算新 bug，静态审计命中不算。
- **`index.js` 个别注释内嵌宿主固定行号**：是什么——注释里写了宿主固定行号。为什么不修——宿主升级后行号会漂移，这些注释只作定位提示、不参与判定。如何判断不是新 bug——行号对不上属已知漂移；若代码用行号驱动行为才是新 bug。

- **step-06-08 若干标签覆盖面不足与硬编码数量**：是什么——部分标签只覆盖部分分支，断言数量与夹具硬绑定。为什么不修——补全覆盖需新增独立真值来源，硬编码数量与当前夹具绑定，改动风险高于收益。如何判断不是新 bug——夹具变更导致数量不符属已知耦合；出现假 PASS 才是新 bug。
- **step-05 在 tools 服务缺失时抛错并导致后续组覆盖塌陷**：是什么——缺依赖时直接抛错，后续组覆盖跟着塌。为什么不修——需要有宿主环境才跑得通，改成降级会把「缺依赖」伪装成「通过」。如何判断不是新 bug——无宿主时该组报错或覆盖塌陷是预期；此时反而出现 PASS 才要查。
- **`host-deps` 的 `DSH_HOST_DEPS_QUIET` 未在其他文档登记**：是什么——该静默开关只写在 host-deps 源码里。为什么不修——开关口径唯一写在源码，重复登记会制造第二真源。如何判断不是新 bug——文档未提不是回归；开关行为与源码不一致才是新 bug。

### 二、方案级已知缺口

- **代码地图生成器只索引函数形态绑定**：是什么——`Object.freeze` 常量对象（如 `MODE_BY_ROW_ID`）不会出现在地图函数索引中。为什么不修——这是生成器的设计选择而非遗漏；若需入图必须独立扩展生成器索引能力，属独立方案级工作。如何判断不是新 bug——地图里找不到某个常量名属已知缺口；某个真实函数缺席才是新 bug。
