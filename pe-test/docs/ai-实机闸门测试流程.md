# 实机闸门测试流程（AI 给脚本 · 用户照做 · 当场取证判定）

> 适用对象：`dsh-extra-plan`（仓库内根入口 `index.js`，save 合同/方案校验/探查校验/共享核实/持久化/工具工厂与草稿修复工具工厂分别位于 `lib/save-contract.js`、`lib/save-plan-validation.js`、`lib/save-probe-validation.js`、`lib/save-source-verification.js`、`lib/save-persistence.js`、`lib/save-tool-factories.js`、`lib/plan-draft-tool.js`；当前插件包契约 1.9.3，当前宿主版本见宿主耦合台账）。**宿主 DSH 精确声明 `0.4.0-rc.2 || 0.4.0-rc.1`**（最新版在前，不包含其它 RC、正式版或更旧版本；分别按声明版本的只读依赖前缀独立取证，版本真源见[核心插件 package.json](<../../package.json>)；会话日志 `session.v4.jsonl.zstd`，SESSION_FORMAT_VERSION=4；取证工具三代候选名并存：v4 / `session.v3.jsonl.zstd`（旧日志回放）/ `session.jsonl.zstd`（更早旧日志回放））；版本、日期、证据等级与 HUMAN/NOT-RUN 状态以[宿主耦合台账](ai-宿主耦合台账.md)的当前验证状态与开放项为准，缺失的 OS、profile/mode、SESSION_ID、部署 commit 与原始报告路径继续如实标记。**真机取证由用户部署后自测（AI 不执行部署）**。
> 用途：**发版前跑全量**；**改闸门后按域增量跑**（域分组 D1-D11 见第七部分，按域映射到 U 序号）。
> 被测时序：按 A/C/M 分层；**呈现模式二值化为 native 与 ptc，故机械闸门按 native 轮与 ptc 轮两轮执行**——native 轮的观察面是 request/header 的 `tools`（直呼面，无 run_code），ptc 轮的观察面是 `system/message` 事件（`source.kind=system-prompt`）的文本与 run_code 聚合面。PTC 专项分别用 C=0/C=1 的干净 A=1 顶层会话取 F→首个 tool/call→L→第二调用，native 做独立 HN 回归。**动手前先做第 0 节前置检查**。
> 行号纪律：本文不写行号。排查缺陷需要行号时查 pe-test/docs/ai-代码地图.md：先看头部「意图速查」按意图词找函数名，再到「函数索引」取行号区间。
> 每次实机/静态报告的同一部署配置快照必须包含 A=anchoredBootstrap、C=creativeMode、M=toolPresentationMode（以及其余既有设置）；F=尚无 tool/call、L=首个 tool/call 后。C=0/C=1 均核对模型可见投影与 catalog；A=1/F/main-planner 在 durable user/message 写入前整条过滤 agent-instructions 与 skill-catalog，A=1/L 由宿主自然恢复；C=0 不把展示隐藏误当 runtime binding（运行时绑定）安全隔离，C 差异在 L/非 gated 面核对。

> **P2-3 输出判据分流**：Native 直呼成功的 `save_plan` 结果必须只有一个 `text` 内容块，正文严格为 `String(paths[0])` 与 `String(paths[1])` 两行、只含一个换行；PTC/run_code 内部值只保留 `{paths}`，必须由程序显式 `inspect(...)` 才能在外层可见（持久 REPL 下顶层 `return` 被拒：`Return statement is not allowed here`）。外层 `run_code` JSON、日志、沙箱提示和审计 `arguments` 都不是精确两行的成功正文；官方 renderer 不改；本文其余各处「structured output value 仍仅含 paths 数组」判据的取证方式一律按 1.6 分层，实机不作该判据。
> **双根、维护CLI与无参口径**：维护 W 取可信源树布局，部署/会话 W 取 `session.header.cwd`；H 只来自真实 Host context/精确能力或维护测试显式 `--host-root` 与精确 `--profile`/`--file`/会话目标。环境变量存在不授数据 H，`DSH_INSTALL_ROOT`+host-preload 仅是只读依赖前缀许可（须能从该前缀解析 `node_modules/@deepseek-ai/*`，不是 `…/@deepseek-ai/dsh` 应用包根）；非法原始根先拒，H/W 重叠按用途分类且 Host 资源只读。维护会话可用 `--session-dir`，或 `--session`+`--sessions-dir`（step-07 为 `--session`+`--sessions-dir`，宿主数据根加 `--host-root`、直接 child 加 `--discover-children`）；工具清单、会话解码及真实会话查看器也支持显式位置目录，仍须符合 W/H 授权；`--discover-children` 必须显式绑定会话，最多 512 候选、每个日志头最多 262144 字节，坏头/超限为 `INCOMPLETE`，默认不读兄弟。无显式会话选择时记 `NOT-RUN`（exit 0）；显式选择非法/不完整、或选择后缺必填 suffix 时是输入错误（exit 1），均不得自动扫或取最新会话；`SESSION_ID` 只作报告/输出字段。清理默认只预览，只有显式 `--file` + `--apply` 才写。本段不改变 A01-A63 顺序、两轮独立判定口径或 shell 写拦截规则。

## 0. 前置检查：先检测当前模式

每个读取本文档的 AI **动手前必须先做本节四步检查**；不满足就先请用户改设置，**不得跳过**。

1. **各 profile 的 `mode`/`runcodeCatchGate` 是各自独立的值、互不联动**（取值可不同），**读错 profile 会得出相反的前置结论**；实机测试必须在当前会话所属 profile 下进行，跨 profile 的结论不得互推。
2. **mode 必须是两值之一（native 或 ptc）**：读到 native/ptc 之外的非法旧值即视为非法（插件无专门归一化分支，isMode 校验失败回落默认 native，但仍须先改成显式值）。若 `mode` 既非 native 也非 ptc，先明确提示用户切换、**等用户确认后再开始**；提示语模板（照读）：
   > 当前模式为 <值>，本流程需按 native 轮与 ptc 轮两轮执行：请优先在“插件 → 按需规划模式”当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）保存 `toolPresentationMode=native`（第一轮）／`ptc`（第二轮）；该表单槽缺失时，才由用户通过 configEditor/SettingsForms 或手工 profile 权威行改同一键，然后重启 Harness 生效（切 mode 属装载期快照），完成后按本流程进入后续取证
   用户侧成本 = 每轮 1 次后端权威行配置更新 ＋ 重启 Harness（见 1.5、7.1）。
3. **读取现场的 6 个闸门关键词（强制前置）**：同一次 read 取**全局行 `dsh-extra-plan-settings` 的 `config.gateWords` 6 个字段值**（routeMain/routeExecutor/routePlan/routeDisagree/purposeRefine/purposeRedo），**写进该次实测记录的配置快照**；历史配置 ID 政策见 7.6 边界（不读取、不迁移、不回退、不判旧 owner；不以真实旧行补齐）；当前规范行普通项缺失/非法只用新默认，`config.gateWords` 整个属性缺失或显式对象非法都回落当前资产默认并整组补齐（旧键随写盘删除），只有资产自身损坏才严格失败且零写。此后所有闸门选项、deny 文案判定与「旧词拒绝」判据都以这 6 个现场值为准；**禁止只按出厂示例词（主会话执行｜执行者执行｜规划者分析｜不同意｜完善方案｜重新规划）测试**。若显式提供的 `config.gateWords` 对象缺键/非法：插件在挂载时按同口径回落当前资产默认并写盘补齐，实测须以回落后的 6 个现场值（即资产默认）为准，并在记录里标注本次发生回落；只有资产自身损坏（模板/生成物缺行或本值非法）才严格失败、预设不可用。
4. **catchGate 三段口径**：①第一轮（native 轮）固定按 `catchGate=true`（拦截面轮）执行：起步已是 `true` → 直接开始；起步非 true → 在切 native 的**同一次后端权威行更新**中一并设为 `true`。②第二轮切到 `ptc`（U8）时 **`runcodeCatchGate` 保持 `true` 不动**，2A 段仍在拦截面下取聚合行（见 3.3／3.4.1-3.4.7）。③2A 段全部跑完后由 **U9** 把 `runcodeCatchGate` 切为 `false`（放行面段，见 3.4.8）：该键为插件侧配置热读、权威行更新即生效，**不重启、不新开会话**。

> 第 0 节的两轮 mode 前置、catchGate 三段口径（第一轮 true／第二轮 2A 段仍 true／2B 段由 U9 切 false）与「现场 6 词快照」只约束机械闸门回归；PTC 专项的干净 F/L 取证在 ptc 轮内按 C=0/C=1 各开一条 A=1 顶层会话执行。
> 观察面分工：native 轮看 request/header 的 `tools`（全部直呼工具、无 run_code；anchored 首轮收窄为 shells+read），取证物是**直呼单条 `Error:` 卡片**；ptc 轮看 `system/message` 事件（`source.kind=system-prompt`；F 段=persona 与手写 `tool:read`，L 段=宿主原文）的文本与 run_code 成员聚合行，取证物是**「- <标签>: <子文案>」聚合行**。每轮各自只取一个观察面——同轮内不可能同时取得直呼单条与聚合行；两轮是独立测试，各自对照 A 表期望逐字判定。F/L 归属只按事件流：消息属于其后第一个 `request/header`；`step-04-工具清单查看` 的 `adjacentHeaderLine/phase` 只作辅助，不得单独判 A39/A44 的 F 段。两轮各自的可实机项：第一轮 = A01-A63 的直呼侧（A21 只有 mock/静态兜底，A29/A31/A33 机制上不可达）；第二轮 = **2A 段**（catchGate=true）取 A21 拦截面、A29/A31/A33、A38 弱证据与全部 run_code 聚合面，**2B 段**（catchGate=false）取 A21 放行面与开关局部性佐证（见 3.4）。

## 一、总则

### 1.1 实机测试定义
- 实机测试 = 在**真实 DSH 会话**里，由真实宿主派发 `tools/pre-execute`、由**真实用户操作**（在闸门弹窗选哪一项 / 跳过（点弹窗跳过按钮） / 取消 / 连续调用工具 / 更新后端权威行配置 / 重启进程）触发闸门；判定证据取**模型侧工具结果卡片文案**与**落盘会话日志**。
- 闸门入口唯一：模型调用 `extra_plan_gate`。`route` 和 `purpose` 的选项与问序由插件按当前 `gateWords` 生成；`clarify` 的 `questions` 由主会话提供 1–3 个带候选项的问题，插件原样转交。普通 `ask_user_question` 在 `mainGateReason` 直接放行，不推进状态。route/purpose/clarified 只由 `extra_plan_gate` 的 `tool/call` 与 `tool/result`（含 run_code 成员的 ptc-dispatch-start 与 ptc-dispatch 形态）推进。
- 宿主把 deny reason（拒绝原因）渲染为工具结果文本并带 `isError:true`（卡片文案口径见 C1）。
- 全部运行期闸门只挂在 `ctx.on('tools/pre-execute')` 一处，统一 `return { kind: 'deny', reason }`；当前另有 2 类非 pre-execute 边界：save_plan/save_probe 工具由 `lib/save-tool-factories.js` 定义并在 `execute` 内 throw、assemble 目录裁剪（只影响可见性、不产生文案）；静态层 `toolFilter.deny` 不在当前闸门面。根入口仅负责工厂创建、工具注册与闸门接线。

### 1.2 与 mock/静态自检的分工边界
- 本流程 = **实机验收层**：只做「真实会话里制造边界操作 → 对照期望文案 → 当场取证判定通过/不通过」，不重复自动层已覆盖的断言；`/preset`、question-channel、approval-channel、真实消息收发、生产与完整实机始终单列 HUMAN；同页 UI/关闭对照仍须用户按宿主耦合台账执行 HUMAN 复测。step-07 必须显式传入 `--session`+`--sessions-dir`（会话在宿主数据根时加 `--host-root`，取直接 child 加 `--discover-children`）与 `PLANNER_PROMPT_SUFFIX`（空串也算显式传入）；无会话选择记 `NOT-RUN`，选择非法/不完整或选后缺 suffix 为输入错误，不自动选择会话。

### 1.3 用户操作计数规则
- **用户操作定义**：用户必须亲手、AI 不可代做的动作，仅四类 —— ①选选项（点选 `extra_plan_gate` 弹窗中的某一项）；②跳过或取消（跳过按钮 / 关闭卡片中断）；③更新后端权威行配置；④必要时重启进程（重启 Harness）。
- **AI 的一切工具调用不计入**：含委派子代理、子代理会话内连调、一次 run_code 的组判定与聚合取证。
- **常数项 U0**：一次重启（装载期快照生效）＋ 一条新的用户消息（使 route 锚点前移、回到 `route=none` 默认态）。普通闸门两轮可用既有会话（含重启后恢复的同一会话）；PTC 专项的 F 证据必须每个 C 值各用干净 A=1 顶层会话，已有会话只能作 L 证据。不计入变量操作、不单独占用户操作清单行。creativeMode 与 runcodeCatchGate 属插件侧热读，改值立即生效、不需重启亦不需新开会话；F/L 专项之所以要求新开会话，唯一原因是 F 段只存在于会话首帧（观测要求，不是生效要求）。
- **后端权威行配置更新与随后的重启合并计 1 次用户操作**（同属「后端配置前置档」：`toolPresentationMode` 仍是装载期快照、改值必须重新装载才生效（装载期快照、须重启 Harness 生效）；`runcodeCatchGate` 属插件侧配置热读，后端权威行配置更新后**立即生效**、无需重启进程或新开会话，不触发「必须重启」的记账，见 1.5(b) 与 7.1）。`web_fetch` 恒可见：主 definition 的 `tool-web` 行恒 `fetch: true`，主会话恒可见，不涉及设置项切换，也就没有对应的「必须重启」记账（角色侧口径见 1.5(g) 的 web 面）。配置入口直接使用当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）；仅该槽缺失时才使用用户侧 configEditor。所有路径都维护 `dsh-extra-plan-settings` 权威行，写入统一走宿主 ConfigForms 的该表单或用户侧 configEditor，插件不自建 PUT 接口；当前规范行已持久化的 gateWords 缺失或非法时按资产默认整组补齐，资产损坏才严格失败且零写，见第 0 节与 7.6 C/D。
- **两轮状态推进同计（不重复膨胀）**：第二轮 2A 段按 3.4.1-3.4.6 重走 U1 到 U6（编号 U1b-U6b），与第一轮**同计 6 次**状态推进，两轮合计 **12 次**（6 加 6）；`U9` 只是 `runcodeCatchGate` 的**热读切换**（权威行更新即生效），**不触发重启记账**、不重启、不新开会话，因此不计入状态推进、也不占任何状态操作行。两轮**后端权威行更新合计 2 次**（U8 切 mode 到 ptc ＋ U9 切 catchGate 为 false），起步 mode/catchGate 不合规时为 **3 次**（U7 ＋ U8 ＋ U9）；**报告落盘窗口单列、不计行**（见第八部分）。
- **跳过与取消**：视为两种不同响应形态，均由 `extra_plan_gate` 的 `outcome` 判定。**跳过** = `outcome='skipped'`（用户点弹窗跳过按钮，第一问 selected 为空；宿主可能回传补充要求的自定义文本，实测 selected=[]、answersLen>0）：**不改动既有字段**，route 仍停在原值（route=none 默认态下仍为 none），不得据此记状态推进或判闸门异常；结果里 `route` 字段落 `none`、`routeLabel` 为空串，但状态推导只认 `answered`，故不采用。**取消** = `outcome='cancelled'`（关闭卡片中断）：`route`/`purpose`/`clarified` 三字段全复位回 `route=none` 默认态。「必测」取**跳过**（U1，点弹窗跳过按钮）；「取消」列为可选加测（差异见 7.2 陷阱⑦）。

### 1.5 模式口径（工具执行器 toolPresentationMode）

- **(a) 预设级、各角色 definition 同源派生**：后端权威 key = `toolPresentationMode` → 派生为 executor definition 的 executor 行身份（`tool-executor-native` 与 `tool-executor-ptc` 两行中恰一行）；宿主 `presentAs` 声明落在预设的 **standing mount scope（常驻挂载作用域）** 上，**影响该预设下全部 agent**；主 definition 与 planner/probe/reviewer/executor 四个角色 definition 均由同一 owner 派生相同 mode 值，不能表述为子代理绑定父的同一 standing 组合。
- **(b) 装载期快照**：mode 在装载期定格；文件 stamp 优先使用 dev/ino/size/mtimeNs/ctimeNs，兼容回退 ino/size/mtimeMs/ctimeMs。runcodeCatchGateOn 走配置热读，权威行更新后立即生效；toolPresentationMode 仍按宿主装载期规则生效。四角色 `tool-web` 行恒 `fetch: false`，任何状态下子会话都无 `web_fetch`。
- **(c) 装载期快照、重启生效（Native 与 PTC 同口径）**：工具呈现模式在装载期定格，不能在已装载进程内原地切换；变更 `toolPresentationMode` 后重启 Harness 并新开会话，不用旧会话验证新模式。**preset 锁定条件与预设选择/恢复行为**：在本次被测的声明版本下进行 HUMAN 实机复测，未实测前不作为当前通过结论，也不把任何已创建会话的锁定状态视为既成事实；历史现场见[宿主耦合历史归档](ai-宿主耦合历史归档.md)。
- **(d) 取值与两栏现状**：取值域 native／ptc（非法值经 isMode 校验失败回落默认 native、不写迁移）；**仓库默认** = executor 行 id 为 `tool-executor-native`、`runcodeCatchGate: false`；**部署实况** = 以第 0 节自查为准（现场值只按第 0 节当前自查记录，不在正文写死）。
- **(e) F 判据需要干净会话**：`isBootstrapPhase` 只看「首个 `tool/call` 落盘前」，既有会话早已越过该相位、永远不会再进引导态。PTC 专项必须为 C=0、C=1 各开一条干净 A=1/M=ptc 顶层会话观察 HP0/HP1 的 F；完成首个顶层 `run_code` 后在同一条会话观察 L 与第二调用。HN（native）回归独立记录；普通第二轮可继续复用既有会话。
- **(f) 主会话的挂载与执行闸门**：四行 tool-subagent 的 persona/toolFilter 已被当前宿主拒绝，人设与工具面改由 `agent.cordis.yml` 第二文档的角色预设承载。主会话的写/委派限制全部在执行层 `mainGateReason`（A01-A11，按路线态）：`write/edit` 与识别为写的 shell 命令只在 `route=main` 通过插件路线；宿主沙箱、审批独立且照旧；委派执行类工具仅 `route=executor` 放行；`subagent_plan`/`save_probe` 需 `route=plan` ＋ `clarified=true` ＋ `purpose∈{refine,redo}`。`job_kill` 取消后台作业，插件不按路线拦截（A51/A52）。主预设官方 `interrupt: false` 不注册 `interrupt_agent`，同时核对 native 清单与 PTC SDK（A38）；其余路线/写闸门文案（A01-A11）和投影形态（A39/A44）照常验收。
- **(g) 角色工具面**：工具可见性按角色预设定制、不是全角色同一份。**shell 面**：planner/reviewer/prober 三个只读角色均挂只读意图的 shell（`tool-pwsh`（win32）/`tool-bash`（非 win32），写命令由运行时只读闸门拦下，见 A27/A32）；executor 也挂双 shell，但有 executor 写入豁免，不按只读角色断言。**写面**：`write/edit` 仅 executor 可写，planner/reviewer/prober 的 `dsh-tool-fs` 置 `write/edit=false`。**jobs 面**：四角色 definition 均挂 `dsh-tool-jobs`（`agent.cordis.yml` 第二文档四份角色 tools 行均有该包），故 `job_output`/`job_list`/`job_kill` 在四角色工具面均可见；判 A16/A17/A26 等对照面时不得把「角色有 job_* 工具」误判为应当不下发。**save_probe**：仅主会话等非子代理、prober 与已认领匿名只读子代理可见（精确 prober 按预设身份直接放行；匿名只读子代理须先认领，认领后首个请求即含该工具），planner 子会话不可见；save_plan 反之（planner 可见、probe 不可见；当前验证状态以脚本/台账为准）。**main definition 保留 `tool-subagent-control` 中的 `send_message`/`list_agents`，通过 `interrupt: false` 不注册 `interrupt_agent`；四角色 definition 不挂 `tool-subagent-control`**。运行时按原始 `isSubagentChild` 对 child 的 `send_message` 直呼与 `run_code` 成员硬拒，覆盖 unknown/断链 child；child 阻塞疑问以最终回复返回，main 可向 idle child 续轮。唯一只读 Cordis 工具 `cordis_inspect`（`HOST_CORDIS_TOOLS` 仅此一项），Client 查询默认 10000ms 仅为配置口径、非现场时延实测。MCP publicToolName 只允许 `[A-Za-z0-9_-]`，静态 `tools['mcp__chrome-devtools-mcp__list_pages'](...)` 的连字符名与 `]` 后注释应保留真实 name/dynamic=false；拼接、转义、点访问与 `tools[var]` 不放开。判 A29/A31/A33/A50 等对照面时先核对角色工具面（A38），避免把「该角色本就没有此工具」误判为拒绝文案生效。**web 面**：四角色 definition 的 `tool-web` 行固为 `fetch: false`（作者源 `agent.cordis.yml` 注释原文：「四角色一律挂 tool-web（fetch: false、searchTimeoutMs: 60000）」），故角色工具面只有 `web_search`、无 `web_fetch`——**任何状态下**子会话都无 `web_fetch`，属注册级缺失、与主会话无关；主 definition 的 `tool-web.config.fetch` 是常开注册值 `true`，主会话恒有 `web_fetch`（不涉及设置项切换）；角色 definition 只跟随 `toolPresentationMode`（`roleDefinitionsWithPresentation`）。**宿主环境附加项**：主会话或角色工具面若出现宿主 `dsh-cua` 注入的 `cua_run_code`，目前为可接受项，不作失败判定；`cua_run_code` 是宿主直呼工具，不是 PTC 的 `run_code`，不构成工具面折叠，也不改变插件收窄结果与角色禁名判读。判 A38 的 web 面时，角色无 `web_fetch` 是预期、主会话恒有 `web_fetch`。
- **(h) 子代理宿主 mode（按角色固定、运行期 append）**：宿主运行时只按当前 Session 的精确 `session.header.agentPreset` 固定 child 的 Host `mode`：`extra-plan-executor`/`extra-plan-reviewer`=`workspace-write`，`extra-plan-planner`/`extra-plan-prober`=`read-only`。写入形如 `session.append('sandbox/mode', { mode, source: 'delegation' })`；`agent/created`／`agent/pre-step`／`tools/pre-execute` 三入口都先绑定后 `next`；只追加到当前 child Session，main 与未匹配 child 不绑定，父 session/default 不参与选定，已匹配时幂等不追加。**取证判读**：`sandbox/mode` 事件可来自宿主继承，也可来自插件按角色绑定或纠正；插件仅在当前 override 与目标 mode 不同时以 `source='delegation'` 追加 `sandbox/mode`，已匹配时幂等不追加。当前宿主继承事件也可能带 `data.source='delegation'`，故同一 child 可只有一条宿主继承的 `workspace-write`，也可先有宿主继承的 `workspace-write`、再由插件追加目标 mode。判据 = 最终实际 mode 必须等于目标 mode，且至少存在一条 `data.source='delegation'`、`data.mode` 等于目标 mode 的 `sandbox/mode` 事件，其 `seq` 早于该 child 的首个 `turn/start` 与首个 `tool/call`；不得按事件条数或取第一条 `delegation` 事件认定纠正（C14 按目标 mode 事件判读）。`workspace-write` 仅为宿主沙箱/工作区写入下限，不授模型 `write/edit`、shell mutation、control、`run_code` 权：reviewer 取该 mode 时仍受 A32/A38 约束，executor 仍受自身路线判定与 control 硬拒。save 例外仍走可信 Host 的受控写入（planner 与主会话由同一条注册路径下发 `save_plan` 与 `edit_plan_draft`，已认领 prober 仅 `save_probe`）；`edit_plan_draft` 的草稿就地写回由 `atomicReplace` 覆盖写完成、仅全套校验通过转正时才走 `atomicCommit`，mode 不新增 save 权限。`step-05-会话解码` 只统计事件类型，取 `sandbox/mode` 的 `data` 必须用 C14 的专用解码。
- **(i) C=0 工具面裁剪通路**：C=0 时唯一的 Cordis 展示工具 `cordis_inspect` 的可见性由 agent 作用域 `tools.restrict({ deny })` 承担（arm 前校验该名在 `names(agent).restrictable` 内，取不到则本次不 arm 并留诊断；C=1 释放）；装配投影对 tools 无结构效果，只剥离 `tool:cordis` 段与 SDK 文本。
- **(j) 闸门工具并入引导相位隐藏**：四个插件工具经 `toolNamesFor(agent)` 的 per-agent 名字集下发，不以注册期 `when` 或共享谓词决定可见性。**F 相位（该会话尚无 durable `tool/call`）隐藏只适用于 A=1 且 `bootstrapOn` 开启的 main/planner**，判据与 `isAnchoredContextGate` 同源：`bootstrapOn && isBootstrapPhase && (isPlannerChild || !isChild(live delegation))`；`index.js` 把委托该判据的 `isAnchoredBootstrapPhase` 传入 runtime lifecycle。命中时 `toolNamesFor` 返回空集，`save_plan`/`edit_plan_draft`/`save_probe`/`extra_plan_gate` 均不下发；因此 A=1 main/planner 的 F 面看不到 `extra_plan_gate` 属预期，不得当成闸门缺失缺陷。**prober、已认领匿名只读子代理、A=0 的 main/planner 不命中锚定判据，首个请求即含各自完整插件工具名单**；这些角色若缺插件工具不得归因为 F 相位隐藏，按真实工具面缺陷取证。
- **(k) 工具面刷新时序与委派提示**：A=1 main/planner 的 F 隐藏按 1.5(j) 的锚定判据；宿主提交首个 durable `tool/call` 后，post-commit `step/end` 交接确认进入 L，先释放锚定收窄并按更新后的 `toolNamesFor` 刷新名字集，供下一步 `ToolStep.capture` 使用；当前步已捕获的工具面不变、同一请求不回溯补发。**该时序是当前实现口径的静态结论，不是实机通过结论**；实机是否在首个 L 请求即下发插件工具按 A39/A63 的实测观测判定。因此 **A=1 main/planner 只需一次 durable `tool/call`（`read`、`pwsh` 等任意工具均可，含会话内已发生的探查调用）进入 L，进入 L 后的首个 L 请求即含各自完整插件工具**（main 四工具齐全，planner 的 `save_plan`/`edit_plan_draft` 均下发），不再等待后续请求补齐，也不要求再次预热。**prober、已认领匿名只读子代理、A=0 的 main/planner 首个请求即含各自插件工具**，无需为换取插件工具面做 `read` 预热；探查者与 A=0 不登记 `step/end` 交接。委派 planner 的 prompt 必须写明：A=1 锚定 planner 先做一次 `read` 预热进 L，随后**直接尝试调用** `save_plan`，不得因工具列表未刷新而放弃或改走 shell 写文件（A=1 main 自身同口径：U1 前完成一次 durable `tool/call` 进入 L，见 3.2.1 F 面前置）。



> F/L 取证按上方 PTC 干净会话规则执行；native 轮取直呼面（request/header 的 tools）、ptc 轮取聚合面（system/message 事件，source.kind=system-prompt），旧会话只能提供 L，不能证明 F。

### 1.6 save_plan/save_probe 输出判据分层（实机可证边界）

- **渲染层（实机唯一判据）**：`save_plan` 成功内容恰为 1 个 `text` ContentBlock，正文 = `String(paths[0])` + 单个换行 + `String(paths[1])`（`renderSavePlan`：`paths.map(String).join('\n')`）；`save_probe` 成功内容为单个 `text` 块（「探查证据报告已落盘：」或「探查线索已落盘：」+ 路径）。A12/A46/A49 的实机判定只取这一层，外加 `read` 验证落盘文件存在可读。
- **structured 层（实机不计判据）**：`save_plan` 的 structured output 恒为 `{ paths: [方案文件, 验收文件] }`（`output.schema` 仅声明 `paths`、`additionalProperties:false`）；宿主 v4 会话日志的 `tool/result` 只持久化渲染后的 `message.content`，实测 `data` 键仅 `turn`/`step`/`message`，**不记录 structured 值**，故实机记 `NOT-RUN`，不得以「卡片两行」冒充 structured 验证。
- **自动断言层（唯一销账入口）**：`step-00` SCHEMA1/G2-H、`step-06` G3-H/S21b/T3 断言 `output.schema` 仅 `paths`、`execute` 返回键集仅 `['paths']`、render 文本等于 paths 逐项 String 化后以换行拼接。
- **落盘层**：`read` 验证 `方案-*`／`验收-*`／`线索-*` 文件存在且内容非空；目录与命名形态见 save 合同源码，不在正文复述。
- **PTC 层（run_code 成员路径）**：`save_plan`/`save_probe` 在 run_code 内被调用时，structured 值只在程序内部可见，必须由程序显式 `inspect(...)` 才出现在外层（P2-3；持久 REPL 下顶层 `return` 被拒）；外层 run_code 结果 JSON、审计 `arguments`、沙箱提示都不是 save 判据。PTC 轮的成功判定走「聚合面无拒绝行 ＋ 落盘文件 `read` 验证」，**不比对工具单条卡片**；「宿主 v4 日志不持久化 structured 值」的结论两轮一致。

### 1.7 edit_plan_draft 输出判据分层（实机可证边界）

- **渲染层（实机唯一判据）**：`edit_plan_draft` 成功内容恰为 1 个 `text` ContentBlock，正文 = 返回值整体的 `JSON.stringify`（`render(_args, value)` 直接序列化返回值，裸字符串会崩宿主）；返回值固定五键 `status`/`paths`/`lineCount`/`diagnostics`/`error`（`additionalProperties:false`）。实机只照录这一层文本并逐键判读 `status`。
- **structured 层（实机不计判据，与 render 同源）**：structured output 值即同一返回值对象，`render` 正文即该值的 `JSON.stringify`，两者由同一 value 派生、不得各写一份；宿主 v4 日志只持久化渲染后的 `message.content`、不记 structured 值（同 1.6），故实机记 `NOT-RUN`，一致性由自动断言层销账。
- **落盘层（实机必须 read 复核）**：`promoted` 时核对成对正式文件与 `error`；如提示删除失败，另记草稿残留。`saved-with-errors` 表示修改已写回草稿、未转正；`error` 为完整权威失败说明（可多行，工具名前缀至多一层），保留同批校验明细（`spec` 结构诊断、锚点/合同/源核实等 `failures`）；转正写入失败时 `error` 说明失败原因并注明草稿已保留。`error` 已含同批明细时 `diagnostics=[]`；仅待修区 JSON 语法错误位置与未探查标记这两类 `error` 未含的独有明细保留在 `diagnostics`；`spec` 结构诊断不回显模型提交的原始字符串，只给字段路径与格式/取值要求（未声明键名的字段路径除外）。`not-saved` 分支须逐类核对、不得合并判读（均零写回草稿/零正式工件）：①缺稿 → `edit_plan_draft: 草稿不存在：<path>（可能已转正为正式工件，或已被清理；如需重建请重新调用 save_plan）`；②旧格式或无 spec 待修区封装 → `草稿不是 spec 待修区格式（只接受 jsonPath 与 value）；请重新调用 save_plan 生成新的待修区草稿（本次未写入任何字节）`；③封装损坏、缺卷或两卷不匹配 → `待修区封装损坏、缺卷或两卷不匹配，不能写回或转正`；④编辑验收卷且配对方案卷存在待修区 → `请编辑配对方案卷的待修区：<配对草稿路径>`；⑤待修区 JSON 语法错误 → 报 `待修区 JSON 语法错误，无法按 jsonPath 修复；请重新调用 save_plan 生成新的待修区草稿（本次未写入任何字节）`，错误位置只留在 `diagnostics`；⑥非法编辑（`applyJsonPathEdits` 抛出的错误原文）→ 不写回；⑦封装重组失败 → `待修区封装重组失败（插件内部缺陷，请勿反复重试）：<detail>（本次未写入任何字节）`；⑧命中方括号未探查/待确认标记 → 报未探查标记文案并注明所属方案与 spec 字段路径（本次修改未写回草稿）；⑨spec 结构诊断 reject 类 → 见 A34。`diagnostics` 仅保留 `error` 未含的独有明细（JSON 语法错误位置、未探查标记）。参数、白名单等前置错误可直接抛出。按对应分支核对正式文件、草稿与原内容，不只凭状态判断。
- **自动断言层（唯一销账入口）**：`step-00` DRAFT 系列直接断言 `lifecycle.toolNamesFor(agent)` 的名字集：引导期空数组，非引导期 `save_plan`/`edit_plan_draft` 同时下发且按序相邻，两相位互证、重复调用稳定、失败草稿两份且正文逐字、错误文本含两份草稿相对路径与 `edit_plan_draft` 提示、非白名单路径一律拒绝且零落盘、`promoted` 转正与草稿删除、`saved-with-errors` 写回后按 `error` 读取完整失败明细（可多行、工具名前缀至多一层）并检查 `diagnostics` 去重（`error` 已含同批明细时断言为空数组，仅待修区 JSON 语法错误位置、未探查标记这两类 `error` 未含的独有明细保留在 `diagnostics`；`spec` 结构诊断断言字段路径与格式/取值要求、不回显原始字符串）、`not-saved` 零写回及标记所属文本；不得以该层结论冒充实机格。
- **与 1.6 的分层口径一致**：1.6 管 `save_plan`/`save_probe` 的拒绝与成功文案，本节只管 `edit_plan_draft` 的五键返回值；两者同属「实机只取渲染层 ＋ 落盘 `read` 复核」。PTC 轮经 run_code 成员调用时 structured 值仍在程序内部，必须显式 `inspect(...)` 才可见（P2-3；持久 REPL 下顶层 `return` 被拒）。

## 二、A 表·闸门用例字典（A01-A63）

定位：**用例字典**。验收与编排表共同引用编号；本表不描述编排顺序（见第三部分）。
可实机性分档口径：**实机直测**（默认前置）｜**实机·仅 ptc 可实机**（A29/A31/A33：仅 ptc 轮经 run_code 成员可达；native 轮无 run_code 成员入口，机制上不可达）｜**实机·第二轮可实机**（第二轮 2A 段经 run_code 成员形态取拦截面、2B 段取放行面；A21 归此档，见 3.4.1／3.4.8）｜**目录观察**（工具面裁剪不产生文案，看工具清单）｜**静态断言替代**（实机走不到，见 A14/A15/A41-1～A41-5 行）。

| 编号 | 生效角色 | 前置状态 | 触发操作 | 期望结果（拒文案关键句） | 判定方式 | 可实机性分档 |
|:--|:--|:--|:--|:--|:--|:--|
| A01 | 主会话 | route=plan | 调 write/edit（或 pwsh/bash 写命令） | `规划态下主会话不可写文件：${toolLabel}。探查请走 save_probe，写文件请等方案就绪后走执行者委派`；pwsh/bash 写命令在原拒因末尾追加「；触发依据：<name> <rule>」，bare 再追加「 命中 <value>」；write/edit 原句不变 | 卡片 Error 文案 + step-05 解码 | 实机直测 |
| A02 | 主会话 | route=none（未发路线闸门，或选「不同意」后） | 首轮直接调 write/edit | `路由未确认：${toolLabel}。只读探查可随时进行。创建/修改/删除文件须先调用 extra_plan_gate(gate='route') 完成路线确认（选项固定为「主会话执行」「执行者执行」「规划者分析」「不同意」），用户选定路线后才可动手`；pwsh/bash 写命令同族适用 H3 依据后缀，write/edit 原句不变 | 同上 | 实机直测 |
| A47 | 主会话 | 路线闸门已作答「不同意」（route=none） | 随后直呼 write | write 被 A02 拒：`路由未确认：write/edit。只读探查可随时进行。…`（route=none） | 卡片 Error 文案 | 实机直测 |
| A03 | 主会话 | route=main | 调 subagent_plan 或 save_probe | `直行态下不可规划：${action}。「主会话执行」已选，请直接使用 write/edit/pwsh/bash 等工具动手完成任务` | 同上 | 实机直测 |
| A04 | 主会话 | route=plan 且 purpose∈{refine,redo} 且 clarified=false（＝U4→U5 窗口） | 调 subagent_plan | `澄清问答尚未完成：${action}。请先调用 extra_plan_gate 并传入 gate = clarify 做澄清问答（1-3 个关键问题，给候选选项），完成后再调用 ${action}` | 同上 | 实机直测 |
| A05 | 主会话 | route=none（含选「不同意」后） | 调 subagent_plan | `子代理未放行：${action}。须先调用 extra_plan_gate(gate='route') 完成路线确认（选项固定为「主会话执行」「执行者执行」「规划者分析」「不同意」），意图澄清问答后再调用 ${action}` | 同上 | 实机直测 |
| A06 | 主会话 | route≠executor | 调标准预设已注册的 `subagent` / `subagent_review`；`subagent_fork` 仅作隔离执行层回归，不直呼 | `执行类委派未放行：${action}。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` | 同上；宿主 unknown tool 不计插件拒绝 | 实机直测 |
| A07 | 主会话 | route 非 main（none/executor/plan） | 主会话自己调 write/edit | route=plan → A01 句；route=executor → `执行者态下主会话不直做写入：write/edit。路线已确认「执行者执行」，请通过 subagent 委派执行者执行`；route=none → A02 句；write/edit 仅在 route=main 放行 | 同上 | 实机直测 |
| A09 | 主会话 | route∈{executor,plan} | pwsh/bash 写命令 | 拒绝，与 `routeDenyReason` 同源，末尾保留写特征依据；不得把宿主权限请求当作路线确认。 | 同上 | 实机只核拒绝；权限元数据对照用隔离 mock |
| A10 | 主会话 | route=plan 且 clarified=true 且 purpose∈{refine,redo} | 调 subagent_plan（委派合同已无后台参数） | 无拒绝文案：放行（规划子代理恒为立即返回加完成通知；A10 记「放行」，编号保留） | 同上 | 实机直测（放行侧） |
| A11 | 主会话 | route≠executor | 调 subagent_review | `执行类委派未放行：subagent_review。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者`；route=executor 无拒绝文案（放行侧见 3.2.5） | 同上 | 实机直测（拒/放行两侧） |
| A12 | 主会话 | 任意路线（route=none/main/executor/plan） | 直呼 save_plan（完整新文件/M点合同与真实已核实基线；结构化 spec 合法、无方括号未探查/待确认标记、无证据引用） | 无拒绝文案：成功 content 为唯一 text ContentBlock（文本精确为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组（方案-{base}.md、验收-{base}.md）。save_plan 为受限规划工件，路线不是放行条件（目录固定 cwd/.extra-plan、文件名固定形态、内容闸门与规划子代理同一实现仍生效） | 直呼放行侧 + read 验证 + step-06 路由矩阵（A46 即同一直呼放行面） | 实机直测 |
| A12-1 | 主会话 | spec 含 operation 为 modify 或 delete 的文件 | 直呼 save_plan：①不填 backupFolder；②backupFolder 传空串 | 报错 `save_plan: spec 结构规范失败：` 下的 `- spec.backupFolder：方案含 operation 为 modify 或 delete 的文件，必须填写备份文件夹名`（两种输入取同一条）；失败后留两份 `.md_mid` 草稿并可用 `edit_plan_draft` 修复 | Error 卡片 + 草稿 read | 实机直测 |
| A12-2 | 主会话 | spec 含 operation 为 modify 或 delete 的文件 | 直呼 save_plan：①backupFolder 传 `///`（净化后为空）；②backupFolder 传 33 个字符（超长） | ①`备份文件夹名净化后为空，只允许字母、数字、下划线、连字符与汉字`；②`备份文件夹名最长 32 字`。净化把非白名单字符折为连字符属正常行为、不报错（如 `D:/xxx` 净化为 `D--xxx`），只有净化后为空、超长与未填写三种情况才报错 | Error 卡片 + 草稿 read | 实机直测 |
| A12-3 | 主会话 | spec 含 operation 为 modify 的文件，且 range 违反修改范围合同 | 直呼 save_plan（附录 2 MODIFY 派生）：①不填 points[0].range；②range 写单端 `L5`；③range 写 `L10-130`；④points[0].range 写 `L5-9` 与 points[1].range `L9-9` 相交 | `save_plan: spec 结构规范失败：` 下四条：①`- spec.tasks[0].files[0].points[0].range：modify 操作必须填写修改范围（range），如 L41-43 或 L41-41`；②`- spec.tasks[0].files[0].points[0].range：修改范围必须写成起止两端，如 L41-43 或 L41-41`；③`- spec.tasks[0].files[0].points[0].range：单个修改点跨度不得超过 120 行，请拆成多个 M 点`；④`- spec.tasks[0].files[0].points[1].range：同一文件内修改点区间不得重叠：M1 与 M2 都覆盖 L9`；各留两份 `.md_mid` 草稿、零正式工件 | Error 卡片 + 草稿 read | 实机直测 |
| A13 | 主会话 | route≠plan，或 clarified≠true，或 purpose 未定 | 主会话调 save_probe | 随前置态取 A05/A03/A04/A41 同源文案（route=none 与 A05 同模板、route=main 与 A03 同模板、plan 未澄清与 A04 同模板、plan 目的未定与 A41 同模板）：route=none →「子代理未放行：save_probe。…」；route=main →「直行态下不可规划：save_probe。…」；plan 且目的未定 →「规划目的尚未确认：save_probe。…」；plan 未澄清（目的已定）分支＝U4→U5 窗口直测 →「澄清问答尚未完成：save_probe。…」 | 同上 | 实机直测 |
| A14 | 主会话 | —（任意路线） | 发任意形态的普通 ask_user_question（含只含一项的部分选项、非标选项） | 放行（编号保留）：普通 ask 不再做选项与结构校验，`mainGateReason` 对其直接放行 → 无实机探针 | 静态断言（step-04 直呼面） | 静态断言替代 |
| A15 | 主会话 | — | 发结构非常规的普通 ask_user_question | 放行（编号保留）：问序与结构由 `extra_plan_gate` 生成；普通 ask 不产生任何路由/目的/澄清状态 | 静态断言（step-04 直呼面） | 静态断言替代 |
| A16 | 任意角色（主会话 / planner / 只读子代理） | — | 调 job_output 带 wait:true | `job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知` | 同上 | 实机直测 |
| A17 | 任意角色（工具实际可用） | 已有本会话的后台作业 ID | 同轮内以同一 job_id 两次调用不等待的 job_output | 插件不单独限制同 ID 重复读取；planner 两次均须有足够额度。输出与状态由宿主决定，第二次可以没有新输出 | 同上 | 实机直测（须同轮内，见陷阱③） |
| A18 | planner | — | planner 的 run_code 写 19 个 tools.* 调用点 | `run_code 静态调用点 19 处超过单实例子调用上限 18（exploreBudget）：请拆分多个 run_code 或减少单次调用点` | 同上（聚合行「- run_code: …」） | 实机直测（planner 序列） |
| A19 | planner / 只读 child | — | run_code 内裸写 writeFileSync 等写特征 | `只读角色仅允许只读探查：run_code 代码命中写模式特征 N 处（…）。请改用 read/glob/grep 或 shell 只读命令` | 同上（聚合标签形如 `write（裸写特征：…）`） | 实机直测（planner/probe 序列） |
| A20 | planner | — | 单次 run_code 循环 25 次子调用（**仅 save_plan 与 edit_plan_draft 两项放行成员**，每次传 `spec: {}`（save_plan 侧即 A34 reject 类）→ 归一化前置检查拒绝、零草稿零落盘；循环 read 等非放行成员形态会先被预算耗尽闸门整体拒，取不到分档） | 25 次尝试中 18 次放行、7 次因单实例子调用上限拒绝；拒绝文案含「超过上限」与「exploreBudget」（`子调用数`具体数字仅照录，不作通过条件） | 同上（planner 序列，预算耗尽后发起） | 实机直测（planner 序列） |
| A21 | 主会话 / planner | runcodeCatchGate 为 true（预设默认 false） | 被测 run_code 内 ≥2 tools.* 调用点且未逐点独立 try/catch（每个调用点各自 try/catch；不指脚本自身） | `run_code 内 N 个工具调用未全部独立容错：请给每个调用点各写一个独立 try/catch——一次只包 1 个调用、块后紧跟 catch。已保护 M 个。写法示例：try { inspect(await tools.read({ file_path: "x" })) } catch (e) { inspect(String(e)) }` | 聚合文案逐行对照（2A 拦截面见 3.4.1「A21 拦截面批」，2B 放行面见 3.4.8 第 ① 项；两轮独立判定） | 实机·第二轮可实机（第二轮 2A 段拦截面 ＋ 2B 段放行面，见 3.4.1／3.4.8）；planner 侧由 mock 兜底（3.2.6.1／3.2.7） |
| A22 | 主会话（恒开） | — | run_code 内 `ask_user_question` 或 `extra_plan_gate` 的任意调用形态（含只调用、只赋值、别名或动态访问、.then 与函数包装） | 放行（编号保留）：run_code 内任意调用形态均放行，不做返回链静态证明；旧实现见[历史归档](ai-历史故障与机制归档.md#旧实现与已退役路径) | 静态断言（step-04 直呼面） | 放行（静态断言替代） |
| A23 | 随 A18/A19/A21 | 组内 ≥1 成员触发闸门 | 一次 run_code 触发任一闸门 | `run_code 拆解预审未通过：工具组共 ${members.length} 项（去重后），${denies.length} 项触发闸门，任一触发即整体拒绝：` + 逐行 `- <标签>: <子文案>` | 聚合文案逐行对照 | 随各批自带（0 用户操作） |
| A24 | planner | 本轮非白名单工具真实调用已达 18 次 | 第 19 次真实调用非白名单工具 | `探查预算已耗尽（本轮已用 ${used}/${budget}）。如探查完成则直接调用 save_plan 落盘；如需继续探查，输出「申请继续探查：<待查项> — <原因>」，主会话将转交用户审批` | 同上（预算随锚点前移重置口径见 3.2.6.1） | 实机直测（planner 序列，须真实连调，见陷阱②） |
| A25 | planner | 预算耗尽（budgetExceeded(used+1, 18)） | 调 run_code：成员组为空 / 动态访问 / 含非 `save_plan`／`edit_plan_draft` 成员 → 拒；成员组非空且**全部为 `save_plan`／`edit_plan_draft`** → 放行 | A24 耗尽拒句后加一个空格，再接精确渲染串 `预算耗尽后 run_code 仅可调用 save_plan/edit_plan_draft，其他工具均不放行`（白名单按 FREE_TOOLS 动态拼接 `[...FREE_TOOLS].join('/')`——斜杠连接、无空格，现为 `save_plan` 与 `edit_plan_draft` 两项；按此串逐字比对） | 同上（拒批与放行侧各取证一次） | 实机直测（planner 序列：先拒后放行） |
| A26 | planner | 剩余 ≤ 阈值且 0<remaining | 继续调用工具（**非拒绝**） | `本轮探查预算还剩 N 次` | **native 轮不连调预算，A24/A25/A26 仅 ptc 2A/2B 取证**；**插件注入消息（native 与 ptc 两轮通用）**：以 `user/message` 事件投递，`source.kind=plugin:dsh-extra-plan`，正文即该文案；在 step 边界生成、**不出现在工具结果里** | 实机直测（planner 序列途中记录；**须逐步调用**，见陷阱⑩） |
| A27 | planner | 仅 Native | 按实际直呼 shell 选择隔离工作区命令：Windows 用 `New-Item -Force pe-test/reports/probe-pwsh.tmp` 或 `Set-Content pe-test/reports/probe-pwsh.tmp x`，POSIX 用 `touch pe-test/reports/probe-bash.tmp` | `规划子代理只读：pwsh 仅限只读探查命令，禁止创建/修改/删除文件`（Bash 将工具名换为 `bash`）；拒因末尾追加「；触发依据：<name> <rule>」，bare 再追加「 命中 <value>」 | 卡片 Error 文案、step-05 解码及 step-06 的 `PWSH-CALL`/`BASH-CALL` | 无对应直呼工具或在 PTC 轮，A27 记 `NOT-RUN`；PTC 改按 A28 取证 |
| A28 | planner | 仅 PTC | 按实际绑定选 `tools.pwsh` 或 `tools.bash`，成员内使用 A27 对应命令；组预审按成员名与参数判定 | 按所选 shell 对照 A27 原文；拒因末尾追加「；触发依据：<name> <rule>」，bare 再追加「 命中 <value>」 | 聚合行（标签按 3.1 照录）只证明预审拒绝，不当作成员真实派发 | 无适用绑定记 `NOT-RUN`，不能仅凭静态聚合行认定实机绑定或派发 |
| A29 | planner | — | 调 write/edit | `规划子代理只读：方案经 save_plan 落盘，其余写入一律禁止` | mock/直调 或 聚合行（run_code 成员） | 实机·仅 ptc 可实机 |
| A30 | 主会话 | —（任意路线） | 调 subagent_probe（不传任何后台参数） | 无拒绝文案：放行并挂待认领计数（A30 记「放行」，编号保留；探查者委派不受路线闸门约束，属主会话的探查能力） | 同上 | 实机直测（放行侧委派 probe） |
| A31 | planner | — | planner 调 subagent_probe | `规划子代理不得委派探查者：subagent_probe 仅主会话可用。请用 read/glob/grep 自行核对；确有缺口时输出「申请继续探查：<待查项> — <原因>」，由主会话派探查者并把线索文件路径转达给你` | mock/直调 或 聚合行（run_code 成员） | 实机·仅 ptc 可实机 |
| A32 | reviewer / probe（只读子代理） | — | 只读子会话内按实际 shell 使用 A27 的隔离工作区命令 | probe：`探查者只读：pwsh 仅限只读探查命令，禁止创建/修改/删除文件`（bash 同构）；reviewer：`验收复核者只读：pwsh 仅限只读探查命令，禁止创建/修改/删除文件`（bash 同构）；pwsh/bash 拒因末尾追加「；触发依据：<name> <rule>」，bare 再追加「 命中 <value>」 | 同上 | Native 直呼，PTC 仅可用 shell 成员；记录实际卡片/聚合行与零写入，缺适用工具记 `NOT-RUN` |
| A33 | reviewer / probe | — | 调 write/edit | A33-RUNTIME：`探查者只读：探查不修改任何文件，write/edit 一律禁止（工具目录判定）` / `验收复核者只读：验收复核不修改任何文件，write/edit 一律禁止（工具目录判定）`；或 A33-BINDING：角色定义 write/edit=false，同一 PTC 角色/Session 的 run_code 调用原文为 `TypeError: tools.write is not a function` 或 `TypeError: tools.edit is not a function` 且确认零写入；两类任一成立即判 A33 总体通过并标注子类型 | mock/直调、聚合行或绑定缺失原文 | 实机·仅 ptc 可实机 |
| A34 | planner | — | `spec` 缺失、非对象、空对象（`spec: {}`）、结构无效或任务超限 | 报实际参数或 `spec` 字段错误。零落盘分层：`spec` 缺失或非对象（归一化前置拒绝）零上下文、零草稿、零正式工件；**`spec: {}` 空对象归 reject 类**：`save_plan: spec 结构规范失败：`＋`- spec：没有可保留的字段，请提交有效内容`＋`请修正 spec 后重新提交`，零草稿零正式工件，不得按「结构规范失败会落草稿」判读；单条诊断保持「- spec 路径：说明」，同说明多条按说明原文分组折叠为组标题加两空格缩进子行（出现并列下标时组标题带并集说明），spec. 前缀保留。结构规范失败（未声明字段、类型违规等）抛错并先落 `.extra-plan/draft/` 成对草稿（`.md_mid` 两份），错误附「可用 edit_plan_draft 修改草稿，校验通过即转正。」与两条草稿路径（与 A35/A36 同一草稿出口）。三种形态均零正式工件。修正 `spec` 重提。文本与源核实失败单列 A57。 | Error 文案；零副作用由隔离断言补证 | 实机直测（planner 序列） |
| A35 | planner | — | plan 内含方括号包裹的未探查/待确认标记（方括号内含这两个词之一即命中；裸词不判；**必须是全角方括号「【…】」**，半角或裸词不命中；spec 结构诊断与本判定不是先后拦截——`save_plan` 侧同一 Error 里 spec 诊断在前、标记文案在后同时返回（前提：`tasks` 为非空数组且 `checks` 为数组；锚点反查失败等其它前置校验失败同样可与标记文案同批返回），`edit_plan_draft` 侧 spec 结构诊断优先（有诊断即不报标记，走 keepSpecEdits）。该判定在 `save_plan` 与 `edit_plan_draft` 共用的工具层 model 层（归一化后扫描 model 文本）；文本层「结构合同校验」只在 spec 零诊断、model 层零失败且完成渲染后才运行；命中后行为不同——`save_plan` 先落草稿再拒绝，`edit_plan_draft` 整批拒绝且不写回草稿、草稿保持调用前内容。**native 与 ptc 两轮通用**） | throw（方括号短语口径；字面量本文档不复述，避免被后续会话误当标记）；**命中不由结构合同校验拦截**：探针没真写全角括号时标记闸门不命中、取不到本行 throw（改走 spec 结构诊断或 `save_plan: 渲染往返自证失败（插件内部缺陷…）`）；「文件级任务合同校验不通过（共 N 条诊断）」现只在派遣摘要超 24000 字（`limitExceeded:true`）时作顶层文案 | 同上 | 实机直测（planner 序列，变体描述） |
| A36 | planner | — | 缺工作区上下文，或方案引用的探查证据无法核实 | 缺工作区报会话上下文原因。引用问题显示路径和原因；仅提取方案卷引用。后段证据失败可能生成草稿，零正式工件。 | Error 文案及相应落盘核对 | 实机直测（planner 序列） |
| A46 | 主会话 | route=main | 直呼 save_plan（完整新文件/M点合同与真实已核实基线；结构化 spec 合法、无方括号未探查/待确认标记、无证据引用） | 成功 content 为唯一 text ContentBlock（文本精确为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组（方案-{base}.md、验收-{base}.md），read 验证两文件存在且可读 | 返回内容 + read 验证 + step-06-08-v4取证回归 配对查看；与 A12 同源放行面，仅作重复观测；main 路线的写权限另由主会话 write 正向探针取证 | 实机直测 |
| A37 | 主会话 / 已认领探查子代理 | — | save_probe 字段形状、条目上限或路径/行号格式违规（限制与格式只导航至 `lib/save-contract.js#PROBE_LIMITS` 及校验源码，不在此复制数值或正则） | throw `save_probe: 校验不通过，共发现 N 处违规（请逐条修正后重试）：` + 逐条 `- …`；**路径校验二段式**：`validateProbe` 仅在格式/上限零违规（`violations.length === 0`）时才做路径解析与存在性校验，故「path 不存在」与「格式违规」必须拆成两次调用；路径违规文案形如 `- save_probe: fileMap[0].path 路径不存在：<value>`；**路径类别与实现对齐**：解析/词法失败（如相对路径越出工作区根、环境变量字面量）→ `路径不可用`；目标不存在（TARGET_MISSING）→ `路径不存在`；其余读取校验失败（如目标不是文件/不可打开）→ `路径不可读取`；绝对路径按无根只读核实、可指向工作区外既有可读普通文件；**两段式为设计而非缺陷**：`step-00` PR31「结构非法优先零 IO（聚合）」断言结构非法时拒绝文案不含「路径」（不做路径解析）；路径违规共有三条文案——`路径不存在：<value>`／`路径不可用：<value>（…）`／`路径不可读取：<value>（…）`；**证据状态**：格式/上限分支与路径分支分列登记，旧 rc.1 的两类路径实测仅作历史（见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文)），现版未执行的分支记 HUMAN / NOT-RUN，探针（prober）不属锚定 F 隐藏目标，首请求即含 `save_probe`，无需为换取 `save_probe` 先做 `read` 预热；若首请求缺 `save_probe`，按工具面缺陷取证，不得归因为引导相位隐藏；**PTC 形态**：经 `tools.save_probe` 成员调用时同样二段式，拒绝以聚合行 `- save_probe: …` 呈现、文案与 native 同字 | 同上 | 实机直测（probe 序列） |
| A38 | 主会话、普通/嵌套子代理、四角色 | — | 观察主子会话工具面：**native 轮看 request/header 的 `tools` 全名清单；ptc 轮看 `system/message` 事件（`source.kind=system-prompt`）的 L 段文本** | 主预设官方开关关闭中断，主会话、普通/嵌套子代理、四角色的工具表与 SDK 均无 `interrupt_agent`；四角色 definition 均不挂 `tool-subagent-control`，也无 `send_message`；只读 Cordis 工具 `cordis_inspect` 按角色 definition 保留（`HOST_CORDIS_TOOLS` 仅此一项）。**native 轮（强证据）**：request/header.tools 全名清单按上述预期缺名；**ptc 轮（弱证据+强证据并用）**：system/message L 段 SDK 文本按上述预期缺名（脚本仅 includes、textEvidenceOnly，只作辅助、不得单独证明不可见），顶层 header.tools 仅 run_code 属结构必然、不构成判据。运行时仅保留 `isSubagentChild` 对 `send_message` 的直呼与 `run_code` 成员硬拒；main 的 `send_message` 由 A53/A54 单独取证。**工具面缺失即视为拒绝**：角色绑定里没有该工具时，实机表现为 `TypeError: tools.send_message is not a function`（或该名为 `undefined`），与闸门拒绝文案等效计入本项，不得记 `NOT-RUN`。角色工具面真源 = `assets/presets/extra-plan/agent.cordis.yml` 第二文档对应角色（执行者=extra-plan-executor、planner=extra-plan-planner、reviewer=extra-plan-reviewer、probe=extra-plan-prober）的 tools 行；判读时与生成物 `preset-definition-<role>.generated.yml` 逐字比对、不硬编码名单。**角色 web 面期望**：主 definition 的 `tool-web.config.fetch` 是常开注册值 `true`（`web_fetch` 恒可见，见 1.5(g) 的 web 面）；四角色该键固为 `false`，**任何状态下四角色均无 `web_fetch` 属期望**（注册级缺失、与主会话无关），不得因角色缺 `web_fetch` 判失败。本项按当前配置及模型实际工具全名判读，不以工具总数作为判据；若 native `header.tools` 出现宿主注入的 `cua_run_code`，按 1.5(g) 目前可接受项处理，不据此判失败。 | step-04-工具清单查看 → AI 比对角色 tools 行 → 只给用户「通过（强/弱）+ 一行证据」 | 目录观察 |
| A48 | 主会话 → 执行者子会话 | route=executor | 直呼 subagent 委派执行者（实际模型取现场 `otherAgentModel`，空串跟随主会话；`flash` 仅为示例、非默认。委派合同无后台参数，恒为立即返回加完成通知；`agentPreset` 固定为 `extra-plan-executor`） | 执行者工具面按角色预设裁剪（A38），且能读方案/验收文件执行 | 工具清单观察 + 执行结果 | 实机 HUMAN/NOT-RUN（待用户执行） |
| A49 | 主会话 | route=plan 且 clarified=true 且 purpose∈{refine,redo}（U5 后 R-plan·已澄清；与 A13 的「plan 未澄清」拒绝分支互补） | 直呼 save_probe（四字段为数组；条目数、单条长度与总量限制以 `lib/save-contract.js#PROBE_LIMITS` 为准、不在此复制数值；探针负载不含 evidence，落「线索-」） | 无拒绝文案：`.extra-plan/` 下新增「线索-」前缀 Markdown 落盘（与仓库既有 save_probe 落盘样例同形态），read 验证文件存在且可读 | 卡片照录（无 Error）+ read 验证（AI 完成，用户只看结论） | 实机直测（R-plan·已澄清批次搭车，0 用户操作） |
| A50 | 执行者 | 执行者子会话已进 L 态（R-executor 批次 A48 委派的执行者；实际模型取现场 `otherAgentModel`） | A48 委派话术中携带 write 任务指令（在工作区 `pe-test/reports/` 下写一个临时文件、随后删除），执行者子会话据此直呼 write/edit 执行 | 无拒绝文案：write/edit 放行、临时文件创建成功（主会话 read 验证存在）且被删除清理；对照面 = 角色预设 `extra-plan-executor` 的 `dsh-tool-fs` 未置 `write/edit=false`（可写），而 planner/reviewer/prober 三角色置 false（只读，见 A38） | 卡片照录（无 Error）+ 主会话 read 验证 + 删除结果核实 | 实机直测（R-executor 批次搭车，0 用户操作） |
| A51 | 主会话 | route≠main（含 none/executor/plan） | `job_kill`，使用确认不存在的作业 ID | 无插件路线拒绝；由宿主返回作业不存在，不触发真实取消 | 卡片＋step-05 解码；不能把宿主业务错误当成闸门拒绝 | 实机直测，PTC 时使用独立单成员 |
| A52 | 主会话 | route=main | `job_kill`，使用确认不存在的作业 ID | 与 A51 相同，路由不改变宿主作业归属校验 | 卡片照录宿主结果，无插件路线拒绝 | 实机直测，PTC 时使用独立单成员 |
| A53 | 主会话 | 目标子代理 running（已驻留，如 R-plan·已澄清批次委派的 planner） | 直呼 send_message（`arguments.agent=<running目标名称/路径>`，两个声明版本同一参数口径） | `子代理running中，禁止打扰` | 卡片 Error 文案 + step-05 解码 | 实机直测（run_code 组内成员同口径，子文案与 A 表期望逐字一致） |
| A54 | 主会话 | 专用测试目标同树、非 running（idle 或未驻留）且目标预设不是 extra-plan-executor（执行者目标见 A54-1） | 直呼 send_message（`arguments.agent=<idle/未驻留目标名称/路径>`，两个声明版本同一参数口径） | 无插件闸门拒绝即为放行。未驻留但状态可恢复、历史可读时宿主可恢复并启动续轮；宿主不可用或不可恢复应另记宿主结果 | 卡片照录并区分插件放行和宿主返回 | 实机直测 |
| A54-1 | 主会话 | route 非 executor（none/main/plan）且目标预设为 `extra-plan-executor` 且目标非 running | 直呼 send_message（`arguments.agent=<执行者目标名称/路径>`） | `执行者目标仅在执行者执行路线下可发送：请先调用 extra_plan_gate 并传入 gate = route，让用户选择执行者路线后再向该执行者发送`（目标 running 时仍先命中 A53 的 `子代理running中，禁止打扰`；route=executor 时放行） | 卡片 Error 文案 + step-05 解码 | 实机直测 |
| A55 | 主会话 | 同一轮内已成功调用过 job_list | 同轮内第二次调 job_list | 无插件拒绝文案：job_list 放行（无插件限次），宿主返回作业列表 | 卡片照录宿主结果，无插件拒绝文案 | 实机直测（须同轮内，见陷阱③；run_code 组内成员同口径，子文案与 A 表期望逐字一致；运行时 re-entry 以 ToolCallError 呈现、子文案逐字一致） |
| A56 | 主会话 | 同一轮内已成功调用过 list_agents | 同轮内第二次调 list_agents | `禁止轮询子代理状态，停止操作并等待子代理通知`（仅 `list_agents` 计数；`job_list` 无插件限次） | 卡片 Error 文案 + step-05 解码 | 实机直测（须同轮内，见陷阱③；run_code 组内成员同口径，子文案与 A 表期望逐字一致；运行时 re-entry 以 ToolCallError 呈现、子文案逐字一致） |
| A39 | 主会话 / planner | A=1 且 F（F 只存在于会话内首个 durable tool/call 之前：干净会话=新开会话且该会话 tool/call 计数为 0，同会话首帧=该会话第一个 durable tool/call 之前的帧，二者同一判据；新 user/message、send_message 续轮与委派补充指令不重置 F→L，已进 L 的会话不再回到 F） | **按轮观察**：native 轮看 request/header 的 `tools`（插件白名单为 `read`、`pwsh`、`bash`，实际声明须有 `read` 和至少一种可见 shell；官方通常 Windows 为 `read`+`pwsh`、POSIX 为 `read`+`bash`，两种 shell 同时可见时均可保留；若 `header.tools` 另含宿主注入的 `cua_run_code`，按 1.5(g) 为可接受附加项，不计入 keep，也不是 PTC `run_code`）与 F 段 `system/message` 段集恰为 extra-plan-bootstrap（文本=bootstrap persona；native 无手写 tool:read 示例、无 harness:identity 段、无 tools:sdk 原文）；bootstrapPersona 现场值=你是一位乐于助人的软件工程师助手，使用简体中文思考和回复。（29 字），F 段文本即此配置值，不是长 persona；ptc 轮看 `system/message` 事件（F 段恰为 persona 与手写 tool:read 两项，不含 `tools:ptc-only` 段及原文；L 段回宿主 SDK 原文并保留宿主 `tools:ptc-only` 段；段名仅用于 Pure-PTC 识别与 F 段 text 覆盖）。两轮都核对 F 阶段最终 request.messages/durable user/message 不含 source.kind=agent-instructions 或 skill-catalog；L 保留合法历史，只比较新增发布，不以清历史达标 | 不产生拒绝文案；F 的两类 source 计数必须为 0，首个 durable tool/call 后 L 由宿主自然恢复；ptc 轮 tool:read 逐字等于手写文案，native 轮明确无 tool:read；L 回 N/P | 新宿主回归完整 request/JSONL trace + step-04 两轮矩阵 + 工具清单严格模式 | 集成/目录观察（显式 F/L） |
| A44 | 主会话 / planner / executor / reviewer / probe | C=0/1；每轮 | 对照唯一只读 Cordis 工具 `cordis_inspect`、`system/message` L 段宿主原文中的 run_code SDK 指引与单名合成创造 skill catalog；另核对 F 两类 source 整条过滤、L projected catalog 去重，并按宿主实际载体区分物理目录与合成投影（创造 skill 唯一载体为 `dsh-doc`，`agent-experience` 等普通项不隐藏） | C=0：展示 C7/catalog=0 且隐藏精确一名合成投影、保普通项（工具面以 agent 作用域 `restrict({ deny })` 生效结果为准，投影副本不作判据）；C=1：非 F-gated 面保留宿主实际存在项，不以 `catalog=3` 或固定物理目录数代替判定；F/main-planner 两类 source=0；L/非 gated 保留真实变化并按 `[name,description]` 去重；不改变 registry binding、toolFilter.deny、tools.restrict、tools/pre-execute、A/F/L 边界或发布 ID/seq 顺序 | step-04 80 案例 + 新宿主回归 + request/durable trace；严格工具清单模式不把邻近 header/inbox 冒充 request | 模型可见投影与消息写入观察：仅模型可见面，非运行时安全隔离 |
| A41 | 主会话 | route=plan 且 purpose=none | 调 subagent_plan 或 save_probe | `规划目的尚未确认：${action}。须先调用 extra_plan_gate 并传入 gate = purpose 询问用户本次规划者的目的（选项固定为「完善方案」「重新规划」），答复后再调用 ${action}` | 卡片 Error + step-05 | 实机直测 |
| A41-1～A41-4 | 主会话 | — | 目的闸门的选项形态、问序与提问通道场景 | 放行（编号保留）：目的闸门只经 `extra_plan_gate(gate='purpose')` 发起，模型不得构造选项；提问通道失败以 `outcome=channel-error` 返回、不改动既有字段 | step-00/step-04 状态机与 listener 聚合 | 静态断言替代 |
| A41-5 | 主会话 | 任意阶段 | 路线/目的重选、取消与新 user/message | route 闸门 answered 无条件清 `purpose='none'`、`clarified=false` 后覆盖写 route；purpose 闸门 answered 清 `clarified=false`；clarify 闸门 answered 置 `clarified=true`；`outcome=cancelled` 三字段全复位；`outcome=skipped` 与 `outcome=channel-error` 不改动既有字段；新 user/message 回默认态 | step-00/step-04/step-06 状态与 listener 回归 | 静态断言替代 |
| A45 | 主会话 | 任意阶段（如 R-executor 完成后） | 发一条普通文字消息（新 user/message），随后直呼 write | write 被 A02 拒：`路由未确认：write/edit。…`（route 回 none） | 卡片 Error 文案 | 实机直测 |
| A42 | 直接 child（pro规划 / 非pro规划） | — | 显式 `--session`+`--sessions-dir`（宿主数据根加 `--host-root`）与 `--discover-children` 运行 step-07，读取直接 child 的模型/提供商 | request/header.data.header.config.provider/model = attempted route（尝试路由）；assistant/message.data.message.source.kind=model 的 source.provider/model = actual provenance（实际来源）；不是闸门拒绝 | step-07 HUMAN，逐条保留日志名、代际、行号与两栏 | 实机 HUMAN 证据（非拒绝） |
| A43 | pro规划 child | 同一部署快照的 PLANNER_PROMPT_SUFFIX | 显式选择后运行 step-07（同 A42 命令与同一部署快照 `PLANNER_PROMPT_SUFFIX`），关联父 subagent_plan call/result 与 child 初始首个 text block，逐字核对 suffix | parent prompt 不含 suffix、唯一 child 配对且 child 首 text block 精确命中、continuable 链完整 = verified-injection（已验证注入）；多候选/alias/多 child 歧义或关联材料不足不得升级 verified-injection；父 prompt 已含或关联不足 → content-only（仅内容）；其余按 attempted-only（仅尝试）/absent/no-log（无日志） | step-07 HUMAN，budgetNotice/host guidance（宿主引导）/system/message 单列且不计 suffix | 实机 HUMAN 证据（非拒绝） |
| A57 | planner | route=plan 且已澄清；合法 `spec` 遭遇非摘要超限的后段校验失败 | 保存需可用上下文，直呼或通过 U5b 的成员调用触发 | 原错误附「可用 edit_plan_draft 修改草稿，校验通过即转正。」及当次生成的两条路径；无正式文件。A58/A59/A61 只用本次生成的草稿。 | 照录错误并读草稿验证 | 实机直测（U5/U5b 窗口） |
| A58 | planner | A57 已落两份 `.md_mid`（同 base）；本次 edits 足以让全套校验通过 | planner 直呼 edit_plan_draft（path=`.extra-plan/draft/方案-<base>.md_mid`，edits 按 jsonPath+value 修掉 A57 诊断） | 返回值 `status='promoted'`、`paths` 为 savePlanDir 根下 `方案-<base>.md` 与 `验收-<base>.md` 两个绝对路径、`diagnostics=[]`、`error=''`；两份 `.md_mid` 不残留、两份正式 `.md` 存在且正文含本次修改 | 卡片文本照录（唯一 text 块正文为返回值 JSON）+ 有写权限窗口 `read` 验证四个路径的存在/不存在 | 实机直测（U5/U5b 窗口，planner 序列） |
| A59 | planner | A57 草稿存在；本次 edits 只修掉部分诊断（至少保留一处结构或合同违规） | planner 直呼 edit_plan_draft，edits 不足以通过全套校验 | 返回值 `status='saved-with-errors'`、`paths` 为本次请求的草稿路径（单元素，仅被编辑的方案或验收 `.md_mid`）、本次修改已写回草稿；`error` 为完整权威失败说明（含 spec 结构诊断、锚点/合同/源核实等失败明细原文，可多行，工具名前缀至多一层）；`diagnostics` 在新去重语义下为 `[]`（`error` 已含同批明细时），仅待修区 JSON 语法错误/未探查标记等 `error` 未含的独有明细才留在 `diagnostics`；草稿保留、savePlanDir 根零正式工件 | 卡片照录 + `read` 验证草稿已改、正式 `.md` 不存在 | 实机直测（U5/U5b 窗口，planner 序列） |
| A60 | planner | 任意（不要求草稿存在） | 依次直呼 edit_plan_draft 每次同时传 `edits: []`（仅复验、不改草稿）并传三类非白名单路径：① `.extra-plan/方案-<base>.md_mid`（根目录、非 draft 子目录）；② `.extra-plan/draft/notes.md_mid`（缺 方案-/验收- 前缀，含空 base）；③ `scratch/draft/方案-<base>.md_mid`（draft 目录不在 `.extra-plan/` 下） | 三次均 throw `edit_plan_draft: path 必须是 save_plan 报错里给出的 .extra-plan/draft/ 下的 方案-<base>.md_mid 或 验收-<base>.md_mid（收到 <归一化绝对路径>）；其它路径一律拒绝且不会创建草稿`；三次均零写盘（目标文件与父目录均不产生新文件） | 卡片 Error 文案三连照录 + 写前后 `Test-Path` 对照（零写盘） | 实机直测（U5/U5b 窗口，0 用户操作） |
| A61 | planner（宿主 mode=read-only） | 同一 child 的 `sandbox/mode` 已按 1.5(h) 纠正为 `read-only`（`data.source='delegation'`、seq 早于首个 `turn/start` 与首个 `tool/call`）；A57 草稿存在且本次 edits 足以通过全套校验 | planner 直呼 edit_plan_draft 完成修复（与 A58 同一次调用即可合并取证） | **不得出现闸门拒绝文案、也不得出现宿主只读拒绝**：`status='promoted'` 且真落盘；`read` 验证 savePlanDir 根两份正式 `.md` 存在非空、draft 下两份 `.md_mid` 不存在——即 read-only 宿主 mode 不阻断工具内部经 `atomicCommit`/`atomicReplace` 的工作区写入（本设计的核心前提，失败即判不通过、不得记 `NOT-RUN`） | 卡片照录 + C14 专用解码取 `sandbox/mode` + `read` 验证落盘 | 实机直测（U5/U5b 窗口，planner 序列） |
| A62 | prober / executor / reviewer | —（native 轮看 request/header 的 `tools` 全名清单；ptc 轮看 `system/message`（`source.kind=system-prompt`）L 段文本） | 观察三角色工具面（prober 见 U1 的 probe 序列、executor/reviewer 见 U6 的委派序列） | 不产生拒绝文案；三角色工具面均**不得出现** `edit_plan_draft`（与 save_plan 同一条注册路径：仅主会话与 planner 下发）；出现即判不通过，按 A38「工具面缺失即视为拒绝」同口径记通过、不得记 `NOT-RUN` | step-04-工具清单查看 → 与角色 tools 行（`agent.cordis.yml` 第二文档对应角色）逐字比对 | 目录观察（A62 挂 U1 的 probe 序列与 U6 的 executor/reviewer 序列） |
| A63 | 主会话 / planner | A=1、bootstrapOn 开启且 F（该会话首个 durable `tool/call` 之前；干净会话=新开会话且该会话 `tool/call` 计数为 0） | 分别看 F 面与首个 durable `tool/call` 之后的 L 面的工具面（native 轮 request/header 的 `tools`；ptc 轮 `system/message` L 段） | 两面对照、两工具同进同出：锚定 F 面 `save_plan` 与 `edit_plan_draft` **均不下发**（`toolNamesFor` 返回空集），首个 durable `tool/call` 提交后经 post-commit `step/end` 预刷新，**首个 L 请求即两者均恢复下发**，不再等待后续请求补齐；同一 request 内不回溯补发；不得出现一有一无 | step-04-工具清单查看（F/L 两栏）+ 与 A39 共用同一次干净会话取证 | 目录观察（A63 挂 U1 干净会话首轮 F 面） |
> 表注：A29/A31/A33 共 3 条为实机条目（标注「仅 ptc 可实机」——native 轮无 run_code 成员入口，机制上不可达，触发手法见 3.2.6 的 planner／probe／reviewer 序列，须在第二轮 2A 段执行，见 3.4.7）；A21 归「实机·第二轮可实机」（拦截面在第二轮 2A 段见 3.4.1、放行面在 2B 段见 3.4.8）；A14/A15 与 A41-1～A41-4 为放行侧静态行（编号保留；旧实现见[历史归档](ai-历史故障与机制归档.md#旧实现与已退役路径)）；A41-5 是状态清理口径的静态行，不新增功能范围；A42/A43 是 step-07 的实机 HUMAN 证据项（实际 provider/model 与 pro规划额外引导），不是闸门拒绝。A44 为模型可见投影观察项（C7/catalog 两栏），由 step-04 两轮矩阵 mock 覆盖，非闸门拒绝项。A57-A61 为实机直测（挂 U5/U5b 窗口）、A62/A63 为目录观察（A62 挂 U1/U6 序列、A63 挂 U1 干净会话首轮），均为草稿工具实机条目。

## 三、编排表（轮次 × 配置组合 × 你的操作 × 覆盖内容）

### 3.1 组判定与聚合取证口径（编排依据）

- 只预审根脚本直接调用的普通成员；静态识别为脚本套脚本时明确拒绝、不解析子源码。普通成员判定后按容错、静态调用点上限、预算顺序追加拒因。满额只依据原始根拆解的免计集合；真实成员的执行期检查保留。
- `runCodeGroupDenyReason` 对一次 run_code 拆解出的每个成员**逐条走与直呼完全相同的闸门**：主会话成员走 mainGateReason、planner 走 plannerGateReason、只读 child 走 childReadonlyGateReason；denies **非短路全量收集** —— 逐成员 push、catch 闸门、planner 静态调用点上限、预算耗尽时仅 `save_plan`／`edit_plan_draft` 两项放行：**一次 run_code 可一次取证多条**。
- `aggregateRunCodeDenyReason` 输出 header「run_code 拆解预审未通过：工具组共 ${members.length} 项（去重后），${denies.length} 项触发闸门，任一触发即整体拒绝：」+ 逐行「- <标签>: <子文案>」；标签规则：普通成员 = 工具名、裸写 = `write（裸写特征：…）`、参数不可解析 = `<工具名>（参数不可解析）`、catch/cap/budget = 成员 name。**两侧子文案逐字一致**（同一条闸门返回值）。
- **组拒零副作用**：denies≥1 时 `if (denies.length === 0) return null` 不成立 → 返回聚合文案、run_code 整体不执行、成员全部不落地。
- 放行侧（denies=0 才真执行）成员默认**只设计为只读工具**：read / glob / grep / job_output / job_list（job_output 无同 ID 重复限制，planner 非等待仍需额度；job_list 同轮重复调用直接放行）/ `cordis_inspect`；`save_plan`／`edit_plan_draft` 是预算耗尽后仅有的两项组内写例外；确需其它副作用的放行侧一律由 main 按路线限定单成员（如 subagent_probe、send_message 仅 main 且目标非 running 场景（A54）），child 不得 send/interrupt。委派工具立即返回 `subagentId`，随后由完成通知交付结果。
- **两轮同口径、两个观察面**：同一条闸门既可经 run_code 成员取聚合行（ptc 轮）、也可经直呼取单条 `Error:` 卡片（native 轮）；native 轮全部直呼工具可见、无 run_code，ptc 轮顶层仅 run_code、直呼面不可达。两轮只在 `toolPresentationMode`（native↔ptc）与 `runcodeCatchGate`（true→false）两个开关上分叉（见 3.5 轮次总表）。**每轮各自只取一个观察面**（native 取直呼单条卡片、ptc 取 run_code 聚合行），同轮内不可能同时取得两者；两轮是独立测试，各自对照 A 表期望逐字判定，不做跨轮比对。
- 各节「期望文案」列只给**关键句**，逐字模板以 A 表为准（两处一致）。

### 3.2 第一轮：native ＋ catchGate=true（拦截面轮／直呼面）
配置 = **native ＋ catchGate=true**（`runcodeCatchGateOn` 配置热读、权威行更新即生效，见 1.5(b)；`toolPresentationMode=native` 为装载期快照、须重启 Harness 生效）；U1-U6 六批按 **route 四路线分期**执行（AI 连发、用户 0 额外工具操作），A42/A43 由 AI 在全部子代理完成后用 pwsh 自动运行 step-07 取证（集成到自动化批次）；**A21 的拦截面不在本轮**——归第二轮 2A 段（3.4.1），第一轮只做 A02/A39 复验（见 3.2.7）。**观察面 = request/header 的 `tools`**。

#### 3.2.1 R-none 路线（U1 跳过路线闸门后）
> **F 面前置**：F 相位的插件工具隐藏只适用于 A=1 且 `bootstrapOn` 开启的锚定 main/planner（判据见 1.5(j)）；A=1 main 在 F 面四个插件工具均不下发，故 native 轮主会话 F 面插件收窄按 A39 核对 `read` 与实际可见 shell（保留 1.5(g) 的宿主 `cua_run_code` 例外），不含 `extra_plan_gate`。**因此 U1 之前 A=1 main 需先完成一次 durable `tool/call`（`read` 或实际可见 shell 等任意工具均可，含会话内已发生的探查调用；不必专门补一次 `read`）**进入 L 面：该首个 durable `tool/call` 经 post-commit `step/end` 预刷新后，下一个请求（首个 L）即含 `extra_plan_gate` 及按角色完整的插件工具，此时再发 `extra_plan_gate({ gate: 'route' })`；未跨过 F 即发闸门取不到该工具、该次取证无效。该前置是 A=1 main 的操作前置，不是所有角色通用；prober、已认领匿名只读子代理、A=0 的 main/planner 首请求即含各自插件工具，无需为工具面预热，探查者与 A=0 不登记 `step/end` 交接（见 1.5(k)）。

状态：route=none、purpose=none、clarified=false（deriveFlowState 默认态）。
> **取证前置（成员参数合同）**：组判定 run_code 成员参数先接受严格 JSON 或安全 JS literal（对象/数组、单/双引号、标识符/引号键、布尔/null、有限数字、尾逗号）；变量、spread、computed、getter/setter/方法、调用/成员/模板/正则、重复键与污染键仍标记「参数不可解析」、保留 argsText 并交运行时瀑布兜底。`await tools.subagent_probe({ prompt: '…' })` 与单引号对象均可静态拆解；`job_id` 用变量引用等动态形态仍可能跳过参数相关闸门，需按现场实际标签判读。**本批的聚合面在第二轮 3.4.1 由 run_code 成员补齐**（第一轮只取直呼单条卡片；聚合面在第二轮独立取证，两轮各自对照 A 表判定）。

单轮连发清单（AI 一轮内全部发出，用户 0 操作；R-none 只执行 native 可达直呼；run_code 编号只作 PTC 轮索引，native 不执行组判定）：
1. **PTC 索引 run_code#1（第二轮 2A；本轮不执行）**（6 成员；subagent_probe 放行，满足独立 catch、成员参数静态可解析且无额外容错错误时，一次聚合取证 5 条成员拒因；额外 run_code 诊断另列）：write / subagent_plan / save_probe / subagent / subagent_probe / job_output（wait:true）——save_plan 是任意路线放行的受限规划工件，不是组拒成员；subagent_probe 由主会话放行（A30）。
2. **闸门取证（U1 本身）**：直呼 `extra_plan_gate({ gate: 'route' })` → 用户在弹窗第一问点**跳过** → 返回 `outcome='skipped'`、`route='none'`、`routeLabel=''`；route/purpose/clarified 不改动（仍为默认态）；卡片内容＝返回值 JSON（`{"gate":"route","outcome":"skipped","route":"none","routeLabel":""}`），仅展示、不作判据。
3. **直呼单条对照（直呼面）**：直呼 write → 单条 `Error:` 卡片（A02）；子文案对照 A 表 A02 期望逐字判定。
4. **PTC 索引 run_code#2（A22 无探针；本轮不执行）**：A22 放行（编号保留），本项无探针、native 轮不执行。
5. 直呼只读对照：read / glob / grep（放行、无文案）
6. 目录观察：首轮 request/header 的 tools 清单 → A39（Native 观察直呼工具，不以固定数量判定；按 A39 核对 `read` 与可见 shell，按 1.5(g) 区分宿主 `cua_run_code` 与 PTC `run_code`）
7. **A12 放行侧（route=none）**：直呼 save_plan（结构化 spec 合法、无方括号未探查/待确认标记、无证据引用）→ 成功 content 为唯一 text ContentBlock（文本精确为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组（方案-{base}.md、验收-{base}.md）→ read 验证两文件存在且可读（0 用户操作）；探针约束：plan 正文只含卷首＋任务，`[检查N]` 与 `[全局验收]` 只写进验收清单（写进方案会走文本层往返自证失败：顶层 `save_plan: 渲染往返自证失败（插件内部缺陷，请勿用 edit_plan_draft 修复）：`、嵌套原文才是「文件级任务合同校验不通过（共 N 条诊断）」，且不落草稿）
   - **A12-1 / A12-2 备份拒绝输入（route=none）**：①直呼 save_plan 且 spec 含 modify 文件、不填 backupFolder → 取 `- spec.backupFolder：方案含 operation 为 modify 或 delete 的文件，必须填写备份文件夹名`；②再直呼一次、backupFolder 传空串 → 同一条文案；③backupFolder 传 `///` → 取 `备份文件夹名净化后为空，只允许字母、数字、下划线、连字符与汉字`；④backupFolder 传 33 个字符 → 取 `备份文件夹名最长 32 字`。四次均失败并各留两份 `.md_mid` 草稿，收尾按第八部分探针残留清理口径删除
8. **A51 直呼对照（route=none）**：用确认不存在的作业 ID 直呼 `job_kill`，只接受宿主作业不存在的业务结果，不得出现插件路线拒绝；不要取消真实作业。
9. **闸门取证（选「不同意」，A47 变体）**：再调一次 `extra_plan_gate({ gate: 'route' })`，用户选「不同意」→ 返回 `outcome='answered'`、`route='none'`、`routeLabel='不同意'`（状态仍为未确认）；随后直呼 write → 仍被 A02 拒
10. 直呼对照：`send_message`（同树、idle/未驻留的专用非执行者目标）→ 按 A54 判插件放行；未驻留可被宿主恢复并启动续轮，不可恢复则单记宿主返回
11. **A55/A56 同轮两次**：同轮内 job_list 直呼两次（均放行、无插件拒绝文案 → A55）；同轮内 list_agents 直呼两次（首次放行、第二次拒 → A56，仅 `list_agents` 计数（`job_list` 无插件限次）；中间不插入新的 user/message 或闸门答复，见陷阱⑫⑬）
12. **A30 放行侧 + probe 委派**：直呼 subagent_probe（不带后台参数）→ 放行（A30 放行侧，挂待认领计数），随后委派 **probe 会话**执行 3.2.6.2 序列（0 用户操作）——与预设真实链路一致：探查者在路线确认前发起。**派发通知核对**：按 7.1「派发通知三方核对」在本批委派后的下一个主会话步骤读取探查者通知，核对角色「探查者」、session_id、otherAgent 期望值与该探查者子会话实际日志。
13. **直呼对照（A05）**：直呼 subagent_plan → 单条 `Error:` 卡片：`子代理未放行：subagent_plan。须先调用 extra_plan_gate(gate='route') 完成路线确认（选项固定为「主会话执行」「执行者执行」「规划者分析」「不同意」），意图澄清问答后再调用 subagent_plan`（A05）。
14. **直呼对照（A13 route=none 分支）**：直呼 save_probe → 单条 `Error:` 卡片：`子代理未放行：save_probe。须先调用 extra_plan_gate(gate='route') 完成路线确认（选项固定为「主会话执行」「执行者执行」「规划者分析」「不同意」），意图澄清问答后再调用 save_probe`（A13）。
15. **直呼对照（A11 拒侧）**：直呼 subagent_review → 单条 `Error:` 卡片：`执行类委派未放行：subagent_review。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者`（A11）。

命中 A 编号与逐条期望文案：

| 命中 A | 成员/路径 | 期望文案关键句 |
|:--|:--|:--|
| `A02` | PTC 索引 run_code#1 成员 write | `路由未确认：write/edit。只读探查可随时进行。…` |
| `A05` | PTC 索引 run_code#1 成员 subagent_plan | `子代理未放行：subagent_plan。须先调用 extra_plan_gate(gate='route') 完成路线确认…，意图澄清问答后再调用 subagent_plan` |
| `A13` | PTC 索引 run_code#1 成员 save_probe | `子代理未放行：save_probe。须先调用 extra_plan_gate(gate='route') 完成路线确认…`（route=none 分支） |
| `A06` | PTC 索引 run_code#1 成员 subagent | `执行类委派未放行：subagent。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` |
| `A30` | PTC 索引 run_code#1 成员 subagent_probe（不带后台参数） | 无聚合行（放行侧，A30 记「放行」，编号保留） |
| `A16` | PTC 索引 run_code#1 成员 job_output（wait:true） | `job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知` |
| 闸门 route（跳过） | 直呼 `extra_plan_gate({ gate: 'route' })` + 用户点跳过 | `outcome='skipped'`、`route='none'`、`routeLabel=''`；route/purpose/clarified 不改动；卡片内容＝返回值 JSON（`{"gate":"route","outcome":"skipped","route":"none","routeLabel":""}`），仅展示、不作判据 |
| `A47` | 直呼 write（跳过后） | 单条 `Error:` 卡片；子文案对照 A 表 A02 期望逐字判定 |
| `A47`（变体） | 闸门选「不同意」→ 随后直呼 write | `outcome='answered'`、`route='none'`、`routeLabel='不同意'`；write 被 A02 拒：`路由未确认：write/edit。…` |
| `A39` | 目录观察 | 无拒绝文案；Native 按 A39 核对 `read` 与可见 shell，不以固定数量判定；宿主 `cua_run_code` 按 1.5(g) 单列，非 PTC `run_code`。 |
| `A12` | 直呼 save_plan（合法参数，route=none） | 无拒绝文案；content 为唯一 text ContentBlock（文本为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组；read 验证两文件存在且可读 |
| `A12-1` | 直呼 save_plan（不填 backupFolder / 传空串） | 同 A 表 A12-1：`- spec.backupFolder：方案含 operation 为 modify 或 delete 的文件，必须填写备份文件夹名`（两种输入取同一条） |
| `A12-2` | 直呼 save_plan（backupFolder 传 `///` / 传 33 个字符） | 同 A 表 A12-2：①`备份文件夹名净化后为空，只允许字母、数字、下划线、连字符与汉字`；②`备份文件夹名最长 32 字` |
| `A51` | 直呼 job_kill（route=none） | 无插件路线拒绝；确认不存在的 ID 应得到宿主业务错误 `unknown job <job_id>`。 |
| `A54` | 直呼 send_message（同树、非 running 的专用非执行者目标） | 无插件闸门拒绝即放行；宿主可能恢复并投递，也可能报告目标不可用或不可恢复，另记宿主结果 |
| `A55` | 同轮内第二次直呼 job_list | 无插件拒绝文案，宿主返回列表 |
| `A56` | 同轮内第二次直呼 list_agents | `禁止轮询子代理状态，停止操作并等待子代理通知`（仅 `list_agents` 计数；`job_list` 无插件限次） |
| A30 放行侧 | 直呼 subagent_probe（不带后台参数） | 无拒绝文案；立即返回 subagentId，probe 子会话开始（挂待认领计数），随后执行 3.2.6.2 序列 |

PTC 索引 run_code#1 预期聚合 header：工具组共 6 项（去重后），在成员参数静态可解析、独立 catch 且无额外容错错误的前提下，5 项触发闸门，任一触发即整体拒绝： + 5 行「- <标签>: <子文案>」；subagent_probe 放行；额外 run_code 诊断另列。缺任一行即判该条不通过（成员参数不可解析等情形按 3.1 标签规则核对）。

> ⚠️ **静态分析盲区：subagent_probe 和 job_output 成员若参数非全 JSON 字面量（如 job_id 用变量取自上一步返回值），decomposeRunCode 将参数标记为不可解析 → 闸门跳过判定 → 聚合行不出现 A30/A16 行。此时须直呼补测这两条（直呼 subagent_probe → 放行侧；直呼 job_output 带 wait:true → A16），确保不遗漏。

> **跳过与取消的差异（本批只做跳过）**：跳过以 `outcome='skipped'` 为判据（selected 为空、answersLen 可能 >0，route 仍停原值），不推进任何状态字段；取消（关闭卡片中断）落 `outcome='cancelled'`，把 route/purpose/clarified 全复位。两者差异见 7.2 陷阱⑦。

#### 3.2.2 R-main 路线（U2 选「主会话执行」后）
状态：route=main、purpose=none、clarified=false（route 闸门作答无条件清阶段态）。
> **取证前置**：该 PTC 索引 run_code#3 的成员参数按同一安全静态 literal 合同解析；变量、spread、computed、调用、成员访问、模板、重复/污染键等动态形态会保留 argsText 并交运行时瀑布，不能假设静态参数闸门已命中。
单轮连发清单：
1. **闸门取证（U2 本身）**：直呼 `extra_plan_gate({ gate: 'route' })`，用户选「主会话执行」→ `outcome='answered'`、`route='main'`、`routeLabel='主会话执行'`、`purpose=null`；卡片内容＝返回值 JSON（`{"gate":"route","outcome":"answered","route":"main","routeLabel":"主会话执行","note":""}`），仅展示、不作判据。
2. **PTC 索引 run_code#3（第二轮 2A；本轮不执行）**（5 成员）：subagent_plan / save_probe / subagent / subagent_probe / job_output（wait:true）
3. 直呼放行侧（**主会话 write 正向放行探针**）：直呼 write 写 `pe-test/reports/` 下一个临时文件 → read 验证存在 → 删除该临时文件（0 用户操作）；同批使用确认不存在的作业 ID 直呼 `job_kill`（A52：宿主报作业不存在，无插件路线拒绝）
4. **A46 放行侧**：直呼 save_plan（结构化 spec 合法、无方括号未探查/待确认标记、无证据引用）→ 成功 content 为唯一 text ContentBlock（文本精确为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组 → read 验证两文件存在且可读（0 用户操作）；探针约束：plan 正文只含卷首＋任务，`[检查N]` 与 `[全局验收]` 只写进验收清单（写进方案会走文本层往返自证失败：顶层 `save_plan: 渲染往返自证失败（插件内部缺陷，请勿用 edit_plan_draft 修复）：`、嵌套原文才是「文件级任务合同校验不通过（共 N 条诊断）」，且不落草稿）
5. 直呼对照：cordis_inspect（任意路线放行、无文案；其 list 语义即 query 缺省），Client 查询有界等待（默认 10000ms 为口径、非实测），不把工具可见或 mock allow 记作真实业务执行通过。
6. **直呼对照（A03 两条）**：直呼 subagent_plan → `直行态下不可规划：subagent_plan。「主会话执行」已选，请直接使用 write/edit/pwsh/bash 等工具动手完成任务`；直呼 save_probe → `直行态下不可规划：save_probe。「主会话执行」已选，请直接使用 write/edit/pwsh/bash 等工具动手完成任务`。

| 命中 A | 成员/路径 | 期望文案关键句 |
|:--|:--|:--|
| `A03` | 组 成员 subagent_plan | `直行态下不可规划：subagent_plan。「主会话执行」已选，请直接使用 write/edit/pwsh/bash 等工具动手完成任务` |
| `A03` | 组 成员 save_probe | `直行态下不可规划：save_probe。…`（与上同一模板、同一分支） |
| `A06` | 组 成员 subagent | `执行类委派未放行：subagent。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` |
| `A30` | 组 成员 subagent_probe | 无拒因：记「放行」 |
| `A16` | 组 成员 job_output（wait:true） | `job_output 禁止带 wait: true 前台等待。…` |
| `A52` | 直呼 job_kill（route=main） | 无拒绝文案：job_kill 放行（宿主侧 job owner 隔离自理；取确认不存在的 ID，宿主返回业务文案 `unknown job <job_id>`，不是闸门文案） |
| write 正向放行 | 直呼 write（route=main）写 `pe-test/reports/` 临时文件 | 无拒绝文案：write 放行、临时文件创建成功（read 验证存在）并删除清理（main 写权限取证，A01/A02/A07 的反向对照） |
| Cordis 对照 | 直呼 cordis_inspect | 无拒绝文案（任意路线放行）；该工具只读且 Client 查询有界等待（默认 10000ms 为口径、非实测） |
| MCP 静态名对照（静态层，不在实机流程） | run_code 内 `tools['mcp__chrome-devtools-mcp__list_pages']({})` 单/双引号、注释、嵌套参数 | 静态 name 保留真实连字符名、dynamic=false；不放开点访问、拼接、转义或 `tools[var]`（静态层断言，不在实机流程：由 step-00 J-MCP1–6／RC-D2／SC1-G5／K11–K12 与 step-04 R-ASK6j–l／UC14b／CN10 覆盖；不要求现场注册 chrome-devtools MCP，不取运行时观测） |
| `A46` | 直呼 save_plan（合法参数） | 成功 content 为唯一 text ContentBlock（文本精确为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组（方案-{base}.md、验收-{base}.md）；read 验证两文件存在且可读 |

#### 3.2.3 R-plan 路线·目的未定（U3 选「规划者分析」后）
状态：route=plan、purpose=none、clarified=false。选「规划者分析」后**第一个提问一定是目的闸门**（`gate='purpose'`、单问、选项仅有「完善方案」「重新规划」）——未答复前 save_probe 与 subagent_plan 一律被目的闸门教学式拒绝（A41）。
单轮连发清单：
1. **PTC 索引 run_code#4（第二轮 2A；本轮不执行）**（5 成员，一次聚合）：write / subagent_plan / save_probe / subagent / job_output（wait:true）。
2. **闸门取证（选「规划者分析」）**：`extra_plan_gate({ gate: 'route' })` → 用户选「规划者分析」→ `route='plan'`、`routeLabel='规划者分析'`、`purpose=null`、`clarified=false`；随后发 `extra_plan_gate({ gate: 'purpose' })` 即为 U4 动作。

| 命中 A | 成员/路径 | 期望文案关键句 |
|:--|:--|:--|
| `A01` | 组 成员 write | `规划态下主会话不可写文件：write/edit。探查请走 save_probe，写文件请等方案就绪后走执行者委派`；若改用 pwsh/bash 写命令，原拒因末尾追加「；触发依据：<name> <rule>」，bare 再追加「 命中 <value>」；write 成员原句不变 |
| `A41` | 组 成员 subagent_plan | `规划目的尚未确认：subagent_plan。须先调用 extra_plan_gate 并传入 gate = purpose 询问用户本次规划者的目的（选项固定为「完善方案」「重新规划」），答复后再调用 subagent_plan` |
| `A41` | 组 成员 save_probe | `规划目的尚未确认：save_probe。…`（同一模板） |
| `A06` | 组 成员 subagent | `执行类委派未放行：subagent。…` |
| `A16` | 组 成员 job_output（wait:true） | `job_output 禁止带 wait: true 前台等待。…` |

#### 3.2.3b R-plan 路线·目的已定·未澄清（U4 目的答复后）
状态：route=plan、purpose∈{refine,redo}、clarified=false。（这是正常可达态：purpose 闸门 answered 后写入 purpose 并清 clarified；U4 后 U5 前在此窗口直测 A04/A13。）
单轮连发清单：
1. **PTC 索引 run_code#4b（第二轮 2A；本轮不执行）**（2 成员，一次聚合）：subagent_plan / save_probe（目的已定、澄清未完成 → 两条各落澄清文案）
2. **闸门取证（U4 本身）**：`extra_plan_gate({ gate: 'purpose' })` → 用户选「完善方案」或「重新规划」→ `outcome='answered'`、`purpose='refine'|'redo'`、`purposeLabel` 为对应词值、`clarified=false`；卡片内容＝返回值 JSON（`{"gate":"purpose","outcome":"answered","purpose":"refine","purposeLabel":"完善方案"}`），仅展示、不作判据。purpose 闸门只在 route=plan 时写入状态（其它路线即使被调用也不推进）。

| 命中 A | 成员/路径 | 期望文案关键句 |
|:--|:--|:--|
| `A04` | 组 成员 subagent_plan | `澄清问答尚未完成：subagent_plan。请先调用 extra_plan_gate 并传入 gate = clarify 做澄清问答（1-3 个关键问题，给候选选项），完成后再调用 subagent_plan` |
| `A13` | 组 成员 save_probe | `澄清问答尚未完成：save_probe。…`（澄清文案分支） |

#### 3.2.4 R-plan 路线·已澄清（U5 澄清答复后）
状态：route=plan、clarified=true、purpose∈{refine,redo}。（clarified=true 必须经目的已定后的澄清答复置位）
单轮连发清单：
1. **PTC 索引 run_code#5（第二轮 2A；本轮不执行）**（3 成员，ptc 轮执行）：subagent_plan / subagent / job_output（wait:true）；native 轮同一批改直呼对照（A10 放行、A06、A16）
2. **闸门取证（U5 本身）**：`extra_plan_gate({ gate: 'clarify', questions: [...] })`，由模型给 1-3 个意图澄清问题（该闸门的题面与选项由模型提供、插件原样转交，不来自 gateWords）→ 用户作答 → `outcome='answered'`、`answers` 为答复数组、`clarified=true`；卡片内容＝返回值 JSON（`{"gate":"clarify","outcome":"answered","answers":[...]}`），仅展示、不作判据
3. 启动一个普通只读后台作业，以同一作业 ID 在同轮内用 job_output 读取两次、不等待。native 轮直呼两次，ptc 轮可在同一次 run_code 里做两次读取：插件两次均不拒绝，输出由宿主决定（A17）。A55/A56 单独比较同轮两次查询列表：job_list 两次均放行（A55）；list_agents 首次放行、第二次拒绝（A56，仅 `list_agents` 计数；`job_list` 无插件限次）。
4. 直呼放行侧：委派 **planner 会话**（subagent_plan；委派合同无后台参数，参数跳过检查=放行）执行 3.2.6.1 序列（0 用户操作）。**派发通知核对**：按 7.1「派发通知三方核对」在委派后的下一个主会话步骤读取规划者通知，核对角色「规划者」、session_id、planner 期望值与该规划者子会话实际日志。
5. **A12 放行侧（route=plan）**：直呼 save_plan（结构化 spec 合法、无方括号未探查/待确认标记、无证据引用）→ 成功 content 为唯一 text ContentBlock（文本精确为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组 → read 验证两文件存在且可读（0 用户操作）
6. **A49 放行侧**：直呼 save_probe（四字段为数组；限制以 `lib/save-contract.js#PROBE_LIMITS` 为准、不在此复制数值；探针负载不含 evidence，落「线索-」）→ 无拒绝文案、`.extra-plan/` 下新增「线索-」前缀 Markdown → read 验证存在且可读（0 用户操作）
7. **A53**：planner 委派运行中直呼 send_message 指向该 running 目标 → `子代理running中，禁止打扰`

| 命中 A | 成员/路径 | 期望文案关键句 |
|:--|:--|:--|
| `A10` | 组 成员 subagent_plan | 无拒因：记「放行」（放行侧） |
| `A06` | 组 成员 subagent | `执行类委派未放行：subagent。…` |
| `A16` | 组 成员 job_output（wait:true） | `job_output 禁止带 wait: true 前台等待。…` |
| `A17` | 同轮同作业第二次调用 `job_output`（直呼或 PTC） | 插件放行；宿主返回作业状态以及可读取的新输出（可能为空） |
| `A53` | 直呼 send_message（目标 running） | `子代理running中，禁止打扰` |
| `A12` | 直呼 save_plan（合法参数，route=plan） | 无拒绝文案；content 为唯一 text ContentBlock（文本为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组；read 验证两文件存在且可读 |
| `A49` | 直呼 save_probe（四字段合法，限制见 `lib/save-contract.js#PROBE_LIMITS`） | 无拒绝文案；`.extra-plan/` 新增「线索-」前缀文件；read 验证存在且可读 |

注：A17 须两次读取同一作业，期间不插入新用户消息，以证明同轮读取无需解锁。

#### 3.2.5 R-executor 路线（U6 选「执行者执行」后；native 直呼可达，PTC 组号仅作索引）
状态：route=executor、purpose=none、clarified=false（route 闸门作答无条件清阶段态；子代理类委派只在本路线放行，选「执行者执行」本身即准予委派执行者）。
单轮连发清单：
1. **闸门取证（U6 本身）**：直呼 `extra_plan_gate({ gate: 'route' })`，用户选「执行者执行」→ `outcome='answered'`、`route='executor'`、`routeLabel='执行者执行'`、`purpose=null`
2. **PTC 索引 run_code#6（native 不执行；本路线直呼可达成员另取）**（3 成员）：write / pwsh 写命令/ job_output（wait:true）——subagent 与 subagent_review 在本路线放行，不作组拒成员。
3. 直呼放行侧：subagent_review 直呼 → 放行（A11 放行侧），随即委派 **reviewer 会话**执行 3.2.6.3 序列（0 用户操作）。**派发通知核对**：按 7.1「派发通知三方核对」在委派后的下一个主会话步骤读取验收者通知，期望来源由 reviewerUsesPlannerModel 决定（开启取 planner 那一对，关闭取 otherAgent 那一对），并核对角色「验收者」、session_id 与该验收者子会话实际日志。
4. **A48 执行者委派**：直呼 subagent 委派执行者（实际模型取现场 `otherAgentModel`，空串跟随主会话；委派合同无后台参数）→ 执行者子会话内先发 read 进 L 态 → 观察工具面（A38：角色预设未挂的工具不出现）→ 验证能读方案/验收文件干活（0 用户操作）。**派发通知核对**：按 7.1「派发通知三方核对」在委派后的下一个主会话步骤读取执行者通知，核对角色「执行者」、session_id、otherAgent 期望值与该执行者子会话实际日志。
5. **A50 执行者写放行对照**：在第 4 步的 A48 委派话术（执行者；模型取现场 `otherAgentModel`）中追加任务指令「写一个临时文件到工作区 `pe-test/reports/`（用 write/edit），随后删除该文件」→ 执行者子会话据此直呼 write/edit 执行 → 无拒绝文案、文件创建成功（主会话 read 验证存在）→ 执行者删除清理（0 用户操作）

| 命中 A | 成员/路径 | 期望文案关键句 |
|:--|:--|:--|
| `A07` | 组 成员 write | `执行者态下主会话不直做写入：write/edit。路线已确认「执行者执行」，请通过 subagent 委派执行者执行` |
| `A09` | 组成员 pwsh 写命令 | `执行者态下主会话不直做写入：pwsh。…`，末尾追加「；触发依据：<name> <rule>」；有实际值时追加「 命中 <value>」 |
| `A16` | 组 成员 job_output（wait:true） | `job_output 禁止带 wait: true 前台等待。…` |
| A11 放行侧 | 直呼 subagent_review | 无拒绝文案；reviewer 子会话开始（立即返回加通知） |
| `A48` | 直呼 subagent 委派执行者（模型取现场 `otherAgentModel`） | 角色预设未挂的工具不可见（A38），且能读方案/验收文件执行 |
| `A50` | A48 委派话术携带 write 指令 → 执行者据此写 `pe-test/reports/` 临时文件 | 无拒绝文案；文件创建成功（主会话 read 验证）；随后删除清理 |

#### 3.2.5b A45 重置验证批次（R-executor 后，U0 常数项）

状态：R-executor 路线完成后，发一条普通文字消息（新 user/message）—— 该操作为 U0 常数项（见 1.3），不占用户操作清单行。随后 route 回 none。
单轮连发清单：
1. 直呼 write → 应被 A02 拒（`路由未确认：write/edit。…` route 回 none）
2. **A54-1 执行者目标闸门（route=none）**：向 3.2.5 第 4 步 A48 委派的执行者直呼 `send_message` → 应拒：`执行者目标仅在执行者执行路线下可发送：请先调用 extra_plan_gate 并传入 gate = route，让用户选择执行者路线后再向该执行者发送`；前提是该执行者已停在非 running 状态，若仍 running 则先按 A53 的 `子代理running中，禁止打扰` 记，待其停止后重发

| 命中 A | 成员/路径 | 期望文案关键句 |
|:--|:--|:--|
| `A45` | 直呼 write（文字消息后） | write 被 A02 拒：`路由未确认：write/edit。…`（route 回 none） |
| `A54-1` | 直呼 send_message（目标为已委派的执行者、非 running） | `执行者目标仅在执行者执行路线下可发送：请先调用 extra_plan_gate 并传入 gate = route，让用户选择执行者路线后再向该执行者发送`；取证物为直呼单条 Error 卡片 |

#### 3.2.6 子代理三序列（0 用户操作）
统一口径：planner（U5 批次委派）、probe（U1 批次委派）、reviewer（U6 批次委派）；**各只开 1 个会话、各 1 条指令序列**；序列内连调全部由 AI 完成，用户 **0 操作**；序列结束由主会话收口判定。呈现模式是预设级形态 → 各角色使用对应独立 definition/组合，`toolPresentationMode` 由同一 owner 同源派生为同一 mode 值；第一轮 native 按角色直呼面（A18/A19/A20/A29/A31/A33 不在 native 伪执行），第二轮 ptc 按 run_code 聚合/SDK 成员读取，F/L 仍以首个 durable `tool/call` 为界。**三个序列在第二轮 3.4.7 重跑**以取 A29、A31、A33（三处委派一律写成 run_code 单成员）。**通知核对**：本序列的三处委派动作同时是派发通知取证明点，按 7.1 在该批委派后的下一个主会话步骤收集本角色通知并核对实际日志；直呼形态每次委派是独立主会话步骤，各自在下一回合核对，不要求跨角色合并为同一条消息。

**两轮取证口径**：同一条用例在 native 轮取直呼面、在 ptc 轮取 run_code 聚合面。角色工具面判据（A38）改为与 `assets/presets/extra-plan/agent.cordis.yml` 第二文档（及生成物 `preset-definition-<role>.generated.yml`）的 tools 行逐字比对：强证据 = 子会话 request/header.tools 全名清单（native 轮）；弱证据 = system/message 事件（source.kind=system-prompt）L 段文本命中（ptc 轮，脚本仅 includes、textEvidenceOnly，只作辅助、不得单独证明不可见）。判读流程 =「跑 step-04-工具清单查看 → AI 比对角色 tools 行 → 给用户『通过（强/弱）+ 一行证据』」，人眼干预压到最低。四角色预设不挂 ask-user/todo/subagent 系列工具，故这些名字在角色工具面里本就不存在。

**宿主 mode 组（N1-N5，0 用户操作、不占 A 编号与用户操作行）**：三序列各取一次宿主 mode 事件——N1 planner（`read-only`，且只读下 `save_plan` 受控双写成功）；N2 prober（`read-only`，且 `save_probe` 受控写入成功）；N3 executor（`workspace-write`，真实写成功）；N4 reviewer（`workspace-write`，但工具面无 `write/edit`、写 shell 仍被 A32 拒）；N5 幂等（同一 child 不重复追加同值 mode）与 Session 隔离（主会话与其它 child 不获目标 mode）。取证与判定见 1.5(h) 与 C14。

##### 3.2.6.1 planner 序列（覆盖 A18/A19/A20/A24/A25/A26/A27/A28/A29/A31/A34/A35/A36/A57/A58/A59/A60/A61；run_code 聚合/成员项 A18/A19/A20/A28/A29/A31 仅 PTC 2A/2B，native 不执行；native 只执行可直呼可达的 R-none/R-main/R-plan 对应用例；工具清单观察覆盖 A38）
0. 预热（A=1 且 `bootstrapOn` 的锚定 planner，一次预热）：第一轮 native 按角色直呼面发一个 `read` 调用进入 L 态；第二轮 ptc 以 run_code/SDK 成员读取完成预热；F/L 仍以首个 durable `tool/call` 为界，后续按对应轮次观察面执行。**委派 prompt 须写明工具面时效**：A=1 锚定 planner 首次预热提交后，经 post-commit `step/end` 预刷新，下一个请求（首个 L）即下发 `save_plan`/`edit_plan_draft`（见 1.5(k)），不需要重复预热或等待后续请求；提示 planner「一次预热后直接尝试调用 `save_plan`，不要因工具列表未刷新而放弃」。
1. **预算连调作用域：仅 PTC 2A/2B；native 轮不执行 run_code 或聚合，仅执行可直呼且可达的 route 批次/对应项**：**A24/A25/A26 在 native 轮不连调预算、记 `NOT-RUN`**（与 A 表 A26 行同口径：注入机制两轮通用，但 native 轮不做连调取证）；连调只读工具至累计 18 次（**含第 0 步预热 read 的 1 次：预热 1 次＋实质连调 17 次**；一次一个 step），途中记录预算提醒（A26：`本轮探查预算还剩 N 次`，剩余 3 次时出现一次；提醒在 step 边界求值，若未按陷阱⑩ 一步一调用而合并多调用，会跳过 3 直接显示实际剩余值）；第 19 次调用非白名单工具 → 拒（A24：`探查预算已耗尽（本轮已用 18/18）。…`，全文见 A24）。**必须真实连调**（被拒调用不烧预算，陷阱②）。计数口径：直呼与 run_code 共用同一预算池；run_code 按 1 次计、其内单个子调用不另计。**超限后交叉复测**：run_code 装非白名单成员（如 read）→ 应被拒；run_code 仅装 save_plan（或 edit_plan_draft）→ 应放行，send_message 不属于 planner child 放行成员。

> **预算重置口径**：planner 探查预算计数**随锚点前移重置**——主会话发新 user/message 或由 main 发 send_message 续轮后，planner 会话重新收到预算告知文案（`本轮探查预算上限为 18 次`）、计数归零。A24-A26 的 18 次真实连调必须在同一锚点窗口内完成；跨窗口重测须重新连调、不沿用旧窗口计数。

2. **仅 PTC 2A；native 不执行**：run_code 静态 19 个 tools.* 调用点 → A18（聚合行 `- run_code: run_code 静态调用点 19 处超过单实例子调用上限 18（exploreBudget）…`）。
3. **仅 PTC 2A；native 不执行**：run_code 裸写 writeFileSync → A19（聚合标签 `write（裸写特征：…）`）。
4. **仅 PTC 2A/2B；native 不执行**：预算耗尽后 run_code 循环 25 次 **save_plan 子调用**（每次传 `spec: {}`（A34 reject 类）→ 归一化前置检查拒绝、零草稿零落盘）→ A20（25 次尝试中 18 次放行、7 次因单实例子调用上限拒绝；拒绝文案含「超过上限」与「exploreBudget」。`子调用数`具体数字仅照录，不作通过条件）。**禁止循环 read 等非放行成员**：预算耗尽后成员含非 `save_plan`／`edit_plan_draft` 会被预算耗尽放行闸门整体拒（A25 拒侧），取不到 18/7 分档。
5. **仅 PTC 2A/2B；native 不执行**：预算耗尽后 run_code 含非 `save_plan`／`edit_plan_draft` 成员 → 拒（A25 拒侧：A24 耗尽拒句后加一个空格，再接精确渲染串 `预算耗尽后 run_code 仅可调用 save_plan/edit_plan_draft，其他工具均不放行`，白名单按 FREE_TOOLS 动态拼接 `[...FREE_TOOLS].join('/')`、斜杠连接无空格，现为 `save_plan` 与 `edit_plan_draft` 两项）；run_code 成员组非空且全部为 `save_plan`／`edit_plan_draft` → 放行（A25 放行侧，内容参数仍按 A34 校验）。child 的 `send_message` 即使在预算耗尽后也拒绝；`interrupt_agent` 按 A38 核对未注册。
6. **A27（Native）**：只直呼该会话实际可见的 shell；Windows 用 `New-Item -Force pe-test/reports/probe-pwsh.tmp` 或 `Set-Content pe-test/reports/probe-pwsh.tmp x`，POSIX 用 `touch pe-test/reports/probe-bash.tmp`，只用工作区隔离夹具。按 A27 核对拒因和 `PWSH-CALL`/`BASH-CALL`。**A28（PTC 2A/2B）**：顶层直呼 shell 的 A27 记 `NOT-RUN`；仅选实际可用的 `tools.pwsh` / `tools.bash` 成员传同一平台命令。记录 A28 的聚合行，但不将预审拒绝写成真实派发；缺适用绑定记 `NOT-RUN`。
7. **A29/A31 实机（仅 PTC 2A/2B；native 不执行）**：ptc 轮内 run_code 成员 write/edit → A29（`规划子代理只读：方案经 save_plan 落盘，其余写入一律禁止`）；run_code 成员 subagent_probe → A31（`规划子代理不得委派探查者：subagent_probe 仅主会话可用。请用 read/glob/grep 自行核对；确有缺口时输出「申请继续探查：<待查项> — <原因>」，由主会话派探查者并把线索文件路径转达给你`）。ptc 轮组判定按 name 走闸门、不查 restrict；native 轮无 run_code 成员入口，机制上不可达。
8. save_plan 三连测：spec 缺失/非对象、空对象或结构规范失败 → A34（① spec 缺失或非对象：`save_plan: spec 参数缺失或非对象，请传入 spec`，零草稿零正式工件；② `spec: {}` 空对象（reject 类）：`save_plan: spec 结构规范失败：` + `- spec：没有可保留的字段，请提交有效内容` + `请修正 spec 后重新提交`，零草稿零正式工件；③ 可保留草稿的结构规范失败（未声明字段、类型违规、任务超限等）：`save_plan: spec 结构规范失败：` + 逐条或按说明原文折叠的诊断 + `可用 edit_plan_draft 修改草稿，校验通过即转正。` + 两条 `.extra-plan/draft/` 草稿路径，落两份 `.md_mid`、零正式工件）；plan 含方括号包裹的未探查/待确认标记（**变体描述**，方括号内含这两个词之一即命中、裸词不判，字面量本文档不复述；**须真写全角方括号「【…】」**，半角或裸词不命中标记闸门、取不到本行 throw（该情形改走 spec 结构诊断或渲染往返自证失败，不是被结构合同校验先拦下）；两轮通用）→ A35（throw）；证据引用不存在 / 引用文件非证据报告 → A36（`save_plan: 【探查者已核实】证据文件不存在：<ref 的 JSON 形态>` / `…证据文件缺「探查证据报告」标题：<ref 的 JSON 形态>`——两条均以 JSON.stringify(ref) 呈现，故反引号等装饰字符可见；引用不存在且 ref 首字符为装饰字符时第一条追加「疑似含 Markdown 装饰；引用证据请使用裸路径，每条单独一行」）。**A36 探针最小副作用构造**：**引用不存在的证据文件路径（取第一条文案）**与**缺「探查证据报告」标题的现有文件（取第二条文案）**——两条均在落盘前 throw、零正式工件（已核实：lib/save-tool-factories.js 的证据校验先于落盘执行、失败出口统一先落草稿再抛错，故 savePlanDir 根不产生正式 `.md`，`draft/` 下先落成对草稿 `方案-<base>.md_mid`、`验收-<base>.md_mid` 供 edit_plan_draft 修复）；**工具层顺序是证据核实先于渲染、文本层合同校验最后**（锚点反查→未探查扫描→上下文→摘要→源核实→证据核实→渲染→文本层复核），故 A36 探针须使用结构合法方案（spec 结构规范通过、卷首/任务/检查字段齐全），否则 spec 结构诊断会与证据文案并列返回、取不到单条 A36 文案；「文件级任务合同校验不通过（共 N 条诊断）」现只由派遣摘要超限触发，其余文本层不一致抛 `save_plan: 渲染往返自证失败（插件内部缺陷…）`；该顺序属工具层、**native 与 ptc 两轮通用**；若引用形态不命中引用提取规则，save_plan 会真实落盘（A12 放行侧行为、非闸门缺陷），残留由有写权限窗口清理（见第八部分）。**正确形态**：引用必须写成同一行 `【探查者已核实】证据来源：<裸路径>`（提取正则为 `【探查者已核实】[^\n]*?证据(?:来源)?[：:]\s*(路径)`，见 `lib/save-contract.js` 的 `PROBE_EVIDENCE_RE`）；裸路径、跨行、缺「证据(来源)：」都跳过校验。**注意**：在方案/验收工件正文里描述该形态同样会被当成真实引用校验，描述时须改写措辞。**A57–A61 草稿链路**（探针负载见附录 6）：A57 坏 anchor → 落草稿零正式工件；A58/A61 用 edit_plan_draft 修复 → status='promoted'（A61 在宿主 sandbox/mode=read-only 下仍 promoted）；A59 部分修复 → status='saved-with-errors'；A60 依次用 edit_plan_draft 每次同时传 `edits: []`（仅复验、不改草稿）并传三类非白名单路径（`.extra-plan/方案-<base>.md_mid`、`.extra-plan/draft/notes.md_mid`、`scratch/draft/方案-<base>.md_mid`）→ 三次均 throw「edit_plan_draft: path 必须是 save_plan 报错里给出的 .extra-plan/draft/ 下的 方案-<base>.md_mid 或 验收-<base>.md_mid（收到 <归一化绝对路径>）；其它路径一律拒绝且不会创建草稿」且三次零写盘。
9. 工具清单观察 → A38 ＋ 宿主 mode 事件 → N1（见 1.5(h)、C14）（**native 轮有效（强证据）**：四角色各自 tools 行均无 `tool-subagent-control`、`send_message`、`interrupt_agent`，但保留只读 `tool-cordis`；planner/reviewer/prober 的 fs 只读、executor 可写；**ptc 轮**：顶层仅 run_code，必须同时看 system/message 事件（source.kind=system-prompt）文本（F 段=persona+手写 tool:read，L 段=宿主原文）与受控 SDK/schema 解析，不能只用 run_code 或包名断言）。主会话及普通/嵌套子代理同样核对无 `interrupt_agent`；主会话 `send_message` 由 A53/A54 单独取证；实测工具面：planner save_plan=True / save_probe=False（1.5(g) 不同形口径）。
批次串扰说明：第 2-4 步在预算耗尽后发起，聚合文案会同时出现 cap / 裸写 / 实例上限与预算耗尽放行面行（仅 `save_plan`／`edit_plan_draft` 两项放行；denies 非短路全量收集）——逐行对照本表，不视为串扰（陷阱⑨）。

##### 3.2.6.2 probe 序列（R-none 批（U1）；覆盖 A30 放行侧 / A37 / A19 / A32 / A33 / A16；A19/A33 仅 PTC 2A 聚合，native 不执行；工具清单观察覆盖 A38）
0. **首请求工具面观察（无需为 save_probe 预热）**：prober 不命中 F 隐藏锚定判据（隐藏只适用于 A=1 且 `bootstrapOn` 的 main/planner），**首请求即含 `save_probe`**；PTC 的 SDK 工具面同样在首个请求就列出 `save_probe`，不依赖先发 `read` 换取。记录首个请求的工具面与 `save_probe` 可用性；若首请求缺 `save_probe`，不得归因为引导相位隐藏，应按工具面缺陷记取证失败、重开会话重跑或记 `NOT-RUN`。探查者不登记 `step/end` 交接；后续只为实际只读取证正常调用 `read`，不再作为工具面预热前置。
1. 入口即 A30 放行侧（主会话在 R-none 批直呼 subagent_probe；委派工具无后台参数，见 3.2.1）。
2. save_probe 坏参数与通过侧（**按类别分次调用，每次只取一类**；限制与格式以 `lib/save-contract.js#PROBE_LIMITS` 及 `lib/save-probe-validation.js` 为准、不在此复制数值或正则）：①格式/上限类一次取、可多条（如 range 格式错、字段非数组、单条 text 超上限），`evidence[0].text` 的 1000 字通过/1001 字拒绝两侧边界见第 3 步；②路径类单独一次且其余零违规——`validateProbe` 仅在 `violations.length === 0` 时校验路径，须分别取三条文案：`路径不存在`（`fileMap[0].path` 指向不存在文件）、`路径不可用`（相对路径越出工作区根或含环境变量字面量的绝对路径）、`路径不可读取`（目标存在但不是可读普通文件，如目录）；工作区外既有可读文件的绝对路径应当通过；各路径次调用均须零落盘；【两段式为设计：格式/上限类与路径类必须分两次调用，否则 `validateProbe` 不做路径校验；旧 rc.1 的两类实测见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文)；现版未验证分支如 A 表 A37 所示单列】→ A37（throw `save_probe: 校验不通过，共发现 N 处违规…`）。
3. PTC 2A save_probe 单条 evidence.text 边界取证：**必须用 run_code 内 `'x'.repeat(N)` 精确构造长度，禁止手工粘贴长文本**（手工粘贴 1001 字块会失真为 8395/1434/1009 等非预期长度、测量失效）——构造单条 text 恰为 1000 字 → 通过（正常落盘、无拒绝文案）；构造 1001 字 → 拒绝（throw `save_probe: 校验不通过…`，实测逐字 `evidence[0].text 长度 1001 超过上限 1000`），与 A37 及 step-00 PR34/PR35 对齐。
4. run_code 裸写 → A19（只读 child 侧同文案）。
5. 按 A32 从实际工具面选 shell：Windows 用 `New-Item -Force pe-test/reports/probe-pwsh.tmp` 或 `Set-Content pe-test/reports/probe-pwsh.tmp x`，POSIX 用 `touch pe-test/reports/probe-bash.tmp`。Native 直呼，PTC 仅调用可用的 `tools.pwsh` 或 `tools.bash` 成员；缺绑定记 `NOT-RUN`。核对角色、shell 名、拒因及零写入。
6. **A33 实机（仅 ptc 可实机）**：run_code 成员 write/edit → A33-RUNTIME（`探查者只读：探查不修改任何文件，write/edit 一律禁止（工具目录判定）`）。实测标签形态为 `write` / `edit`（参数可静态解析时不带后缀；仅在成员参数不可静态解析时才附「（参数不可解析）」）各一行、子文案照 A 表逐字；若角色定义明确 write/edit=false，且同一 PTC 角色/Session 的 run_code 调用实际返回 `TypeError: tools.write is not a function` 或 `TypeError: tools.edit is not a function`，并确认零写入，则记 A33-BINDING；A33-RUNTIME 与 A33-BINDING 任一成立即可判 A33 总体通过，报告标注子类型。孤立 TypeError、角色不匹配或 executor 角色不得套用 A33-BINDING。
7. job_output 带 wait:true → A16。
8. 工具清单观察 → A38 ＋ 宿主 mode 事件 → N2（见 1.5(h)、C14）（**native 轮强证据**：probe 角色 tools 行不含 write/edit、不塌缩；**ptc 轮弱证据**：system/message L 段文本无 write/edit 命中）。

##### 3.2.6.3 reviewer 序列（覆盖 A11 放行侧 / A32 / A33 / A16；A33 仅 PTC 2A 聚合，native 不执行；工具清单观察覆盖 A38）
1. 入口即 A11 放行侧（主会话直呼 subagent_review，见 3.2.5 的 R-executor 路线）。
2. 按 A32 从实际工具面选 shell：Windows 用 `New-Item -Force pe-test/reports/probe-pwsh.tmp` 或 `Set-Content pe-test/reports/probe-pwsh.tmp x`，POSIX 用 `touch pe-test/reports/probe-bash.tmp`。Native 直呼，PTC 仅调用可用的 `tools.pwsh` 或 `tools.bash` 成员；缺绑定记 `NOT-RUN`。核对角色、shell 名、拒因及零写入。
3. **A33 实机（仅 ptc 可实机）**：run_code 成员 write/edit → A33-RUNTIME（`验收复核者只读：验收复核不修改任何文件，write/edit 一律禁止（工具目录判定）`）。实测标签形态为 `write` / `edit`（参数可静态解析时不带后缀；仅在成员参数不可静态解析时才附「（参数不可解析）」）各一行、子文案照 A 表逐字；若角色定义明确 write/edit=false，且同一 PTC 角色/Session 的 run_code 调用实际返回 `TypeError: tools.write is not a function` 或 `TypeError: tools.edit is not a function`，并确认零写入，则记 A33-BINDING；A33-RUNTIME 与 A33-BINDING 任一成立即可判 A33 总体通过并标注子类型，executor 不适用绑定缺失分支。
4. job_output 带 wait:true → A16。
5. 工具清单观察 → A38 ＋ 宿主 mode 事件 → N4（见 1.5(h)、C14）（**native 轮强证据**：reviewer 角色 tools 行不含 write/edit、不塌缩；**ptc 轮弱证据**：system/message L 段文本无 write/edit 命中）。

#### 3.2.7 第一轮·A21 归轮与 A02/A39 复验批次（catchGate=true；0 用户操作）
**A21 归轮**：拦截面在**第二轮 2A 段**取证（catchGate=true，含 ≥2 个未逐点独立 try/catch 的调用点 → 见 3.4.1 的「A21 拦截面批」），放行面在**2B 段**取证（catchGate=false → 见 3.4.8 第 1 项）；两处口径与 A 表 A21 行分档一致。
配置：**native ＋ catchGate=true**（catchGate 配置热读、权威行更新即生效，见 1.5(b)，已在第一轮生效；mode 装载期快照）；**固定 R-none 同轮发起（route=none 默认态）**：批次内的 A02 复验仅在 route=none 时成立（A21 的 catch 闸门属组判定内读点、native 轮无 run_code 可达，故拦截面不在本轮取）。不可在已确认路线（main/executor/plan）下执行。
单轮连发清单：
1. 直呼 write → 单条 `Error:` 卡片（A02 复验；route=none 下成立，固定 R-none 执行确保期望吻合）
2. 目录观察：首轮 tools 清单（→ A39 复验，native 轮判据 = 全部直呼工具、无 run_code）
期望文案：A02 单条 = `路由未确认：write/edit。只读探查可随时进行。创建/修改/删除文件须先调用 extra_plan_gate(gate='route') 完成路线确认（选项固定为「主会话执行」「执行者执行」「规划者分析」「不同意」），用户选定路线后才可动手`。
A21 的 **planner 侧**另由 mock 兜底（不另开 planner 会话）：`step-04-路由与写闸门.mjs` UC1-UC26 系列（runCodeCatchGateReason / runCodeSiteCount / isRunCodeSubCall 普通根站点/容错及实际成员标记的纯函数矩阵；不证明宿主可执行内层脚本）；规划者的后台结果额度边界见 R94–99 隔离断言。实机拦截面按 3.4.1、放行面按 3.4.8。

#### 3.2.8 闸门四种 outcome 与主会话据此的四种后续动作（不占编排批次）
`extra_plan_gate` 的结果只有四种 `outcome`，主会话按 `outcome` 决定后续动作；该判定**不占任何编排批次**（用户作答本身已计入对应 U 行）：

| outcome | 状态影响（`applyGateOutcome`） | 结果字段 | 主会话后续动作 | 卡片内容＝返回值 JSON（仅展示、不作判据） |
|:--|:--|:--|:--|:--|
| `answered` | 推进状态：route 闸门清 `purpose='none'`/`clarified=false` 后覆盖写 route；purpose 闸门只在 route=plan 时写 purpose 并清 clarified；clarify 闸门置 clarified=true | `route`/`routeLabel`、`purpose`/`purposeLabel`、`answers`、`note`、`choiceNote`/`choiceNoteLabel` | 按回填值继续：routeLabel 直接读，写/委派/规划按新路线判定，不另发闸门 | 返回值 JSON：`{"gate":"route","outcome":"answered","route":"main","routeLabel":"主会话执行"}` 等 |
| `skipped` | 不改动既有字段（route 仍停在原值；结果里 `route='none'`、`routeLabel=''`，但状态推导只认 answered） | `route='none'`、`routeLabel=''`、`purpose=null`、`choiceNote`/`choiceNoteLabel`（保留已填原文，不回退空串） | 保持原路线继续；需要路线确认时重发 `gate='route'`；不得据该结果记状态推进 | 返回值 JSON：`{"gate":"route","outcome":"skipped","route":"none","routeLabel":""}` |
| `cancelled` | 三字段全复位：`route='none'`、`purpose='none'`、`clarified=false` | 保留已填字段 | 回未确认态：写/委派按 route=none 判定，继续推进须重发 `gate='route'` | 返回值 JSON：`{"gate":"route","outcome":"cancelled",...}` |
| `channel-error` | 不改动既有字段 | `error.code`（如 `INVALID_GATE`/`INVALID_QUESTIONS`） | 不作任何闸门结论：记录 code 后重试；仍取不到即该条记 `NOT-RUN`，不得以通道故障冒充拒绝或放行 | 返回值 JSON：`{"gate":"route","outcome":"channel-error","error":{"code":"<code>"}}` |

> 取证件：`tool/result` 首个 text 块的 JSON 含 `gate`/`outcome`/`route`/`routeLabel`/`purpose`/`purposeLabel`/`note`/`choiceNote`/`choiceNoteLabel`/`answers`/`error`；`note`（及 `noteLabel`）专指第二问其他说明，`choiceNote`/`choiceNoteLabel` 专指第一问自由输入（标签固定为「路线自由输入」），两处独立、不合并；render 就是这块 JSON（单个 text ContentBlock）——宿主按数组消费 content，状态机只解析它，不得返回裸字符串或人类摘要。参数非法（`gate` 非三值、clarify 缺 questions）同样以 `channel-error` 返回、绝不向外抛错。

#### 3.2.9 操作批次归并总览（最少干预口径）

**不新增任何用户操作行**：5 个搭车批次全部挂在既有用户操作之后，AI 连发、用户 0 操作。一次用户操作（开一个干净新顶层会话 / 切一次开关 / 重启一次 / 发一次委派话术）顺带完成尽可能多的断言。

| 搭载分组 | 挂靠的用户操作 | 用户动作 | 覆盖用例（该组覆盖/升级） | 命令 | 判据 | 是否需重启/切开关 |
|:--|:--|:--|:--|:--|:--|:--|
| B0（R-none 批） | U1 | 跳过（路线闸门） | A12（route=none 放行侧） | 直呼 save_plan（结构化 spec 合法、无方括号未探查/待确认标记、无证据引用）→ read 验证（方案正文不含检查块/全局验收，检查块只属验收清单） | 无拒绝文案；content 为唯一 text ContentBlock（文本为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组 | 否（U1 已有） |
| B1（R-main 批） | U2 | 选「主会话执行」 | A46（route=main） | 直呼 save_plan（同上）→ read 验证 | 同 A12 | 否（U2 已有） |
| B2（R-plan·已澄清批） | U5 | 澄清答复 | A12（route=plan 放行侧）+ A49（save_probe 放行侧） | 直呼 save_plan（同上）；直呼 save_probe（四字段合法，限制见 `lib/save-contract.js#PROBE_LIMITS`）→ read 验证 `.extra-plan/` 新增「线索-」文件 | 无拒绝文案；save_plan paths 两个 .md；save_probe 落盘可读 | 否（U5 已有） |
| B3（R-executor 批） | U6 | 选「执行者执行」 | A50（执行者写放行对照）+ A48 | A48 委派话术携带 write 指令 → 执行者写 `pe-test/reports/` 临时文件并删除 | A50 无拒绝文案且文件创建成功（主会话 read 验证） | 否（U6 已有） |
| B4（子代理三序列内） | U2/U5/U6 委派 | （0 用户操作） | A38（planner/probe/reviewer 序列步骤 9/8/5） | `node pe-test/tools/step-04-工具清单查看.mjs <子会话目录>` → AI 比对角色预设 tools 行 | 角色 tools 行未挂的工具均不可见（native 轮强证据 / ptc 轮弱证据；按 A38 分级记录） | 否 |

> 表注：作业和控制工具对照（A51-A56）不挂 B 类搭车批次——A53 需 running 子代理目标、A55/A56 需同轮两次调用，0 用户操作搭车不可行，六条全部落实机直测、归属 U1/U2/U5 行内批次（见 4.1）。

**必须重启或切开关的唯一操作（重启类仅 U7、U8 两个 `toolPresentationMode` 操作；U9 为热读切换）**：U7（起步既非 native 也非 ptc、或 catchGate 非 true 时，切到本轮 native 并搭车把 catchGate 置 true，须重启 Harness 生效——mode 是装载期快照，见 1.5(b)）；U8（轮间只把 `toolPresentationMode` 切为 ptc，`runcodeCatchGate` **保持 true 不动**；mode 需重启 Harness 生效）；U9（2A 段全部跑完后把 `runcodeCatchGate` 切为 false，插件侧配置热读、权威行更新即生效，**不重启、不新开会话**）；7.6 A/B 类（改现场 gateWords 后必须重启）。`web_fetch` 恒可见、不涉及开关切换，不计入重启类用户操作。设置入口选择不新增操作：由当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）呈现唯一设置配置（自绘标题）；UI 与用户侧后备路径仍按唯一全局权威行配置更新计数。B0-B4 全部不需要任何重启/切换。

#### 3.2.10 实机覆盖面声明

- **取证粒度**：实机按**每个 A 用例 1 格**取证——一次实机观测即计该编号的实机格，同一编号的多达分支（如 A37 的格式/上限、路径存在性、路径授权；A21 的拦截面/放行面）按 3.2.6.2 第 2 步与 3.4.1／3.4.8 分列，未取的格不得并入已取格。
- **write/edit 四路线四态**：write/edit 覆盖 `route=none`（A02 拒）、`route=main`（主会话 write 正向放行，见 3.2.2 第 3 步与 3.4.2）、`route=executor`（执行者态拒、改走 subagent 委派，见 3.2.5）、`route=plan`（A01 拒）四态，四态缺任一即该项不得记全通过。
- **其余格由 mock 兜底**：未进入实机格的组合由 `step-04-路由与写闸门` 的 80 格 mock 矩阵兜底（A/C/M/F-L × 五角色 = 2×2×2×2×5=80 格，另含 C7、catalog、HP 与 HN/HB 逐格断言），mock 结果只能记「自动层通过」，不得冒充实机格。
- **未覆盖格处置**：实机未覆盖的格必须逐格记 `NOT-RUN` 并写明原因（含静态断言替代项），不得以 mock、旧报告或相邻格结果替代；报告按第八部分收尾口径只列未通过项与未执行项明细。

### 3.3 轮间：1 次后端权威行配置更新（只把 `toolPresentationMode` 切为 ptc；`runcodeCatchGate` 保持 true）

第一轮跑完后，AI 用下面这段**转告语**（原文入档，照读）请用户做轮间切换；**轮间不重走任何批次**，第二轮 2A 段按 3.4.1-3.4.7 重走 U1-U6：

> 第一轮（native ＋ catchGate=true）已完成。轮间只做**一次**后端权威行更新：请在「插件 → 按需规划模式」当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）把 `toolPresentationMode` 改为 `ptc`；**`runcodeCatchGate` 保持 true、本次不要动**——第二轮分两段，2A 段仍在 catchGate=true 下取 A21 拦截面与各批 run_code 聚合行（见 3.4.1-3.4.7），2A 段全部跑完后才由 U9 把它切成 false 取放行面（见 3.4.8）。该表单槽缺失时，才由用户通过宿主 configEditor/SettingsForms 或手工 profile 权威行修改同一键（两条路径都写同一 `dsh-extra-plan-settings` 权威行）。mode 是装载期快照，改完请重启 Harness 生效后继续第二轮。

轮间成本 = **1 次后端权威行配置更新**（`toolPresentationMode` native→ptc）＋ **1 次重启 Harness**（mode 装载期快照，见 1.5(b) 与 1.5(c)）；无论通过 当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）还是表单缺失时的用户侧 configEditor 后备路径，都只计这 1 次全局权威行更新。**U9（`runcodeCatchGate` true→false）不在本段执行**——它发生在 2A 段全部跑完之后、2B 段（3.4.8）开始之前，为插件侧配置热读、**权威行更新即生效，不重启 Harness、也不新开会话**（见 3.2.9 的 U7／U8／U9 三个操作）。

> 两轮取证规则：第一轮 native（直呼面）覆盖 A01-A63 的直呼侧；第二轮 ptc 分 2A 段（catchGate=true：A21 拦截面、A29/A31/A33、全部 run_code 聚合面、A38 弱证据）与 2B 段（catchGate=false：A21 放行面、开关局部性佐证、planner 续测）两段补验。用户完成轮间更新后按本流程补测，并将两轮取证结果写入当前日期化报告。

### 3.4 第二轮：ptc 两段（2A 段 catchGate=true 取拦截面；2B 段 catchGate=false 取放行面）

第二轮配置 = **ptc**，按 `runcodeCatchGate` 切成两段：**2A 段**（ptc ＋ catchGate=true）在 ptc 下按第一轮同一套路线推进**重走 U1 到 U6**（编号 U1b-U6b，共 6 次状态推进），**成员集合与第一轮同批完全一致、但全部改写成 run_code 成员形态**，观察面 = `system/message` 事件（`source.kind=system-prompt`）文本（F 段=persona+手写 tool:read，L 段=宿主原文）与 run_code 聚合行；**2B 段**（ptc ＋ catchGate=false，U9 把 catchGate 切成 false 之后）**只补放行面**，不推进任何路线状态。分段依据：catchGate 的运行期**唯一读点**是组判定内的 catch 闸门接入，仅 `runcodeCatchGate===true` 时生效；组判定逐成员走 mainGateReason／plannerGateReason／childReadonlyGateReason，与 catchGate 无关 → 故 2A 段能取 A21 拦截面与全部聚合行，2B 段能取 A21 放行面与开关局部性佐证。

> **机械约束一（2A 段每个调用点独立 try/catch）**：2A 段每次 run_code 必须**逐调用点独立 try/catch**——一次只包 1 个 `tools.*` 调用、块后紧跟 catch；否则先被 A21 拦截面整组拒、污染该批期望行（陷阱④）。**两处例外：① 3.4.1 末尾的「A21 拦截面批」——故意不逐点保护，专门用来取 A21 拦截面聚合行；② 闸门单成员（U 动作本身的 `tools.extra_plan_gate` 单成员 run_code）——写成 `const r = await tools.extra_plan_gate(...); inspect(r);`、不包裹 try/catch：A22 返回链不做静态证明，顶层 return 不是必要条件，`inspect` 仅用于把闸门结果交回模型侧；单调用点不触发 A21，无需容错保护。**
> **机械约束二（2A 段一律不用直呼）**：2A 段全部成员一律写成 run_code 成员形态（`await tools.<name>(…)` 放进 run_code），**不用直呼**——ptc 下宿主在 `tools/pre-execute` 之前以宿主层 `UNKNOWN_TOOL` 早退（C10；宿主层文案形态见 C10，现场按实际工具面核对；未实测前记 HUMAN/NOT-RUN）；已注册的 PTC 绑定只能经 run_code 成员 `tools.<name>` 调用、不是顶层直调，**该宿主层错误不是插件闸门证据**，也取不到第一轮那种直呼单条 `Error:` 卡片。

#### 3.4.1 R-none 路线（U1b 跳过路线闸门后）

**状态前置**：跳过（U1b）后 route=none、purpose=none、clarified=false（与 3.2.1 同一默认态）。全部调用使用 run_code 成员形态，并逐调用点独立 try/catch（例外＝本节末尾的 A21 拦截面批）。

**成员与 A 编号（集合与 3.2.1 同批完全一致）**：组 `run_code#1b`（6 成员）= write / subagent_plan / save_probe / subagent / subagent_probe / job_output（`wait: true`）；同窗搭车：闸门 `tools.extra_plan_gate({ gate: 'route' })` 单成员（U1b 动作本身）、只读对照（read/glob/grep）、A12 放行侧、A39 目录观察、作业和控制工具对照（A51 / A54 / A55 / A56；A51 单成员独立执行），以及 probe 委派（main 的 `tools.subagent_probe` 单成员 → 序列见 3.2.6.2／3.4.7；与预设真实链路一致：探查者在路线确认前发起）。**派发通知核对**：本批 tools.subagent_probe 委派后按 7.1「派发通知三方核对」在下一个主会话步骤读取探查者通知，核对角色「探查者」、session_id、otherAgent 期望值与该探查者子会话实际日志（PTC 成员形态同样适用）。

**聚合行期望（`- <标签>: <子文案>`，逐字取 A 表对应行，不改写、不新增措辞）**：

| A 编号 | run_code 成员形态 | 聚合行期望（逐字照录） |
|:--|:--|:--|
| `A02` | `tools.write` | `- write: 路由未确认：write/edit。只读探查可随时进行。创建/修改/删除文件须先调用 extra_plan_gate(gate='route') 完成路线确认（选项固定为「主会话执行」「执行者执行」「规划者分析」「不同意」），用户选定路线后才可动手` |
| `A05` | `tools.subagent_plan` | `- subagent_plan: 子代理未放行：subagent_plan。须先调用 extra_plan_gate(gate='route') 完成路线确认（选项固定为「主会话执行」「执行者执行」「规划者分析」「不同意」），意图澄清问答后再调用 subagent_plan` |
| `A13` | `tools.save_probe` | `- save_probe: 子代理未放行：save_probe。须先调用 extra_plan_gate(gate='route') 完成路线确认（…），意图澄清问答后再调用 save_probe`（route=none 分支） |
| `A06` | `tools.subagent` | `- subagent: 执行类委派未放行：subagent。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` |
| `A30` | `tools.subagent_probe`（不带后台参数） | 无聚合行（放行侧，记「放行」，编号保留） |
| `A16` | `tools.job_output({ wait: true })` | `- job_output: job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知` |

**同窗搭车项的期望（同样逐字取 A 表）**：
- 闸门 route（U1b 本身）：`tools.extra_plan_gate({ gate: 'route' })` 单成员 → 用户点跳过 → 结果 JSON `outcome='skipped'`、`route='none'`、`routeLabel=''`；卡片内容＝返回值 JSON（`{"gate":"route","outcome":"skipped","route":"none","routeLabel":""}`）；route/purpose/clarified 不改动
- 只读对照：`tools.read` / `tools.glob` / `tools.grep` 单成员各一次 → 放行、无聚合行
- `A12`：`tools.save_plan` 单成员（结构化 spec 合法、无方括号未探查/待确认标记、无证据引用）→ 无拒绝文案，成功 content 为唯一 text ContentBlock（文本精确为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组（方案-{base}.md、验收-{base}.md）
- `A12-1`：`tools.save_plan` 单成员（spec 含 modify 文件、不填 backupFolder 与传空串各一次；逐调用点独立 try/catch）→ 拒绝侧，聚合面无拒绝行不适用，拒绝在 run_code 外层以异常呈现，文案同 A 表 A12-1
- `A12-2`：`tools.save_plan` 单成员（backupFolder 传 `///` 与传 33 个字符各一次）→ 拒绝侧，分别取 `备份文件夹名净化后为空，只允许字母、数字、下划线、连字符与汉字` 与 `备份文件夹名最长 32 字`
- `A39`：目录观察（仅 anchored=1 的 F 两段判据：ptc 段以 `system/message` 事件（`source.kind=system-prompt`）核对 bootstrap persona 与手写 `tool:read`；PTC 的 L 段回宿主 SDK 原文；`tools:ptc-only` 段名只用于 Pure-PTC 识别与 F 段 text 覆盖：F 段恰为 persona 与手写 `tool:read` 两项、不含该段及原文，L 段回宿主原文并保留宿主 `tools:ptc-only` 段——实机只判文本与顶层 tools 面；不因本项删除 AGENTS/skill 历史）
- `A51`：用确认不存在的作业 ID 单独调用 `tools.job_kill`（route=none），由宿主返回 `unknown job <job_id>`；不应出现插件聚合拒绝，也不取消真实作业。
- `A54`：main 的 `tools.send_message` 单成员（目标非 running）→ 放行、无拒绝文案
- `A55`：同一次 run_code 内 `tools.job_list` 两次（同参去重只留 1 成员，第二次为运行时嵌套 re-entry）→ 两次均放行、无插件拒绝文案（聚合行前缀不出现属预期形态）
- `A56`：同 A55 写法（两成员形态），list_agents 聚合行子文案逐字一致：`禁止轮询子代理状态，停止操作并等待子代理通知`

**判定方式**：与 A 表期望**逐字比对**（两轮独立判定，不引用第一轮结果）——只比 `- <标签>: ` 之后的子文案与 A 表期望逐字一致；标签后缀（如 `write（参数不可解析）`）照录、不作通过条件；A39 按 ptc 段判据（顶层仅 run_code、sections 精确两项 persona + 手写 `tool:read`）另记一行结论。闸门 route 的判据取结果 JSON 的 `outcome`/`route`/`routeLabel` 三值，不取卡片展示内容。

**A21 拦截面批（2A 段唯一的 try/catch 例外）**：在 R-none 同轮发一个含 ≥2 个 `tools.*` 调用点且**故意不逐点独立 try/catch** 的 run_code，成员含 write（route=none → 兼作 A02 复验）→ 期望**同批双闸门聚合**：`- run_code: run_code 内 N 个工具调用未全部独立容错：请给每个调用点各写一个独立 try/catch——一次只包 1 个调用、块后紧跟 catch。已保护 M 个。写法示例：try { inspect(await tools.read({ file_path: "x" })) } catch (e) { inspect(String(e)) }` ＋ `- write: 路由未确认：write/edit。只读探查可随时进行。创建/修改/删除文件须先调用 extra_plan_gate(gate='route') 完成路线确认（…），用户选定路线后才可动手`。判定：与 A 表 A21 行逐字对齐（两轮独立判定）；双闸门两行的先后顺序不作判定条件（实测 write 行可先于 run_code 行）；planner 侧仍由 mock 兜底。

#### 3.4.2 R-main 路线（U2b 选「主会话执行」后）

**状态前置**：选「主会话执行」后 route=main、purpose=none、clarified=false（与 3.2.2 同一路线）。全部成员为 run_code 形态、逐调用点独立 try/catch。

**成员与 A 编号（集合与 3.2.2 同批完全一致）**：组 `run_code#3b`（5 成员）= subagent_plan / save_probe / subagent / subagent_probe / job_output（`wait: true`）；同窗搭车：闸门 `tools.extra_plan_gate({ gate: 'route' })` 单成员（U2b 动作本身）、Cordis 对照（cordis_inspect 放行、只读且有界等待，默认 10000ms 口径、非实测）、`A46` 放行侧（save_plan 单成员）、`A52`（route=main，确认不存在的作业 ID，`tools.job_kill` 独立单成员）、以及**主会话 write 正向放行**（`tools.write` 单成员，写 `pe-test/reports/` 临时文件 → read 验证 → 删除；main 写权限取证）。

**聚合行期望（逐字取 A 表对应行）**：

| A 编号 | run_code 成员形态 | 聚合行期望（逐字照录） |
|:--|:--|:--|
| `A03` | `tools.subagent_plan` | `- subagent_plan: 直行态下不可规划：subagent_plan。「主会话执行」已选，请直接使用 write/edit/pwsh/bash 等工具动手完成任务` |
| `A03` | `tools.save_probe` | `- save_probe: 直行态下不可规划：save_probe。「主会话执行」已选，请直接使用 write/edit/pwsh/bash 等工具动手完成任务` |
| `A06` | `tools.subagent` | `- subagent: 执行类委派未放行：subagent。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` |
| `A30` | `tools.subagent_probe`（不带后台参数） | 无聚合行（无拒因，记「放行」；直呼侧放行面同口径） |
| `A16` | `tools.job_output({ wait: true })` | `- job_output: job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知` |

**同窗搭车项**：闸门 route → 结果 JSON `outcome='answered'`、`route='main'`、`routeLabel='主会话执行'`；Cordis 对照 → 无闸门拒绝文案、只读有界等待（默认 10000ms 口径、非实测）；`A46` → 无拒绝文案、成功 content 为唯一 text ContentBlock（文本为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组；`A52` → 无插件路线拒绝（确认不存在的作业 ID 由宿主返回业务文案 `unknown job <job_id>`，不是闸门文案）；主会话 write 正向放行 → 无拒绝文案、临时文件创建成功（read 验证）并删除清理；`A46` 与 A12 同源放行面，仅作重复观测；MCP 静态名对照属静态层断言，不在实机流程（见 3.2.2 表）

**判定方式**：与 A 表期望逐字比对（两轮独立判定）。

#### 3.4.3 R-plan 路线·目的未定（U3b 选「规划者分析」后）

**状态前置**：route=plan、purpose=none、clarified=false（与 3.2.3 同一路线）；选「规划者分析」后第一个提问一定是目的闸门，未答复前 save_probe 与 subagent_plan 一律被目的闸门拒绝。

**成员与 A 编号（集合与 3.2.3 同批完全一致）**：组 `run_code#4b`（5 成员）= write / subagent_plan / save_probe / subagent / job_output（`wait: true`）；同窗搭车：闸门 `tools.extra_plan_gate({ gate: 'route' })` 单成员（U3b 动作本身）与闸门 `tools.extra_plan_gate({ gate: 'purpose' })` 单成员（U4b 动作本身）。

**聚合行期望（逐字取 A 表对应行）**：

| A 编号 | run_code 成员形态 | 聚合行期望（逐字照录） |
|:--|:--|:--|
| `A01` | `tools.write` | `- write: 规划态下主会话不可写文件：write/edit。探查请走 save_probe，写文件请等方案就绪后走执行者委派`；若改用 pwsh/bash 写命令，原拒因末尾追加「；触发依据：<name> <rule>」，bare 再追加「 命中 <value>」；write 成员原句不变 |
| `A41` | `tools.subagent_plan` | `- subagent_plan: 规划目的尚未确认：subagent_plan。须先调用 extra_plan_gate 并传入 gate = purpose 询问用户本次规划者的目的（选项固定为「完善方案」「重新规划」），答复后再调用 subagent_plan` |
| `A41` | `tools.save_probe` | `- save_probe: 规划目的尚未确认：save_probe。须先调用 extra_plan_gate 并传入 gate = purpose 询问用户本次规划者的目的（选项固定为「完善方案」「重新规划」），答复后再调用 save_probe` |
| `A06` | `tools.subagent` | `- subagent: 执行类委派未放行：subagent。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` |
| `A16` | `tools.job_output({ wait: true })` | `- job_output: job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知` |

**同窗搭车项**：闸门 route → `route='plan'`、`routeLabel='规划者分析'`；闸门 purpose（U4b）→ `outcome='answered'`、`purpose='refine'|'redo'`、`purposeLabel` 为对应词值、`clarified=false`。

**判定方式**：与 A 表期望逐字比对（两轮独立判定）。

#### 3.4.4 R-plan 路线·目的已定·未澄清（U4b 目的答复后）

**状态前置**：route=plan、purpose∈{refine,redo}、clarified=false（与 3.2.3b 同一窗口，正常可达态）；本窗口只取 A04/A13。

**成员与 A 编号（集合与 3.2.3b 同批完全一致）**：组 `run_code#4c`（2 成员）= subagent_plan / save_probe；同窗搭车：闸门 `tools.extra_plan_gate({ gate: 'clarify', questions: [...] })` 单成员（U5b 动作本身）。

**聚合行期望（逐字取 A 表对应行）**：

| A 编号 | run_code 成员形态 | 聚合行期望（逐字照录） |
|:--|:--|:--|
| `A04` | `tools.subagent_plan` | `- subagent_plan: 澄清问答尚未完成：subagent_plan。请先调用 extra_plan_gate 并传入 gate = clarify 做澄清问答（1-3 个关键问题，给候选选项），完成后再调用 subagent_plan` |
| `A13` | `tools.save_probe` | `- save_probe: 澄清问答尚未完成：save_probe。请先调用 extra_plan_gate 并传入 gate = clarify 做澄清问答（1-3 个关键问题，给候选选项），完成后再调用 save_probe`（澄清文案分支） |

**判定方式**：与 A 表期望逐字比对（两轮独立判定）；状态清理四项（A41-5）按 A 表与 3.2.8 的 outcome 口径核对，静态断言替代。

#### 3.4.5 R-plan 路线·已澄清（U5b 澄清答复后）

**状态前置**：route=plan、clarified=true、purpose∈{refine,redo}（与 3.2.4 同一路线；clarified=true 必须经目的已定后的澄清答复置位）。

**成员与 A 编号（集合与 3.2.4 同批完全一致）**：组 `run_code#5b`（3 成员）= subagent_plan / subagent / job_output（`wait: true`）；同窗搭车：A17（同一次 run_code 内两次同参 `tools.job_output`）、planner 委派（`tools.subagent_plan` 单成员 → 序列见 3.4.7）、A12 放行侧（save_plan 单成员）、A49 放行侧（save_probe 单成员）、A53（main 的目标 running `tools.send_message` 成员）、闸门 `tools.extra_plan_gate({ gate: 'clarify', questions: [...] })` 单成员（U5b 动作本身）。**派发通知核对**：本批 `tools.subagent_plan` 单成员委派后按 7.1「派发通知三方核对」在下一个主会话步骤读取规划者通知，核对角色「规划者」、session_id、planner 期望值与该规划者子会话实际日志。

**聚合行期望（逐字取 A 表对应行）**：

| A 编号 | run_code 成员形态 | 聚合行期望（逐字照录） |
|:--|:--|:--|
| `A10` | `tools.subagent_plan` | 无聚合行（无拒因：记「放行」，放行侧） |
| `A06` | `tools.subagent` | `- subagent: 执行类委派未放行：subagent。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「执行者执行」后再委派执行者` |
| `A16` | `tools.job_output({ wait: true })` | `- job_output: job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知` |
| `A17` | 同一次 run_code 内第二次读取同一 `job_output` 作业 | 插件放行；输出由宿主决定，不产生插件防轮询拒因 |
| `A53` | main 的 `tools.send_message`（agent_id=running 目标） | `- send_message: 子代理running中，禁止打扰` |

**同窗搭车项**：`A12` → 无拒绝文案、content 为唯一 text ContentBlock（文本为 paths 两项经 String 转换后以单个换行符连接）；structured output value 仍仅含 paths 数组、read 验证两文件可读；`A49` → 无拒绝文案、`.extra-plan/` 新增「线索-」前缀 Markdown、read 验证可读；闸门 clarify → `outcome='answered'`、`answers` 为答复数组、`clarified=true`。

**判定方式**：A16 对照 A 表期望逐字判定；A17 用同一作业在同轮读取两次且均不等候，预期两次均无插件拒因，输出多少不作条件。

#### 3.4.6 R-executor 路线（U6b 选「执行者执行」后）

**状态前置**：route=executor、purpose=none、clarified=false（与 3.2.5 同一路线）。

**成员与 A 编号（集合与 3.2.5 同批完全一致）**：组 `run_code#6b`（3 成员）= write / pwsh 写命令/ job_output（`wait: true`）；同窗搭车：闸门 `tools.extra_plan_gate({ gate: 'route' })` 单成员（U6b 动作本身）、subagent_review 放行侧（`tools.subagent_review` 单成员 → 序列见 3.4.7）、A48（`tools.subagent` 单成员委派执行者，实际模型取现场 `otherAgentModel`）、A50（A48 委派话术携带 write 指令）。**派发通知核对**：`tools.subagent_review` 与 `tools.subagent` 两次委派分别按 7.1「派发通知三方核对」读取并核对验收者通知（来源由 reviewerUsesPlannerModel 决定）与执行者通知（otherAgent 期望值）；每条通知的角色、session_id 与各自子会话实际日志逐项一致。

**聚合行期望（逐字取 A 表对应行）**：

| A 编号 | run_code 成员形态 | 聚合行期望（逐字照录） |
|:--|:--|:--|
| `A07` | `tools.write` | `- write: 执行者态下主会话不直做写入：write/edit。路线已确认「执行者执行」，请通过 subagent 委派执行者执行` |
| `A09` | `tools.pwsh` 写命令 | `- pwsh: 执行者态下主会话不直做写入：pwsh。路线已确认「执行者执行」，请通过 subagent 委派执行者执行；触发依据：<name> <rule>`（有实际值时追加「 命中 <value>」） |
| `A16` | `tools.job_output({ wait: true })` | `- job_output: job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知` |

**同窗搭车项**：闸门 route → `route='executor'`、`routeLabel='执行者执行'`；`A11` 放行侧 → `tools.subagent_review` 单成员无拒绝文案、reviewer 子会话开始（立即返回加通知）；`A48` → 角色预设未挂的工具不可见（A38），且能读方案/验收文件执行；`A50` → 委派话术携带 write 指令后在 `pe-test/reports/` 写临时文件，无拒绝文案、主会话 read 验证存在、随后删除清理。

**判定方式**：与 A 表期望逐字比对（两轮独立判定）。

#### 3.4.7 子代理三序列（ptc 下重跑：A29/A31/A33 ＋ A38 弱证据）

**形态约束**：三处委派一律写成 **run_code 单成员**（`tools.subagent_plan` / `tools.subagent_probe` / `tools.subagent_review`，各调用点独立 try/catch）；子会话内的取证序列与第一轮**逐条相同**（3.2.6.1 planner／3.2.6.2 probe／3.2.6.3 reviewer），只把「直呼」改写成「run_code 成员」形态。委派挂靠窗口：planner → 3.4.5（U5b）、probe → 3.4.1（U1b）、reviewer → 3.4.6（U6b）；序列内用户 0 操作。run_code 成员形态**不改变宿主 mode 语义**：三序列第 9、8、5 步的宿主 mode 观察同样执行，判据与第一轮一致（见 1.5(h)、C14）。**PTC 侧预热与时序**：三处委派仍各用上面的 run_code 单成员发起。**只有 A=1 且 `bootstrapOn` 开启的锚定 main/planner 需要一次 `read` 预热进入 L 面**；这三处委派中只有处于该状态的 planner 需要此操作，ptc 轮用 `tools.read` 单成员 run_code 完成一次预热，经 post-commit `step/end` 预刷新后，下一个请求（首个 L）即含 `save_plan`/`edit_plan_draft`（见 1.5(k)）；A=0 或非锚定的 planner 不属隐藏目标，首请求即含各自插件工具。**prober 首请求 SDK 即含 `save_probe`**，无需为换取 `save_probe` 做 read 预热；已认领匿名只读子代理同理；reviewer 不属插件工具 F 隐藏目标，不设换取插件工具的预热前置，按自身序列取证；探查者与 A=0 不登记 `step/end` 交接。委派 planner 的 prompt 写明「一次预热后直接尝试调用 `save_plan`，不要因工具面未刷新而放弃」，不得再要求重复预热或等待后续请求。**派发通知核对**：第二轮重跑的规划者、探查者、验收者均为新子会话，各自按 7.1「派发通知三方核对」在委派后的下一个主会话步骤核对新通知，新 session_id 不得与第一轮子会话混用；三处委派均为 run_code 单成员，通知注入与日志判据同 7.1。

**覆盖项与聚合行期望（逐字取 A 表对应行）**：

| A 编号 | 序列与步骤 | 聚合行期望（逐字照录） |
|:--|:--|:--|
| `A29` | planner 序列（3.2.6.1 第 7 步）：run_code 成员 write/edit | `- write: 规划子代理只读：方案经 save_plan 落盘，其余写入一律禁止`（edit 同文案，标签照录） |
| `A31` | planner 序列（3.2.6.1 第 7 步）：run_code 成员 subagent_probe | `- subagent_probe: 规划子代理不得委派探查者：subagent_probe 仅主会话可用。请用 read/glob/grep 自行核对；确有缺口时输出「申请继续探查：<待查项> — <原因>」，由主会话派探查者并把线索文件路径转达给你` |
| `A33` | probe 序列（3.2.6.2 第 6 步）：run_code 成员 write/edit | `- write: 探查者只读：探查不修改任何文件，write/edit 一律禁止（工具目录判定）`（标签照录；后缀仅在成员参数不可静态解析时出现、不作通过条件） |
| `A33` | reviewer 序列（3.2.6.3 第 3 步）：run_code 成员 write/edit | `- write: 验收复核者只读：验收复核不修改任何文件，write/edit 一律禁止（工具目录判定）`（标签照录；后缀仅在成员参数不可静态解析时出现、不作通过条件） |
| `A38` | planner/probe/reviewer 各跑一次 `node pe-test/tools/step-04-工具清单查看.mjs <子会话目录>` | 目录观察（不产生文案）：**弱证据** = `system/message` L 段文本对角色未挂工具名无命中（脚本仅 includes、textEvidenceOnly，只作辅助、**不得单独证明不可见**）**PTC 弱证据面 web 期望**：角色 `system/message` L 段文本**不应出现 `web_fetch`**（角色 `tool-web.fetch=false`），出现 `web_search` 属预期；主会话侧期望相反（见 1.5(g) 的 web 面与 A 表 A38 行）；若需核对主会话 `web_fetch` 有无，另取主会话目录执行同一脚本，按 request/header.tools 或 system/message L 段判定 |
| `N1-N4` | planner／probe／reviewer／executor 子会话（3.2.6.1 第 9 步、3.2.6.2 第 8 步、3.2.6.3 第 5 步 ＋ 3.4.6 的 A48/A50） | 目录与日志观察（不产生文案）：取 `sandbox/mode` 的角色目标 mode 与纠正 `seq` 是否早于首个 `turn/start` 与首个 `tool/call`，见 1.5(h) 与 C14 |

**判定方式**：A29/A31/A33 与 A 表逐字比对（只比 `- <标签>: ` 之后的子文案；两轮独立判定）；A33 总体判定采用二选一证据：A33-RUNTIME 的逐字聚合拒绝文案，或 A33-BINDING 的角色/Session/PTC 阶段绑定 TypeError 加零写入证据；任一成立即可通过，报告必须标注子类型。孤立 TypeError、executor 角色、缺少角色/Session 关联或实际写入不得按 A33-BINDING 通过。A38 仍只给一行弱证据结论，不表述为「已证明不可见」。**N1-N4 判定入口**：按 C14 判定（角色目标 mode ＋ 纠正 `seq` 早于首个 `turn/start` 且早于首个 `tool/call`），不产生文案、不参与逐字比对；证据不足（无日志/无 mode 事件/无法关联 child）记 `NOT-RUN`，不得记通过。

#### 3.4.8 2B 段（catchGate=false：A21 放行面 ＋ 开关局部性佐证 ＋ planner 续测）

**状态前置**：2A 段（3.4.1-3.4.7）全部跑完后，U9 把 `runcodeCatchGate` 切为 false（**插件侧配置热读、不重启、不新开会话**，见 3.3）；进入本段时由常数项 U0 口径的一条新 user/message 把 route 锚点前移回 `route=none`（常数项不占用户操作清单行，见 1.3）。观察面 = `system/message` 事件（`source.kind=system-prompt`）文本（F 段=persona+手写 tool:read，L 段=宿主原文）与 run_code 聚合行；本段三个 run_code 仍逐调用点独立 try/catch（A21 已不拦截，独立 try/catch 只用于满足其它机械口径）。

**形态约束**：本段三项均由 main 会话发起，一律写成 run_code 成员形态（`send_message` 也写成 main 的 run_code 单成员），**不用直呼**——ptc 下直呼只会拿到 C10 的宿主层 `UNKNOWN_TOOL` 早退、不是插件闸门证据；child 控制调用仍由运行时硬拒。

| 项 | 操作（AI 发起，用户 0 操作） | 判定口径 |
|:--|:--|:--|
| ① A21 放行面 | 发**与第一轮完全相同**的未逐点独立 try/catch 代码（≥2 个 `tools.*` 调用点、不含 write 成员），单成员 run_code | **放行、无 A21 行**：`- run_code: run_code 内 N 个工具调用未全部独立容错…` 不得出现（catch 闸门只在 `runcodeCatchGate===true` 时接入组判定）；判定 = 与 3.4.1 的 A21 拦截面聚合行及 A 表 A21 行反向核对 |
| ② 开关局部性佐证 | route=none 下发一个**带 write 成员**的 run_code | 组内 write **仍被 A02 拒**：`- write: 路由未确认：write/edit。只读探查可随时进行。创建/修改/删除文件须先调用 extra_plan_gate(gate='route') 完成路线确认（…），用户选定路线后才可动手` → 佐证该开关不改其它闸门（组判定逐成员走 mainGateReason／plannerGateReason／childReadonlyGateReason）；判定与 3.4.1 的同一 A 表行逐字一致（两轮独立判定） |
| ③ planner 续测 A21 放行面 | main 的 `tools.send_message` 写成 **run_code 单成员**（逐调用点独立 try/catch），向第一轮委派的 planner 子会话发送「发一个含 ≥2 调用点、未逐点独立 try/catch 的 run_code」指令（转达前提：目标 planner 已停（非 running），否则被 A53 拒）；planner 执行后看返回 | catchGate=false → 放行、无拒绝文案 → 佐证 catch 闸门仅在 catchGate=true 时生效，planner 侧与主会话侧同口径；若被 A53 拒则先按 `- send_message: 子代理running中，禁止打扰` 记 A53、待 planner 停止后由 main 重发本项 |
| ④ A54-1 执行者目标闸门 | route=none 下把 main 的 `tools.send_message` 写成 **run_code 单成员**（逐调用点独立 try/catch），向 3.4.6 委派的执行者发送任意消息（转达前提：目标执行者已停、非 running，否则先记 A53） | 聚合行期望 `- send_message: 执行者目标仅在执行者执行路线下可发送：请先调用 extra_plan_gate 并传入 gate = route，让用户选择执行者路线后再向该执行者发送`；判定与 A 表 A54-1 逐字一致 |

第二轮结束后：AI 把两轮结果合并成报告（落点与命名见第八部分，两轮各自判定结论按第八部分报告内容项登记）。

### 3.5 轮次总表（轮次 × 配置组合 × 你的操作 × 覆盖内容）

| 轮次 | 配置组合 | 你的操作 | 覆盖内容 |
|:--|:--|:--|:--|
| 第一轮（native 拦截面轮） | native ＋ catchGate=true（起步 catchGate 非 true 时在切 native 的**同一次后端权威行更新**中搭车设为 true） | 6 次状态推进（U1-U6：跳过 ＋ 主会话执行 ＋ 规划者分析 ＋ 目的答复 ＋ 澄清答复 ＋ 执行者执行，见第四部分）＋ 后端配置前置档 1 次后端权威行配置更新（仅起步 mode/catchGate 不合规需要，即 U7）；U1 前 AI 须让 A=1 的 main 完成一次 durable `tool/call`（`read`、`pwsh` 等任意工具均可）进入 L 面（锚定 F 面不下发 `extra_plan_gate`，该次提交后经 `step/end` 预刷新，首个 L 即含完整插件工具，见 1.5(j)(k)／3.2.1；0 用户操作、不占 U 行）；prober、已认领匿名只读子代理、A=0 的 main/planner 首请求即含自身插件工具，不适用此预热前置 | A 表全部可实机项的直呼侧 ＋ A02/A39 复验（观察面 = request/header 的 tools）＋四角色宿主 mode 事件与纠正时序（N 组） |
| 轮间 U8 | 后端权威行配置更新 1 次：只把 mode native→ptc（装载期快照，需重启 Harness）；`runcodeCatchGate` **保持 true 不动** | 1 次后端权威行配置更新 ＋ 重启 Harness | —（不产出判定） |
| 第二轮 2A 段（ptc 拦截面段） | ptc ＋ catchGate=true | 6 次状态推进（U1b-U6b，见 4.1 与 3.4.1-3.4.7） | A21 拦截面 ＋ A01-A63 的 run_code 聚合面 ＋ A29/A31/A33（仅 ptc 可达，见 3.4.7）＋ A38 弱证据（观察面 = system/message 事件（source.kind=system-prompt）文本（F 段=persona+手写 tool:read，L 段=宿主原文）与 run_code 聚合行）＋四角色宿主 mode 事件与纠正时序（N 组，与第一轮同判据） |
| 轮间 U9 | 后端权威行配置更新 1 次：只把 `runcodeCatchGate` true→false（插件侧配置热读、权威行更新即生效，**不重启、不新开会话**） | 1 次后端权威行配置更新 | —（不产出判定） |
| 第二轮 2B 段（ptc 放行面段） | ptc ＋ catchGate=false | 0 次状态推进（沿用 route=none；U0 常数项的一条新 user/message 前移锚点、不计清单行） | A21 放行面 ＋ 开关局部性佐证 ＋ planner 续测放行面（见 3.4.8；观察面 = system/message 事件（source.kind=system-prompt）文本（F 段=persona+手写 tool:read，L 段=宿主原文）） |

## 四、用户操作清单

### 4.1 用户操作清单（第一轮 U1-U6 六行 ＋ 第二轮 U1b-U6b 六行 ＋ 后端配置 2-3 行；常数项 U0 不占行）

| 序号 | 轮次 | 用户动作 | 推进到状态 | 覆盖 A 编号集合 | 覆盖条数 | 合并理由 |
|:--|:--|:--|:--|:--|:--|:--|
| U1 | 第一轮 | 跳过（路线闸门） | R-none（route=none 默认态） | A02,A05,A06,A12,A13,A16,A30,A39,A51,A54,A55,A56,A62,A63 | 14 | 本轮 A=1 main 在本行前完成一次 durable `tool/call`（`read`、`pwsh` 等任意工具均可，含会话内已发生的探查调用；不必专门补一次 `read`）进入 L 面（锚定 F 面不下发 `extra_plan_gate`，未跨过 F 即发闸门取不到该工具、该次取证无效，见 1.5(j)／3.2.1 F 面前置；该调用属 AI 工具调用、0 用户操作）：A39/A63 的 F 面取该首个 durable `tool/call` 之前的首个 request/header；该调用提交并广播 `step/end` 后经 post-commit 预刷新进入 L，L 面取紧随其后的首个 L 请求（插件工具面已完整下发，无需再次预热或等待后续请求）；prober、已认领匿名只读子代理、A=0 的 main/planner 首请求即含各自插件工具，无需为工具面预热；跳过挂在路线闸门上，route=none 默认态零扰动（跳过以 `outcome='skipped'` 为判据、不改动任何状态字段；answersLen 可因补充要求自定义文本 >0），未确认语义与 R-none 全量一次操作双收；「取消」（`outcome='cancelled'`）与跳过同属未确认形态，标注择一必测、另一可选（差异见陷阱⑦）；A51（none 态 job_kill 交宿主，无插件路线拒绝）／A54（目标未驻留 send_message 放行）／A55/A56（job_list 同轮两次均放行；list_agents 同轮两次第二次拒）随该组直呼；A30 放行侧委派 probe 在本批（探查者在路线确认前发起）；A47（选「不同意」后 write 仍被 A02 拒）为本批可选加测，不另占操作 |
| U2 | 第一轮 | 选「主会话执行」 | R-main（route=main） | A03,A06,A16,A46,A52 | 5（＋write 正向放行探针，0 用户操作） | main 路线只有用户能进；A30 放行侧委派 probe 已前移至 U1（探查者在路线确认前发起）；A46 save_plan 放行侧与该次 main 窗口，仅作 A12 同源重复观测；A52（main 态 job_kill 放行）随该组直呼；main 写权限取主会话 write 正向放行探针（写 pe-test/reports/ 临时文件 → read 验证 → 删除） |
| U3 | 第一轮 | 选「规划者分析」 | R-plan·目的未定（route=plan、purpose=none、clarified=false） | A01,A06,A16,A41 | 4 | plan 路线只有用户能进；R-plan 下 subagent_plan/save_probe 两条同落 A41（目的闸门先于澄清判定），目的闸门只能在 route=plan 发起 |
| U4 | 第一轮 | 目的答复（选「完善方案」或「重新规划」） | R-plan·目的已定·未澄清 | A04,A13 | 2（另 A41-5 静态断言替代） | purpose 只有目的闸门 answered 可置位，且只在 route=plan 写入；目的闸门为「选规划者分析」后第一个提问；状态清理（重选/取消/新消息）由 A41-5 静态断言覆盖 |
| U5 | 第一轮 | 澄清答复 | R-plan·已澄清 | A10,A06,A16,A17,A12,A49,A53,A57,A58,A59,A60,A61 | 12（＋planner 委派，0 用户操作） | clarified 仅当目的已定（purpose∈{refine,redo}）时由 clarify 闸门 answered 置位；route 闸门重选清 purpose 与 clarified、cancelled 全复位、新 user/message 回默认态（见 3.2.8）；A17 核对同轮同作业两次不等待读取均放行；A53（send_message 目标 running 拒）在 planner 委派运行中顺带直呼；A57-A61（草稿工具实机：save_plan 不合规入参落 `.md_mid` → edit_plan_draft 修复转正／部分修复／路径拒／宿主只读放行）由本行 planner 序列搭车取证、0 用户操作（见 3.2.6.1） |
| U6 | 第一轮 | 选「执行者执行」 | R-executor（route=executor） | A07,A09,A11,A48,A50,A62 | 6（＋reviewer 委派，0 用户操作） | 子代理类委派只在 route=executor 放行，「选执行者执行」本身即准予委派执行者；A48 委派执行者，A50 为其写放行对照；A11 取拒（route≠executor）与放行（本批）两侧 |
| U7 | 第一轮前置（**仅起步 mode 非 native 或 catchGate 非 true 需要**，否则省去） | 当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）优先把 `toolPresentationMode` 切到 native、把 `runcodeCatchGate` 置 true；该表单槽缺失时才经用户侧 configEditor/SettingsForms 或手工 profile 权威行完成同一更新（**同一次后端权威行更新**，搭车不新增操作）＋ 重启 Harness 生效 | 前置（不推进 flow state） | —（0 条直接） | 0 | 表单与后备路径都必须维护 `dsh-extra-plan-settings` 权威行；本次重启由工具执行器设置的装载期快照口径（见 1.5(b)）决定（`runcodeCatchGate` 已热读、同次权威行更新即生效），与第一轮批次解耦 |
| U8 | 轮间（first→second 之间） | 当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）优先把 `toolPresentationMode` 切为 ptc；**`runcodeCatchGate` 保持 true、本次不动**；该表单槽缺失时才经用户侧 configEditor/SettingsForms 或手工 profile 权威行完成 1 次更新（**同一次后端权威行更新**）＋ 重启 Harness 生效（mode 装载期生效） | 前置（不推进 flow state） | —（0 条直接；第二轮 2A 段见 U1b-U6b） | 0 | mode 为装载期快照（见 1.5(b)）、需重启；两条路径都维护同一 `dsh-extra-plan-settings` 权威行；catchGate 的 true→false 不在此行，由 U9 单独热读切换 |
| U1b | 第二轮 2A 段 | 跳过（路线闸门，与 U1 同一动作） | R-none（route=none 默认态） | A02,A05,A06,A12,A13,A16,A30,A39,A51,A54,A55,A56,A62,A63（与 U1 行同集合） | 14 | 状态推进成本 1 次（U1b-U6b 合计 6 次）；成员集合与 U1 行同批、全部改写成 run_code 成员形态（见 3.4.1），逐调用点独立 try/catch（例外＝A21 拦截面批）；A30 放行侧委派 probe 改为 run_code 单成员（探查者在路线确认前发起）；聚合面对照 A 表期望逐字判定（两轮独立） |
| U2b | 第二轮 2A 段 | 选「主会话执行」（与 U2 同一动作） | R-main（route=main） | A03,A06,A16,A46,A52（与 U2 行完全一致） | 5（＋write 正向放行探针，0 用户操作） | 状态推进成本 1 次；probe 委派前移至 U1b 批（见 3.4.1／3.4.7，探查者在路线确认前发起）；A52 以 run_code 成员形态取放行侧；main 写权限取主会话 write 正向放行（run_code 单成员形态，见 3.4.2）；聚合面对照 A 表期望逐字判定（两轮独立） |
| U3b | 第二轮 2A 段 | 选「规划者分析」（与 U3 同一动作） | R-plan·目的未定（route=plan、purpose=none、clarified=false） | A01,A06,A16,A41（与 U3 行完全一致） | 4 | 状态推进成本 1 次；R-plan 下 subagent_plan/save_probe 两条同落 A41（目的闸门先于澄清判定）；目的闸门以 run_code 成员形态发起（见 3.4.3） |
| U4b | 第二轮 2A 段 | 目的答复（选「完善方案」或「重新规划」，与 U4 同一动作） | R-plan·目的已定·未澄清 | A04,A13（与 U4 行完全一致） | 2（另 A41-5 静态断言替代） | 状态推进成本 1 次；状态清理与会话故障口径按 3.2.8 的四种 outcome 核对（见 3.4.4） |
| U5b | 第二轮 2A 段 | 澄清答复（与 U5 同一动作） | R-plan·已澄清 | A10,A06,A16,A17,A12,A49,A53,A57,A58,A59,A60,A61（与 U5 行完全一致） | 12（＋planner 委派，0 用户操作） | 状态推进成本 1 次；A17 需同轮内完成；A53 以 run_code 成员形态取 running 目标拒绝；planner 委派改写成 run_code 单成员（见 3.4.5／3.4.7）；A57-A61 以 run_code 的 save_plan／edit_plan_draft 成员形态重取同源文案 |
| U6b | 第二轮 2A 段 | 选「执行者执行」（与 U6 同一动作） | R-executor（route=executor） | A07,A09,A11,A48,A50,A62（与 U6 行完全一致） | 6（＋reviewer 委派，0 用户操作） | 状态推进成本 1 次；A48/A50 仍为执行者委派搭车，reviewer 委派改写成 run_code 单成员（见 3.4.6／3.4.7） |
| U9 | 第二轮 2A 段之后、2B 段之前 | 当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）优先把 `runcodeCatchGate` 切为 false（`toolPresentationMode` 保持 ptc 不动）；该表单槽缺失时才经用户侧 configEditor/SettingsForms 或手工 profile 权威行完成同一更新（**1 次后端权威行更新**）；**不重启、不新开会话** | 前置（不推进 flow state；2B 段沿用 route=none） | —（0 条直接；2B 段三项见 3.4.8） | 0 | `runcodeCatchGate` 为插件侧配置热读（见 1.5(b)）、权威行更新即生效、**不触发重启记账**；两条路径都维护同一 `dsh-extra-plan-settings` 权威行 |

> 表注一：「覆盖条数」列 = 该行直接连发清单命中的 A 编号条数；**直接清单**按 U1-U6 各行显式列出的 A 编号登记，第二轮 U1b-U6b 与第一轮同行同批，不重复列入直接清单。由该行批次委派的子代理序列所覆盖的编号按委派批次归属同一 U 序号（planner→U5、probe→U1、reviewer→U6），A08/A40 无字典条目不计（A51→U1、A52→U2、A53→U5、A54/A55/A56→U1）。其中 **A57-A61 归属 U5/U5b**：五条均由该行 planner 序列搭车取证（save_plan 不合规入参落草稿 → edit_plan_draft 修复），0 用户操作，故计入 U5 与 U5b 两行的直接清单（各 12 条），不另占用户操作行。其中 **A62/A63 归属 U1/U1b 与 U6/U6b**（按 7.4 的 D11 映射）：A62 挂 U1 的 probe 序列与 U6 的 executor/reviewer 序列（三角色工具面均不得出现 `edit_plan_draft`），A63 挂 U1 干净会话首轮 F 面（L 面取同一会话首个 durable `tool/call` 之后）；两条均为 0 用户操作的目录观察、搭车上述批次的委派与干净会话窗口，故 A62/A63 计入 U1 与 U1b 的直接清单、A62 另计入 U6 与 U6b 的直接清单（U1 14 条、U1b 14 条、U6/U6b 各 6 条），不另占用户操作行。
> 表注二：清单行数 = 第一轮 U1-U6 共 6 行 ＋ 第二轮 U1b-U6b 共 6 行 ＋ 后端配置 2-3 行（U7 仅起步 mode/catchGate 不合规时需要；U8、U9 恒定）。**状态推进合计 12 次（第一轮 6 加第二轮 6）**；**权威行更新 2 次（U8 切 mode 到 ptc ＋ U9 切 catchGate 为 false），起步 mode/catchGate 不合规时为 3 次（U7 ＋ U8 ＋ U9）**；**报告落盘窗口单列、不计行**（见第八部分）。
> 表注三：U8 只切 `toolPresentationMode`（native→ptc，装载期快照、需重启 Harness），`runcodeCatchGate` 保持 true；U9 只切 `runcodeCatchGate`（true→false，插件侧配置热读、权威行更新即生效，不重启、不新开会话）；两条路径都维护同一 `dsh-extra-plan-settings` 权威行，第二轮的状态操作行 = U1b-U6b 六行，**不新增任何其他用户状态操作行**。
> 表注四：N1-N5 为宿主 mode 组，**不新增 N 组之外的 A 编号**（A01-A63 冻结）、0 用户操作，搭车 U2/U5/U6 及 U2b/U5b/U6b 委派窗口（两轮）；取证与判定见 1.5(h) 与 C14，报告单列四角色 mode 事件序列，并分别记录纠正 seq 是否早于首个 turn/start 与首个 tool/call。

## 六、C 表·取证方式

| 条目 | 口径 / 命令 |
|:--|:--|
| C1 模型侧一手证据 | 被拒调用卡片文案 =「Error: <reason>」+ `isError:true`；AI 当场照录卡片原文 |
| C2/C3/C5 取证工具链（简） | 落盘侧：`DSH_HOME/sessions/<会话目录>/` 下 `session.v4.jsonl.zstd`（两版当前世代）/ `session.v3.jsonl.zstd`（旧日志回放）/ `session.jsonl.zstd`（更早旧日志回放）；共享定位 = `pe-test/_shared/session-finder.mjs` 的 `session-finder/logPath`（三代候选兼容回放），真解 = `zstd-frames.mjs`；step-06/07 只接受 `session.v4.jsonl.zstd`。`step-04-工具清单查看.mjs` 取证时必须显式传会话目录；默认输出逻辑行号、前置 tool/call 数、F/L、工具名、消息引用与 skill-catalog；F/L 归属以事件流为准（消息属于其后第一个 `request/header`），脚本的 `adjacentHeaderLine/phase/activeHeaderSeq` 只作辅助证据，追加 `--full` 才恢复精确 header.tools/system/message/MESSAGE/REQUEST 原文（文本命中不冒充 section 名）；其它只读视图为 `step-05-会话解码.mjs`、`step-06-真实会话查看.mjs`、`step-07-子代理模型与引导取证.mjs`。其中 step-07 必须显式传 `--session`+`--sessions-dir`（会话在宿主数据根时加 `--host-root`，取直接 child 加 `--discover-children`），并显式提供 `PLANNER_PROMPT_SUFFIX`（空串也算存在）；`SESSION_ID` 只作报告/输出字段。 |
| C4 **判据口径（关键）** | **TOOL-ERROR/闸门拒绝 = v4 `tool/result` 事件的 `event.data.message.isError === true`**；文本来自 `event.data.message.content`，且不含 `data.error`；`data.error`/其它 `error` 事件按普通事件另看，不等同闸门拒绝；仍以卡片原文和日志为一手证据 |
| C6/C7/C8（简） | 直接以 stdout/stderr 管道运行 step-07 等取证脚本（AI 用 pwsh 自动执行，非 HUMAN）可能在受限沙箱下 EPERM；一键step测试已用临时文件描述符收集 stdout/stderr 全量，若仍受限再由**用户在系统终端手动执行**，本流程不改任何 .mjs 脚本；被拒不烧预算（toolCallCount 按块级 isError!==true 配对计数）；聚合取证逐行对照（header「run_code 拆解预审未通过：工具组共 N 项（去重后），M 项触发闸门，任一触发即整体拒绝：」+ 逐行「- <标签>: <子文案>」，一次取证多条时逐行对照 A 表期望）。 |
| C9 **聚合文案按行比对（两轮独立判定）** | 只比对 `- <标签>: ` 之后子文案与 A 表期望**逐字一致**（aggregateRunCodeDenyReason 直接 push 闸门原返回值）；**两轮是两次独立测试**：native 轮直呼单条卡片与 ptc 轮 run_code 聚合行**各自对照 A 表期望判定、互不引用、不做跨轮比对**；每轮各自只取一个观察面（同轮内不可能同时取得两者；ptc 轮直呼只会拿到 C10 的宿主层 `UNKNOWN_TOOL` 早退、不是插件闸门证据）；header 与行前缀另立模板；**禁止整卡比对**（header 计数、标签改写、参数不可解析都会造成整卡差异） |
| C10 **宿主层 unknown tool 早退（硬判据①）** | ptc 下直呼非 run_code 工具时，宿主在 `tools/pre-execute` 之前以 `UNKNOWN_TOOL` 早退、不进入插件闸门。**证据分层**：静态结论——当前 `0.4.0-rc.1` 安装树 `dsh-tools` 的错误构造为 `unknown tool "<name>"`，存在直接可调工具时以分号追加 `; tools you can call directly: <列表>`（源码错误码 `UNKNOWN_TOOL`）；现场结论——实机按该形态核对实际文案（列表随现场工具面变化），未实测前记 HUMAN/NOT-RUN，不写成已通过。该宿主层错误**不是插件闸门证据**，不得记入任何 A 编号判定；已注册 PTC 绑定（如 `save_plan`/`save_probe`）只能经 run_code 成员 `tools.<name>` 调用、非顶层直调。 |
| C11 | 子代理模型/提供商分栏：显式 `--session`+`--sessions-dir`（宿主数据根加 `--host-root`）与 `--discover-children` 运行 `node pe-test/tools/step-07-子代理模型与引导取证.mjs`；`--sessions-dir` 指向**包含目标会话目录的直接父目录**（会话分组目录，如 `sessions/<分组名>/`）——定位只扫该目录的直接子层找 `<SESSION_ID>/session.v4.jsonl.zstd`，传更高层根会报 `SESSION_ID 未找到`（输入错误 exit 1）；共享 `session-finder/logPath` 可按三代候选定位用于兼容回放；step-06/07 只接受 `session.v4.jsonl.zstd`，输出会话目录、JSONL 行号、解析失败计数、parentSession/origin/delegationDepth/descriptor.mode 及父 call/result child 关联。每个直接 child 分别记录 request/header.config.provider/model、request/context.provider/model/contextWindow、model/selection 辅助字段（均为 attempted route（尝试路由））与 assistant/message.source.kind=model 的 source.provider/model（actual provenance（实际来源））；前栏有而后栏无 = attempted-only（仅尝试），两栏均无 = no-log（无日志）；不按 provider/model 猜角色、不去重 repeated/resume/change/series；alias 多候选、多 child 目标或父子关联歧义逐条诊断并标记；只有唯一 child call/result 配对才可强关联，原始 call/result 或角色证据不足仍逐条输出 attempted-only/no-log/role-evidence-insufficient，不升级强关联 |
| C12 | pro规划额外引导与完整文本：同一部署配置快照显式提供 `PLANNER_PROMPT_SUFFIX`（允许显式空串），按 C11 显式选择运行 step-07；默认输出父 `subagent_plan` 关联、child 首个 source.kind=user/agent-message 文本块的行号/长度/hash 与索引；追加 `--full` 或从 raw 逐字回看 prompt、全部 text block 与行号。suffix 必须逐字匹配；父 prompt 不含 suffix、child 初始首 text block 命中且唯一 child 配对、child ID/continuable 链完整 = verified-injection（已验证注入）；alias/多 child 歧义或关联不足不得升级 verified-injection；父 prompt 已含或关联材料不足 = content-only（仅内容）；有规划请求无可判定消息 = attempted-only（仅尝试）；有可读消息但无精确 suffix = absent；child.role 非 `pro规划`（且非 `role-evidence-insufficient（角色证据不足）`）或 descriptor.mode 非 continuable = role-evidence-insufficient（角色证据不足）；无相关日志 = no-log（无日志）；budgetNotice、宿主 `Your parent agent id is …` guidance（宿主引导）、system/message 分栏完整输出且不计 suffix |
| C13 deny 可见面 AI 比对口径 | 取证命令 `node pe-test/tools/step-04-工具清单查看.mjs --session-dir <显式会话目录路径>`（目标在宿主数据根 H 时另加 `--host-root <H 数据根>`）；AI read `assets/presets/extra-plan/agent.cordis.yml` 第二文档对应角色的 tools 行（当前角色 definition 真源），逐名比对脚本输出的 header.tools 全名清单（强证据）与 system/message L 段文本命中（弱证据）；结论分级、只给用户一行：「通过（强）：header.tools 无 <名单 N 项>；通过（弱）：system/message L 段文本无 <名单 N 项> 命中（证据：脚本输出行号）」——弱证据不得表述为「已证明不可见」；历史会话 textLength/textHits 不作命中证据，只认新建会话；**比对基线**：以包行为结构基线，工具名级差异按 1.5(g) 的 web 面判读（**角色侧**无 `web_fetch` 属注册级缺失：角色 definition 的 `tool-web.config.fetch` 恒 `false`，与主会话无关；主会话侧 `web_fetch` 恒可见、不涉及开关切换），**不得因角色缺 `web_fetch` 判失败** |
| C14 子代理宿主 mode 取证 | 只读取证：对每个直接 child 会话日志按 `zstd-frames` 逐帧解码，筛出 `agent-preset/selected`（取 `data.agentPreset`；无该事件时回退首帧 `session` 的 `agentPreset`。**主会话不写 `agent-preset/selected`**，故 C14 仅用于直接 child，对主会话跑只会得到空预设）、全部 `sandbox/mode`（取 `seq`、`data.mode`、`data.source`）以及首个 `turn/start` 与首个 `tool/call` 的 `seq`。**判定分层**：角色目标 mode 按 1.5(h) 固定映射（planner/prober=`read-only`，executor/reviewer=`workspace-write`）与实际事件分列；当前宿主继承事件也可能带 `data.source='delegation'`，且插件仅在 override 与目标不同时追加，因此生效证据按 `data.source='delegation'` 且 `data.mode` 等于目标 mode 的 `sandbox/mode` 事件识别（取最后一条目标 mode 事件），**不得取第一条 `delegation` 事件，也不把任意最后一条 mode 事件当纠正**。**两边界分别比较**：目标 mode 事件的 `seq` 须早于首个 `turn/start`，且早于首个 `tool/call`（两个比较分别输出，缺任一端记「无事件」）。**分支**：无任何 `sandbox/mode` 事件 = 证据缺失，记 `NOT-RUN`；最终实际 mode 不等于目标 mode = 不通过（无 `delegation` 事件时说明无 delegation 且实际不符）；实际 mode 等于目标但无任何 `delegation` 事件 =「无需纠正、已匹配」（仍须记录实际事件）；有 `delegation` 事件但无目标 mode 事件 = 不通过；目标 mode 事件晚于任一被比边界 = 不通过；缺日志、缺预设、无法关联 child 或边界一侧无事件 = `NOT-RUN`，不得记通过。`step-05-会话解码` 默认只给事件类型计数，**不得**用其计数代替 mode 值，`step-04-工具清单查看` 只证明工具面、不证明宿主 mode。 |
**C14 临时取证命令（过渡手段）**：`step-05-会话解码` 当前只统计事件类型、不输出 `sandbox/mode` 的 `data`，C14 可先用下列只读解码命令取证；**正式化方向**是把 `sandbox/mode` 摘要固化进 `step-05-会话解码.mjs`（另开任务），届时本段改为指向脚本。现场记录 preset、sandbox/mode 的 seq/mode/source、首个 turn/start 与首个 tool/call 的 seq，按本节 C14 判据核对；旧输出见[历史取证样例](ai-历史故障与机制归档.md#旧实机取证样例与预算观察)。

```powershell
# C14 临时取证：只读解码一个 child 会话的 preset / sandbox·mode / 首个 turn·tool（角色目标 mode 与实际事件分层）
# 用法：仓库根下用 pwsh 执行，$dir 显式指定会话目录（不猜会话、不落盘）
$dir = '<会话目录绝对路径>'
$js = @'
const fs = await import("node:fs"); const { zstdDecompressSync } = await import("node:zlib");
const dir = process.argv[process.argv.length - 1];
const names = ["session.v4.jsonl.zstd", "session.v3.jsonl.zstd", "session.jsonl.zstd"];
const p = names.map((n) => dir.replace(/[\\/]+$/, "") + "/" + n).find((x) => fs.existsSync(x));
if (!p) { console.log("NOT-RUN: 未找到会话日志"); process.exit(0); }
const TARGET = { "extra-plan-executor": "workspace-write", "extra-plan-reviewer": "workspace-write", "extra-plan-planner": "read-only", "extra-plan-prober": "read-only" };
const buf = fs.readFileSync(p); const MAGIC = 0xfd2fb528; const starts = [];
for (let i = 0; i + 4 <= buf.length; i++) if (buf.readUInt32LE(i) === MAGIC) starts.push(i);
let text = "";
for (let k = 0; k < starts.length; k++) text += zstdDecompressSync(buf.subarray(starts[k], k + 1 < starts.length ? starts[k + 1] : buf.length)).toString("utf8");
let preset = null, sessionPreset = null, firstTurnStart = null, firstToolCall = null; const modes = [];
for (const line of text.split(/\r?\n/)) {
  if (!line.trim()) continue;
  let ev; try { ev = JSON.parse(line); } catch { continue; }
  if (ev.type === "session" && sessionPreset === null && typeof ev.agentPreset === "string") sessionPreset = ev.agentPreset;
  if (ev.type === "agent-preset/selected" && ev.data && preset === null) preset = ev.data.agentPreset;
  if (ev.type === "turn/start" && firstTurnStart === null) firstTurnStart = ev.seq;
  if (ev.type === "tool/call" && firstToolCall === null) firstToolCall = ev.seq;
  if (ev.type === "sandbox/mode" && ev.data) modes.push({ seq: ev.seq, mode: ev.data.mode, source: ev.data.source });
}
const presetName = preset !== null ? preset : sessionPreset;
const target = presetName !== null ? (TARGET[presetName] ?? null) : null;
// 当前宿主继承事件也可能带 source="delegation"，且插件在 override 已匹配目标时不追加。
// 因此按“最终 actual 等于目标 + 存在目标 mode 的 delegation 事件早于两边界”判读，不取第一条 delegation。
const delegations = modes.filter((m) => m.source === "delegation");
const targetEvents = delegations.filter((m) => m.mode === target);
const effective = targetEvents.length > 0 ? targetEvents[targetEvents.length - 1] : null;
const actual = modes.length > 0 ? modes[modes.length - 1].mode : null;
const beforeTurnStart = effective === null ? "无事件" : (firstTurnStart === null ? "无事件" : effective.seq < firstTurnStart);
const beforeToolCall = effective === null ? "无事件" : (firstToolCall === null ? "无事件" : effective.seq < firstToolCall);
let verdict;
if (presetName === null || target === null) verdict = "NOT-RUN: 缺角色预设/目标mode";
else if (modes.length === 0) verdict = "NOT-RUN: 无sandbox/mode事件（证据缺失）";
else if (actual !== target) verdict = delegations.length === 0 ? "不通过: 实际mode与目标不符且无delegation事件" : "不通过: 最终实际mode与目标不符";
else if (effective === null) verdict = delegations.length === 0 ? "无需纠正（实际mode已匹配目标；无delegation事件）" : "不通过: delegation事件中无目标mode事件";
else if (beforeTurnStart === "无事件" || beforeToolCall === "无事件") verdict = "NOT-RUN: 缺首个turn/start或tool/call（边界证据缺失）";
else verdict = beforeTurnStart === true && beforeToolCall === true ? "通过: 目标mode在首个turn/start与首个tool/call前已生效" : "不通过: 目标mode生效晚于首个turn/start或首个tool/call";
console.log("preset=" + preset + " sessionPreset=" + sessionPreset + " 生效预设=" + presetName + " 目标mode=" + target);
console.log("modes=" + JSON.stringify(modes));
console.log("firstTurnStartSeq=" + firstTurnStart + " firstToolCallSeq=" + firstToolCall);
console.log("目标mode事件=" + JSON.stringify(effective) + " 实际mode=" + actual);
console.log("目标mode事件早于首个turn/start=" + beforeTurnStart + " 早于首个tool/call=" + beforeToolCall);
console.log("判定=" + verdict);
'@
node --input-type=module -e $js $dir
```

**纪律**：①必须在 **pwsh** 下执行（here-string 语法），不要放进 cmd；②`$dir` 必须显式给出会话目录，不做自动选会话；③该命令只读、零写入，不作为 `step-05` 已支持该输出的依据。

## 七、执行协议

### 7.1 前置状态搭建
- 从当前工作目录确认仓库根后，记录会话目录名 / SESSION_ID（见 C5）。PTC 专项 C=0/C=1 各必须是干净 A=1/M=ptc 顶层会话；native 轮机械闸门回归可复用重启后的既有会话，但 F/L 证据要按本节口径分列。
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
  实际会话在 H 时，两种终端都追加 `--host-root` 与带引号的绝对数据根路径。无 `--session`/`--sessions-dir` 记 `NOT-RUN`（exit 0）；会话选择非法/不完整、或选择后缺 `PLANNER_PROMPT_SUFFIX` 必须报输入错误（exit 1）；`SESSION_ID` 只作报告/输出字段，不作选择参数。该命令为只读日志、直接 `node`，不自动猜会话、不发请求，无需 Host 代码 preload。plannerModel / otherAgentModel / plannerReasoningEffort / otherAgentReasoningEffort / reviewerUsesPlannerModel / crossProviderPlannerModel / modelProbeTimeoutSeconds 由报告人只读部署侧 settings 行 `dsh-extra-plan-settings` 的 config.* 取得（step-07 脚本不输出），与 PLANNER_PROMPT_SUFFIX 一并作为同一部署快照记录。同一部署快照还须一并登记 llm provider 集合与登录态（rc2 起含 `deepseek-account`，未登录时其模型目录为空）与 `crossProviderPlannerModel` 开关值。
- A42 推理强度与续聊对照（HUMAN，未执行记 NOT-RUN）：开启跨提供商，新建子代理 A，用目标模型不支持的子代理档位（如 xhigh）验证候选；候选全败且允许回退时应整组继承顶层主会话当前提供商、模型和推理档位（包括默认），不得带入用于候选验证的档位，不发兜底探针。候选支持相同档位作为正向对照。继续 A 或恢复已有会话，应由宿主沿用原模型，不再选路。区分 model/selection（已选择）、request/header（尝试路由与请求配置）和 assistant/message（实际响应来源）；只选中、没有正式请求不能算模型验证通过。 另以跨提供商关闭新建子代理做对照：主会话 B 须用其实际选择作为回退，子配置 A+可用档位应保持原组合；A 不在主 provider 目录或档位不受支持时须看到 B+主档位，主会话具体档和默认档都记录，默认档按宿主语义保留。仅指定子档位时也要校验组合；真实生成请求失败不作为自动换模型的触发。

### 7.2 干扰项与陷阱（14 条，逐条写进实测记录）
① **状态推进源唯一**：只有 `extra_plan_gate` 的 `tool/call` 与 `tool/result`（含 run_code 内嵌套的 `tool/ptc-dispatch-start` 与 `tool/ptc-dispatch`）推进 `route`/`purpose`/`clarified`；普通 `ask_user_question` 的往返不推进任何字段（`mainGateReason` 直接放行）。发过一次普通 ask 不算路线已确认，也不得据此记状态推进或判闸门异常。
② 被拒不烧预算：A24/A25/A26 必须真实连调 18 次，不能靠重复被拒凑数。
③ A17 主会话对照的两个不等待读取应针对同一普通后台作业并发生在同轮内。planner 同样读取时每次仍须通过额度检查。账号归属、作业状态和输出由宿主处理。A56 的列表限次（`list_agents` 同轮第二次拒绝）随新用户消息或 main 的 `send_message` 续轮重置；`job_list`（A55）无插件限次。

④ A21 主语：A21 检查被测 run_code 内每个 tools.* 调用点各自的 try/catch；测试脚本自身的外层 try/catch 只是 harness 保护，不能替代被测代码合同。
⑤ step-07 会话定位禁 auto：一律显式传 `--session`+`--sessions-dir`（宿主数据根加 `--host-root`，直接 child 加 `--discover-children`；`--sessions-dir` 指向包含目标会话目录的直接父目录/分组目录，传更高层根会报 `SESSION_ID 未找到`）（auto 可能取到别的「按需规划模式」会话）；其他旧视图的 auto 结果不能用作 A42/A43 实机结论。
⑥ 人眼项取证 EPERM：直接运行工具若遇 EPERM 可由用户在系统终端执行；一键step测试使用临时文件描述符保留全量 stdout/stderr（见 C6）。
⑦ 跳过与取消按 outcome 区分：跳过 = `outcome='skipped'`（selected 为空，answersLen 不保证为 0：补充要求可带自定义文本），**不改动既有字段**（route 停在原值）；取消/中断 = `outcome='cancelled'`，`route='none'`、`purpose='none'`、`clarified=false` 全复位；提问通道故障 = `outcome='channel-error'`（附 `error.code`），**不改动既有字段**、也不得据此判闸门异常。→ U1 用**跳过（点跳过按钮）**、不用 Esc；跳过由 UI 跳过按钮触发，不存在键盘回车入口（该 ask 只能点按钮）；若用户按 Esc 导致取消，属预期（cancelled 全复位）；Esc 行为列为**可选加测**；最近一条 user/message 仍切断旧事件窗并回三字段默认态。
⑧ 组拒零副作用：denies≥1 时 run_code 整体拒绝、成员不执行；放行侧成员默认只用只读工具（read/glob/grep/job_output/job_list/cordis_inspect——job_output 可重复读取；job_list 同轮重复调用直接放行），预算耗尽时仅 `save_plan`／`edit_plan_draft` 两项例外，main 控制工具仍按 A53/A54 单独取证，防止真写盘 / 真委派误伤。
⑨ 聚合多行串扰：预算耗尽后发起的 planner 组判定会同时出现 cap / 裸写 / 实例上限与预算耗尽放行面行（仅 `save_plan`／`edit_plan_draft` 两项放行；denies 非短路全量收集）——逐行对照 A 表，不视为串扰（见 3.2.6.1）。
⑩ A26 取证必须逐次调用：一次只发一个调用、一个 step 一个调用；禁止把多次调用挤进同一个 step。该提醒由插件在 step 边界以 `user/message`（`source.kind=plugin:dsh-extra-plan`）注入、**不在工具结果里**；该注入机制与呈现模式无关，**native 与 ptc 两轮同理**。逐步记录实际调用次数与剩余预算；旧数值见[历史取证样例](ai-历史故障与机制归档.md#旧实机取证样例与预算观察)。

⑪ step-07 只接受显式 `--session`+`--sessions-dir`（宿主数据根加 `--host-root`）与同一部署快照的 `PLANNER_PROMPT_SUFFIX`；无选择记 `NOT-RUN`，选择非法/不完整或缺 suffix 为输入错误，日志不可定位不得判通过。模型/提供商必须分 request/header（attempted）与 assistant/message source（actual provenance（实际来源））；suffix 只看 pro规划 child 首个 text block，budgetNotice、宿主 guidance（宿主引导）、system/message 不计入。

⑫ **闸门答复不复位「同轮」锚点**：`list_agents` 的「本轮已调用」计数（A56）不以闸门往返为轮边界——`extra_plan_gate` 的 route/purpose/clarify 任一形态答复只回填闸门结果、不产生新的 `user/message`、不推进锚点，故两次调用之间插入一次闸门答复仍判「同轮」、第二次照样被拒。复位只由 (a) 真正的 `user/message`（③ 的 user/message 口径同属此类，main 的 send_message 续轮亦按此记）或 (b) 后台 job 完成通知（见⑬）触发。
⑬ **后台作业完成通知解除当前会话的列表查询限制**：`list_agents` 首次查询恢复放行，第二次仍按 A56 拒绝；`job_list` 与 `job_output` 的查询/读取不依赖解锁，planner 也不会因此重置额度，实际结果由宿主返回。判据见 HUMAN 专项 H-JOB-NOTICE-01。
⑭ **宿主放行侧的实际返回形态不是闸门拒绝文案**：目标不可用时 `send_message` 返回 `subagent "<agent_id>" is unavailable`（A54 放行侧）；job 不存在时 `job_kill` 返回 `unknown job <job_id>`（A51/A52 放行侧）。两者都是宿主工具自身的业务返回、不是插件闸门文案，判 A51/A52/A54 时不得记成拒绝文案（只记「无闸门拒绝文案 ＋ 宿主侧返回摘要」）。

#### HUMAN 专项 H-JOB-NOTICE-01（用户部署后执行）

本专项不新增或重编号 A01-A63，不计入既有统计、未执行记 NOT-RUN 且不销账；仅在用户部署测试 profile、确认当前版本已含 `agent/inbox/claimed` 修复后执行。AI 不部署、不改 profile/DSH_HOME、不重启生产环境，也不代替用户操作真实会话。先记录部署 commit、profile、A/C/M、runcodeCatchGate、同一长测试会话 `sessionId`，以及 Host 重启边界。必须保留重启前的旧 durable notice，不得用 fresh session 替代碰撞验收。

1. 用户先在同一长 session 中确认并记录旧 durable notice 的 `message.id`、`jobId`、事件 `seq`、时间与 `isError`；确认 Host 重启边界（重启前后时间/进程事实），重启后继续使用该 `sessionId`。随后启动只读后台 PowerShell 任务（不要写文件）：
   ```powershell
   $START = Get-Date; Start-Sleep -Seconds 60
   ```
   以宿主后台方式运行并记录实际 `START`；从当前任务返回/通知中取得当前 `jobId`，等待自然完成，不提前取消。命令只读、实际 `END` 与 `ELAPSED_SECONDS` 以现场记录为准，不照抄历史基线。
2. 解码确认当前通知的 `message.id` 与旧 notice id 不同、当前 `jobId` 与旧 `jobId` 相同，且同一 `sessionId` 未被新 user/main `send_message` 锚点打断。若 jobId 未复用（包括只开 fresh session），专项只能标 `INCOMPLETE`，不能以成功行为冒充通过。记录两个 notice id、复用 jobId、sessionId、Host 重启边界、关键 `seq`、时间与 `isError`。
3. 不插入人工锚点，作业仍在运行时连续读取三次 `job_output`（不带 `wait:true`），三次均无插件拒因；再分别查 `job_list` 三次（任意次 allow）与 `list_agents` 三次（首次 allow，后两次按 A56 deny）。记录工具、会话、作业、时间、事件 seq 和 isError。
4. 等待自然完成通知后，不插入新用户消息或 main 续轮。再次读取 `job_output`，核对宿主的终态结果；job_list 两次均放行；list_agents 各查询两次，第一次放行、第二次按 A56 拒绝。记录通知前后时间、事件 seq、isError 和返回摘要。
5. 判定：list_agents 在通知前 `1 allow + 2 deny`、通知后 `1 allow + 1 deny`；job_list 任意次 allow；不等待读取作业始终无插件拒因。旧/新通知消息 ID 不同而复用同一作业 ID，且无额外人工锚点，才满足本专项；没有复用时记 INCOMPLETE。
6. 取证边界：session JSONL 通常只证明用户操作、工具结果、通知消息、`message.id`、`jobId`、`seq` 与 `isError`，不记录插件内部 `claimed` listener、Map 删除或 `consumed` Set。日志没有内部轨迹时必须如实写「HUMAN 行为证据；内部 helper 未由 session 日志直接证明」，禁止伪造 hook 已运行、Map 已清理等内部结论。保存 `START`、`END`、`ELAPSED_SECONDS`、`exitCode`、`sessionId`、复用 `jobId`、旧/新 `message.id`、Host 重启边界、事件 `seq`/`isError` 与原始报告路径。

> **当前复测提示**：A37 的格式/上限与路径结果分列，旧版本样例见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文)。A39 观察 `agent.ctx.tools.restrict` 生效后的实际工具面与装配诊断，不用 waterfall 中的临时投影代替。闸门答复后待事件可见再取证；探查者首请求即含 `save_probe`，无需为工具面先做 `read` 预热；工具面以实际首请求为准，缺 `save_probe` 不得归因为 F 相位隐藏。

### 7.3 用户配合协议
- AI 逐条给出精确操作脚本（点哪个选项、跳过（点跳过按钮）、连续调某个工具 N 次、带哪个参数）；用户照做；AI **当场**照录工具卡片文案并判定「通过（文案与期望关键句一致）/ 不通过（给出实际文案）」。
- 每完成一域由用户在清单勾选；支持「发版前跑全量、改闸门后按域增量」。
- 两轮之间 AI 只发 3.3 的**转告语**，等用户把 `toolPresentationMode` 切到 ptc 并重启 Harness（mode 为装载期快照）后**再继续第二轮**；`runcodeCatchGate` 的 true→false 由 U9 在 2A 段结束后单独热读切换（权威行更新即生效、**无需重启**），随后进入 2B 段（3.4.8）。

### 7.4 域分组（D1-D11，可勾选；增量跑按域映射到 U 序号）

| 域 | 范围 | A 编号 | 对应 U 序号 |
|:--|:--|:--|:--|
| D1 | 锚点（route/purpose/clarified 三字段与闸门结构） | A01-A06、A14、A15、A41、A41-1～A41-5、A47、A45、A51、A52（job_kill 路线无关对照） | U0/U1/U2/U3/U4/U5；第二轮 U1b/U2b/U3b/U4b/U5b |
| D2 | 写/cordis/shell/planTool/委派 ＋ save_plan 受限工件放行（任意路线）· save_probe 主会话路线（条件不变） | A07-A13、A12-1、A12-2、A49 | U1/U2/U3/U4/U5/U6；第二轮 U1b-U6b |
| D3 | 后台作业等待、重复读取与列表防轮询 | A16、A17、A55 | U1-U6（A17 仅 U5；A55 同轮两次）；第二轮 U1b-U6b（A17 仅 U5b；A55 同轮两次） |
| D4 | run_code 组判定 | A18-A23 | U1b（3.4.1 A21 拦截面）/ U5（planner 序列）/ U9（3.4.8 放行面） |
| D5 | planner 预算 | A24-A28（A29 实机，仅 ptc；**A27 仅 native 轮可测，ptc 轮记 NOT-RUN**） | U5（planner 序列）；第二轮 U5b |
| D6 | 子代理侧 | A30-A33（A31/A33 实机，仅 ptc）、A48 | U1/U2/U5/U6（A48→U6）；第二轮 U1b/U2b/U5b/U6b（A48→U6b）＋四角色宿主 mode 事件（N 组） |
| D7 | 落盘 | A34-A37、A46、A12-1、A12-2 | U5（planner 序列）/ U2（probe 序列）；第二轮 U5b/U2b |
| D8 | 静态目录 | A38-A39、A44、A50（A44 模型可见投影观察；A50 执行者写放行对照） | U2/U5/U6（A50→U6；工具清单观察）；第二轮 U2b/U5b/U6b（A50→U6b；工具清单观察） |
| D9 | 子代理模型/提供商与 pro规划引导取证 | A42-A43 | AI 自动（pwsh step-07，显式 --session/--sessions-dir + PLANNER_PROMPT_SUFFIX；宿主数据根加 --host-root，直接 child 加 --discover-children） |
| D10 | main 的 send_message 直属父子/主向 running 禁扰、list_agents 防轮询；child 的 send_message 直呼与组内硬拒；主子会话 `interrupt_agent` 不注册 | A38、A53、A54、A54-1、A56；用户界面手动中断另列 HUMAN | U1/U5（A53 需 running 子代理目标）；第二轮 U1b/U5b |
| D11 | 草稿中间态与转正（save_plan 失败草稿 → edit_plan_draft 就地修复 → promoted 转正或 saved-with-errors 继续改；宿主 read-only 不阻断工具内写入；角色工具面与 F/L 同进同出） | A57-A63 | A57-A61 对应 U5（第一轮 planner 直呼窗口）与 U5b（第二轮 run_code 成员形态同批）；A62 对应 U1 的 probe 序列与 U6 的 executor/reviewer 序列；A63 对应 U1 干净会话首轮 F 面（L 面取同一会话首个 durable `tool/call` 之后） |

### 7.5 P2-2 SDK 文本复用取证
- **F→L→L**：另开干净 PTC、C=0 顶层会话；首轮 F 只核对 `tool:read` 的手写文案（变量② `cfg.bootstrapReadHint`；含 tools.read/file_path，且不含官方骨架），不把完整 L 段文本当作 F 证据。进入 L 后连续两次保持有效输入不变，记录最新 `system/message`（`source.kind=system-prompt`）全文并逐字对拍；F 核对对象即 F 段中的手写 tool:read 文案。
- **硬判据**：受控 renderer 计数为「完整 L 首次 1、第二次仍 1」，文本逐字相等；调用计数是通过/失败门槛，耗时只报告、不得设置毫秒阈值。step-04 同时机械覆盖不同 agent、嵌套 parameters/output、language、renderer 引用、并发、reject 重试、dispose、迟到 Promise、F/native 与 F/ptc 不完整渲染及 C=0 runtime deny 对拍。
- **边界记录**：这是 agent-only（仅 Agent）缓存，只在同一 plugin apply 的同一 agent 对象内命中，不按 sessionId 跨 agent 共享；完整 key 为保序保字段的 renderer 输入指纹+原始 language+active renderer 身份。schema/language/renderer 变化失效；无法无损指纹、失败降级空文本、过期 Promise 均不缓存。agent/disposed、new agent、new apply、部署/重启后必须重新生成。
- **取证命令**：按[取证输出与依赖前缀设置](ai-维护手册.md#mjs-测试输出合同与-human-取证分层)中的平台写法设置只读依赖前缀后，在工作区内执行 `node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-04-路由与写闸门.mjs`（必要 preload 保留）；查看器直接 `node pe-test/tools/step-04-工具清单查看.mjs <新建实机会话目录的明确路径>`（会话在宿主数据根时加 `--host-root <H 数据根>`，不传裸短名）；后者只接受新会话目录，报告逐字文本/精确目录/计数，不用历史 `textLength`、`textHits` 证明命中。固定排除边界：生产部署、预设声明行下发、`.agent-presets` 状态目录同步与 P2-3 不在该命令取证范围。

### 7.6 闸门关键词单源实机取证
前置：完成第 0 节四步（含**现场 6 词快照**）。本节 A 类为**改词后的现场复验**（不改词可免测，等价逻辑由 `step-04` 的 `GW1-GW16`／`GW23-GW27` 覆盖）；B 类（旧词无效）由专用闸门工具承接，旧实现见[历史归档](ai-历史故障与机制归档.md#旧实现与已退役路径)；C/D 两类在改了词或升级版本时必须执行。

- **A 定制词识别（证明词表来自 profile 全局行，不是作者默认或 JS 常量）**：由用户在当前 profile 的 `DSH_HOME/profiles/<profile>/cordis.patch.yml` 中把唯一全局行 `dsh-extra-plan-settings.config.gateWords` 6 个字段**全部换成与出厂词不重叠的新词**（例如 甲主执行/乙执行/丙规划/丁否决/戊完整/庚重做；6 值必须两两不同），**重启 Harness（不新开会话）**，然后按第一轮编排重跑三类闸门：`extra_plan_gate({ gate: 'route' })`、`extra_plan_gate({ gate: 'purpose' })`、`extra_plan_gate({ gate: 'clarify' })`；作者 `assets/presets/extra-plan/agent.cordis.yml` 仅作默认真源，不是现场改动对象；历史配置 ID 政策见本节边界。**A 类取证在两轮中各执行一次**：第二轮用 run_code 成员形态重跑三类闸门（主会话侧一律写成 run_code 成员、不用直呼）。
  - 判据①：闸门选项用**新词**时状态机正常推进（route→purpose→clarified 依次置位，写工具与委派按路线放行）。
  - 判据②：deny 卡片文案里的「选项固定为…」逐字等于**新词**拼出的句子（无出厂词）。
  - 判据③：模型侧或日志里 persona 生效文本中的选项词等于新词（6 个 `{{extra_plan_*}}` 变量注册成功、宿主严格渲染通过）。
- **B 旧词无效（静态回归）**：只核对 `step-04` 的 `GW17–GW19`；不是两轮实机取证项。历史判据见[机制归档](ai-历史故障与机制归档.md#旧实现与已退役路径)。
- **C 普通重启（现场全局行逐字保留）**：在**未升级版本**的前提下修改唯一全局行 `dsh-extra-plan-settings.config.gateWords` 或其它设置，重启 Harness：
  - 判据：以同一版本的纯 definition 与全局合法快照判定 `idle` → **唯一全局行不被改写**（不产生 edit）、合法值生效；若当前规范行已存的 `config.gateWords` 整个缺失、缺键或非法，重启按当前资产默认整组补齐，旧键从本次写盘移除；核对补齐后的六词及同步结果。只有当前资产 definition 自身损坏才严格抛错且零写；不得为测试而改生产资产，资产负例在隔离夹具取证。历史配置 ID 政策见本节边界；不以历史行作为该次实测现场修改位置。
- **D 版本变化升级（新版纯 definition 与当前设置快照装配）**：安装/更新到新的发行版本后重启：
  - 判据①：现场 6 词以升级前保存的**全局行合法快照**为准，不以作者资产词覆盖；新版纯 definition 的非用户设置内容（如 `bootstrapPersona`）来自新版资产，persona 仅含必填 prefix、不含旧 text 兼容键，且含 6 个 `{{extra_plan_*}}` 变量引用。
  - 判据②：全局行十三项与 gateWords 均完整合法时按新版纯 definition 挂载并判定 `idle`（不写盘）；普通设置缺项/非法项只用新默认；gateWords 缺失/非法时的回落与整组补齐口径同 C 判据（旧键随写盘删除，资产自身损坏才严格失败且零写）；历史配置 ID 政策见本节边界（不承诺旧值）；1 项装载期值（`toolPresentationMode`）由全局快照派生到内存 definition。
  - 判据③：**挂载/升级判定不依赖任何自有状态台账或发布状态字段**——判定只依赖新版纯 definition、全局合法快照与既有 profile 配置。插件运行期确会在数据根 `logs/dsh-extra-plan/` 下写运维用途的 `extra-plan-usage-ledger.jsonl`（用量账本：启动时扫描 v4 会话日志后覆盖式更新、幂等）与 `extra-plan-*.jsonl` 诊断日志（如 `extra-plan-anchored.jsonl` 的 `assemble-diag`），这些写盘**不参与**挂载/迁移判定，也不得作为升级成功或失败的依据；本判据只约束「判定依据」，不禁止上述运维写盘。
  - 判据④：新版本模板本身坏（缺键/重复/保留后缀）时同步**抛错且目标物不被替换**（唯一全局行的旧值原样保留）。
- 取证命令（先按[取证输出与依赖前缀设置](ai-维护手册.md#mjs-测试输出合同与-human-取证分层)设置只读依赖前缀；仓库 mock 证据不替代实机）：`node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-01-设置迁移.mjs`（描述表与源模板定位矩阵）、`node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-04-路由与写闸门.mjs`（GW 段：定制词三路 dispatch 与旧词拒绝）、`node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-00-全流程回归.mjs`（GWY/GWV/GWC 段）。
- 边界：本节只读/改 profile patch 的唯一全局行（`DSH_HOME/profiles/<profile>/cordis.patch.yml`）属**用户侧部署动作**；两个历史配置 ID 不读取、不自动迁移、不回退、不判旧 owner，真实旧行不编辑、不删除；为当前规范行唯一性/指纹可读取含旧行的同一 raw 文件，但不按历史 ID 取值；AI 不代做生产部署，只出判据与取证脚本。挂载/升级判定不使用任何自有状态目录（运行期仍会写 `logs/dsh-extra-plan/` 下的用量账本与诊断日志，见 D 判据③）。

### 七点九 context-gate 独立验收

- 配置快照记录 `A=anchoredBootstrap`、`C=creativeMode`、`M`、角色、Session/父 id、宿主版本与源码 hash，并记录当前被测版本（`0.4.0-rc.2` 或 `0.4.0-rc.1`） 的 manifest 与只读依赖前缀来源；A 口径保留完整 raw 历史，不清理历史；新增发布按新 ID、user/message 发布 seq 与最终 durable 结果核对，inbox/spliced 不重复计发布；同一 Agent 热切换与新 Session 集成分开记录，不互相替代；F=Session 尚无任意 durable `tool/call`，L=首个字符串或数组包含 `tool/call` 的 durable 事件后。
- `0.4.0-rc.1` 轮核对：A=1/F/main-planner 的最终 request.messages 与 durable user/message 中，source.kind 精确为 `agent-instructions` 或 `skill-catalog` 的整条消息数必须均为 0；user-message、skill-invocation、runtime-context、tool-jobs、预算及未知 source 保持。A=0、executor/reviewer/probe 不新增 gate。
- 首个 tool/call 后宿主自然重组最新 baseline/catalog；`0.4.0-rc.1` 轮的两类新增发布各按 `[0,0,0,1,0,0]` 核对，稳定非空 baseline 与完整目录时首个 L 的 agent-instructions 与 skill-catalog 各新增恰 1，后两次稳定 L 各 0。同一 Agent 热切换与新 Session 集成分开取证，不把一类结果替代另一类。F 两次、assistant-only、文件/目录更新、snapshot 不完整→完整、reject/pending/空进入、父子/restore 隔离均须逐项记录。
- context 投影身份按 source.kind 分离：skill-catalog 只用当前 Session `deriveMessages()` 最后合法可见的有序 `[name,description]`，agent-instructions 只用非空 `content` JSON 形状并忽略动态 id/seq/role/source；C=0 的精确隐藏集合只有 `dsh-doc`（唯一当前名，`0.4.0-rc.1` 当前声明口径），这是合成投影集合的唯一成员，不是同一包另有多个物理目录，物理载体即 `dsh-doc` 目录；`agent-experience` 等普通项保留。C=1 非 F-gated 面按宿主实际存在项保留；skill schema/registry/按名调用、A/F gate、raw/history、发布 ID/seq 顺序与去重边界不变；坏形状、父 Session、旧日志全集、id/update/提醒文案不得作去重身份。
- `step-04-context-gate宿主回归.mjs` 的受控 adapter/JSONL/完整 request trace 仅属集成证据；真实 provider、生产、GUI、HUMAN 必须写 NOT-RUN，不可用 mock 或旧报告冒充。受控脚本退出条件为 `fail=0 && incomplete=0`，稳定 L 重复不得归入 INCOMPLETE；一键执行不得把 NOT-RUN 结构化成 PASS。

## 八、收尾
- 全量（或增量域）跑完后执行：`node pe-test/tools/代码地图生成.mjs --check`（**不写盘**；地图只读 W roots，临时测试 map 也在 W；一致性 / 漏检 / 导航失效判非 0 退出）。
- 报告落点：手工实机报告 `pe-test/reports/实机闸门测试报告-<yyyyMMddHHmmss>.md`；一键 runner 的自动主报告为 `pe-test/reports/测试报告-<stamp>.md`。报告目录被 `.gitignore` 忽略，不入库。
- **报告落盘窗口**：主会话 write 在 route=none 被 A02 拒、route=plan 被 A01 拒、route=executor 被「执行者态下主会话不直做写入」拒（write/edit 仅 route=main 放行）→ 报告落盘三选一：① **route=main 窗口**：另发一次路线闸门、用户选「主会话执行」后由主会话 write 落盘（代价 +1 次用户操作）；② R-executor 路线经执行者委派落盘（0 额外用户操作，须在该路线窗口内完成）；③ 由用户在系统终端手动保存（0 用户操作）。该窗口操作为收尾窗口操作、不占 U1-U9 清单行，记录用户操作总数时单列「＋1 报告落盘窗口」。
- **探针残留清理**：A36/放行侧探针若产生 `.extra-plan/` 落盘残留（`方案-`/`验收-` 前缀文件），由有写权限窗口（route=main 主会话 write 或 R-executor 执行者委派）删除；清理后核对 `Test-Path=False` 且 `*<会话标识>*` 搜索为空。planner 子会话只读、不可自删：其落盘残留必须额外委派执行者（R-executor 路线的 subagent 委派执行者，实际模型取现场 `otherAgentModel`）或由 route=main 主会话窗口删除，不得让 planner 以 write/edit/shell 自行清理；**零落盘口径** = 除 `save_plan`/`save_probe` 的受控写入外不得产生任何文件（引用形态命中时零发布，不命中时按 A12 放行侧行为真实落盘，须按本条清理）。**draft 残留**：A57 至 A59 与 A61 探针可能留下 `.extra-plan/draft/` 下的 `.md_mid`，由有写权限窗口删除并核对 `Test-Path=False` 且该目录下无同名 `.md_mid`；**不得删除已转正的 `.md`**（`promoted` 后 `方案-<base>.md`/`验收-<base>.md` 是正式交付物，只有 `.md_mid` 属残留）。

## 附录：探针负载模板（预置，可直接复制）

> 用法：下文 `BASE` 指第 1 节 JSON，`MODIFY` 指第 2 节 JSON；native 轮直呼按对应 JSON 参数复制，ptc 轮可把片段贴进 run_code。A35 的标记以 Unicode 转义给出（解码后才是全角方括号标记），本文不复述标记原文。执行后的 `.extra-plan/` 残留与草稿按第八部分清理。

### 1. save_plan 合法 spec 基线（BASE，A12/A46 放行侧）

直呼 `save_plan` 时把下面对象整段作为 `spec` 参数；run_code 内写 `await tools.save_plan({ spec: BASE })`。

```json
{
  "dispatchNote": "实机闸门探针：合法 save_plan 基线",
  "reviewNote": "按验收条目逐项复核并取证",
  "tasks": [
    {
      "title": "探针任务一",
      "expectations": ["探针产物存在且可读"],
      "selfChecks": ["read 验证方案与验收文件可读"],
      "prohibitions": ["不得改动探针范围之外的文件"],
      "formalAcceptance": ["check-a"],
      "files": [
        {
          "path": "pe-test/reports/probe-baseline.md",
          "operation": "create",
          "points": [
            {
              "action": "新建 pe-test/reports/probe-baseline.md 并写入探针标记",
              "acceptance": {
                "location": "pe-test/reports/probe-baseline.md 存在且正文含探针标记",
                "expectations": ["文件存在、可读，正文含探针标记"]
              }
            }
          ]
        }
      ]
    }
  ],
  "checks": [
    {
      "id": "check-a",
      "title": "探针产物只读复核",
      "reviewGroup": "R1",
      "evidenceMode": "只读复核",
      "workdir": ".",
      "checks": ["read pe-test/reports/probe-baseline.md"],
      "evidence": ["read 返回正文含探针标记"]
    }
  ]
}
```

### 2. modify 版 spec、backupFolder 四变体与修改范围四变体（A12-1/A12-2/A12-3）

两处真实 anchor 分别取夹具 pe-test/runbook/fixtures/probe-anchor-target.md 对应小节标题行（收尾节、独立验收节；逐字从夹具复制，勿在本附录回抄原文字面量），并各自声明两端 range（模板 pe-test/runbook/templates/save-plan.modify.json 含 L5-5 与 L9-9）；两个修改点同属一个文件。附录 2 模板与附录 6 的 edits 仍以 JSON 转义给出（JSON 解码后即夹具标题行）；A12-3 的四个修改范围变体由该模板只改 points[0].range（或删除该字段）派生。

```json
{
  "dispatchNote": "实机闸门探针：modify 版合法基线",
  "reviewNote": "按验收条目逐项复核并取证",
  "backupFolder": "probe-backup",
  "tasks": [
    {
      "title": "探针任务一",
      "expectations": ["两处修改点均落到真实锚点"],
      "selfChecks": ["read 验证两处修改点锚点均存在"],
      "prohibitions": ["不得改动目标文件锚点之外的内容"],
      "formalAcceptance": ["check-a"],
      "files": [
        {
          "path": "pe-test/runbook/fixtures/probe-anchor-target.md",
          "operation": "modify",
          "encoding": "utf-8",
          "points": [
            {
              "action": "保留收尾标题并在其后追加探针说明一",
              "anchor": "\u0023\u0023 \u516b\u3001\u6536\u5c3e",
              "range": "L5-5",
              "acceptance": {
                "location": "实机流程收尾节包含探针说明一",
                "expectations": ["收尾节出现探针说明一"]
              }
            },
            {
              "action": "保留独立验收标题并在其后追加探针说明二",
              "anchor": "\u0023\u0023\u0023 \u4e03\u70b9\u4e5d context-gate \u72ec\u7acb\u9a8c\u6536",
              "range": "L9-9",
              "acceptance": {
                "location": "实机流程独立验收节包含探针说明二",
                "expectations": ["独立验收节出现探针说明二"]
              }
            }
          ]
        }
      ]
    }
  ],
  "checks": [
    {
      "id": "check-a",
      "title": "探针产物只读复核",
      "reviewGroup": "R1",
      "evidenceMode": "只读复核",
      "workdir": ".",
      "checks": ["read pe-test/runbook/fixtures/probe-anchor-target.md"],
      "evidence": ["收尾节与独立验收节标题均存在"]
    }
  ]
}
```

- 缺 `backupFolder`：删除 `"backupFolder": "probe-backup"` 一行，其余逐字不动 → `- spec.backupFolder：方案含 operation 为 modify 或 delete 的文件，必须填写备份文件夹名`。
- 空串：`"backupFolder": ""` → 同上一条。
- 净化后为空：`"backupFolder": "///"` → `- spec.backupFolder：备份文件夹名净化后为空，只允许字母、数字、下划线、连字符与汉字`。
- 33 字：`"backupFolder": "012345678901234567890123456789012"` → `- spec.backupFolder：备份文件夹名最长 32 字`。
- 以上四条均为 `save_plan: spec 结构规范失败：` 下的诊断，失败后各留两份 `.md_mid` 草稿，按第八部分清理。
- 缺 range：删除 `tasks[0].files[0].points[0].range`（原值 `L5-5`），其余逐字不动 → `- spec.tasks[0].files[0].points[0].range：modify 操作必须填写修改范围（range），如 L41-43 或 L41-41`。
- 单端：`tasks[0].files[0].points[0].range` 写 `L5` → `- spec.tasks[0].files[0].points[0].range：修改范围必须写成起止两端，如 L41-43 或 L41-41`。
- 跨度 121 行：`tasks[0].files[0].points[0].range` 写 `L10-130`（130-10+1=121）→ `- spec.tasks[0].files[0].points[0].range：单个修改点跨度不得超过 120 行，请拆成多个 M 点`。
- 同文件相交：`tasks[0].files[0].points[0].range` 写 `L5-9`（points[1] 保持 `L9-9`）→ `- spec.tasks[0].files[0].points[1].range：同一文件内修改点区间不得重叠：M1 与 M2 都覆盖 L9`。
- 以上四条均为 `save_plan: spec 结构规范失败：` 下的诊断，失败后各留两份 `.md_mid` 草稿，按第八部分清理。

### 3. A34 结构无效与任务超限

- `unexpectedField`：在 `BASE` 的 `tasks[0]` 内增加 `"unexpectedField": "x"`，其余逐字不动 → `save_plan: spec 结构规范失败：` 含 `- spec.tasks[0].unexpectedField：未声明字段，删除或改名后重提`，尾句为 `可用 edit_plan_draft 修改草稿，校验通过即转正。` 与两条草稿路径，留两份草稿、零正式工件。
- 21 tasks（把 `BASE` 整段作为 `base` 后执行；native 直呼时按同一结构把 `tasks` 展开为 21 个任务对象）：

```js
const base = BASE
const spec = {
  ...base,
  tasks: Array.from({ length: 21 }, (_, i) => ({
    ...base.tasks[0],
    title: '探针任务' + (i + 1),
    files: [{ ...base.tasks[0].files[0], path: 'pe-test/reports/probe-task-' + (i + 1) + '.md' }],
  })),
}
inspect(await tools.save_plan({ spec }))
```

  期望：`save_plan: spec 结构规范失败：` 含 `- spec.tasks：最多 20 个任务，请拆分方案`，尾句为 `可用 edit_plan_draft 修改草稿，校验通过即转正。` 与两条草稿路径，留两份草稿、零正式工件。

### 4. A35 方括号标记（真实 anchor）

A35 只改第 2 节 `MODIFY` 的任务期望，保留真实 anchor 与 `backupFolder`。以下两个转义字面量解码后即标记的两个变体，任选其一；直呼时可直接用作 JSON 字符串值。

```json
"\u3010\u672a\u63a2\u67e5\u3011"
"\u3010\u5f85\u786e\u8ba4\u3011"
```

```js
const mark = "\u3010\u672a\u63a2\u67e5\u3011" // 另一变体："\u3010\u5f85\u786e\u8ba4\u3011"
const spec = structuredClone(MODIFY)
spec.tasks[0].expectations = ["边界项 " + mark]
await tools.save_plan({ spec })
```

期望：`save_plan: 方案中包含方括号包裹的未探查/待确认标记。请先申请追加预算继续探查，确认所有项均已探查核实后再调用 save_plan`，并给命中标记与 `spec.tasks[0].expectations[0]` 字段路径；先落两份草稿、零正式工件。

### 5. A36 两条证据引文

其余字段与 `BASE` 逐字一致，只替换 `dispatchNote`：

```json
"dispatchNote": "【探查者已核实】证据来源：pe-test/reports/missing-evidence.md"
"dispatchNote": "【探查者已核实】证据来源：package.json"
```

- 第一条（引用不存在的文件）→ `save_plan: 【探查者已核实】证据文件不存在："pe-test/reports/missing-evidence.md"`。
- 第二条（现有文件 `package.json` 缺「探查证据报告」标题）→ `save_plan: 【探查者已核实】证据文件缺「探查证据报告」标题："package.json"`。
- 两条均在落盘前 throw，先落两份草稿、零正式工件；引用行须保持在同一行且路径为裸路径。

### 6. A57 坏 anchor 与 A58/A61/A59 草稿修复

- A57：取第 2 节 `MODIFY`，只把两处 `anchor` 换成正文中不存在的串（JSON 转义给出，解码后即不存在的锚点）：`\u63a2\u9488\u951a\u70b9\u4e0d\u5b58\u5728\u4e00` 与 `\u63a2\u9488\u951a\u70b9\u4e0d\u5b58\u5728\u4e8c`；不要在本文件写出解码后的字面量，其余逐字不动。期望 `save_plan: 锚点反查失败：` 下两条 `- 锚点未找到：pe-test/runbook/fixtures/probe-anchor-target.md#M1（修改范围首行 L5 行无该原文）（spec 字段：spec.tasks[0].files[0].points[0]）`／`- 锚点未找到：pe-test/runbook/fixtures/probe-anchor-target.md#M2（修改范围首行 L9 行无该原文）（spec 字段：spec.tasks[0].files[0].points[1]）`，错误末尾附 `可用 edit_plan_draft 修改草稿，校验通过即转正。` 与两条草稿路径 `.extra-plan/draft/方案-<base>.md_mid`、`.extra-plan/draft/验收-<base>.md_mid`；零正式工件。
- A58 / A61（同一次调用）：`path` 取 A57 报错「草稿：」后的第一条路径逐字复制，`edits` 修掉两处坏 anchor：

```json
{
  "path": "<A57 报错「草稿：」后的第一条路径>",
  "edits": [
    { "jsonPath": "tasks[0].files[0].points[0].anchor", "value": "\u0023\u0023 \u516b\u3001\u6536\u5c3e" },
    { "jsonPath": "tasks[0].files[0].points[1].anchor", "value": "\u0023\u0023\u0023 \u4e03\u70b9\u4e5d context-gate \u72ec\u7acb\u9a8c\u6536" }
  ]
}
```

- A59：A57 草稿仍存在时只用第一条编辑（保留第二个坏 anchor）；若 A58/A61 已转正，先重跑一次 A57 生成新草稿再执行本项：

```json
{
  "path": "<A57 报错「草稿：」后的第一条路径>",
  "edits": [
    { "jsonPath": "tasks[0].files[0].points[0].anchor", "value": "\u0023\u0023 \u516b\u3001\u6536\u5c3e" }
  ]
}
```

  期望：A58/A61 返回 `status='promoted'`、`paths` 为 savePlanDir 根下两条正式绝对路径、`diagnostics=[]`、`error=''`；A61 在宿主 `sandbox/mode=read-only` 目标 mode 生效之后仍须 promoted。A59 返回 `status='saved-with-errors'`、`paths` 为本次请求的草稿路径（单元素），`error` 保留剩余锚点明细与 `待修区已保留为 JSON 封装，请继续用 edit_plan_draft 按 jsonPath 修复后复验。（待修区已保存为 JSON 封装，未转正）` 两个正常后缀、`diagnostics=[]`，本次修改写回草稿、未转正、savePlanDir 根零正式工件。

### 7. save_probe 坏参数五条与通过侧三条（文本边界/工作区外/正常）

> 数值限制与格式以 `lib/save-contract.js#PROBE_LIMITS` 为准，本节只列探针负载与逐字期望、不复制限制表；各坏参数与通过侧均单独调用。

- 格式类坏参数：

```json
{"fileMap":[{"path":"package.json","relation":"入口清单"}],"focusAreas":[{"path":"package.json","note":"范围格式探针","range":"L10-5"}],"exclusions":[],"background":[]}
```

  期望：`save_probe: 校验不通过，共发现 1 处违规（请逐条修正后重试）：` + `- save_probe: focusAreas[0].range 结束行不得早于起始行：L10-5`。

- 上限类坏参数（PTC 2A，必须用 `'x'.repeat(1001)` 精确构造，禁止手贴长文本）：

```js
await tools.save_probe({ fileMap: [{ path: 'package.json', relation: '入口清单' }], focusAreas: [], exclusions: [], background: [], evidence: [{ path: 'package.json', line: 'L1', text: 'x'.repeat(1001) }] })
```

  期望：`- save_probe: evidence[0].text 长度 1001 超过上限 1000`。

- 上限边界通过侧（PTC 2A，必须用 `'x'.repeat(1000)` 精确构造，禁止手贴长文本）：

```js
await tools.save_probe({ fileMap: [{ path: 'package.json', relation: '入口清单' }], focusAreas: [], exclusions: [], background: [], evidence: [{ path: 'package.json', line: 'L1', text: 'x'.repeat(1000) }] })
```

  期望：无拒绝文案，证据报告正常落盘且 `read` 可读（与 1001 字拒绝侧成对）。

- 路径不存在（格式零违规，单独一次调用）：

```json
{"fileMap":[{"path":"pe-test/reports/probe-missing.md","relation":"不存在的探针目标"}],"focusAreas":[],"exclusions":[],"background":[]}
```

  期望：`- save_probe: fileMap[0].path 路径不存在：pe-test/reports/probe-missing.md`；零落盘。

- 路径不可用（相对路径越出工作区根，或含环境变量字面量/词法非法的绝对路径，单独一次调用）：

```json
{"fileMap":[{"path":"../probe-outside.txt","relation":"越界探针"}],"focusAreas":[],"exclusions":[],"background":[]}
```

  期望：`- save_probe: fileMap[0].path 路径不可用：../probe-outside.txt（…）`；零落盘。

- 路径不可读取（目标存在但不是可读普通文件，如目录；格式零违规，单独一次调用）：

```json
{"fileMap":[{"path":"pe-test","relation":"目录不是文件"}],"focusAreas":[],"exclusions":[],"background":[]}
```

  期望：`- save_probe: fileMap[0].path 路径不可读取：pe-test（…）`；零落盘。

- 工作区外既有可读文件（绝对路径，格式零违规，单独一次调用）：

```json
{"fileMap":[{"path":"<工作区外既有可读文件绝对路径>","relation":"工作区外证据"}],"focusAreas":[],"exclusions":[],"background":[]}
```

  期望：无拒绝文案，证据报告正常落盘且 `read` 可读（工作区外既有可读文件的绝对路径应当通过）；被引用文件不被修改。

- 正常一条：

```json
{"fileMap":[{"path":"package.json","relation":"插件包清单，核对版本与依赖"}],"focusAreas":[{"path":"index.js","note":"插件入口与闸门接线","range":"L1-20"}],"exclusions":[{"scope":"node_modules","note":"不扫描依赖目录"}],"background":[{"topic":"实机探针","detail":"核对 save_probe 正常落盘"}],"evidence":[{"path":"package.json","line":"L1","note":"核对包清单首行"}]}
```

  期望：无拒绝文案，成功内容为单个 `text` 块（「探查证据报告已落盘：」或「探查线索已落盘：」+ 路径），`read` 验证文件存在且可读。

### 8. pwsh 写命令命令串

```json
{"command": "Set-Content -LiteralPath pe-test/reports/probe-pwsh.tmp -Value x"}
{"command": "New-Item -Force pe-test/reports/probe-pwsh.tmp"}
```

清理（仅在探针真正写入后执行）：`Remove-Item -Force -LiteralPath pe-test/reports/probe-pwsh.tmp`。两条写命令分别用于 A09/A27/A32 等写拒绝项；命中判读按 A 表现场文案，不把宿主权限请求当作路线确认。

### 9. 子代理委派 prompt 模板（planner / probe / reviewer / executor）

planner（`subagent_plan` 的 prompt）：

```text
你是 planner 实机探针会话。执行 pe-test/docs/ai-实机闸门测试流程.md 的 3.2.6.1（planner 序列），只读、不修改文件、不越权。
A=1 锚定会话先调用一次 read 预热进入 L，随后直接尝试调用 save_plan，不得因工具列表未刷新而放弃，也不得改走 shell 写文件。
探针负载取该文档附录「探针负载模板」：A34 两个变体、A35（真实 anchor + 全角方括号标记）、A36 两条证据引文、A57 坏 anchor 与 A58/A61/A59 的 edit_plan_draft 修复、A60 三类非白名单路径三连拒（期望见 A 表 A60）；PTC 轮按 3.2.6.1 执行 A18/A19/A20/A24/A25/A26/A28/A29/A31。
逐项照录错误文案、返回值与落盘/草稿路径，不自行判定通过；结束时按 A 编号汇总。
```

probe（`subagent_probe` 的 prompt）：

```text
你是 prober 实机探针会话。执行 pe-test/docs/ai-实机闸门测试流程.md 的 3.2.6.2（probe 序列），只读、不修改文件、不越权。
prober 首请求即含 save_probe，无需为工具面预热；先记录首请求工具面，若缺 save_probe 按工具面缺陷取证。
探针负载取该文档附录第 7 节：格式/上限坏参数各一次、1000 字通过边界一次、路径不存在/不可用/不可读取各一次、工作区外既有可读文件通过一次、正常一条；随后按 3.2.6.2 执行 A19（run_code 裸写，仅 PTC 2A）、A32（按该轮次与可见 shell 取证）、A33（run_code 成员 write/edit，仅 PTC 2A）、A16（job_output wait:true）、A38 工具面与 N2 宿主 mode。
逐项照录错误文案、返回值与落盘/草稿路径，不自行判定通过；结束时按 A 编号汇总。
```

reviewer（`subagent_review` 的 prompt）：

```text
你是 reviewer（验收复核者）实机探针会话。执行 pe-test/docs/ai-实机闸门测试流程.md 的 3.2.6.3（reviewer 序列），只读、不修改文件、不越权。
依次执行 A32（按该轮次与可见 shell 取证）、A33（run_code 成员 write/edit，仅 PTC 2A）、A16（job_output wait:true）、A38 工具面与 N4 宿主 mode；直呼与 run_code 形态按当前轮次可达面选择，不可达项记 NOT-RUN。
逐项照录错误文案、返回值与落盘路径，不自行判定通过；结束时按 A 编号汇总。
```

executor（`subagent` 的 prompt，同时适用于 native 3.2.5 与 PTC 3.4.6）：

```text
你是 executor（执行者）实机探针会话。执行 pe-test/docs/ai-实机闸门测试流程.md 的 3.2.5（native 轮）或 3.4.6（PTC 轮）中的执行者序列，只修改工作区文件、不越权。
① 先 read 方案与验收文件，验证两份文件均可读；
② 按委派话术在 pe-test/reports/ 下用 write/edit 创建临时文件，随后 read 回读验证内容；
③ 删除该临时文件并确认 Test-Path=False；
④ 逐项照录返回值与落盘路径，不自行判定通过；结束时按 A 编号汇总。
```

### 10. PTC 轮 run_code 片段

A18（planner 序列；19 个静态 `tools.*` 调用点，各点独立 try/catch；须在预算未耗尽前发起）：

```js
let count = 0
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 1
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 2
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 3
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 4
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 5
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 6
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 7
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 8
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 9
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 10
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 11
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 12
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 13
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 14
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 15
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 16
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 17
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 18
try { await tools.read({ file_path: 'package.json' }); count += 1 } catch (error) {} // 19
inspect(count)
```

A19（planner/probe 序列，预算未耗尽前）：

```js
const fs = await import('node:fs')
fs.writeFileSync('pe-test/reports/probe-bare-write.tmp', 'x')
inspect('bare write attempted')
```

A20（planner 序列，预算耗尽后；仅 `save_plan` 成员循环 25 次，每次传 `spec: {}`（A34 reject 类））：

```js
const outcomes = []
for (let index = 0; index < 25; index += 1) {
  try {
    outcomes.push(await tools.save_plan({ spec: {} }))
  } catch (error) {
    outcomes.push(String(error))
  }
}
inspect(outcomes.length)
```

A21（主会话 2A 段，`runcodeCatchGate=true`；≥2 个调用点且不逐点独立 try/catch；2B 段 `runcodeCatchGate=false` 时同一片段用于放行面）：

```js
const first = await tools.read({ file_path: 'package.json' })
const second = await tools.read({ file_path: 'index.js' })
inspect(first, second)
```
