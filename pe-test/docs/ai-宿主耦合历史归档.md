# 宿主耦合历史归档

> **历史追溯层，非当前宿主真源，非默认加载。** 当前 HS/HK/SD/CF、HUMAN 欠账和升级顺序以 [ai-宿主耦合台账](ai-宿主耦合台账.md) 为准；本文件只保留旧版本、已删除耦合、历史覆盖快照与 evidence 勾销，避免历史数字污染当前状态。

## 历史统计快照（原值保留）

- 早期仓库文件基线曾记录 55、52、62、63、70、71 等数字；后续一轮把覆盖口径收敛为 **77 个**，排除 `.extra-plan/` 与 gitignored `pe-test/reports/`。这些都是生成/复核时点快照，不是当前文件数。
- 历史报告曾记录 `pe-test/reports/` **217 个**文件；reports 是一键体检重写的 gitignored 产物，历史 217 不作当前统计。
- 宿主台账 evidence 原始勾销口径为 **80 + 79 + 50 = 209**；规划阶段曾写 208，后来按报告 C 的 50 条订正为 209。209 不是当前 `PROBE_LIMITS`、planner 预算或当前报告数。
- 台账记录日期曾从 2026-09-11 起多次补修到 2026-09-26；日期只表示历史复核批次。

## 已删除的历史耦合

### extra-plan 核心包

#### executor-spawn 退役与文档迁移（2026-10-24）

- 退役归属：HS12 现归官方 spawn／四类 tool-subagent，采用父路由继承、显式 `agentOptions` 覆盖与 `agentPreset` 选择子角色组合；旧 provider/deny/workflow 配方及专用测试随包装层退役。17 条合同不变，子组 7→6，AUTO13。
- 以下原记录依据唯一备份逐字保存：

```text
| HS8 | `executor-spawn.js` `subagents.registerProvider` | 薄委托层与 `./executor-spawn` 导出均已删除（0.2.2 收口），本行仅作历史记录；0.2.1 起旧 worker deny 注入已退役；provider 引用计数幂等与稳定槽键语义不变 | 【已核实·静态；失效面已记录】 |
| HS9 | executor `delegate/getProvider` | 默认 delegate 与 providerName 解析仍可装载；当前无 worker 行引用（workflow-ptc/tool-ralph 段已注释） | 【已核实·静态】 |
| HS10 | executor `toolFilter.deny`（历史面） | 0.2.1 起 worker 不再接收 deny 注入；角色的「不可见」改由角色预设不挂对应工具实现（`agent.cordis.yml` 第二文档），executor-spawn 行仅留历史 11 项清单 | 【已核实·静态】 |
| HS11 | `prepareContinuable` | 能力存在时才透传 continuable；0.2.1 宿主把 descriptor.mode 固定为 continuable，该能力不再是角色判据 | 【已核实·静态】 |
| HS27 | `executor-spawn.js` `slotKey` | `Symbol.for('cordis.original')`/traceable 语义决定跨世代幂等 | 【已核实·静态】 |
| HK18 | executor-spawn 行 | providerName/delegate 仍指向本仓薄委托层（保留可执行），但 0.2.1 下旧 deny 注入已退役；恢复条件见 agent.cordis.yml 注释 | 【已核实·静态】 |
| A40 | workflow / ralph worker（退役面） | approved=true | worker 请求缺 toolFilter 时不再注入执行者 deny；旧 executor-spawn 行仅作 11 项结构指纹，不抑制当前角色 definition 挂载 | 不产生拒绝文案；实机无委派入口，取不到 worker 会话，继续以静态保留项记录，不把旧行当当前工具不可见机制 | 静态说明（step-04 可保留旧行指纹对拍；不代表当前 worker 挂载） | **静态断言替代** |
```

- 原 U1-U6 覆盖数显示 `16+6+6+2+7+6=43`，而表注旧值为 `42`，两者矛盾；A40 删除后 U6/U6b 各显示 5，状态操作仍为 12。这里只归档原数与矛盾，不臆造新总数。
- 根 README 原 98/164 行的两目录项是明确文档偏差，禁改；另一历史归档同步清理后不再重写。
- 当时预设选择由 agent-preset-registry 行的 config.default=extra-plan 承载（0.2.x 阶段快照，不是现行口径）；现行预设选择与宿主行合同见 [ai-宿主耦合台账](ai-宿主耦合台账.md)。

1. `CF1`：旧 `plugins/dsh-extra-plan/package.json` 的 `scripts.postinstall` 与 `distribute-preset.mjs`，曾在安装后解析 DSH_HOME、分发 `.agent-presets/extra-plan`；2026-09-25 死代码清理后核心包无 postinstall。
2. `CF2`：旧 `plugins/dsh-extra-plan/scripts/distribute-preset.mjs` 的 DSH_HOME 解析与 `syncPreset` 委派；当前启动自愈独立由 `lib/preset-sync.js` 处理。
3. `HS7`：旧 `cleanupLegacyFlashGuidePatches`/flash-guide 清理链；恒空转并直写 patch，因违反 configEditor 写链纪律删除。
4. `SD34`：本插件曾被拿来对照 `sessionProjections.stateOf`，最终全仓 0 次调用；当前沙箱走 `sandboxPolicy.overrideOf`。这是反向历史记录，不是活动耦合。

#### 当前正文迁出的过期条目（2026-11-05）

- `HK12`（原表述失效）：原「依次装载 cordis.patch 与生成的 preset patch」已不成立——两包 `dsh.bundle.patch` 均为单一的 `./cordis.patch.yml`，assets 下无任何 `*.patch.yml` 生成物；definition 由 settings owner 读取生成资产后交官方 adapter，且该原表述与当前 HK11／CF4 自相矛盾。
- `SD8`（历史形状）：`subagent/descriptor.mode` 只是历史形状——代码按事件类型扫描 descriptor、不读 `mode`，角色判据是 `session.header.agentPreset`，该行不再是活动耦合。
- `SD36`（已退役）：`backgroundMode` → `descriptor.mode` 的改写已退役，`plugins/` 下已无 `backgroundMode` 配置键（仅退役注释提及该键）。
- 台账第七节第 4 条原核对项「Client 查询有界等待（默认 10000ms）」在本仓无可核对对象：`tool-cordis` 行无 `config`，仓内亦无 `clientInspectTimeoutMs` 配置键，只有注释说明 10000ms 是宿主配置默认值而非现场时延实测。

## 旧版本/旧 API 面

- 0.1.2-rc.1～0.1.5-rc.2 的 `settings.register`、`settings.plugin.item`、旧独立设置卡片、旧 `agentPresets.resolve/skills.register`、`codeRuntime`、`tool:cordis`、7 项旧 Cordis 工具、旧 workflow worker、旧 profile `.agent-presets` 目录均是历史迁移面。
- 0.1.5-rc.2 历史失败面包括 `tools.restrict()` 无 scoped context/空 filter 抛错、toolFilter 配置缺少 allow/deny 抛错；当时预设保持 deny 形状（历史快照，不是现行 deny 形状的依据）；现行预设 deny 形状与角色不可见面以 [ai-宿主耦合台账](ai-宿主耦合台账.md) 和角色预设作者源为准，历史错误不作 0.1.7 运行结论。
- 旧双版本 schema 对照曾检查 persona `text`/`prefix`、agent-instructions、tool-fs-search、tool-subagent、tool-todo、agent-tool-presentation 等必填键；该历史批次当时只钉 0.1.7 系列（rc.1/rc.2）；当前 peer 版本见[ai-宿主耦合台账](ai-宿主耦合台账.md)，历史 PASS 不能代替当前宿主 schema 复核。
- `session.jsonl.zstd` 是旧代日志名，`session.v3.jsonl.zstd` 对应中间代，`session.v4.jsonl.zstd` 是当前世代；取证工具保留三代候选是兼容回放，不表示旧宿主仍受支持。

## 0.1.7 迁移背景（保留历史，当前风险见台账）

- **isolate 审计**：`mountPreset/leakedServices` 曾暴露未隔离 root service；必要服务 `workflowEngine`、`subagentModelSelection`、`toolResultPruner` 与保险项 `compaction`、`extraPlan` 后来统一按 `isolate:true` 处理。
- **settings 换代**：从 `settings.register` 迁到 Config `.volatile()`、`configure({auto:false})`、SettingsForms，再从 `plugins.item` 迁到 `plugins.row.config` + `whileServed`。
- **载体换代**：从用户预设目录/manifest/postinstall 迁到 profile patch `preset-extra-plan` 声明行；生成产物由 `dsh.bundle.patch` 装载。
- **包名/服务名换代**：`dsh-workflow-worker-thread` → `dsh-workflow-ptc`，`codeRuntime` → `ptcRuntime`，tool:cordis 段删除，工具集收敛为两个展示项。
- **rc.2 单侧观察面**：`sanitizeProfile` 可能整体搬移 patch，`configEditor.edit` 在值等于继承层时可能删除行；rc.1 现场已不存在，因此不能把单侧记录说成跨代结论。

## 历史 422 事件与依赖隔离

2026-09-25 的历史取证记录：profile 内错误版本 `@deepseek-ai/dsh-llm` 被优先解析，宿主工具集切换时把 `tool-removal` 送到只接受 addition 的 Messages API，出现 422；失败 developer 消息落盘后会使同一会话后续轮次继续失败。处置是 core package 的 `@deepseek-ai/dsh`、`@deepseek-ai/dsh-llm` 改为精确 peerDependencies，dependencies 不装宿主运行时副本。当前仍待用户完成 profile 清理、污染会话续聊、native↔PTC 切换三项实测，不能在台账中写成已恢复。

## 历史证据勾销索引（209）

原台账的 ③-E 曾按报告段落把 209 条 evidence 分配到 HS/HK/SD/CF 条目：

| 历史证据段 | 原记录条数 | 历史去向 |
|:--|--:|:--|
| 报告 A：index.js 插件契约/钩子 | 12 | HK1-HK10 |
| 报告 A：服务与 ctx.effect | 5 | HS1、HS5、HS17、SD13-SD17 |
| 报告 A：子代理/会话/usage | 14 | SD3-SD6、SD9、SD12、SD20/21/22/27、HK9/HK21/HK22 |
| 报告 A：工具注册/deny/错误码 | 11 | HS17、SD18/19/25/26/32/36 |
| 报告 A：钩子签名与 mode | 8 | HK2-HK8/HK10 |
| 报告 A：事件负载与 Session 类型 | 14 | SD1/3/4/5/7/8/10/11/12/20/21/22/23/28/29/30/31/32 |
| 报告 A：agent 融合/PTC/tool-jobs | 11 | HK1/HK7-HK10/HK21、SD7/17/24/26/31/35 |
| 报告 B：settings/preset/client/executor | 21 | HS1-HS25、HK14/16/22、SD2 |
| 报告 B：发行脚本/包/patch/日志 | 8 | HK11-HK19/HK24、SD1/2、CF1-CF10 |
| 报告 B：宿主服务与图形/设置/预设 | 12 | HS1-HS16、SD13-SD22 |
| 报告 B：模块解析/locale/隔离/默认值 | 17 | HK11/13-16/20-22、HS5-7/17-22、SD33/34/36、CF7/9/11 |
| 报告 B：客户端/路径/子代理/布局 | 21 | HK10/13/19/23/24、HS8-HS16、SD1/2/35、CF2-CF9 |

这张表是历史证据索引，不是当前活动覆盖率；SD9、SD13 等缺号按当时编号说明保留，不补造定义。原报告 C 的 50 条 evidence 已随兼容插件下线移出本表；209 为当时的原始勾销口径（80 + 79 + 50），不作当前统计，也不随本表删行而改数。

## 历史来源

- `D:\AI项目\dsh-extra-plan\.extra-plan\线索-宿主台账升级留档核对-7a50359c-20260929142001555-8148-0.md`
- `D:\AI项目\dsh-extra-plan\.extra-plan\线索-宿主耦合台账复核-4d2b33fc-20260929142933865-8148-0.md`
- `D:\AI项目\dsh-extra-plan\.extra-plan\线索-台账升级面核对-77303b0b-20260929142411630-8148-0.md`
- `D:\AI项目\dsh-extra-plan\.extra-plan\线索-文档职责核对-9d3fa918-20260929142106718-8148-0.md`
- 原备份台账中的 HS/HK/SD/CF 四层表、③-E evidence 勾销表、④-B 历史耦合与 ⑦-1 历史面。

## 历史生产注入、模式现场与清理回放

- 生产注入批次的受控 host-proxy 曾分为 normal-injection、get-only/no-op-inject、inject-throws、child-missing-configEditor 四态；normal 需保留外层直接访问错误“cannot get property "configEditor" without inject”、ctx.get 成功、settled 先于 adapter；get-only/no-op-inject 固定为 HUMAN（HOST-PROXY-GET-ONLY），inject-throws 与 child-missing-configEditor 保留失败。该批次的旧 no-remount 结果为 `AUTO_REGRESSION_PASS=NO`，不能销当前 HUMAN。
- 当时 SOURCE-MANIFEST 以八个工作区文件记录备份 bytes/SHA-256；这是该批次证据元数据，不是当前通用任务规模。该批次的同步回执取证结论已随兼容插件下线失效，不得据此伪报保存链通过。
- 2026-09-12 旧模式观察记录：重启后同一既有会话的 native 直呼面曾可用；随后 0.2.1-rc.2 的 all-deferred 400 复现推翻了“重启即可继续原 PTC 会话”的旧结论，相关现场原文保留在 [ai-实机闸门测试流程](ai-实机闸门测试流程.md) 的模式历史表注。
- 2026-10-03 profile 现场观察记录 desktop/web 的 mode 与 runcodeCatchGate 取值可不同；该值差异只说明跨 profile 不可互推，来源同上实机流程。
- 2026-10-18 模式实测/重放：PTC 2A＋2B 在切换后新开会话完成；真实会话重放的 resume wire 为 [{"name":"run_code","defer_loading":true}]，新会话 wire 为 [{"name":"run_code"}]；现场结果保留“全部通过、无 400”的原文，但不销真实 provider、GUI、生产与消息 HUMAN。
- 2026-10-18 desktop 清理全过程：目标 `~/.dsh/profiles/desktop/cordis.patch.yml`，删除第 32–346 行（首个顶层 `- id: preset-extra-plan` 块及 `name: "@local/dsh-extra-plan/settings"` 旧行），384 行→69 行，删除 315 行；备份 `.extra-plan/backup-dsh-extra-plan-desktop-旧settings行-20261018194246/cordis.patch.yml` 的 SHA-256 为 `dcf349bb519e9342e7dabbf8796f0d5556bcd7f76fd2df6b939a0bee643c1fa6`（384 行），清理后 SHA-256 为 `b23179b04f9d65ee1b70dce639625fba3b2aee8b95dcc2f3b07b433d0ee44ca7`（69 行）；清理前后 gateWords 7/7、十项 settings 10/10，块级 diff 0 行。
- 清理后的现场 skill catalog 由 10 项变为 13 项，新增 `cordis-plugin-development`、`editing-cordis-compositions`、`cordis-composition-reference`；并同步修正 `pe-test/tools/step-04-路由与写闸门.mjs` 的 `lcFixture` 与 `pe-test/tools/step-01-设置迁移.mjs` 的 `captureRowSettings`，补规范 `name: dsh-extra-plan/settings` 与热读键。以上是历史现场经过，不作为当前运行状态。

- 历史：旧重复 canonical settings 行的现场曾导致 `creativeMode` 回退 `false`；不覆盖当前规则/HUMAN。
- 历史：2026-09-26 曾验证 planner 锚点重置；不覆盖当前规则/HUMAN。
- 历史：A36 曾产生 4 个残留并通过有写权限窗口清理；报告曾采用 `route=direct` 窗口；不覆盖当前规则/HUMAN。
- 历史：C13 强/弱证据规则由该批次补全；不覆盖当前规则/HUMAN。

### 旧宿主现场与首测原文
以下均来自修订前的宿主耦合台账或实机流程，不是当前宿主复测；宿主固定行号是旧现场索引。

**台账旧证据摘录：HK20、SD13**
- 【已核实·静态/单元/装配；2026-11-04 `0.2.1-rc.2` 部署实况旁读四子会话：`agent-preset/selected` 与 `sandbox/mode` 序列符合角色目标、纠正早于首个 `turn/start` 与 `tool/call`；N 组正式用例与第二轮 PTC 未跑 → 真实工具OS/owner、父会话 read-only 抬升、HUMAN 仍 `NOT-RUN`（判据见 [ai-实机闸门测试流程](ai-实机闸门测试流程.md) 1.5(h)/C14）】
- F 段=bootstrap persona 与手写 tool:read 文案、L 段=宿主原文（含 run_code SDK 指引）；tools:sdk 判据观察面以 system/message 为准（2026-10-23 实机复现）

**台账旧 rc.1 首测缺陷及修复记录**
### 0.2.2-rc.1 首测确认缺陷（三处：BUG-2/BUG-3 已修复，BUG-1 修复待部署实机验证）
- **BUG-1 F 段工具收窄失效**：根因=宿主无条件挂 `ptc-runtime`，旧守卫以 `ptcRuntime` 服务是否存在判定部署形态而恒真；且 allow 回落配置集含 win32 上并不存在的 `bash`，`tools.restrict` 对未知名整次抛错（E2）被 catch 吞掉，工具面实际未收窄。当前修法：`agent/created` 经 `armAnchoredToolRestriction(agent, source)` 调 `agent.ctx.tools.restrict({ allow })` 收窄，allow=配置集∩可收窄名（`tools.view(agent).restrictableNames` 优先、`schemas` 兜底）；交集为空或 `schemas` 折叠为仅 `run_code` 时一律不 arm（落 skip 诊断）；首个 `tool/call` 经 `tools/pre-execute` 调 `releaseAnchoredToolRestriction` 释放（宿主 assemble 早于 `agent/pre-step`，故下一步装配即完整工具面）；两路裁剪（引导期 allow 与 C=0 cordis deny）统一经 `armToolRestriction`／`releaseToolRestriction`，`restrict(` 全文件仅 1 处；全程诊断入口仍为 `logs/dsh-extra-plan/extra-plan-anchored.jsonl`：当前 apply 内同一 Agent 的正常 F/L assemble 摘要各一次，keypoint 分别为 `first-assembly` 与 `first-after-tool-call`；摘要保留既有装配字段、`phaseLease` 与按 `source`（`anchored-bootstrap`／`cordis-presentation`）分组的 `restrictions` 实际快照。正常 `arm-ok`/`skip`/`release-ok` 仅为内存摘要，不要求独立 JSONL 行；仅 `arm-failed`/`release-failed` 即时落盘并保留 `source`、`trigger` 等失败细节。修复前基线：首帧 `request/header` 58 项未收窄（step-04 输出 `L13 precedingToolCalls=0 phase=first toolCount=58`）。验证状态：修复已合入 `index.js`，待部署实机验证。
- **BUG-1 v5（D-A/D-B 修复，待部署实机验证）**：D-A=提示词未投影：`system-prompt/assemble` 分支 phase 决策改为与 arm 同源同步判据 `isBootstrapPhase(agent)`（租约只读求值仅保留给 assemble-diag 的 phaseLease 取证对比、不参与决策，差异注释记录），native F 投影段集恰为 `extra-plan-bootstrap`（文本=bootstrapPersona，无手写 tool:read 示例）；并落 `assemble-diag` 行到 `extra-plan-anchored.jsonl`（位于 anchoredFirst 提前返回之前，任何路径都有证据；字段 phaseSync/phaseLease/phaseSource/toolsIn/toolsOut/sectionsIn/sectionsOut）。D-B=own 层 save 工具漏出：`lib/runtime-lifecycle.js` 注册 `save_plan`/`save_probe` 时透传宿主 `{ when }`（引导期不激活；when 内 try/catch，异常保守返回 true；context 缺 agent 提前 true；取数 `context.agent`），L 相自动恢复激活，save 合同/受控写入不受影响。断言固化：step-04 新增 W1-W5（when 透传与宿主 resolve 语义 mock）与 P12-P18（native F 恰 pwsh+read、sections 恰 persona、禁止文案防回潮、PTC F 回归保护）。待实机验证：首帧工具恰 pwsh+read；首帧 system/message 恰 extra-plan-bootstrap 且不含宿主身份段/完整 persona/MCP 名/SDK/read 示例；anchored JSONL 在 F/L 两个关键点分别出现 `assemble-diag`，其 `keypoint` 为 `first-assembly` 与 `first-after-tool-call`，并带实际 `restrictions` 摘要；正常 `arm-ok`/`skip`/`release-ok` 以该内存摘要观察，失败以 `arm-failed`/`release-failed` 即时行观察；首个 tool/call 后恢复 58 项与完整 persona。若 diag 显示 anchoredFirst=true 而首帧提示词仍为全文，结论转「宿主侧另有覆盖」，下一轮排查部署中的段注册，本轮不再改判据。
- **BUG-1 v6（D-A 根因修复：tools 缺失分支，待部署实机验证）**：根因=宿主 dsh-system-prompt 的 assemble() 将仅含 sections/contexts/variables 的 assembly 交给 system-prompt/assemble waterfall，waterfall 之后才以 { ...transformed, tools } 回填 provider 工具并集，插件监听器收到的 assembly.tools 恒 undefined；插件内 presented.tools 恒不存在 → tools 空提前 return 恒命中，native/PTC 段收窄永不执行（实机 assemble-diag：anchoredFirst=true、toolsIn/toolsOut=null、sectionsIn==sectionsOut 21 段）。v6 修法：hasTools 分支——tools 存在但既无 shell 又无 run_code → 保持原样跳过（P7/P8 语义不变）；tools 缺失（真实宿主形态）→ 只跳过 tools 过滤、仍投影 native sections=[{name:'extra-plan-bootstrap',text:bootstrapPersona}]、contexts=[]；PTC 在 tools 缺失时维持现状（已知缺口，留到 ptc 轮）。diag 的 sectionsOut 改为最终段集（narrowed）、新增 toolsPresent 字段，既有字段不删。断言：step-04 新增 P19（不传 tools 调 assemble → native sections 恰 [extra-plan-bootstrap] 且文本=夹具 persona、禁止串防回潮），P7/P8 原样保留。待实机验证判据与上一条相同；正常状态看 F/L 摘要，失败看 `arm-failed`/`release-failed` 即时行。
- **BUG-2 planner/reviewer 模型注入被拒**：宿主 `dsh-agent-loop/lib/index.js:1000` 比较 `agent/request` 返回的 provider/model 与 preStep 捕获的 selection，不等即抛；`:1001` 对 `reasoningEffort` 同样硬校验；`agent/request` 已标 deprecated（只允许 temperature/maxTokens/stop）。修法：改在 `agent/created` 调 `agent.model.select({ provider, model })`，`agent/request` 仅保留 maxTokens。实机证据：子会话 `turn/end` 原文 `agent/request proposed "deepseek-official/deepseek-v4-pro" after step preparation fixed "deepseek-official/deepseek-flash"`。
- **BUG-3 save_probe 拒宿主只读代码根**：`pathContextFor` 只注册 W/H 与四个 capability（`installAnchor` 为单文件），宿主安装目录绝对路径触发 `ROOT_ESCAPE`；该限制由提交 `924b422` 引入，0.2.0 分支无路径校验。修法：新增 `installRoot` 只读代码根 capability（`probe-reference`，与 W/H 重叠时跳过）。实机证据：探查者引用宿主源码落盘时返回 `路径未授权：…（host path 超出授权根）`。

**台账旧 ConfigForms / Cordis 4.0.4 核对**
- 真实 UI 保存走宿主 ConfigForms `form.mutate`（dsh-client-ui-settings ConfigForm.mutate → remote.settings.mutate → settings.mutate → configEditor.edit）；11 项 settings 字段全部 `.volatile()`，Loader 判定 volatile-only（`equalExceptVolatile` 把 volatile 字段视为相等）后就地替换 `fiber._config` 直接 return，不调 `fiber.update`，`internal/update` waterfall 根本不运行（cordis 4.0.4 宿主源码核对）。
- 即使产生该事件，`internal/update` 也是 fiber 定向 waterfall（非 global 注册存入注册者 `child.fiber._hooks`，`thisArg`=被 update 的 fiber）；`preset-sync.js` 的监听器位于 `ctx.inject(['configEditor'])` child fiber ≠ settings 行 entry.fiber，永远收不到。两层都断 ⇒ 保存时不产生可消费的 settled 链。

**台账旧模式切换观察**
- `native` 开头的会话切到 `ptc` 并重启后，resume 该会话的每一轮请求都以 400 被拒，上游原文为 `tools: at least one tool must have defer_loading=false. All tools cannot be deferred.`（code `INVALID_REQUEST`；宿主只透传上游 message，不做本地校验）。
- 同配置下**新开会话**正常：工具面只有 `run_code` 且不带 defer 标记，可正常回答。
- 把 mode 切回 `native` 并重启后，该原会话恢复（投影回到 25 个直呼工具、零 deferred）。

**实机流程旧 rc.1 首测判据（2026-11）**
> **0.2.2-rc.1 首测确认缺陷与判据修正（2026-11）**：
> ① A37 的路径分支已取得实机证据——`路径不存在：<value>`（探针传不存在文件）与 `路径未授权：<value>（host path 超出授权根）`（探查者引用宿主源码时触发）两类文案均命中；后者对应的授权缺口已由 `installRoot` 只读代码根修复（`probe-reference`、与 W/H 重叠时跳过注册），重启部署后应按 PR36-PR39 复核。
> ② A39 的 tools 收窄判据改为按 `agent.ctx.tools.restrict` 实现口径核对：宿主装配期以 provider 并集覆盖 waterfall 返回的 tools，故「waterfall 内改 tools」不构成任何可见效果；引导分支是否真正进入改看插件一次性诊断日志（字段 `phase`、`role`、`mode`、`bootstrapOn`、`anchoredFirst`）。
> ③ 新增陷阱：`tools/pre-execute` 使用同步事件快照，闸门答复后**立即**发起的闸门断言可能读到尚未刷新的状态（实测 U2 选「主会话执行」后紧接的 `subagent_plan` 仍返回 route=none 文案，重试一次即恢复）——编排上应在闸门答复后先发一次工具调用再断言。
> ④ `save_probe` 在引导相位被隐藏（`saveBootstrapWhen`）：子会话首个 `tool/call` 落盘前不下发该工具，探针须先做一次 `read` 预热（见 3.2.6.2 第 0 步）；未预热时表现为工具面只有 45 项、工具缺失，属取证形态问题而非闸门生效，该次记 `NOT-RUN`。
> ⑤ A37 路径分支证据状态与 A 表统一口径：格式/上限分支与路径分支分列登记，2026-11 已取得「路径不存在」与「路径未授权」两类实机证据（见本清单①与 3.2.6.2 第 2 步），A 表 A37 行按同一口径记，不再笼统记 `NOT-RUN`，也不得把两类证据合并成一条分支结论。
> ⑥ BUG-1 修复遗漏 hideCordis：C=0 的 Cordis 展示工具裁剪已改走 agent 作用域 `restrict({ deny })`（装配投影对 tools 无效果，只剥离 `tool:cordis` 段与 SDK 文本）；判据以 `request.tools` 的实际 deny 生效结果为准，投影副本不作判据，step-04 装配矩阵与宿主回归均已覆盖。

## 宿主耦合边界围栏批次（2026-12-08）：台账漂移修正旧文

本批改文件共 14 处修改点：修正前旧文只存于本归档，当前态见 [ai-宿主耦合台账](ai-宿主耦合台账.md)。16 项登记＝15 项漂移＋1 项澄清（CF13）；client.js 行数 596/595 属主会话口述更正、CF13 为澄清项，均不改文件。本节是本批次的唯一详版，完整旧文 → 新文与证据只在此处；16 项登记的完整口径分解与不改文件说明见 [历史故障与机制归档 · 围栏完善批次登记与修正清单](ai-历史故障与机制归档.md#围栏完善批次登记与修正清单)，两份归档不重复同一详版。

**14 处修改点的旧文 → 新文**

- HS2（台账 L40）：旧「行 id 同时是命名空间、configForms key、插件行详情 key」→ 新「行 id 同时是命名空间、configForms key；详情槽 id 实测 dsh-extra-plan-settings-global（lib/client.js L580）」。
- HS12（台账 L45）：旧「父路由继承；显式 `agentOptions` 覆盖；`agentPreset` 选择子角色组合」→ 新「父路由继承；本仓无显式 agentOptions 行配置（仅 agent.cordis.yml L283/L315 注释提及）；`agentPreset` 选择子角色组合」。
- HS13（台账 L46）：旧「预设 YAML 解析归 `preset-yaml`；核心包自有 js-yaml，失败返回 null」→ 新「预设 YAML 解析归 `preset-yaml`；核心包自有 js-yaml；`parsePresetYaml` 仅空 documents 返回 undefined（lib/preset-yaml.js）」。
- HS35（台账 L68）：旧「Config 元数据 `.default/.volatile/.step/.union/.describe` 语义；不参与宿主 engines/peer 门控」→ 新「Config 元数据本仓只用 `.step/.min/.max/.default/.volatile` 语义；不参与宿主 engines/peer 门控」。
- HS37（台账 L70，本仓位置列）：旧「`ctx.get(tools)` 方法面 `register/get/schemas/definitions`」→ 新「`ctx.get(tools)` 方法面 `register/schemas/definitions/view`（本仓无 tools.get( 调用）」。
- HK8（台账 L96）：旧「七个钩子 `payload.agent`」＋「agentEvents fused 形状」→ 新「八个钩子 `payload.agent`（第 8 处 index.js:554）」＋「agentEvents fused 形状；assemble 用 context.agent、工具钩子用 exec.agent」。
- HK20（台账 L107）：旧「`parentSession/origin/delegationDepth` 仍是 child 判据」→ 新「header.origin/delegationDepth + subagent/descriptor 才是 child 判据（parentSession 不参与）」。
- SD2（台账 L127）：旧「zstd MAGIC 与 `.jsonl.zstd` 三代文件名」→ 新「zstd MAGIC 与 `.jsonl.zstd` 三代文件名（三代名清单只在 pe-test/_shared/session-finder.mjs 与 pe-test/_shared/v4-tool-result.mjs）」。
- SD13（台账 L133，升级敏感点列）：旧「tools:sdk 判据观察面以 system/message 为准」→ 新「代码对 system/message 零读取，真实判据是装配段名 tools:sdk / tools:ptc-only」。
- SD10-A 第 1 处（台账 L135，形状列）：旧「`observeSession(sessionId, options)`」→ 新「`observeSession(sessionId)（本仓调用均不传 options）`」。
- SD10-A 第 2 处（台账 L135，升级敏感点列）：旧「同步兜底（@deprecated `snapshotEvents`）的实际使用者只剩 `tools/pre-execute` 与未传 events 的 `isBootstrapPhase`」→ 新「同步兜底的实际使用者不止两处：闸门 getState（index.js:601）、agent-session 内部 scanEvents、gate-decisions 判定与两处钩子事件快照（index.js:1044/1469）」。
- SD28（台账 L153）：旧「input/output/cache/reasoning 字段」→ 新「input/output/cache 字段（reasoning 在 lib/usage-ledger.js 命中 0）」。
- CF11（台账 L186）：旧「CF1/CF2（extra-plan postinstall/distribute-preset）已删除，作为历史归档，不列当前安装合同。」→ 新「CF1/CF2（extra-plan postinstall/distribute-preset）与 CF11（已随兼容插件下线删除）已删除，作为历史归档，不列当前安装合同。」。
- settings-contract 注释（`lib/settings-contract.js` L162）：旧「/** 10 项 UI 设置（权威值落 settings 行；= live-config 热读键集合）。 */」→ 新「/** 11 项 UI 设置（权威值落 settings 行；= live-config 热读键集合）。 */」（仅「10 项」→「11 项」，同句其余逐字不变）。

**探查证据（五份报告 + 本轮线索）**

- 本轮线索：`.extra-plan/线索-宿主耦合围栏完善-session3-20261208194615123-14556-0.md`
- HS 段：`.extra-plan/线索-HS宿主服务注册面盘点-32f1c073-20261208193738041-14556-0.md`
- HK 段：`.extra-plan/线索-HK段钩子与组合契约盘点-8cb8f2aa-20261208193840370-14556-0.md`
- SD 段：`.extra-plan/线索-SD段宿主读取点盘点-8f136f40-20261208194038467-14556-0.md`
- CF 段：`.extra-plan/线索-CF段与非JS宿主载体盘点-9c070eda-20261208194049802-14556-0.md`
- 基础设施/围栏：`.extra-plan/线索-宿主耦合边界围栏-基础设施盘点-253de0ce-20261208193823297-14556-0.md`

> 以上六份 `.extra-plan/` 线索为当时探查工件路径，现已在仓库内不可复核，仅作历史索引，不作为当前证据链接，也不补造其内容。

## 宿主执行与设置接口历史说明

以下摘自旧版[宿主台账](ai-宿主耦合台账.md)、[机制设计](ai-机制设计.md)与[维护手册](ai-维护手册.md)的历史叙述，不作当前接口、版本或通过记录。

- 旧 `send_message` 适配曾记录 `arguments.agent_id` 兼容形状；版本收窄记录同时列出旧 `DSH_COMPAT_RC1` / `DSH_CURRENT_RC2` 路径标记、旧三名创造 skill 与旧版专用回归矩阵的清理。当时说明把 0.2.1 系列指向远端分支 `dsh-v0.2.1rc-qqbot-v0.5.2-only`。
- 旧台账曾登记 `tool-presentation` 为内部委托执行器的兼容壳，并保留 workflow-ptc、tool-workflow、tool-ralph 作者段和 `customSkillDirs` 的删除说明；不把这些名字当作当前预设的注册行。
- 旧兼容插件有自建 GET 投影端点与终态缓存。原台账记录随兼容插件下线退出的字节、mtime、raw SHA、快照 hash 与备份路径指标；此历史记录不能作为当前设置保存的验收要求。

## 0.4.0-rc.1 单版本化迁出的旧声明与旧宿主证据（2026-12-27）

以下为 0.4.0-rc.1 单版本化时从正式文档当前正文迁出的旧五版本声明、旧插件版本状态与旧宿主/旧包证据，按迁移前原文逐行留存，仅作历史追溯；不作为当前声明、当前接口、当前验收标准或当前通过记录。当前口径以[宿主耦合台账](ai-宿主耦合台账.md)等正式文档为准。

### 旧声明与旧证据原文（同步前）

#### `pe-test/docs/ai-宿主耦合台账.md`

```text
L73: | DSH | `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4` 与 `0.3.0-rc.5` | 五版本精确并集声明 `0.3.0-rc.5 || 0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`（不放宽到正式版、其它 rc 或更旧版本）：核心插件以[核心插件 package.json](<../../package.json>)中的 `engines.dsh` 与三项 @deepseek-ai peer 为版本真源，`schemastery` peer 为 `~3.20.0` 且不参与 engines/peer 版本值并集 |
L74: | 核心插件 | `dsh-extra-plan` `1.8.7` | 当前包契约；仓库子目录安装路径不变 |
L84: ### 逐版本声明与证据口径
L86: 当前声明 dsh `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4` 与 `0.3.0-rc.5` 五版本精确并集（`0.3.0-rc.5 || 0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`），不包含 0.3.0 正式版、其它 rc 或更旧版本。五版本的证据等级、适用范围和未执行项统一记录在[当前验证状态](#当前验证状态)，静态或隔离证据不等于运行通过。更早版本只作[历史导航](ai-宿主耦合历史归档.md#当前入口)。
L124: | HS28 | context-gate 宿主回归 | 当前安装根版本、生产源码 hash、公共 AgentLoop/受控 adapter；完整 raw request trace、消息 ID 新增、durable user/message 发布与 flush 落盘证据分栏记录；受控 adapter 不冒称真实 provider；0.3.0-rc.1 与 0.3.0-rc.2 下本脚本实跑均 0 失败（DSH_INSTALL_ROOT 分别取对应版本真实依赖前缀；通过数以当次预检回归记录为准）；0.3.0-rc.3 仅静态源码对照，无相符实跑记录；0.3.0-rc.4 在本机安装根（真实只读依赖前缀、受控 adapter）实跑 context-gate 宿主回归与 PTC 专项均 0 失败，并在普通终端取得 PTC worker 内真实工具成功结果；真实 provider/模型/GUI/生产仍记 `HUMAN`/`NOT-RUN` | 【已核实·集成；真实provider/HUMAN NOT-RUN】 |
L135: | HS39 | `lib/host/tools.js` 的 `restrict` 调用点与 `index.js` 首轮引导 allow 名单（`armToolRestriction`） | 宿主 `restrict` 只对继承层名字生效（own 层候选无条件可见，`restrictable` 也只收集继承层）；`dsh-cua` 用 `createScope(agent.ctx, agent)` 把 `cua` 与 `cua_run_code` 注册在 agent own 层，故首轮 allow 白名单既裁不掉、也无法 `deny`；0.3.0-rc.3 宿主 `dsh-cua` 的 `enabled` 与 `offerSkill` 默认值 false→true（`tool-registration.ts` 两版相同），own 层不可裁剪风险在 rc.3 由按需暴露变为默认暴露；rc.3 实机未执行；0.3.0-rc.4 与 rc.3 的 dsh-cua 包代码与包内默认值逐文件哈希一致（两套安装树全量哈希差分无差异），rc.4 实机同样未执行 | 【静态发现；实机待证】 |
L152: | HK1a | `agent-preset/selected` / `agent/status` | rc.2 实装：`select` 先 rebind 并发 `tools/change`，再提交事件并同步发 `agent-preset/selected(sessionId,preset)`。仅按当前驻留 Agent 与同步日志释放本 apply 自有句柄。`agent-preset/selected` 的 emit 首参是 sessionId 字符串、无作用域载体，过滤为空，作用域内监听本来就能收到，故本插件对其的订阅不需要 `global` 选项。非全局 `agent/status` 的 `running` 由当前 Agent scope 分发，早于首轮 `ToolStep.capture`，只恢复待重挂项。首次 `tools/change` 的暂态或 rebind 后提交失败不是成功切换合同。 | 【rc.2 实装源码＋受控夹具；该链其余声明版本与实机未执行】 |
L184: | HK33 | 按 Agent 作用域派发的 post-commit `session/event` → `step/end` → 下一步工具捕获（预设作用域沿父链可达） | 宿主工具批结算并提交后同步广播 `session/event`；该广播由宿主按 Agent 作用域过滤后派发：宿主在 `sessions.enter()` 中经 `agent.ctx` 调用，会话存储是 cordis traceable 服务，方法内 `this.ctx` 即调用方 ctx，事件以该作用域为派发键；预设作用域的订阅沿父链可达，因此本插件的订阅不需要 `global` 选项。插件只在既有 `gated=true` 的锚定 F 相位首次登记：以本次 apply 的 WeakMap 关联本 apply 观察到的同一 Session 对象与 Agent，并按 apply 至多注册一次 `onCommittedStepEnd`（后续 gated 轮次不重复订阅；apply 初始不订阅，既有钩子注册顺序不变）。`lib/host/port.js` 的 `onCommittedStepEnd` 复用 `port.on`，仅在 `event.type === 'step/end'` 时同步传入对应 Session；不读 `event.data`、不做异步续接、不增加 port 方法。业务只按该映射取本 apply 的 Agent，且核对 `agent.session` 仍为同一 Session；仍以真实事件快照的首条 durable `tool/call` 判 F/L，确认 L 后先移除登记，再调用 `releaseAnchoredToolRestriction` 与 `applyToolSubset`。下个 `ToolStep.capture` 在下一步 `agent/pre-step` 开头，早于本次收尾，因此刷新只更新下一步注册视图，不改变当前步已捕获工具、不追加 SDK 或消息。无 durable `tool/call`、未登记、不同 Session、其它事件不触发；被拒或 `UNKNOWN_TOOL` 早退只有在宿主已提交 `tool/call`、快照为 L 时才迁移。`agent/disposed` 仅当登记值严格等于被销毁的 Agent 引用时才删除，不碰替换 Agent。快照/刷新失败 catch 后只留诊断，不向宿主抛出；正常 L 与 `agent/pre-step` 兜底保持原路径，探查者及 A=0 不登记。 | 【当前取证：静态+受控宿主】dsh 0.3.0-rc.4、正式 `dsh-tool-registry-ptc` 与 `dsh-ptc-runtime-node` 的受控 AgentLoop 中，main/planner 的 A=1 C=0 与 C=1 轨迹在首个已提交 `tool/call` 后的 `step/end` 后，首个 L 的 `tools:sdk` 声明含对应角色工具且恰一条新 append，下一 L 复用同 ID/hash 无第二次 append；拒因与 `UNKNOWN_TOOL` 早退有 durable 调用则下一 L 完整，无 durable 调用仍在 F；冷恢复保留该 SDK；prober 的 F 首请求 `tools:sdk` 声明已含 `save_probe`，全程恰一条 append、后续 L 复用同 ID/hash 无第二次 append；A=0 main 的 F 首请求 `tools:sdk` 已含 `save_plan`、`edit_plan_draft`、`save_probe`、`extra_plan_gate` 四个插件工具，后续 L 复用同 ID/hash。PTC 子进程内真实嵌套工具的成功结果已在不经 DSH run_code 沙箱的本机终端实跑取得（首个 run_code 内 read 返回 fixture 文件内容，isError=false，证据 pe-test/reports/实机-PTC真实工具成功路径-证据.json）；DSH run_code 沙箱内该路径仍受 spawn EPERM/workspace grant 限制记 NOT-RUN；实际 provider、生产、GUI、HUMAN 保持 NOT-RUN。官方旁证：chat 预设内 `dsh-compaction-basic` 以 `ctx.on('session/event')` 订阅并接收该广播（chat.patch.yml:38-39 → src/index.ts:234）。 |
L185: | HK34 | `toolNamesFor` 的 F 空集与锚定判据 | 0.3.0 起插件工具按 agent 名字集下发，不再用注册期 `when`。`toolNamesFor(agent)` 的 F 空集只针对锚定目标：判据为 `bootstrapOn && isBootstrapPhase && (isPlannerChild 或 !isChild(live delegation))`（即 A=1 且 bootstrapOn 开启的 main/planner，与 `isAnchoredContextGate` 同源），命中才返回 `[]`、四个插件工具均隐藏；`index.js` 传入的 `isAnchoredBootstrapPhase` 直接委托 `isAnchoredContextGate`。未命中时按角色给名单：`save_plan`/`edit_plan_draft` 给规划者或非子代理，`save_probe` 给非子代理或已认领/精确 prober，`extra_plan_gate` 只给非子代理；prober、已认领匿名只读子代理、A=0 的 main/planner 首请求即含各自插件工具；探查者与 A=0 不登记 `step/end` 交接。 | 【当前取证：静态+受控宿主】dsh 0.3.0-rc.4 受控 AgentLoop 实跑：prober 的 F 首请求 SDK 已含 `save_probe`、全程一条 append，A=0 main 的 F 首请求即含四个插件工具、后续复用同 ID/hash。受控证据不等同于真实 provider、生产或部署，三者保持 HUMAN/NOT-RUN。 |
L186: | HK35 | 主会话 `agent/pre-step` 追加派发通知 | 以 `userMessageOf({ source: { kind: 'plugin:dsh-extra-plan' } })` 生成 user 消息（与预算提醒注入同型），主会话（`!isSubagentChild`）把派发通知追加进 `decision.messages`。登记表进程级共享：`lib/host/dispatch-notice-bus.js` 的 `dispatchNoticeBusOf(port)` 经 `rawScopeOf(port)` 读取真作用域，优先 `agents` 服务、缺失退回 `loader` 服务，再以 `Symbol.for('cordis.original')` 解包服务实例得到稳定原对象作 WeakMap 键（解包结果不可用则保留原值，无可用键时每次返回新 Map）；主 preset 与子角色 preset 的插件实例读写同一张 Map；待通知不因条数淘汰。主会话 pre-step 注入前对 `agents.list()` 中 `header.parentSession` 等于本主会话、`header.origin` 为 `subagent` 且尚未登记的驻留子代理兜底补登记（覆盖登记晚于 pre-step 的慢路径；provider/model/reasoningEffort 优先取 `child.model.current()` 的对应字段，读取异常或字段为空时回落 `child.options` 的对应字符串，缺失为空串，已有登记不覆盖，异常只告警不阻断注入）；补登记项与既有条目一样经实时刷新与 marker 去重。文案为「角色(id) 提供方:provider 模型:model 推理等级:effort」，即 `角色(<id>) 提供方:<provider> 模型:<model> 推理等级:<effort>`（effort 即推理等级，默认显示「默认」），角色按子会话 `header.agentPreset` 映射为规划者/执行者/验收者/探查者，未知或缺失回落「子代理」，id 为子代理 session_id，effort 空串或缺失显示「默认」；同一 pre-step 的 N 条待通知合并为一条 user 消息，每行一个子代理（单条时无多余换行）；注入时 provider/model/effort 依次取 `child.model.current()` → `requestHeader().config` → 登记值：`model.current()` 的 provider/model 取非空字符串、reasoningEffort 取字符串（空串有效，表示默认），异常或取不到时保留上一级值；`requestHeader().config` 同样只以非空 provider/model 与字符串 reasoningEffort 覆盖，读取失败沿用登记值；以子代理 id 的 marker `(<id>)` 对会话事件幂等去重，`dispatchNoticeSent(events, marker)` 不设锚点，遍历快照中全部 `EVENT.USER` 的 `texts`，任一文本块含 marker 即判已注入，已含 marker 的条目只消费不重复注入，租约不可用时不注入也不消费；预算提醒的 `budgetReminderSent` 仍只扫描主会话锚点之后的 user 事件，锚点语义独立；不触碰 inbox、不唤醒、不改 `route`/`purpose`/`clarified` 三锚点、不重置计数 | 【已实机复现 1.8.4 零通知注入（跨 preset per-apply 隔离），修复后待部署复测】宿主在 step 边界落盘属预算提醒同型契约（A26 已实机）；修复后真实消息可见性待部署复测 |
L234: | SD40 | ToolExecution.agent / arguments.agent | main `send_message`：`ToolExecution.agent` 为调用者；`arguments.agent` 为目标名称/路径引用（五个声明版本的唯一形状）。本轮由 `subagents.resolveName(agent, ref, exec.signal)` 解析为目标 ID，与 SD39 共用 running 判定；对已知执行者预设目标另要求 `route=executor`。child 的消息发送由 `isSubagentChild` 硬拒。此条补充 SD25 的字段表。 |
L253: | CF12 | `@deepseek-ai/*` 不进 dependencies；[核心插件 package.json](<../../package.json>)的 manifest `engines.dsh` 独占版本判定且优先于 peer，dsh/dsh-llm/dsh-agent-preset 三项 peer 与其均精确钉 `0.3.0-rc.5 || 0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`；`schemastery ~3.20.0` 仍是另一口径；bundle 不兼容时是双层断裂、两门独立且同时成立：bundle 层由 `loadProfileDirectory` 抛出后进入 `skippedBundles` 并打印 `skipping profile bundle`；行层由 preflight 置 `row.disabled=true` 且 `row.group=false` 并打印 `disabling profile plugin`；宿主定位只写包名+包内相对路径+符号，不写固定行号 | 【当前声明·局部证据分层；实机与 profile 清理仍待 HUMAN】 |
L263: 5. 版本声明不等于完整矩阵或实机通过：以[当前验证状态](#当前验证状态)为准。每版使用相符的只读依赖前缀和冻结报告，按双根约束取证；没有相符记录时记为 `NOT-RUN` 或 `INCOMPLETE`，局部执行不得替代整套或真实验收。真实宿主、Provider、GUI 和重启仍 HUMAN 或 `NOT-RUN`；技能与 `send_message` 契约按各版本实际证据核对。
L276: | `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4` 与 `0.3.0-rc.5`（当前声明，五版本精确并集） | 0.3.0-rc.1 与 0.3.0-rc.2 有安装树静态源码对照与既有自动预检回归记录（各用对应版本依赖前缀实跑，见当次完整预检记录）；0.3.0-rc.3 仅有静态源码对照；0.3.0-rc.4 有受控宿主实跑证据（受控 adapter、真实 0.3.0-rc.4 安装树与正式 PTC registry/runtime：context-gate 宿主回归、角色预设宿主回归、PTC 首份完整 SDK 去重专项，以及普通终端 PTC 真实工具成功路径），rc.4 与 rc.3 两套安装树全量文件哈希差分核实：差异仅 dsh-tool-bash 的 description 可选、dsh-client-ui-tool 终端卡片适配与构建戳，无新增或移除包，cordis 与 schemastery 版本一致；实机（真实 profile/provider/GUI/部署）未执行，记 HUMAN/NOT-RUN；0.3.0-rc.5 仅有公开发布说明（pwsh 工具执行时支持省略 description；前台命令超时转后台的状态显示优化），本机无 rc.5 安装树与只读依赖前缀，未做源码对照、哈希差分、预检回归与实机，记 NOT-RUN/HUMAN，不借用 rc.4 结果 | 实机运行证据 `NOT-RUN`；真实装载、重启、PTC、部署与 GUI 仍 HUMAN；受控宿主回归证据仅覆盖受控 adapter 与对应安装树，不等同于真实 profile/provider/GUI、部署或实机运行 |
L303: - 维护数据取证先显式选择 `--host-root` 与精确 `--profile`/`--file`/会话目标；会话只能用 `--session-dir`，或 `--session`+`--sessions-dir`，`--discover-children` 才开启一层发现（最多 512 候选、每个日志头 262144 字节）。无选择为 `NOT-RUN`/目标 IO 0，Host 统计最多两次稳定观察，Host archive/清理 `--apply` 零写拒绝；`DSH_INSTALL_ROOT`+host-preload 仅用于该版本的只读依赖前缀。完整矩阵必须在源码、文档与地图冻结后，按 0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 五版本分别取证（各版本使用各自只读依赖前缀，不得串用），依双根约束执行，并以当次完整报告逐项判定；没有相符报告/结论为 `NOT-RUN` 或 `INCOMPLETE`，局部执行不得替代完整/真实验收。AUTO 数量按实际 runner 数组为 13（12 个脚本加 1 项代码地图 --check）；正式最终回归按维护手册执行 12 个 step 脚本加 2 项独立 check，随后另跑一键 runner。
L305: 1. 针对 0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 分别按 `dsh` 命令和安装 `package.json` 只读取得绝对依赖前缀后设置 `DSH_INSTALL_ROOT`（只写占位，不写死机器盘符）；版本声明范围为 `0.3.0-rc.5 || 0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`（五版本精确并集），逐版本先核实际 `dsh`/解析到的 `dsh-llm` 版本与之一致，各版本使用各自前缀，没有对应依赖前缀记 `NOT-RUN`，证据不完整记 `INCOMPLETE`；不得借用其它版本的结果。真实 Web/GUI/Provider/模型/消息/重启与 PTC 实机仍 HUMAN/NOT-RUN。既有安装专用 `--dsh-root` 若表示应用包根，不与 `DSH_INSTALL_ROOT` 混用。静态先行，SKIP/HUMAN 不销账。
L339: - UI 保存经宿主 ConfigForms 的 `form.mutate`；13 项设置均声明 `.volatile()`。本机 0.3.0-rc.4 安装树的 Cordis 4.2.1 Loader 命中 `equalExceptVolatile` 等条件时替换 `fiber.rawConfig`；`_commitVolatile()` 成功使 `pending` 为空且未强制更新时才提前返回，不进入常规更新链。
```

#### `pe-test/docs/ai-实机闸门测试流程.md`

```text
L3: > 适用对象：`dsh-extra-plan`（仓库内根入口 `index.js`，save 合同/方案校验/探查校验/共享核实/持久化/工具工厂与草稿修复工具工厂分别位于 `lib/save-contract.js`、`lib/save-plan-validation.js`、`lib/save-probe-validation.js`、`lib/save-source-verification.js`、`lib/save-persistence.js`、`lib/save-tool-factories.js`、`lib/plan-draft-tool.js`；当前插件包契约 1.8.7，当前宿主版本见宿主耦合台账）。**宿主 DSH 声明支持五版本 `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4` 与 `0.3.0-rc.5`**（精确并集 `0.3.0-rc.5 || 0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`，不放宽到正式版、其它 rc 或更旧版本；按各版本只读依赖前缀分别独立取证，版本真源见[核心插件 package.json](<../../package.json>)；会话日志 `session.v4.jsonl.zstd`，SESSION_FORMAT_VERSION=4；取证工具三代候选名并存：v4 / `session.v3.jsonl.zstd`（0.1.5-rc.2 旧日志回放）/ `session.jsonl.zstd`（0.1.2-rc.1 及更早））；版本、日期、证据等级与 HUMAN/NOT-RUN 状态以[宿主耦合台账](ai-宿主耦合台账.md)的当前验证状态与开放项为准，缺失的 OS、profile/mode、SESSION_ID、部署 commit 与原始报告路径继续如实标记。**真机取证由用户部署后自测（AI 不执行部署）**。
L49: - **(c) 装载期快照、重启生效（Native 与 PTC 同口径）**：工具呈现模式在装载期定格，不能在已装载进程内原地切换；变更 `toolPresentationMode` 后重启 Harness 并新开会话，不用旧会话验证新模式。**0.3.0-rc.4 的 preset 锁定条件**：有轮次正在运行，或已有轮次在已记录的 preset 下开始过，`agentPresets/select` 即以 `agent-preset/locked` 拒绝；两者都不满足（含无 preset 记录的会话）仍可选择，不能把任何已创建会话一概视为锁定。其它声明版本的预设选择与恢复行为待 HUMAN；历史现场见[宿主耦合历史归档](ai-宿主耦合历史归档.md)。
L56: - **(j) 闸门工具并入引导相位隐藏**：0.3.0 起四个插件工具经 `toolNamesFor(agent)` 的 per-agent 名字集下发，不再以注册期 `when` 或共享谓词决定可见性。**F 相位（该会话尚无 durable `tool/call`）隐藏只适用于 A=1 且 `bootstrapOn` 开启的 main/planner**，判据与 `isAnchoredContextGate` 同源：`bootstrapOn && isBootstrapPhase && (isPlannerChild || !isChild(live delegation))`；`index.js` 把委托该判据的 `isAnchoredBootstrapPhase` 传入 runtime lifecycle。命中时 `toolNamesFor` 返回空集，`save_plan`/`edit_plan_draft`/`save_probe`/`extra_plan_gate` 均不下发；因此 A=1 main/planner 的 F 面看不到 `extra_plan_gate` 属预期，不得当成闸门缺失缺陷。**prober、已认领匿名只读子代理、A=0 的 main/planner 不命中锚定判据，首个请求即含各自完整插件工具名单**；这些角色若缺插件工具不得归因为 F 相位隐藏，按真实工具面缺陷取证。
L92: | A06 | 主会话 | route≠executor | 调 subagent / subagent_fork / workflow / ralph / subagent_review | `执行类委派未放行：${action}。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` | 同上 | 实机直测 |
L132: | A53 | 主会话 | 目标子代理 running（已驻留，如 R-plan·已澄清批次委派的 planner） | 直呼 send_message（`arguments.agent=<running目标名称/路径>`，0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 同一口径） | `子代理running中，禁止打扰` | 卡片 Error 文案 + step-05 解码 | 实机直测（run_code 组内成员同口径，子文案与 A 表期望逐字一致） |
L133: | A54 | 主会话 | 目标非 running（idle 或未驻留）且目标预设不是 extra-plan-executor（执行者目标见 A54-1） | 直呼 send_message（`arguments.agent=<idle/未驻留目标名称/路径>`，0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 同一口径） | 无拒绝文案：send_message 放行（未驻留或已回收目标由宿主 coldResume NOT_RESUMABLE 自拒；委派恒为续轮子代理，不存在不可续轮的委派目标） | 卡片照录（无 Error） | 实机直测 |
L327: **两轮取证口径**：同一条用例在 native 轮取直呼面、在 ptc 轮取 run_code 聚合面。角色工具面判据（A38）改为与 `assets/presets/extra-plan/agent.cordis.yml` 第二文档（及生成物 `preset-definition-<role>.generated.yml`）的 tools 行逐字比对：强证据 = 子会话 request/header.tools 全名清单（native 轮）；弱证据 = system/message 事件（source.kind=system-prompt）L 段文本命中（ptc 轮，脚本仅 includes、textEvidenceOnly，只作辅助、不得单独证明不可见）。判读流程 =「跑 step-04-工具清单查看 → AI 比对角色 tools 行 → 给用户『通过（强/弱）+ 一行证据』」，人眼干预压到最低。四角色预设不挂 workflow/ralph/ask-user/todo/subagent 系列工具，故这些名字在角色工具面里本就不存在。
L424: > **机械约束二（2A 段一律不用直呼）**：2A 段全部成员一律写成 run_code 成员形态（`await tools.<name>(…)` 放进 run_code），**不用直呼**——ptc 下宿主在 `tools/pre-execute` 之前以宿主层 `UNKNOWN_TOOL` 早退（C10；0.3.0-rc.4 文案为 `unknown tool "<name>"; tools you can call directly: <直接可调工具列表>`，无直接可调工具时为 `unknown tool "<name>"`）；已注册的 PTC 绑定只能经 run_code 成员 `tools.<name>` 调用、不是顶层直调，**该宿主层错误不是插件闸门证据**，也取不到第一轮那种直呼单条 `Error:` 卡片。
L626: | C2/C3/C5 取证工具链（简） | 落盘侧：`DSH_HOME/sessions/<会话目录>/` 下 `session.v4.jsonl.zstd`（0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 当前世代）/ `session.v3.jsonl.zstd`（0.1.5-rc.2）/ `session.jsonl.zstd`（0.1.2-rc.1 及更早）；共享定位 = `pe-test/_shared/session-finder.mjs` 的 `session-finder/logPath`（三代候选兼容回放），真解 = `zstd-frames.mjs`；step-06/07 只接受 `session.v4.jsonl.zstd`。`step-04-工具清单查看.mjs` 取证时必须显式传会话目录；默认输出逻辑行号、前置 tool/call 数、F/L、工具名、消息引用与 skill-catalog；F/L 归属以事件流为准（消息属于其后第一个 `request/header`），脚本的 `adjacentHeaderLine/phase/activeHeaderSeq` 只作辅助证据，追加 `--full` 才恢复精确 header.tools/system/message/MESSAGE/REQUEST 原文（文本命中不冒充 section 名）；其它只读视图为 `step-05-会话解码.mjs`、`step-06-真实会话查看.mjs`、`step-07-子代理模型与引导取证.mjs`。其中 step-07 必须显式传 `--session`+`--sessions-dir`（会话在宿主数据根时加 `--host-root`，取直接 child 加 `--discover-children`），并显式提供 `PLANNER_PROMPT_SUFFIX`（空串也算存在）；`SESSION_ID` 只作报告/输出字段。 |
L630: | C10 **宿主层 unknown tool 早退（硬判据①）** | ptc 下直呼非 run_code 工具时，宿主在 `tools/pre-execute` 之前以 `UNKNOWN_TOOL` 早退、不进入插件闸门。**证据分层**：静态结论——宿主 `dsh-tools` 的错误构造为 `unknown tool "<name>"`，存在直接可调工具时以分号追加 `; tools you can call directly: <列表>`（0.3.0-rc.4 即此形态）；现场结论——实机按该形态核对实际文案（列表随现场工具面变化），未实测前记 HUMAN/NOT-RUN，不写成已通过。该宿主层错误**不是插件闸门证据**，不得记入任何 A 编号判定；已注册 PTC 绑定（如 `save_plan`/`save_probe`）只能经 run_code 成员 `tools.<name>` 调用、非顶层直调。 |
L791: - 配置快照记录 `A=anchoredBootstrap`、`C=creativeMode`、`M`、角色、Session/父 id、宿主版本与源码 hash，并记录当前被测版本（0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 或 0.3.0-rc.5）的 manifest 与只读依赖前缀来源；A 口径保留完整 raw 历史，不清理历史；新增发布按新 ID、user/message 发布 seq 与最终 durable 结果核对，inbox/spliced 不重复计发布；同一 Agent 热切换与新 Session 集成分开记录，不互相替代；F=Session 尚无任意 durable `tool/call`，L=首个字符串或数组包含 `tool/call` 的 durable 事件后。
L792: - 0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 轮核对：A=1/F/main-planner 的最终 request.messages 与 durable user/message 中，source.kind 精确为 `agent-instructions` 或 `skill-catalog` 的整条消息数必须均为 0；user-message、skill-invocation、runtime-context、tool-jobs、预算及未知 source 保持。A=0、executor/reviewer/probe 不新增 gate。
L793: - 首个 tool/call 后宿主自然重组最新 baseline/catalog；0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 轮的两类新增发布各按 `[0,0,0,1,0,0]` 核对，稳定非空 baseline 与完整目录时首个 L 的 agent-instructions 与 skill-catalog 各新增恰 1，后两次稳定 L 各 0。同一 Agent 热切换与新 Session 集成分开取证，不把一类结果替代另一类。F 两次、assistant-only、文件/目录更新、snapshot 不完整→完整、reject/pending/空进入、父子/restore 隔离均须逐项记录。
L794: - context 投影身份按 source.kind 分离：skill-catalog 只用当前 Session `deriveMessages()` 最后合法可见的有序 `[name,description]`，agent-instructions 只用非空 `content` JSON 形状并忽略动态 id/seq/role/source；C=0 的精确隐藏集合只有 `dsh-doc`（唯一当前名，0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 与 0.3.0-rc.5 五版本口径），这是合成投影集合的唯一成员，不是同一包另有多个物理目录，物理载体即 `dsh-doc` 目录；`agent-experience` 等普通项保留。C=1 非 F-gated 面按宿主实际存在项保留；skill schema/registry/按名调用、A/F gate、raw/history、发布 ID/seq 顺序与去重边界不变；坏形状、父 Session、旧日志全集、id/update/提醒文案不得作去重身份。
```

#### `READAI.md`

```text
L30: - 当前声明范围为 dsh 五版本 `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4` 与 `0.3.0-rc.5`（精确并集声明 `0.3.0-rc.5 || 0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`，不放宽到正式版、其它 rc 或更旧版本）：版本真源为核心插件以[核心插件 package.json](<package.json>)中的 `engines.dsh` 与三项 @deepseek-ai peer 为准，`schemastery` peer 仍为 `~3.20.0`。历史版本见[宿主耦合历史归档](pe-test/docs/ai-宿主耦合历史归档.md)。当前版本证据等级、NOT-RUN/HUMAN 状态与待复测项统一见[ai-宿主耦合台账](pe-test/docs/ai-宿主耦合台账.md)的当前验证状态；局部静态/隔离证据不替代完整矩阵或生产实测，未执行项保持 `NOT-RUN`；生产、真实消息、`/preset`、question/approval、GUI 与模型行为仍需部署后 HUMAN 复测。
```

#### `pe-test/docs/ai-概览.md`

```text
L7: `dsh-extra-plan` 是 dsh 的按需规划预设：AI 先只读理解，经一道 route 闸门（可多次出现，`purpose` 与 `clarify` 是同一工具的另两个分支）完成路由、目的与澄清确认后执行；`save_plan` 是受限的方案/验收双文件写例外。当前声明支持范围为 dsh 五版本 `0.3.0-rc.1`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4` 与 `0.3.0-rc.5`（精确并集声明 `0.3.0-rc.5 || 0.3.0-rc.4 || 0.3.0-rc.3 || 0.3.0-rc.2 || 0.3.0-rc.1`，不放宽到正式版、其它 rc 或更旧版本）：核心插件以[核心插件 package.json](<../../package.json>)中的 `engines.dsh` 与三项 @deepseek-ai peer 是版本真源，`schemastery` peer 为 `~3.20.0`。历史版本见[宿主耦合历史归档](ai-宿主耦合历史归档.md)。当前版本实测状态、证据等级与待核实项统一见[ai-宿主耦合台账](ai-宿主耦合台账.md)；局部静态/隔离证据不等于完整矩阵或生产实测，未执行项保持 `NOT-RUN`。生产及真实交互仍单独标记 HUMAN。
```

## 当前入口

rc.5 的旧 E 盘根、六脚本 2088/0/1 与旧 summary 引用仅作历史迁存；相关原工件现已缺失，不能作为本轮新验收或当前可复核 PASS。
需要当前版本升级判断时返回 [ai-宿主耦合台账](ai-宿主耦合台账.md)；需要机制当前结论时返回 [ai-机制设计](ai-机制设计.md)。本归档中的历史版本、历史日期、77/217/209 和已删除实现不得覆盖当前现场读取结果。
