# 输出判据分层、组判定与覆盖面声明

> 按 §1.6、§1.7、§3.1 与 §3.2.10 核对保存输出、闸门观察面与证据等级。

<a id="/save-output-boundaries"></a>

### 1.6 save_plan/save_probe 输出判据分层（实机可证边界）

- **直呼渲染层（实机）**：`save_plan` 成功恰返回一个 `text` ContentBlock，正文为 `String(paths[0])` + 单个 LF + `String(paths[1])`（先方案、后验收；`renderSavePlan`）。`save_probe` 成功也恰为一个 `text` 块，非空 `evidence` 时为「探查证据报告已落盘：」，未传或空 `evidence` 时为「探查线索已落盘：」；标题后紧跟一个 LF、`- ` 和路径。仅证据报告中符合 `renderSaveProbe` 安全条件且含普通空格的路径预览包一对单反引号，不改原路径值。两者的直呼实机判定均结合本次落盘文件回读。
- **structured 层（不以实机销账）**：`save_plan` 的 structured value 仅含 `{ paths: [方案文件, 验收文件] }`（schema 仅 `paths`，`additionalProperties: false`）；`save_probe` 为 `{ path }`，路径原值不带预览包装。宿主 v4 成功 `tool/result` 只持久化渲染的 `message.content`（`data` 为 `turn`、`step`、`message`），不持久化原 structured 值。本层实机记 `NOT-RUN`，卡片的行数或路径展示不证明 structured。
- **自动断言层**：`step-00` SCHEMA1/G2-H、`step-06` G3-H/S21b/T3 核对 `save_plan` 的 schema、`execute` 返回键集仅 `['paths']`、路径 String 化及单 LF 渲染；`step-06` RENDER4–6/14–18、G5 核对 `save_probe` 的渲染和 structured 合同。受控层结论不销账实机格。
- **落盘层（实机 read 复核）**：确认本次 `方案-*`／`验收-*`／`线索-*` 工件存在、可读且非空。`save_probe` 两种输出均落盘为 `线索-*`；非空 `evidence` 才核对证据报告标题及证据节，无或空 `evidence` 则核对线索（A49）。目录与命名形态以 save 合同源码为准。
- **PTC 层（run_code 成员路径）**：原 structured 值只在程序内部可见，显式 `inspect(...)` 才是外层展示（P2-3；持久 REPL 顶层 `return` 被拒），不是宿主 v4 持久化原 structured 值的证据。成功须无预审拒绝并经 `read` 核对本次工件，不比单条卡片，不凭无聚合行即判通过；外层结果 JSON、审计 `arguments`、沙箱提示不作 save 判据。A37 校验负例取成员抛出的 `e.message` 和零落盘证据，不当作 A05/A13 一类的闸门预审聚合行。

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
- **机械闸门三段、两种观察面**：固定顺序为 Native (`native/true`) → PTC 2A (`ptc/true`) → PTC 2B (`ptc/false`)。Native 只取直呼单条 `Error:` 卡片，无 `run_code`；PTC 顶层仅 `run_code`，拒绝取成员预审聚合行，不取直呼卡片。U8 只切 mode 到 ptc、保持 `runcodeCatchGate=true`，重启装载并新开会话，2A 按 A21 拦截侧取证；2A 完成后 U9 只热读切为 `false`，同一 PTC 会话顺接 2B，不重启、不新开、不重跑 2A，按 A21 放行侧及开关局部性取证。各段只用所属观察面，拒绝子文案逐字对照 A 表，不跨轮互证；成员抛错不是预审聚合（见 §1.6）。PTC-CLEAN 不属于机械三段。
- 各节「期望文案」列只给**关键句**，逐字模板以 A 表为准（两处一致）。

<a id="operation-batch-overview"></a>

#### 3.2.9 操作批次归并总览（最少干预口径）

**不新增任何用户操作行**：5 个搭车批次全部挂在既有用户操作之后，AI 连发、用户 0 操作。一次用户操作（开一个干净新顶层会话 / 切一次开关 / 重启一次 / 发一次委派话术）顺带完成尽可能多的断言。

| 搭载分组 | 挂靠的用户操作 | 用户动作 | 覆盖用例（该组覆盖/升级） | 命令 | 判据 | 是否需重启/切开关 |
|:--|:--|:--|:--|:--|:--|:--|
| B0（R-none 批） | U1 | 跳过（路线闸门） | A12（route=none 放行侧） | 直呼 save_plan（结构化 spec 合法、无方括号未探查/待确认标记、无证据引用）→ read 验证（方案正文不含检查块/全局验收，检查块只属验收清单） | 无拒绝文案；按 §1.6 核唯一 text 块的两条路径及单一 LF，read 本次成对工件；不以卡片验证 structured | 否（U1 已有） |
| B1（R-main 批） | U2 | 选「主会话执行」 | A46（route=main） | 直呼 save_plan（同上）→ read 验证 | 同 A12 | 否（U2 已有） |
| B2（R-plan·已澄清批） | U5 | 澄清答复 | A12（route=plan 放行侧）+ A49（save_probe 放行侧） | 直呼 save_plan（同 A12）；直呼 save_probe（四字段合法、不传 evidence，限制见 `lib/save-contract.js#PROBE_LIMITS`）→ read 验证本次成对工件及 `.extra-plan/` 新增「线索-」文件 | 无拒绝文案；按 §1.6 核 save_plan 唯一 text 双路径、save_probe 唯一 text 的线索标题/换行/路径，回读本次产物，不凭输出销账 structured | 否（U5 已有） |
| B3（R-executor 批） | U6 | 选「执行者执行」 | A50（执行者写放行对照）+ A48 | A48 委派话术携带 write 指令 → 执行者写 `pe-test/reports/` 临时文件并删除 | A50 无拒绝文案且文件创建成功（主会话 read 验证） | 否（U6 已有） |
| B4（子代理三序列内） | U2/U5/U6 委派 | （0 用户操作） | A38（planner/probe/reviewer 序列步骤 9/8/5） | `node pe-test/tools/step-04-工具清单查看.mjs <子会话目录>` → AI 比对角色预设 tools 行 | 角色 tools 行未挂的工具均不可见（native 轮强证据 / ptc 轮弱证据；按 A38 分级记录） | 否 |

> 表注：作业和控制工具对照（A51-A56）不挂 B 类搭车批次——A53 需 running 子代理目标、A55/A56 需同轮两次调用，0 用户操作搭车不可行，六条全部落实机直测、归属 U1/U2/U5 行内批次（见 4.1）。

**配置切换边界（U7/U8 为 mode 装载前置，U9 为热读）**：起步 mode 非 native 或 catchGate 非 true 时，U7 在同一次权威行更新中按需改到 native/true；实际变更 mode 才重启 Harness、装载并新开会话，仅修改 catchGate 则热读，不重启、不新开。U8 只切 mode 到 ptc，保持 `runcodeCatchGate=true`，重启装载并新开会话，不沿用切换前会话。2A 全部完成后 U9 只热读切 `runcodeCatchGate=false`，不重启、不新开；之后的 U0 消息复位另记，不计入 U9。7.6 A/B 类改现场 gateWords 后须重启；`web_fetch` 恒可见，不涉及开关切换。配置入口为当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`，自绘标题）；UI 与用户侧后备路径都按唯一全局权威行更新计数，不因入口不同另算操作。B0–B4 不需要任何重启或切换。

<a id="/orchestration/coverage-declaration"></a>

#### 3.2.10 实机覆盖面声明

- **取证粒度**：实机按 A 用例逐号记格；同一编号的多分支（如 A37 的格式/上限、路径存在性与授权，A21 的拦截侧/放行侧）按 3.2.6.2 第 2 步与 3.4.1／3.4.8 分列，未取不并入已取。PTC-CLEAN 的 A39/A44/A63 按实际 C=0/C=1 独立记旁证，不增实机 A 项；仅有同一有效证据能关联时才标 HP 名义，不固定映射。HN 仅用独立 native 配置、会话及报告另列，不能与 PTC 两支互证。
- **write/edit 四路线四态**：write/edit 覆盖 `route=none`（A02 拒）、`route=main`（主会话 write 正向放行，见 3.2.2 第 3 步与 3.4.2）、`route=executor`（执行者态拒、改走 subagent 委派，见 3.2.5）、`route=plan`（A01 拒）四态，四态缺任一即该项不得记全通过。
- **自动与现场分列**：`step-04-路由与写闸门` 的 80 格 mock（A/C/M/F-L × 五角色 = 2×2×2×2×5=80 格，另含 C7、catalog、HP、HN/HB 的逐格断言）只属自动层，受控 context-gate 另记集成证据，两者不补实机格。P2-2 的 renderer 计数和两次 L 全文逐字相等只在本地 mock 判定；耗时只报告，不设阈值。实机后续未观察就记未观察、不推断文本；观察到后续调用才核对新 system/message，无新事件正常，有新事件照录，不据此给首个 L 加硬门（见 §7.5）。
- **未覆盖格处置**：未执行或未取证逐格记 `NOT-RUN`，已取但证据不全记 `INCOMPLETE`，待人验记 `HUMAN`，说明原因和替代证据的实际层级；均不计 PASS，不用 mock、不相符报告或相邻格补齐。报告按第八部分只列未通过及未执行项的明细。
