# 七点九 context-gate 独立验收

> 类型：**独立验收参考**，不混入普通 A 表。本文件迁移旧 runbook「七点九 context-gate 独立验收」全部条目，口径保持原文。

<a id="context-gate"></a>

## 七点九 context-gate 独立验收

- 配置快照记录 `A=anchoredBootstrap`、`C=creativeMode`、`M`、角色、Session/父 id、宿主版本与源码 hash，并记录当前被测版本（`0.4.0-rc.2` 或 `0.4.0-rc.1`） 的 manifest 与只读依赖前缀来源；A 口径保留完整 raw 历史，不清理历史；新增发布按新 ID、user/message 发布 seq 与最终 durable 结果核对，inbox/spliced 不重复计发布；同一 Agent 热切换与新 Session 集成分开记录，不互相替代；F=Session 尚无任意 durable `tool/call`，L=首个字符串或数组包含 `tool/call` 的 durable 事件后。
- `0.4.0-rc.1` 轮核对：A=1/F/main-planner 的最终 request.messages 与 durable user/message 中，source.kind 精确为 `agent-instructions` 或 `skill-catalog` 的整条消息数必须均为 0；user-message、skill-invocation、runtime-context、tool-jobs、预算及未知 source 保持。A=0、executor/reviewer/probe 不新增 gate。
- 首个 tool/call 后宿主自然重组最新 baseline/catalog；`0.4.0-rc.1` 轮的两类新增发布各按 `[0,0,0,1,0,0]` 核对，稳定非空 baseline 与完整目录时首个 L 的 agent-instructions 与 skill-catalog 各新增恰 1，后两次稳定 L 各 0。同一 Agent 热切换与新 Session 集成分开取证，不把一类结果替代另一类。F 两次、assistant-only、文件/目录更新、snapshot 不完整→完整、reject/pending/空进入、父子/restore 隔离均须逐项记录。
- context 投影身份按 source.kind 分离：skill-catalog 只用当前 Session `deriveMessages()` 最后合法可见的有序 `[name,description]`，agent-instructions 只用非空 `content` JSON 形状并忽略动态 id/seq/role/source；C=0 的精确隐藏集合只有 `dsh-doc`（唯一当前名，`0.4.0-rc.1` 当前声明口径），这是合成投影集合的唯一成员，不是同一包另有多个物理目录，物理载体即 `dsh-doc` 目录；`agent-experience` 等普通项保留。C=1 非 F-gated 面按宿主实际存在项保留；skill schema/registry/按名调用、A/F gate、raw/history、发布 ID/seq 顺序与去重边界不变；坏形状、父 Session、旧日志全集、id/update/提醒文案不得作去重身份。
- `step-04-context-gate宿主回归.mjs` 的受控 adapter/JSONL/完整 request trace 仅属集成证据；真实 provider、生产、GUI、HUMAN 必须写 NOT-RUN，不可用 mock 或旧报告冒充。受控脚本退出条件为 `fail=0 && incomplete=0`，稳定 L 重复不得归入 INCOMPLETE；一键执行不得把 NOT-RUN 结构化成 PASS。
