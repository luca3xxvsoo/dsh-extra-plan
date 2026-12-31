# pe-test 体检工具包（普通用户版说明）

> 这是 extra-plan 插件的**体检工具包**：装完插件后，用它检查「插件是不是真的正常」。
> 不用懂代码，照着下面的步骤做就行。

## 这份工具包分三类（记住这个分类就不乱）

| 分类 | 具体脚本（按脚本名分类，不按 step 前缀） | 检查什么、什么时候用 |
|---|---|---|
| **AUTO 自动回归** | `step-00-宿主耦合边界围栏.mjs`、`step-00-全流程回归.mjs`、`step-00-报告输出回归.mjs`、`step-06-08-v4取证回归.mjs`、`step-00-跨平台写拦截.mjs`、`step-01-设置迁移.mjs`、`step-01-预设完整性.mjs`、`step-01-设置页配置.mjs`、`step-04-路由与写闸门.mjs`、`step-04-context-gate宿主回归.mjs`、`step-06-线索落盘.mjs`、`step-05-角色预设宿主回归.mjs`、`step-01-宿主工具挂载对齐.mjs`、`代码地图生成.mjs --check` | 插件逻辑、安装/设置、受控宿主边界、报告输出与取证夹具回归；每次改完插件后由一键体检自动跑并判定，项数以 runner 的 `AUTO` 数组为准。 |
| **实机日志取证（HUMAN，需显式会话）** | `step-04-工具清单查看.mjs`、`step-05-会话解码.mjs`、`step-06-真实会话查看.mjs`、`step-07-子代理模型与引导取证.mjs` | 试完真实流程后人工判读会话/日志；须显式会话参数，不从 AUTO 自动判定。 |
| **只读用量统计（需参数）** | `step-99-用量统计.mjs` | 默认只读统计一份精确账本；可选 `--compare` 只读对拍（须显式 `--host-root` 与精确账本）；不提供归档。需要核对用量时单独运行。 |

## 设置管理路径
设置表单仅经 `plugins.bundle.config`（key=`dsh-extra-plan`）渲染于本包详情页「设置」页签（自绘标题）；不注册 `plugins.detail.section`、`plugins.bundle.settings`、`plugins.row.config`、`settings.section` 或 `plugins.item`。ConfigForms 使用稳定 namespace，表单覆盖十三项字段，每次只提交当前内部页签实际改动字段与 revision。
唯一公开管理组件是 `dsh-extra-plan/settings`；其 PUT 只 edit `dsh-extra-plan-settings` 唯一全局行，保留其它字段与合法 gateWords；只认当前规范 `id=dsh-extra-plan-settings`/`name=dsh-extra-plan/settings`，历史配置 ID 与旧行处置、13 项与 gateWords 的补齐/回落口径统一见 [ai-机制设计](docs/ai-机制设计.md)（唯一真源）。`./preset-sync` 公开出口不提供，包级与 `settings` 的 locale exports 仍保留（`./locale/*.json` 与 `./settings/locale/*`）；`lib/preset-sync.js` 仍由 settings owner 内部相对调用。预设本体来自纯 `preset-definition.generated.yml`，由内部同步交给官方 AgentPreset adapter；`toolPresentationMode` 为装载期值，`runcodeCatchGate` 由 live-config 热读。

## 非 `@local` 迁移部署（HUMAN）

本节仅适用于从下列旧布局迁移的用户（包括只残留旧 bundle 条目的情况）。标准包或全新安装见 [验收顺序](docs/ai-维护手册.md#验收顺序)；全新安装无需执行下述旧包卸载。标准包的源码合同不代表已发布或可部署。

停止相关进程后，按顺序卸载 Web 的 `@local/dsh-extra-plan`；确认该旧精确路径和 profile bundle 旧条目均不存在。随后从 `https://github.com/luca3xxvsoo/dsh-extra-plan` 安装核心包。不得整删 `node_modules/@local`，也不得自动删除用户 settings 配置或与包改名无关的 raw patch 历史行；重启、设置页、`/preset`、真实 question/approval 与消息仍由用户验收。

## 怎么跑

**一键体检**（推荐）：
先进入**完整、可写的源码仓库根目录**（含 `index.js` 和 `pe-test`），使用目标 DSH 版本所要求的 Node.js，显式设置本次测试的 `DSH_INSTALL_ROOT`。一键脚本会给子进程加上宿主依赖预加载，不需要在一键命令上另加 `--import`。

Windows（PowerShell）：
```powershell
$env:DSH_INSTALL_ROOT = 'C:\绝对路径\依赖前缀'
node pe-test/tools/一键step测试.mjs
```
Linux / macOS（Bash，路径按实际安装修改）：
```bash
DSH_INSTALL_ROOT='/绝对路径/依赖前缀' \
  node pe-test/tools/一键step测试.mjs
```
用实际包含 `node_modules/@deepseek-ai/dsh/package.json` 的绝对目录作为前缀。若是 POSIX 的 npm 全局安装，先运行 `npm root -g` 定位实际 `node_modules`（例如 `/usr/local/lib/node_modules` 的前缀是 `/usr/local/lib`，不是 `npm prefix -g` 的 `/usr/local`）。前缀不是 `…/node_modules/@deepseek-ai/dsh` 应用包根，也不是 `DSH_HOME`，只读解析依赖、不授数据 H。纯 W/只读取证工具直接 `node`；AUTO 不透传真实 Host 选择，实机/provider 项按 HUMAN/NOT-RUN 单列。

→ 缺少 `DSH_INSTALL_ROOT` 或值为空白时，一键入口报错并退出 `1`，不猜安装路径、不启动分项、不生成报告。
→ 自动运行 AUTO 中的全部自动判定项，按通过/部分执行/未执行/失败分级。每批一键和独立分项各生成自己的 `pe-test/reports/` 报告；按预检流程两轮都跑，不能互相代替。
→ 默认终端只给汇总、每条实际异常的一行定位与原因，以及一个完整报告的绝对路径。不列成功细目，不设异常条数或总行数上限；长原文、堆栈和完整 stdout/stderr 在报告中按需读取。测试未启动或报告无法发布时会明确说明。
→ 判读：中文「未完成」与英文 `INCOMPLETE` 均计入未完成；`NOT-RUN`/`HUMAN`/`SKIP` 正数不计 PASS；一键脚本正常生成报告时，退出码只由 AUTO 失败数决定，不包括人眼项自身状态；exit 0 不等于全量执行。目录不完整或运行器自身异常时，按结构化状态及原始输出判读。「保真断言」（唯一入口 = `step-06-08-v4取证回归.mjs` 的 `checkFidelity`）只验证取证工具对畸形或异常输入如实呈现且不崩，成功只计入 fidelity 独立赛道、不计入通过数，失败仍计入失败并使脚本退出码非零。
→ 报告末尾会列出「人眼项/需参数项」——那些需要你自己跑并人工判读，不是自动的；HUMAN 独立报告保留 stdout/stderr 全量原文

**step-06 / step-07 实机会话取证（HUMAN，须显式选会话）**：step-06 可直接指定单会话目录；step-07 显式提供顶层 ID、其直接父目录与同一部署配置快照的 `PLANNER_PROMPT_SUFFIX`（空串也要显式设置）。两者只读日志，直接 `node`；需 Host 代码的预检仍使用上面的依赖前缀与预加载。
```powershell
node pe-test/tools/step-06-真实会话查看.mjs --session-dir 'C:\绝对路径\会话 根\顶层会话ID'
$env:PLANNER_PROMPT_SUFFIX = '' # 空串仅用于该快照的 suffix 确为空时
node pe-test/tools/step-07-子代理模型与引导取证.mjs --session '顶层会话ID' --sessions-dir 'C:\绝对路径\会话 根' --discover-children --full
```
```bash
node pe-test/tools/step-06-真实会话查看.mjs --session-dir '/绝对路径/会话 根/顶层会话ID'
PLANNER_PROMPT_SUFFIX='' \
  node pe-test/tools/step-07-子代理模型与引导取证.mjs --session '顶层会话ID' --sessions-dir '/绝对路径/会话 根' --discover-children --full
```
若会话位于 H，给对应命令追加 `--host-root 'H 数据根的绝对路径'`，不要把依赖前缀传给该参数。Bash 示例中的空串同样仅用于实际 suffix 为空；以上是命令用法，不是 Linux/macOS 实测。`SESSION_ID` 只作报告/输出字段，不作选择参数。
共享 `session-finder/logPath` 按顺序兼容定位三代候选日志：`session.v4.jsonl.zstd` / `session.v3.jsonl.zstd` / `session.jsonl.zstd`；step-06/07 两个独立查看器只接受 `session.v4.jsonl.zstd`。`step-06-08-v4取证回归` 使用 W 内隔离夹具进入 AUTO，覆盖 v4 与旧名负例，不接收真实会话。脚本分开报告 request/header（attempted route，尝试路由）和 assistant/message.data.message.source（actual provenance，实际产出），只区分 pro规划/非pro规划；完整 planner 文本、budgetNotice、宿主 guidance、header.system 与 suffix 等级照实输出（对应 C11/C12）。会话在宿主数据根（H）时另加 `--host-root <H 数据根>`；无会话选择 = `NOT-RUN`（exit 0）；会话选择非法/不完整、或选择后缺 `PLANNER_PROMPT_SUFFIX` = 输入错误（exit 1）。

**单独运行分项**：设好与一键相同的 `DSH_INSTALL_ROOT` 后，直接执行 `node pe-test/tools/step-01-预设完整性.mjs`。依赖宿主安装的分项会先检验前缀是否非空，并给原始执行进程添加预加载；平时不用额外写 `--import`、`--compact` 或 `--full`。纯工作区检查和会话查看器不强制安装前缀，真实会话位于 H 时才另需显式 `--host-root`。调试时可使用各分项既有的显示开关；改变显示不改变断言或读取权限。


**看结果的通用规则**：step-00 类回归脚本看退出码与统计行——出现 FAIL 或退出码≠0 = 有问题，记下 FAIL 行的内容；无 FAIL 只表示无失败，是否全过按报告的通过/部分执行/未执行/失败分级判读，不等于全量执行；代码地图 --check 看退出码（exit=0 且含「地图与代码一致」= 全过，其他输出=有问题）。

## 每步看什么（快速索引）

| 步骤 | 跑什么 | 全过 = 说明 |
|---|---|---|
| 0 全局逻辑回归 | step-00-全流程回归 / step-00-报告输出回归 / step-00-跨平台写拦截 / step-00-宿主耦合边界围栏 | 插件核心逻辑没被改坏，宿主耦合边界未越界，报告输出与异常保真 |
| 1 安装与配置 | step-01-设置迁移 / 预设完整性 / 宿主工具挂载对齐 / 设置页配置 | 当前规范行补齐/缺省新默认、旧历史 ID 不作来源、格式安全、后端权威行/投影回归、唯一设置表单经 `plugins.bundle.config`（key=`dsh-extra-plan`）渲染于本包详情页「设置」页签，不注册独立设置 tab |
| 2 anchored 引导开关 | 人工对比（无自动工具） | 开=AI 先看再答；关=直接开干；两遍有区别=开关生效 |
| 4 路由确认与写闸门 | step-04-路由与写闸门 (+ 工具清单查看) | 路由没确认时 AI 不能改文件；reviewer 不能写 |
| 5 澄清意图 | 人眼看 step-05-会话解码 | 会话里确认问过澄清问题 |
| 6 线索落盘 | step-06-线索落盘 (+ 真实会话查看) | save_probe 四路线闸门（none/main/executor/plan）与四 outcome（answered/skipped/cancelled/channel-error）、落盘无残留 |
| 7 规划预算 | 人眼看 step-06-真实会话查看 | 预算耗尽时 AI 被拒绝（日志里有 TOOL-ERROR） |
| 7A 子代理模型/引导取证 | step-07-子代理模型与引导取证（HUMAN） | A42/A43：实际 provider/model、route 与 provenance 分栏，suffix 精确等级 |
| 8 方案配对 | 当前配对、失效配对与 alias 反例均由 `step-06-08-v4取证回归.mjs` 的实际 V4 查看器回归覆盖 | 只读实际 V4 查看器输出，不引用已归档旧路径或旧 summary |
| 10 验收只读 | 覆盖在 step-04-路由与写闸门 | reviewer 只读、不碰写操作 |
| 11 代码地图一致性 | 覆盖在一键体检（`代码地图生成.mjs --check`，不写盘） | 地图与代码同步、无漏检/导航失效；**改完代码没同步地图 → 这项红**，跑 `node pe-test/tools/代码地图生成.mjs` 即可修 |

**限制口径**：`PROBE_LIMITS` 与 `exploreBudget=18` 均以源码合同/作者 YAML 为唯一口径；本文不复制全量限制值，避免与历史批次数字漂移。报告中的源改动、删除文件、backup、reports 与 context fixture 分开统计；AUTO/HUMAN/SKIP 以报告字段为准，历史批次数字不作为当前通过数。

**工具包目录说明**：pe-test/_shared/ 是取证脚本共用的解码/定位模块（workspace-paths / session-finder / test-output / zstd-frames / host-deps / host-preload / v4-tool-result / plan-text / session-fixture.mjs）；其中 workspace-paths 是多数脚本共用的坐标地基，host-deps 与 host-preload 是宿主依赖解析边界，均不可删；session-fixture.mjs 为 step-06-08 提供事件构造与 zstd 帧/会话夹具，报告输出回归仅复用结果事件构造器。HUMAN 项报告沿用 `测试报告-<时间>.md` 命名，独立运行不覆盖一键体检主报告。

## 两个注意事项

1. **运行前提**：部分文件要 `import 仓库里的插件代码`（相对路径 `../../lib/...`）——如果运行时报「找不到模块」，说明当前目录不是完整目录；把 pe-test 挪回仓库根再跑。
2. `step-99-用量统计.mjs` 需要参数：普通相对路径 `node step-99-用量统计.mjs <extra-plan-usage-ledger.jsonl>` 即只读统计；`--compare <extra-plan-usage-ledger.jsonl>` 只读对拍，实际调用 `scanUsageRows` 做两次独立全量现场扫描并按 role→model 对拍，全程零写盘；`--archive` 不提供，在任何 IO 前报 `usage-removed`；显式 `--host-root <H 数据根>` 加 H 内绝对精确账本只作只读稳定观察（最多两次观察、不取锁、零 Host 写；元数据变化或两次字节不一致记 `INCOMPLETE`）。默认 Host 目标为 `logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl`。
   - `step-99` 只读单一 `extra-plan-usage-ledger.jsonl`，不取锁、不写入；写入统一由插件启动扫描与 `lib/usage-ledger.js` 的 `archiveLedger` 完成。错误诊断按需追加 `logs/dsh-extra-plan/extra-plan-usage-errors.jsonl`，每行仅有字符串 `ts`、`reason`、`message`；错误文件不是正常启动必有，账本 `ts` 仍为成功解析会话文件 mtime。
   - 启动写入由 settings 行 apply 期只注册调度：存在 appReady 服务时在单层 root `ctx.effect` 内 `onReady` 之后经一个 `setImmediate` 宏任务才发起固定包内真实 Worker，appReady 缺失或无 `onReady` 时回落 apply 内直接发起；Worker 复用同步 `startupArchive` 完成扫描、解压、聚合、严格解析、序列化与发布，失败只留 `failed`/warn，不回退主线程；`scanUsageRows`、`archiveLedger`、`startupArchive` 仍是同步 API，不混称后台 API。
   - 模式/血缘识别仅保留在当轮内存，首帧识别按 512 字节、8192 字节、65536 字节、整份递进窗口读取，仅结构非法时降级为空身份；判定顺序为先 `statSync` 比 mtime、仅对变化文件读首帧判白名单、命中白名单才全量解析；按日志当前 mtime 与账本 `ts` 以统一 ISO 毫秒精度比较，相同跳过完整用量重扫，不同（含回退）或未入账才解析，成功 `ts` 记文件 mtime，失败不推进；无持久 `session-presets` 读写/修复/自愈，不向说明行增加检查点，也不以全量重扫替代。
   - 账本固定为单一 archive，采用同目录 temp→rename 原子发布；共享目录还可有现有 agent/request/anchored 等其他日志，本模块只管理自己的账本、错误 JSONL 与本人 lock/temp；账本行仍固定 15 键并保留白名单、血缘、单调性等合同。
    - W 隔离/模拟安装布局属于 AUTO，真实 Host 权限、启动/HMR、内存与生产会话属于 HUMAN/NOT-RUN。
