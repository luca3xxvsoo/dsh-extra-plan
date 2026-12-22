# 按需规划模式（AI 入口导航）

> 先读本文件，再按场景打开一个入口；普通任务不默认加载历史归档。本文只放导航、当前兼容、安全边界和真相源，不复制机制长文。

## 按场景加载

| 场景 | 入口 | 时机 |
|:--|:--|:--|
| 项目全貌、五角色、模块 owner | [ai-概览](pe-test/docs/ai-概览.md) | 普通改动前 |
| 机制不变量与设计理由 | [ai-机制设计](pe-test/docs/ai-机制设计.md) | 改闸门、预算、落盘、裁剪前 |
| 备份、禁改、回归、交付 | [ai-维护手册](pe-test/docs/ai-维护手册.md) | 修改前后 |
| 主预设挂载硬性名单、设置选中包、主子角色差异 | [主预设工具挂载硬性合同](pe-test/docs/ai-维护手册.md#主预设工具挂载硬性合同) | 改挂载检查前；名单或硬断言调整须先经用户确认 |
| 主会话到验收的交接顺序 | [ai-流程备查](pe-test/docs/ai-流程备查.md) | 流程拿不准时 |
| 函数定位、行号与机器索引 | [ai-代码地图](pe-test/docs/ai-代码地图.md) | grep 后局部 read |
| DSH 当前宿主契约 | [ai-宿主耦合台账](pe-test/docs/ai-宿主耦合台账.md) | 升级或宿主异常时 |
| 唯一实机顺序 runbook | [ai-实机闸门测试流程](pe-test/docs/ai-实机闸门测试流程.md) | 部署后由用户验收 |
| AI 审查发现、经用户评估无需修复的疑似问题（按永久不修处理，不重复提报） | [ai-无需修复的问题](pe-test/docs/ai-无需修复的问题.md) | 代码审查前必读 |
| 旧机制、故障与批次追溯（非默认） | [ai-历史故障与机制归档](pe-test/docs/ai-历史故障与机制归档.md) | 需要历史根因时 |
| 旧宿主耦合、历史快照与证据勾销（非默认） | [ai-宿主耦合历史归档](pe-test/docs/ai-宿主耦合历史归档.md) | 需要升级历史时 |

## 当前兼容与安全边界

- 宿主接触边界——`lib/host` 是唯一允许接触宿主对象的目录（`ctx`、`@deepseek-ai/*` import、服务读取一律进 `lib/host`）；非 host 文件只能引用其 R7 登记导出，`lib/host` 新增导出须人工登记围栏 `R7.allowedExports` 并重生成台账 ⑯；细则见[ai-宿主耦合台账](pe-test/docs/ai-宿主耦合台账.md)。

- 退役叙述纪律——除两份历史归档（ai-历史故障与机制归档、ai-宿主耦合历史归档）外，仓库内 js/mjs/md 一律只描述当前状态：
  不得用「已X」式措辞记录功能退役、开关下线、能力移除或兼容区间收窄；功能退役时同步改写或删除对应测试用例，不保留判断该能力不存在的用例；退役清理代码允许存在，但其注释只描述当前行为；细则见[ai-维护手册](pe-test/docs/ai-维护手册.md)。

- save_probe 的证据引用根为 W 工作区、H 数据根与已注册 Host capability；宿主只读代码根 `installRoot` 的形态与注册条件见 [ai-机制设计](pe-test/docs/ai-机制设计.md)（双根合同 B1a）（`installRoot` 为 `installAnchor` 的 dirname，即应用包目录；`DSH_INSTALL_ROOT` 为依赖前缀，含 `node_modules/@deepseek-ai/*`，二者不是同一个根）。该根仅用于引用宿主源码作为证据，不授予任何写权限。该口径与「`DSH_INSTALL_ROOT`+host-preload 只是独立只读依赖前缀许可，不是数据 H」一致。

- 当前声明范围为 dsh 四版本 `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3` 与 `0.3.0-rc.4`（精确并集声明 `0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`，不放宽到正式版、其它 rc 或更旧版本）：版本真源为核心插件以[核心插件 package.json](<package.json>)中的 `engines.dsh` 与三项 @deepseek-ai peer 为准，`schemastery` peer 仍为 `~3.20.0`。历史版本见[宿主耦合历史归档](pe-test/docs/ai-宿主耦合历史归档.md)。当前版本证据等级、NOT-RUN/HUMAN 状态与待复测项统一见[ai-宿主耦合台账](pe-test/docs/ai-宿主耦合台账.md)的当前验证状态；局部静态/隔离证据不替代完整矩阵或生产实测，未执行项保持 `NOT-RUN`；生产、真实消息、`/preset`、question/approval、GUI 与模型行为仍需部署后 HUMAN 复测。
- 五角色：主会话、探查者、规划子代理、执行者、验收者。main 保留官方 `send_message`/`list_agents`；官方 `interrupt: false` 不注册 `interrupt_agent`，中断由用户操作。四角色 definition 不挂 control 包，运行时按原始 `isSubagentChild` 硬拒 `send_message` 的直呼和 `run_code` 成员（含 unknown/断链 child）；自动最终结果正常返回。main 的消息目标限直属父子，不打扰 running 子代理；向已知执行者预设目标发送（含 idle 续轮）须 `route=executor`。四角色按预设保留一个只读 Cordis 工具 `cordis_inspect`，省略 `query` 即列目录。`job_kill` 不受插件路线限制，`FREE_TOOLS` 为 `save_plan` 与 `edit_plan_draft`。状态锚点为 `route`、`purpose`、`clarified`；主会话的普通写入按 `route=main` 直行，执行者委派按 `route=executor`。
- A/C/M 是模型可见投影维度：A=anchoredBootstrap，C=creativeMode，M=`native|ptc`（仅接受这两个值；装载期校验不通过时使用资产默认 `native`）；F/L 以首个 `tool/call` 为界。MCP public tool 名遵循 `[A-Za-z0-9_-]`，静态 `tools['mcp__...-...'](...)` 可被预审识别，真正动态/拼接/转义访问由运行时逐成员兜底、静态成员名识别不变（run_code 内 ask/闸门调用形态不受限制）。展示隐藏不等于运行时 binding 安全隔离，真实取证见实机流程。
- 当前路径采用两种 W 口径：维护 W 取可信源树布局（按已知 `pe-test` 目录与仓库根包身份锚定，绝不取 `process.cwd`、插件安装目录或普通文件 `dirname`）；部署/会话 W 取保存方案的运行时 `session.header.cwd`。数据 H 的授权来源、拒绝规则与 H/W 重叠分类见 [ai-机制设计](pe-test/docs/ai-机制设计.md)（双根合同 B1）。Web 设置页按详情项的 bundle 身份（`subject.pkg.name`）和槽位判断；维护/测试默认零 Host 写。详见 [ai-机制设计](pe-test/docs/ai-机制设计.md) 与 [ai-宿主耦合台账](pe-test/docs/ai-宿主耦合台账.md)。
- AI 不执行生产部署；仓库验收通过后由用户操作部署与实测。工作区外写入被委派边界拒绝时，不逐条尝试，不设置 `sandbox_permissions`，只在汇报中列越界清单。

- 当前设置共 13 项（12 项热读 + 1 项装载期）：`plannerReasoningEffort` / `otherAgentReasoningEffort` 为空串时跟随主会话推理等级，非空时原样作为该角色最终 `reasoningEffort`，同一值用于 strict 探针与最终选择；`reviewerUsesPlannerModel=true` 时验收者模型与推理等级都跟随规划者；不做能力校验或升降档。子代理派发通知：登记表进程级共享（经 [dispatch-notice-bus.js](lib/host/dispatch-notice-bus.js) 的 `dispatchNoticeBusOf`，跨 preset 实例可见）；startup 子代理 `model.select` 成功后按主会话登记，主会话 pre-step 注入前用 `agents.list()` 兜底补齐 `header.parentSession` 为本主会话、`header.origin=subagent` 且未登记的驻留子代理，待通知不因条数淘汰；主会话 pre-step 以 `userMessageOf(source.kind=plugin:dsh-extra-plan)` 生成 user 消息追加进 `decision.messages`：文案为「角色(id) 提供方:provider 模型:model 推理等级:effort|默认」，角色为规划者/执行者/验收者/探查者（按子会话 `agentPreset` 映射，未知或缺失回落「子代理」），id 为子代理 session_id，推理等级为空串或缺失显示「默认」；同一 pre-step 的 N 条待通知合并为一条 user 消息、每行一个子代理（单条时无多余换行），按子代理 id 的 marker `(id)` 去重；不触碰 inbox、不唤醒、不改三锚点、不重置计数。详见[ai-机制设计](pe-test/docs/ai-机制设计.md)。
- 主会话闸门状态重置提醒：只在已接纳真人新消息的 `agent/pre-step` 注入；真人新消息开启新状态窗，把上一窗口末态复位为初始态（route=none、purpose=none、clarified=false），只列实际变化字段（route、purpose、clarified 顺序）；工具调用后的同轮步骤不注入、子代理不注入、无变化不注入；消息经 `decision.messages` 追加、`userMessageOf` 构造，source 固定 `plugin:dsh-extra-plan`；入口见 [gate-state-notice.js](lib/gate-state-notice.js) 与[ai-机制设计](pe-test/docs/ai-机制设计.md)。

## 真相源短表

- gateWords 唯一人工值源：[agent.cordis.yml](assets/presets/extra-plan/agent.cordis.yml) 的 `config.gateWords`；`lib/gate-words.js` 只负责字段、校验和运行时派生。
- save_probe 限制与渲染合同：[save-contract.js](lib/save-contract.js)；验证：[save-probe-validation.js](lib/save-probe-validation.js)。文档不维护第二份限制值表。
- save_plan 入参 spec 规范化与工具 schema：[save-plan-spec.js](lib/save-plan-spec.js)；模型到 Markdown 渲染：[save-plan-render.js](lib/save-plan-render.js)；Markdown 解析：[save-plan-markdown-parser.js](lib/save-plan-markdown-parser.js)；结构合同、校验与工具接线：[save-plan-validation.js](lib/save-plan-validation.js)、[save-contract.js](lib/save-contract.js)、[save-tool-factories.js](lib/save-tool-factories.js)；源文件、证据引用和未探查标记共用核实：[save-source-verification.js](lib/save-source-verification.js)；草稿修复工具 `edit_plan_draft` 的定义处：[plan-draft-tool.js](lib/plan-draft-tool.js)；两份方案/验收工件自包含模式、任务/组、检查与交接约定。此处只做一跳导航，不复述完整语法、限制值或某次任务规模。
- 默认值与预设声明产物：[generate-runtime-defaults.mjs](scripts/generate-runtime-defaults.mjs)；生成物只读、不得手改。
- 函数路径/行号/结构：[代码地图生成.mjs](pe-test/tools/代码地图生成.mjs) 与 [ai-代码地图](pe-test/docs/ai-代码地图.md)；人工描述与机器索引分工不同。
- 当前宿主状态：[ai-宿主耦合台账](pe-test/docs/ai-宿主耦合台账.md)；历史数字与已删除耦合只在[历史归档](pe-test/docs/ai-宿主耦合历史归档.md)中追溯。

## 文档修改边界

- 本项目文档规则只适用于 dsh-extra-plan 项目维护；其他项目或非本项目工作可忽略本条，但不能忽略其它安全边界。正式非归档文档只保留当前有效规则、当前状态和当前待验证项；任务批次、增量口径、完成过程、旧新对比如需保留，只进入现有两份历史归档，不在当前正文重复。
- 每次派遣本项目执行者或验收者时，prompt、方案/验收工件都必须显式携带上述适用范围、历史归档与当前态约束；不得仅假定对方读过 READAI。
- 工作区普通文件仅按用户真实需求和已批准方案修改；根 `README.md`、官方 dsh/官方预设、生产环境、profile、`$DSH_HOME` 与真实会话仍是禁改面。引导词与 persona 原文仅在用户明确授权且批准方案列明时修改，作者源非引导词同样仅在用户明确授权且批准方案列明时有限修改，单次授权不延续。
- bundle 详情公开 insert 恰为 `dsh-extra-plan-settings` 一行；该全局 owner 统一拥有 13 项 Config、API、carrier、当前值补齐、同步核对与官方 AgentPreset adapter。只认当前规范 `id=dsh-extra-plan-settings` 且 `name=dsh-extra-plan/settings` 的唯一行；两个历史配置 ID 不读取、不一次性迁移、不回退、不判旧 owner、不承诺旧值，真实旧行不编辑、不删除，也不作为写入目标；package.json 只导出 `./locale/*.json` 与 `./settings/locale/*` 两条 locale 通道。13 项与 gateWords 的补齐/回落口径见 [ai-机制设计](pe-test/docs/ai-机制设计.md)（唯一真源）。配置仅经 `plugins.detail.section` 渲染于 bundle 详情页行列表之后（自绘标题），不注册 `plugins.bundle.config`、`plugins.row.config`、`settings.plugins.tab` 或 `plugins.item`。根 README/地图职责保持不变，不新增正式文档。
- 维护任务按实际目标文件建立唯一 `.extra-plan/backup-dsh-extra-plan-<任务名>-<YYYYMMDDHHMMSS>/` 备份；同一任务续跑沿用对应目录，不覆盖已有镜像。JS/MJS、JSON、生成代码和领域回归按实际改动域选择，具体任务命令留在方案与验收工件中。
- `pe-test/reports/` 只接收临时测试产物，不纳入源改动；不调用 `git reset`、`git checkout`、`git clean`。
- 界面文案只给结论级信息；技术细节仅放硬闸门给 AI 的文案、诊断/日志和本组 AI 文档。

## 验收顺序

按[维护手册](pe-test/docs/ai-维护手册.md)执行固定顺序：按实际改动域对 JS/MJS 逐文件 `node --check`、package JSON `JSON.parse` 与生成 hookSource ESM 回放，再执行对应的 step-01/00/04/06 回归；需要更新代码地图时先按任务方案处理生成器，再人工复核并运行地图 `--check`。Markdown 不伪造语法门结果；SKIP/INCOMPLETE/HUMAN/NOT-RUN 单列且不计 PASS。
