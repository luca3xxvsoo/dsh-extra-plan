# 七点九 context-gate 独立验收

> 类型：**独立验收参考**。按被测版本和证据层分别记录，不混入普通 A 表。

<a id="context-gate"></a>

## 七点九 context-gate 独立验收

- 当前兼容声明为 `0.4.0-rc.2 || 0.4.0-rc.1`。按 `0.4.0-rc.2`、`0.4.0-rc.1` 两轮分别记录实际宿主版本、对应安装 manifest、真实只读依赖前缀及其来源、源码 hash、报告和证据等级；声明不等于执行，两版证据不互代。每轮记录 `A=anchoredBootstrap`、`C=creativeMode`、`M`、角色、Session/父 id；保留完整 raw 历史，以新增 ID、user/message 发布 seq 和最终 durable 结果核对发布，inbox/spliced 不重复计。同一 Agent 热切换与新 Session 集成分列，不互代；F=Session 尚无任意 durable `tool/call`，L=首个字符串或数组包含 `tool/call` 的 durable 事件后。
- 两版分别核对：A=1/F/main-planner 的最终 request.messages 与 durable user/message 中，source.kind 精确为 `agent-instructions` 或 `skill-catalog` 的整条消息数均为 0；保留 user-message、skill-invocation、runtime-context、tool-jobs、预算及未知 source。A=0、executor/reviewer/probe 不新增 gate。
- 首个 durable `tool/call` 后，宿主自然重组最新 baseline/catalog。对稳定非空 baseline 和完整目录的受控夹具，两类 source 的新增 ID 与新增 durable 发布分列，各核对 `[0,0,0,1,0,0]`（首个 L 各新增恰 1，后两次稳定 L 各 0）；F 两次、assistant-only、文件/目录更新、snapshot 不完整→完整、reject/pending/空进入、父子/restore 隔离逐项记录。现场只记录实际新增、变更与去重，不要求复现该数列；热切换与新 Session 仍分别取证，不清除完整历史。
- context 投影身份按 source.kind 分离：skill-catalog 只用当前 Session `deriveMessages()` 最后合法可见的有序 `[name,description]`，agent-instructions 只用非空 `content` JSON 形状并忽略动态 id/seq/role/source；C=0 的精确隐藏集合只有 `dsh-doc`（两个声明版本共同的唯一当前名），这是合成投影集合的唯一成员，不是同一包另有多个物理目录，物理载体即 `dsh-doc` 目录；`agent-experience` 等普通项保留。C=1 非 F-gated 面按宿主实际存在项保留；skill schema/registry/按名调用、A/F gate、raw/history、发布 ID/seq 顺序与去重边界不变；坏形状、父 Session、旧日志全集、id/update/提醒文案不得作去重身份。
- `step-04-context-gate宿主回归.mjs` 的受控 adapter/JSONL/完整 request trace 仅属集成证据；受控脚本退出条件为 `fail=0 && incomplete=0`，稳定 L 重复不得归入 INCOMPLETE。未执行或无对应版本前置记 `NOT-RUN`；报告或证据不全记 `INCOMPLETE`。真实 provider、生产、GUI 和待人验项另列 `HUMAN`/`NOT-RUN`，不以 mock 或其他报告替代；一键结果不得将这些状态计作 PASS。
