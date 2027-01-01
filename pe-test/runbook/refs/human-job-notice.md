# HUMAN 专项 H-JOB-NOTICE-01

> 本文件迁移旧 runbook「HUMAN 专项 H-JOB-NOTICE-01（用户部署后执行）」全部六步与复测提示。

<a id="H-JOB-NOTICE-01"></a>

## HUMAN 专项 H-JOB-NOTICE-01（用户部署后执行）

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

> **当前复测提示**：A37 的格式/上限与路径结果分列，旧版本样例见[宿主耦合历史归档](../../docs/ai-宿主耦合历史归档.md#旧宿主现场与首测原文)。A39 观察 `agent.ctx.tools.restrict` 生效后的实际工具面与装配诊断，不用 waterfall 中的临时投影代替。闸门答复后待事件可见再取证；探查者首请求即含 `save_probe`，无需为工具面先做 `read` 预热；工具面以实际首请求为准，缺 `save_probe` 不得归因为 F 相位隐藏。
