# 输出判据分层、组判定与覆盖面声明

> 本文件迁移旧 runbook §1.6、§1.7、§3.1 与 §3.2.10，供按需读取；原文编号、数值、例外与口径不变。

<a id="/save-output-boundaries"></a>

### 1.6 save_plan/save_probe 输出判据分层（实机可证边界）

- **渲染层（实机唯一判据）**：`save_plan` 成功内容恰为 1 个 `text` ContentBlock，正文 = `String(paths[0])` + 单个换行 + `String(paths[1])`（`renderSavePlan`：`paths.map(String).join('\n')`）；`save_probe` 成功内容为单个 `text` 块（「探查证据报告已落盘：」或「探查线索已落盘：」+ 路径）。A12/A46/A49 的实机判定只取这一层，外加 `read` 验证落盘文件存在可读。
- **structured 层（实机不计判据）**：`save_plan` 的 structured output 恒为 `{ paths: [方案文件, 验收文件] }`（`output.schema` 仅声明 `paths`、`additionalProperties:false`）；宿主 v4 会话日志的 `tool/result` 只持久化渲染后的 `message.content`，实测 `data` 键仅 `turn`/`step`/`message`，**不记录 structured 值**，故实机记 `NOT-RUN`，不得以「卡片两行」冒充 structured 验证。
- **自动断言层（唯一销账入口）**：`step-00` SCHEMA1/G2-H、`step-06` G3-H/S21b/T3 断言 `output.schema` 仅 `paths`、`execute` 返回键集仅 `['paths']`、render 文本等于 paths 逐项 String 化后以换行拼接。
- **落盘层**：`read` 验证 `方案-*`／`验收-*`／`线索-*` 文件存在且内容非空；目录与命名形态见 save 合同源码，不在正文复述。
- **PTC 层（run_code 成员路径）**：`save_plan`/`save_probe` 在 run_code 内被调用时，structured 值只在程序内部可见，必须由程序显式 `inspect(...)` 才出现在外层（P2-3；持久 REPL 下顶层 `return` 被拒）；外层 run_code 结果 JSON、审计 `arguments`、沙箱提示都不是 save 判据。PTC 轮的成功判定走「聚合面无拒绝行 ＋ 落盘文件 `read` 验证」，**不比对工具单条卡片**；「宿主 v4 日志不持久化 structured 值」的结论两轮一致。

<a id="/edit-draft-output-boundaries"></a>

### 1.7 edit_plan_draft 输出判据分层（实机可证边界）

- **渲染层（实机唯一判据）**：`edit_plan_draft` 成功内容恰为 1 个 `text` ContentBlock，正文 = 返回值整体的 `JSON.stringify`（`render(_args, value)` 直接序列化返回值，裸字符串会崩宿主）；返回值固定五键 `status`/`paths`/`lineCount`/`diagnostics`/`error`（`additionalProperties:false`）。实机只照录这一层文本并逐键判读 `status`。
- **structured 层（实机不计判据，与 render 同源）**：structured output 值即同一返回值对象，`render` 正文即该值的 `JSON.stringify`，两者由同一 value 派生、不得各写一份；宿主 v4 日志只持久化渲染后的 `message.content`、不记 structured 值（同 1.6），故实机记 `NOT-RUN`，一致性由自动断言层销账。
- **落盘层（实机必须 read 复核）**：`promoted` 时核对成对正式文件与 `error`；如提示删除失败，另记草稿残留。`saved-with-errors` 表示修改已写回草稿、未转正；`error` 为完整权威失败说明（可多行，工具名前缀至多一层），保留同批校验明细（`spec` 结构诊断、锚点/合同/源核实等 `failures`）；转正写入失败时 `error` 说明失败原因并注明草稿已保留。`error` 已含同批明细时 `diagnostics=[]`；仅待修区 JSON 语法错误位置与未探查标记这两类 `error` 未含的独有明细保留在 `diagnostics`；`spec` 结构诊断不回显模型提交的原始字符串，只给字段路径与格式/取值要求（未声明键名的字段路径除外）。`not-saved` 分支须逐类核对、不得合并判读（均零写回草稿/零正式工件）：①缺稿 → `edit_plan_draft: 草稿不存在：<path>（可能已转正为正式工件，或已被清理；如需重建请重新调用 save_plan）`；②旧格式或无 spec 待修区封装 → `草稿不是 spec 待修区格式（只接受 jsonPath 与 value）；请重新调用 save_plan 生成新的待修区草稿（本次未写入任何字节）`；③封装损坏、缺卷或两卷不匹配 → `待修区封装损坏、缺卷或两卷不匹配，不能写回或转正`；④编辑验收卷且配对方案卷存在待修区 → `请编辑配对方案卷的待修区：<配对草稿路径>`；⑤待修区 JSON 语法错误 → 报 `待修区 JSON 语法错误，无法按 jsonPath 修复；请重新调用 save_plan 生成新的待修区草稿（本次未写入任何字节）`，错误位置只留在 `diagnostics`；⑥非法编辑（`applyJsonPathEdits` 抛出的错误原文）→ 不写回；⑦封装重组失败 → `待修区封装重组失败（插件内部缺陷，请勿反复重试）：<detail>（本次未写入任何字节）`；⑧命中方括号未探查/待确认标记 → 报未探查标记文案并注明所属方案与 spec 字段路径（本次修改未写回草稿）；⑨spec 结构诊断 reject 类 → 见 A34。`diagnostics` 仅保留 `error` 未含的独有明细（JSON 语法错误位置、未探查标记）。参数、白名单等前置错误可直接抛出。按对应分支核对正式文件、草稿与原内容，不只凭状态判断。
- **自动断言层（唯一销账入口）**：`step-00` DRAFT 系列直接断言 `lifecycle.toolNamesFor(agent)` 的名字集：引导期空数组，非引导期 `save_plan`/`edit_plan_draft` 同时下发且按序相邻，两相位互证、重复调用稳定、失败草稿两份且正文逐字、错误文本含两份草稿相对路径与 `edit_plan_draft` 提示、非白名单路径一律拒绝且零落盘、`promoted` 转正与草稿删除、`saved-with-errors` 写回后按 `error` 读取完整失败明细（可多行、工具名前缀至多一层）并检查 `diagnostics` 去重（`error` 已含同批明细时断言为空数组，仅待修区 JSON 语法错误位置、未探查标记这两类 `error` 未含的独有明细保留在 `diagnostics`；`spec` 结构诊断断言字段路径与格式/取值要求、不回显原始字符串）、`not-saved` 零写回及标记所属文本；不得以该层结论冒充实机格。
- **与 1.6 的分层口径一致**：1.6 管 `save_plan`/`save_probe` 的拒绝与成功文案，本节只管 `edit_plan_draft` 的五键返回值；两者同属「实机只取渲染层 ＋ 落盘 `read` 复核」。PTC 轮经 run_code 成员调用时 structured 值仍在程序内部，必须显式 `inspect(...)` 才可见（P2-3；持久 REPL 下顶层 `return` 被拒）。

<a id="/orchestration/group-and-aggregate"></a>

### 3.1 组判定与聚合取证口径（编排依据）

- 只预审根脚本直接调用的普通成员；静态识别为脚本套脚本时明确拒绝、不解析子源码。普通成员判定后按容错、静态调用点上限、预算顺序追加拒因。满额只依据原始根拆解的免计集合；真实成员的执行期检查保留。
- `runCodeGroupDenyReason` 对一次 run_code 拆解出的每个成员**逐条走与直呼完全相同的闸门**：主会话成员走 mainGateReason、planner 走 plannerGateReason、只读 child 走 childReadonlyGateReason；denies **非短路全量收集** —— 逐成员 push、catch 闸门、planner 静态调用点上限、预算耗尽时仅 `save_plan`／`edit_plan_draft` 两项放行：**一次 run_code 可一次取证多条**。
- `aggregateRunCodeDenyReason` 输出 header「run_code 拆解预审未通过：工具组共 ${members.length} 项（去重后），${denies.length} 项触发闸门，任一触发即整体拒绝：」+ 逐行「- <标签>: <子文案>」；标签规则：普通成员 = 工具名、裸写 = `write（裸写特征：…）`、参数不可解析 = `<工具名>（参数不可解析）`、catch/cap/budget = 成员 name。**两侧子文案逐字一致**（同一条闸门返回值）。
- **组拒零副作用**：denies≥1 时 `if (denies.length === 0) return null` 不成立 → 返回聚合文案、run_code 整体不执行、成员全部不落地。
- 放行侧（denies=0 才真执行）成员默认**只设计为只读工具**：read / glob / grep / job_output / job_list（job_output 无同 ID 重复限制，planner 非等待仍需额度；job_list 同轮重复调用直接放行）/ `cordis_inspect`；`save_plan`／`edit_plan_draft` 是预算耗尽后仅有的两项组内写例外；确需其它副作用的放行侧一律由 main 按路线限定单成员（如 subagent_probe、send_message 仅 main 且目标非 running 场景（A54）），child 不得 send/interrupt。委派工具立即返回 `subagentId`，随后由完成通知交付结果。
- **两轮同口径、两个观察面**：同一条闸门既可经 run_code 成员取聚合行（ptc 轮）、也可经直呼取单条 `Error:` 卡片（native 轮）；native 轮全部直呼工具可见、无 run_code，ptc 轮顶层仅 run_code、直呼面不可达。两轮只在 `toolPresentationMode`（native↔ptc）与 `runcodeCatchGate`（true→false）两个开关上分叉（见 3.5 轮次总表）。**每轮各自只取一个观察面**（native 取直呼单条卡片、ptc 取 run_code 聚合行），同轮内不可能同时取得两者；两轮是独立测试，各自对照 A 表期望逐字判定，不做跨轮比对。
- 各节「期望文案」列只给**关键句**，逐字模板以 A 表为准（两处一致）。

<a id="operation-batch-overview"></a>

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

<a id="/orchestration/coverage-declaration"></a>

#### 3.2.10 实机覆盖面声明

- **取证粒度**：实机按**每个 A 用例 1 格**取证——一次实机观测即计该编号的实机格，同一编号的多达分支（如 A37 的格式/上限、路径存在性、路径授权；A21 的拦截面/放行面）按 3.2.6.2 第 2 步与 3.4.1／3.4.8 分列，未取的格不得并入已取格。
- **write/edit 四路线四态**：write/edit 覆盖 `route=none`（A02 拒）、`route=main`（主会话 write 正向放行，见 3.2.2 第 3 步与 3.4.2）、`route=executor`（执行者态拒、改走 subagent 委派，见 3.2.5）、`route=plan`（A01 拒）四态，四态缺任一即该项不得记全通过。
- **其余格由 mock 兜底**：未进入实机格的组合由 `step-04-路由与写闸门` 的 80 格 mock 矩阵兜底（A/C/M/F-L × 五角色 = 2×2×2×2×5=80 格，另含 C7、catalog、HP 与 HN/HB 逐格断言），mock 结果只能记「自动层通过」，不得冒充实机格。
- **未覆盖格处置**：实机未覆盖的格必须逐格记 `NOT-RUN` 并写明原因（含静态断言替代项），不得以 mock、旧报告或相邻格结果替代；报告按第八部分收尾口径只列未通过项与未执行项明细。
