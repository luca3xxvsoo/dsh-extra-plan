# C 表·取证方式

> 本文件迁移旧 runbook「六、C 表·取证方式」全部条目（C1-C14），供取证时按编号查阅；口径与命令保持原文。条目分组沿用原表：C2/C3/C5 共条、C6/C7/C8 共条。

<a id="C1"></a>

## C1 模型侧一手证据

被拒调用卡片文案 =「Error: <reason>」+ `isError:true`；AI 当场照录卡片原文

<a id="C2"></a><a id="C3"></a><a id="C5"></a>

## C2/C3/C5 取证工具链（简）

落盘侧：`DSH_HOME/sessions/<会话目录>/` 下 `session.v4.jsonl.zstd`（两版当前世代）/ `session.v3.jsonl.zstd`（旧日志回放）/ `session.jsonl.zstd`（更早旧日志回放）；共享定位 = `pe-test/_shared/session-finder.mjs` 的 `session-finder/logPath`（三代候选兼容回放），真解 = `zstd-frames.mjs`；step-06/07 只接受 `session.v4.jsonl.zstd`。`step-04-工具清单查看.mjs` 取证时必须显式传会话目录；默认输出逻辑行号、前置 tool/call 数、F/L、工具名、消息引用与 skill-catalog；F/L 归属以事件流为准（消息属于其后第一个 `request/header`），脚本的 `adjacentHeaderLine/phase/activeHeaderSeq` 只作辅助证据，追加 `--full` 才恢复精确 header.tools/system/message/MESSAGE/REQUEST 原文（文本命中不冒充 section 名）；其它只读视图为 `step-05-会话解码.mjs`、`step-06-真实会话查看.mjs`、`step-07-子代理模型与引导取证.mjs`。其中 step-07 必须显式传 `--session`+`--sessions-dir`（会话在宿主数据根时加 `--host-root`，取直接 child 加 `--discover-children`），并显式提供 `PLANNER_PROMPT_SUFFIX`（空串也算存在）；`SESSION_ID` 只作报告/输出字段。

<a id="C4"></a>

## C4 **判据口径（关键）**

**TOOL-ERROR/闸门拒绝 = v4 `tool/result` 事件的 `event.data.message.isError === true`**；文本来自 `event.data.message.content`，且不含 `data.error`；`data.error`/其它 `error` 事件按普通事件另看，不等同闸门拒绝；仍以卡片原文和日志为一手证据

<a id="C6"></a><a id="C7"></a><a id="C8"></a>

## C6/C7/C8（简）

直接以 stdout/stderr 管道运行 step-07 等取证脚本（AI 用 pwsh 自动执行，非 HUMAN）可能在受限沙箱下 EPERM；一键step测试已用临时文件描述符收集 stdout/stderr 全量，若仍受限再由**用户在系统终端手动执行**，本流程不改任何 .mjs 脚本；被拒不烧预算（toolCallCount 按块级 isError!==true 配对计数）；聚合取证逐行对照（header「run_code 拆解预审未通过：工具组共 N 项（去重后），M 项触发闸门，任一触发即整体拒绝：」+ 逐行「- <标签>: <子文案>」，一次取证多条时逐行对照 A 表期望）。

<a id="C9"></a>

## C9 **聚合文案按行比对（两轮独立判定）**

只比对 `- <标签>: ` 之后子文案与 A 表期望**逐字一致**（aggregateRunCodeDenyReason 直接 push 闸门原返回值）；**两轮是两次独立测试**：native 轮直呼单条卡片与 ptc 轮 run_code 聚合行**各自对照 A 表期望判定、互不引用、不做跨轮比对**；每轮各自只取一个观察面（同轮内不可能同时取得两者；ptc 轮直呼只会拿到 C10 的宿主层 `UNKNOWN_TOOL` 早退、不是插件闸门证据）；header 与行前缀另立模板；**禁止整卡比对**（header 计数、标签改写、参数不可解析都会造成整卡差异）

<a id="C10"></a>

## C10 **宿主层 unknown tool 早退（硬判据①）**

ptc 下直呼非 run_code 工具时，宿主在 `tools/pre-execute` 之前以 `UNKNOWN_TOOL` 早退、不进入插件闸门。**证据分层**：静态结论——当前 `0.4.0-rc.1` 安装树 `dsh-tools` 的错误构造为 `unknown tool "<name>"`，存在直接可调工具时以分号追加 `; tools you can call directly: <列表>`（源码错误码 `UNKNOWN_TOOL`）；现场结论——实机按该形态核对实际文案（列表随现场工具面变化），未实测前记 HUMAN/NOT-RUN，不写成已通过。该宿主层错误**不是插件闸门证据**，不得记入任何 A 编号判定；已注册 PTC 绑定（如 `save_plan`/`save_probe`）只能经 run_code 成员 `tools.<name>` 调用、非顶层直调。

<a id="C11"></a>

## C11

子代理模型/提供商分栏：对 `node pe-test/tools/step-07-子代理模型与引导取证.mjs` 显式提供 `--session`+`--sessions-dir`（宿主数据根加 `--host-root`）和 `--discover-children`；`--sessions-dir` 指向目标会话目录的直接父目录（会话分组目录，如 `sessions/<分组名>/`），按 ID 找 `<SESSION_ID>/session.v4.jsonl.zstd` 并在同组定位直接 child，传更高层会报 `SESSION_ID 未找到`（输入错误 exit 1）。共享 `session-finder/logPath` 可按三代候选定位，step-06/07 仅读 v4。每个直接 child 记录会话目录、JSONL 行号与解析失败计数，分别列尝试路由（`request/header.config.provider/model`、`request/context.provider/model/contextWindow`、`model/selection` 辅助事件，栏内任一事件即有）及实际来源（`assistant/message.source.kind=model` 的 `source.provider/model`）：双有为 `actual-provenance`，仅前栏为 `attempted-only`，仅后栏为 `actual-provenance-without-request-header`，双无为 `no-log`；仅有辅助选路不证明实际生成，仅有来源不证明有请求头或选路日志。另列角色证据、`parentSession`/`origin`/`delegationDepth`/`descriptor.mode` 与父工具关联；只有相同 callId 的唯一 call/result、成功结果且唯一 child 才作强关联，call-only 可留为不完整，alias/多 child/歧义单独诊断，不削去已有实际来源；不按 provider/model 猜角色，不去重 repeated/resume/change/series。A42 为 HUMAN 取证，不作拒绝格。

<a id="C12"></a>

## C12

pro规划额外引导与完整文本：按 C11 显式选择运行 step-07，使用同一部署配置快照显式提供 `PLANNER_PROMPT_SUFFIX`（空串合法但永不命中）。只在 child 的 `source.kind=user` 或 `agent-message` 文本中去掉预算片段、跳过净文本为空白和宿主 guidance 块后，取首个合格文本块；非空 suffix 必须在净文本中逐字连续出现，不要求整块相等或位于末尾。默认记录父 `subagent_plan` 关联、首块行号/索引/长度/SHA-256 及是否命中；`--full` 或 raw 复核原始父 prompt 与相关文本块。预算、派发通知、宿主 `Your parent agent id is …` guidance 以及系统内容另列，不计 suffix。分档：已证实非 `pro规划` 为 `not-applicable`；其余非 `continuable` 为 `role-evidence-insufficient`；在 `continuable` 下无合格首块且有父关联记录、尝试路由或可读候选消息，记 `attempted-only`，三者皆无则 `no-log`；有合格首块但未命中为 `absent`。命中但角色未证成 `pro规划`、父 prompt 原文已含 suffix，或缺可唯一归属的成功计划配对/原始 prompt，为 `content-only`；仅角色、`continuable`、唯一有效 child 父链和原始计划材料完整、父 prompt 不含且子首块命中，才可认定 `verified-injection`。A43 保持 HUMAN，不能以脚本标签代替完整父链取证。

<a id="C13"></a>

## C13 deny 可见面 AI 比对口径

取证命令 `node pe-test/tools/step-04-工具清单查看.mjs --session-dir <显式会话目录路径>`（目标在宿主数据根 H 时另加 `--host-root <H 数据根>`）；AI read `assets/presets/extra-plan/agent.cordis.yml` 第二文档对应角色的 tools 行（当前角色 definition 真源），逐名比对脚本输出的 header.tools 全名清单（强证据）与 system/message L 段文本命中（弱证据）；结论分级、只给用户一行：「通过（强）：header.tools 无 <名单 N 项>；通过（弱）：system/message L 段文本无 <名单 N 项> 命中（证据：脚本输出行号）」——弱证据不得表述为「已证明不可见」；历史会话 textLength/textHits 不作命中证据，只认新建会话；**比对基线**：以包行为结构基线，工具名级差异按 1.5(g) 的 web 面判读（**角色侧**无 `web_fetch` 属注册级缺失：角色 definition 的 `tool-web.config.fetch` 恒 `false`，与主会话无关；主会话侧 `web_fetch` 恒可见、不涉及开关切换），**不得因角色缺 `web_fetch` 判失败**

<a id="C14"></a>

## C14 子代理宿主 mode 取证

只读取证：对每个直接 child 会话日志按 `zstd-frames` 逐帧解码，记录 `agent-preset/selected` 的 `data.agentPreset`（无则回退首帧 `session.agentPreset`；主会话不写 `agent-preset/selected`，不属 C14）、全部 `sandbox/mode`（`seq`、`data.mode`、`data.source`），以及首个 `turn/start` 和首个 `tool/call` 的 `seq`。**目标与实际分列**：按 §1.5(h) 记录角色目标 mode（planner/prober=`read-only`，executor/reviewer=`workspace-write`）及最终实际 mode。`data.source='delegation'` 也可能来自宿主继承，不单独证明纠正。**通过须同时满足**：最终实际 mode 等于目标 mode，且存在同一条有效的 `data.source='delegation'`、`data.mode` 等于目标 mode 的事件，其 `seq` 严格小于首个 `turn/start` 和首个 `tool/call` 两者（相等不算早于）；两项比较分别输出，缺比较端记「无事件」。不能只凭第一条 delegation、任意最终 mode 事件或「无需纠正」判通过。材料完整但最终 mode 不符、无目标 delegation 事件或没有任何一条同时早于两边界的目标事件，记不通过；纯缺日志、预设、直接 child 关联、mode 事件或任一时序证据，则记 `NOT-RUN`，不计通过。`step-05-会话解码` 的类型计数不能替代 mode 值及 seq，`step-04-工具清单查看` 只证明工具面、不证明宿主 mode。

**C14 只读解码示例**：以下命令仅供提取 `preset`、`modes`、`firstTurnStartSeq`、`firstToolCallSeq` 等观察字段。现场按本节正式判据核对最终 mode 和同一目标 delegation 事件的两项严格时序；示例输出的「判定」（包括「无需纠正」）不作正式验收结论。

```powershell
# C14 只读观察字段示例：preset / sandbox·mode / 首个 turn·tool；正式结论按正文判据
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
