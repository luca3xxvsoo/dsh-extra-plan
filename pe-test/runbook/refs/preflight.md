# 前置检查与 U0 常数项参考

> 本文件由旧 runbook §0（前置检查，含 U7 提示语模板）与 §1.3 的 U0 常数项拆分而来，供按需读取；编号/来源沿用，已按实机取证校准 PTC-CLEAN 首帧判据与自动层边界，不再宣称与旧文逐字同口径，校准口径见 [README §7](../README.md)。§1.3 的其余计数规则见 [presentation-rules.md 的 user-operation-accounting 锚点](presentation-rules.md#/general/user-operation-accounting)。

<a id="/current-mode"></a>

## 0. 前置检查：先检测当前模式

每个读取本文档的 AI **动手前必须先做本节四步检查**；不满足就先请用户改设置，**不得跳过**。

1. **先确认当前会话的 profile 与唯一设置行**：只认恰一条 `id=dsh-extra-plan-settings`、`name=dsh-extra-plan/settings` 的规范全局行，按同一 profile 只读核对设置和内存 definition；不得读取历史配置 ID 作为来源、回退或写入目标。行身份/唯一性不成立时停止，不用其它 profile 或缓存替代。
2. **分开核对已保存 mode 和装载期快照**：`toolPresentationMode` 只接受 `native`/`ptc`。非法值不能用内存默认 native 代替显式的本轮配置；用户先把设置改为本轮合法值。实际切换 mode 后须重启 Harness 装载并新开会话，再核内存 executor 行；只调热读配置不要求重启或新开。提示语（由用户操作）：
   > 请在当前包详情页「设置」的全局管理表单（`plugins.bundle.config`，key=`dsh-extra-plan`）保存本轮的 `toolPresentationMode`。该槽缺失才由用户经 configEditor/SettingsForms 或授权的 profile 维护入口更新同一规范行，AI 只读。实际切换 mode 后请重启 Harness 并新开会话；不要用切换前的会话验证新模式。
    同一次配置更新与实际切模式所需的重启、新会话合计记一次配置前置；起步仅需热读 catchGate 时不另计重启或新会话（见 §1.5、§7.1）。
3. **记录原始值与生效六词**：从同一规范行记录原始 `config.gateWords`（`routeMain`、`routeExecutor`、`routePlan`、`routeDisagree`、`purposeRefine`、`purposeRedo`），与现场内存生效六词分别留证；闸门选项和拒绝文案只按生效值核对，不套用示例。缺失或非法词表可在装配时按当前资产整组内存回落；回落不是写盘，拒绝/失败也不是保存成功。持久化仅在合法保存完成且可回读、或满足启用后自动补写条件且确证写回时记录；资产本身损坏必须严格失败、零写。详见 [执行协议 §7.6 C/D](exec-protocol.md) 和[维护手册](../../docs/ai-维护手册.md)。
4. **catchGate 三段口径**：R1 固定 `native/true`，只在起步不合规时用 U7 一次更新所需字段；2A 用 U8 只切 `toolPresentationMode=ptc`，保留 `runcodeCatchGate=true`，重启装载并新开会话。2A 完成后 U9 在同一 PTC 会话仅热读把 `runcodeCatchGate` 改为 `false`，不重启、不新开、不改 flow；U0 消息复位另行记录。

> 本节机械回归的三段配置与 PTC-CLEAN 独立。PTC-CLEAN 按 [首帧归属](presentation-rules.md#/general/toolPresentationMode) 在对应 C 各取一条合格顶层会话，合格既有会话可复用，仅缺该格合格首帧才由用户新开。
> 观察面分工：native 轮看 request/header 的 `tools`（全部直呼工具、无 run_code；anchored 首轮收窄为 shells+read），取证物是**直呼单条 `Error:` 卡片**；ptc 轮看 `system/message` 事件（`source.kind=system-prompt`；F 段=persona 与手写 `tool:read`，L 段=宿主原文）的文本与 run_code 成员聚合行，取证物是**「- <标签>: <子文案>」聚合行**。每轮各自只取一个观察面——同轮内不可能同时取得直呼单条与聚合行；两轮是独立测试，各自对照 A 表期望逐字判定。F/L 归属只按事件流：消息属于其后第一个 `request/header`；`step-04-工具清单查看` 的 `adjacentHeaderLine/phase` 只作辅助，不得单独判 A39/A44 的 F 段。两轮各自的可实机项：第一轮 = A01-A63 的直呼侧（A21 只有 mock/静态兜底，A29/A31/A33 机制上不可达）；第二轮 = **2A 段**（catchGate=true）取 A21 拦截面、A29/A31/A33、A38 弱证据与全部 run_code 聚合面，**2B 段**（catchGate=false）取 A21 放行面与开关局部性佐证（见 3.4）。

<a id="/u0-constants"></a>

## 1.3 用户操作计数规则 · U0 常数项

- **常数项 U0**：发一条新的用户消息，前移路线锚点并复位为 `route=none`、`purpose=none`、`clarified=false`；不占变量行或状态操作槽，不要求重启或新开。实际切换 mode 所需的重启装载和新会话属于 U7/U8，不属于 U0；U9 同一 PTC 会话仅热读 catchGate。A45、2A 入轮和 2B 的 U0 均以新消息复位。PTC-CLEAN 独立按对应 C 的合格首帧取证，合格既有会话可复用，不以已有 L 伪作 F。
