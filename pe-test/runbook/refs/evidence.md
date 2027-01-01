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

子代理模型/提供商分栏：显式 `--session`+`--sessions-dir`（宿主数据根加 `--host-root`）与 `--discover-children` 运行 `node pe-test/tools/step-07-子代理模型与引导取证.mjs`；`--sessions-dir` 指向**包含目标会话目录的直接父目录**（会话分组目录，如 `sessions/<分组名>/`）——定位只扫该目录的直接子层找 `<SESSION_ID>/session.v4.jsonl.zstd`，传更高层根会报 `SESSION_ID 未找到`（输入错误 exit 1）；共享 `session-finder/logPath` 可按三代候选定位用于兼容回放；step-06/07 只接受 `session.v4.jsonl.zstd`，输出会话目录、JSONL 行号、解析失败计数、parentSession/origin/delegationDepth/descriptor.mode 及父 call/result child 关联。每个直接 child 分别记录 request/header.config.provider/model、request/context.provider/model/contextWindow、model/selection 辅助字段（均为 attempted route（尝试路由））与 assistant/message.source.kind=model 的 source.provider/model（actual provenance（实际来源））；前栏有而后栏无 = attempted-only（仅尝试），两栏均无 = no-log（无日志）；不按 provider/model 猜角色、不去重 repeated/resume/change/series；alias 多候选、多 child 目标或父子关联歧义逐条诊断并标记；只有唯一 child call/result 配对才可强关联，原始 call/result 或角色证据不足仍逐条输出 attempted-only/no-log/role-evidence-insufficient，不升级强关联

<a id="C12"></a>

## C12

pro规划额外引导与完整文本：同一部署配置快照显式提供 `PLANNER_PROMPT_SUFFIX`（允许显式空串），按 C11 显式选择运行 step-07；默认输出父 `subagent_plan` 关联、child 首个 source.kind=user/agent-message 文本块的行号/长度/hash 与索引；追加 `--full` 或从 raw 逐字回看 prompt、全部 text block 与行号。suffix 必须逐字匹配；父 prompt 不含 suffix、child 初始首 text block 命中且唯一 child 配对、child ID/continuable 链完整 = verified-injection（已验证注入）；alias/多 child 歧义或关联不足不得升级 verified-injection；父 prompt 已含或关联材料不足 = content-only（仅内容）；有规划请求无可判定消息 = attempted-only（仅尝试）；有可读消息但无精确 suffix = absent；child.role 非 `pro规划`（且非 `role-evidence-insufficient（角色证据不足）`）或 descriptor.mode 非 continuable = role-evidence-insufficient（角色证据不足）；无相关日志 = no-log（无日志）；budgetNotice、宿主 `Your parent agent id is …` guidance（宿主引导）、system/message 分栏完整输出且不计 suffix

<a id="C13"></a>

## C13 deny 可见面 AI 比对口径

取证命令 `node pe-test/tools/step-04-工具清单查看.mjs --session-dir <显式会话目录路径>`（目标在宿主数据根 H 时另加 `--host-root <H 数据根>`）；AI read `assets/presets/extra-plan/agent.cordis.yml` 第二文档对应角色的 tools 行（当前角色 definition 真源），逐名比对脚本输出的 header.tools 全名清单（强证据）与 system/message L 段文本命中（弱证据）；结论分级、只给用户一行：「通过（强）：header.tools 无 <名单 N 项>；通过（弱）：system/message L 段文本无 <名单 N 项> 命中（证据：脚本输出行号）」——弱证据不得表述为「已证明不可见」；历史会话 textLength/textHits 不作命中证据，只认新建会话；**比对基线**：以包行为结构基线，工具名级差异按 1.5(g) 的 web 面判读（**角色侧**无 `web_fetch` 属注册级缺失：角色 definition 的 `tool-web.config.fetch` 恒 `false`，与主会话无关；主会话侧 `web_fetch` 恒可见、不涉及开关切换），**不得因角色缺 `web_fetch` 判失败**

<a id="C14"></a>

## C14 子代理宿主 mode 取证

只读取证：对每个直接 child 会话日志按 `zstd-frames` 逐帧解码，筛出 `agent-preset/selected`（取 `data.agentPreset`；无该事件时回退首帧 `session` 的 `agentPreset`。**主会话不写 `agent-preset/selected`**，故 C14 仅用于直接 child，对主会话跑只会得到空预设）、全部 `sandbox/mode`（取 `seq`、`data.mode`、`data.source`）以及首个 `turn/start` 与首个 `tool/call` 的 `seq`。**判定分层**：角色目标 mode 按 1.5(h) 固定映射（planner/prober=`read-only`，executor/reviewer=`workspace-write`）与实际事件分列；当前宿主继承事件也可能带 `data.source='delegation'`，且插件仅在 override 与目标不同时追加，因此生效证据按 `data.source='delegation'` 且 `data.mode` 等于目标 mode 的 `sandbox/mode` 事件识别（取最后一条目标 mode 事件），**不得取第一条 `delegation` 事件，也不把任意最后一条 mode 事件当纠正**。**两边界分别比较**：目标 mode 事件的 `seq` 须早于首个 `turn/start`，且早于首个 `tool/call`（两个比较分别输出，缺任一端记「无事件」）。**分支**：无任何 `sandbox/mode` 事件 = 证据缺失，记 `NOT-RUN`；最终实际 mode 不等于目标 mode = 不通过（无 `delegation` 事件时说明无 delegation 且实际不符）；实际 mode 等于目标但无任何 `delegation` 事件 =「无需纠正、已匹配」（仍须记录实际事件）；有 `delegation` 事件但无目标 mode 事件 = 不通过；目标 mode 事件晚于任一被比边界 = 不通过；缺日志、缺预设、无法关联 child 或边界一侧无事件 = `NOT-RUN`，不得记通过。`step-05-会话解码` 默认只给事件类型计数，**不得**用其计数代替 mode 值，`step-04-工具清单查看` 只证明工具面、不证明宿主 mode。

**C14 临时取证命令（过渡手段）**：`step-05-会话解码` 当前只统计事件类型、不输出 `sandbox/mode` 的 `data`，C14 可先用下列只读解码命令取证；**正式化方向**是把 `sandbox/mode` 摘要固化进 `step-05-会话解码.mjs`（另开任务），届时本段改为指向脚本。现场记录 preset、sandbox/mode 的 seq/mode/source、首个 turn/start 与首个 tool/call 的 seq，按本节 C14 判据核对；旧输出见[历史取证样例](../../docs/ai-历史故障与机制归档.md#旧实机取证样例与预算观察)。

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
