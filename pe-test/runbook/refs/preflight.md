# 前置检查与 U0 常数项参考

> 本文件由旧 runbook §0（前置检查，含 U7 提示语模板）与 §1.3 的 U0 常数项拆分而来，供按需读取；编号/来源沿用，已按实机取证校准 PTC-CLEAN 首帧判据与自动层边界，不再宣称与旧文逐字同口径，校准口径见 [README §7](../README.md)。§1.3 的其余计数规则见 [presentation-rules.md 的 user-operation-accounting 锚点](presentation-rules.md#/general/user-operation-accounting)。

<a id="/current-mode"></a>

## 0. 前置检查：先检测当前模式

每个读取本文档的 AI **动手前必须先做本节四步检查**；不满足就先请用户改设置，**不得跳过**。

1. **各 profile 的 `mode`/`runcodeCatchGate` 是各自独立的值、互不联动**（取值可不同），**读错 profile 会得出相反的前置结论**；实机测试必须在当前会话所属 profile 下进行，跨 profile 的结论不得互推。
2. **mode 必须是两值之一（native 或 ptc）**：读到 native/ptc 之外的非法旧值即视为非法（插件无专门归一化分支，isMode 校验失败回落默认 native，但仍须先改成显式值）。若 `mode` 既非 native 也非 ptc，先明确提示用户切换、**等用户确认后再开始**；提示语模板（照读）：
   > 当前模式为 <值>，本流程需按 native 轮与 ptc 轮两轮执行：请优先在“插件 → 按需规划模式”当前包详情页「设置」页签的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）保存 `toolPresentationMode=native`（第一轮）／`ptc`（第二轮）；该表单槽缺失时，才由用户通过 configEditor/SettingsForms 或手工 profile 权威行改同一键，然后重启 Harness 生效（切 mode 属装载期快照），完成后按本流程进入后续取证
   用户侧成本 = 每轮 1 次后端权威行配置更新 ＋ 重启 Harness（见 1.5、7.1）。
3. **读取现场的 6 个闸门关键词（强制前置）**：同一次 read 取**全局行 `dsh-extra-plan-settings` 的 `config.gateWords` 6 个字段值**（routeMain/routeExecutor/routePlan/routeDisagree/purposeRefine/purposeRedo），**写进该次实测记录的配置快照**；历史配置 ID 政策见 7.6 边界（不读取、不迁移、不回退、不判旧 owner；不以真实旧行补齐）；当前规范行普通项缺失/非法只用新默认，`config.gateWords` 整个属性缺失或显式对象非法都回落当前资产默认并整组补齐（旧键随写盘删除），只有资产自身损坏才严格失败且零写。此后所有闸门选项、deny 文案判定与「旧词拒绝」判据都以这 6 个现场值为准；**禁止只按出厂示例词（主会话执行｜执行者执行｜规划者分析｜不同意｜完善方案｜重新规划）测试**。若显式提供的 `config.gateWords` 对象缺键/非法：插件在挂载时按同口径回落当前资产默认并写盘补齐，实测须以回落后的 6 个现场值（即资产默认）为准，并在记录里标注本次发生回落；只有资产自身损坏（模板/生成物缺行或本值非法）才严格失败、预设不可用。
4. **catchGate 三段口径**：①第一轮（native 轮）固定按 `catchGate=true`（拦截面轮）执行：起步已是 `true` → 直接开始；起步非 true → 在切 native 的**同一次后端权威行更新**中一并设为 `true`。②第二轮切到 `ptc`（U8）时 **`runcodeCatchGate` 保持 `true` 不动**，2A 段仍在拦截面下取聚合行（见 3.3／3.4.1-3.4.7）。③2A 段全部跑完后由 **U9** 把 `runcodeCatchGate` 切为 `false`（放行面段，见 3.4.8）：该键为插件侧配置热读、权威行更新即生效，**不重启、不新开会话**。

> 第 0 节的两轮 mode 前置、catchGate 三段口径（第一轮 true／第二轮 2A 段仍 true／2B 段由 U9 切 false）与「现场 6 词快照」只约束机械闸门回归；其机械三段口径照旧执行，PTC 专项 F/L 取证按 presentation-rules §1.5(e) 首帧归属判据，C=0/C=1 各需首帧合格的顶层会话，合格既有会话可直接取证，仅无合格会话时在对应 C 下新开。
> 观察面分工：native 轮看 request/header 的 `tools`（全部直呼工具、无 run_code；anchored 首轮收窄为 shells+read），取证物是**直呼单条 `Error:` 卡片**；ptc 轮看 `system/message` 事件（`source.kind=system-prompt`；F 段=persona 与手写 `tool:read`，L 段=宿主原文）的文本与 run_code 成员聚合行，取证物是**「- <标签>: <子文案>」聚合行**。每轮各自只取一个观察面——同轮内不可能同时取得直呼单条与聚合行；两轮是独立测试，各自对照 A 表期望逐字判定。F/L 归属只按事件流：消息属于其后第一个 `request/header`；`step-04-工具清单查看` 的 `adjacentHeaderLine/phase` 只作辅助，不得单独判 A39/A44 的 F 段。两轮各自的可实机项：第一轮 = A01-A63 的直呼侧（A21 只有 mock/静态兜底，A29/A31/A33 机制上不可达）；第二轮 = **2A 段**（catchGate=true）取 A21 拦截面、A29/A31/A33、A38 弱证据与全部 run_code 聚合面，**2B 段**（catchGate=false）取 A21 放行面与开关局部性佐证（见 3.4）。

<a id="/u0-constants"></a>

## 1.3 用户操作计数规则 · U0 常数项

- **常数项 U0**：一次重启（装载期快照生效）＋ 一条新的用户消息（使 route 锚点前移、回到 `route=none` 默认态）。普通闸门两轮可用既有会话（含重启后恢复的同一会话）；PTC 专项 F 证据按首帧归属判据（顶层、首个 durable `tool/call` 前、A=1/M=ptc/bootstrapOn/对应 C），合格既有会话日志可直接只读取证，不要求为专项另开，也不要求会话停在 F；仅某 C 无合格会话时，由用户在对应 C 下新开。不计入变量操作、不单独占用户操作清单行。creativeMode 与 runcodeCatchGate 属插件侧热读，改值立即生效、不需重启，亦不因热读而新开会话；不重启、不新开会话的规则仅在补缺合格首帧会话时例外（观测要求，不是生效要求）。
