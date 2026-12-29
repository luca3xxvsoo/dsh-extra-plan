# 宿主耦合台账（当前 DSH 升级核对）

> 本台账只保留当前活动契约、风险、未核实项和升级 checklist（核对清单）。宿主侧按“包名 + 包内相对路径 + 符号名”定位，不写宿主固定行号；仓库函数定位见 [ai-代码地图](ai-代码地图.md)。历史资料见[宿主耦合历史归档](ai-宿主耦合历史归档.md)，不作当前统计。

## 宿主边界收口的意图与不变量（先读；人工维护）

> 本节只讲「为什么这样收口、什么算越过边界、哪些是刻意不做的」。具体清单、文件与基线数值一律见 ⑯，本节不抄——避免形成第二份需要手工同步的副本。

### 一、目标不是「围栏变绿」

用户的原话是：**「通过规范和宿主相关的内容（都放在一起），后期宿主变更后可以统一修改即可」**。

目标是**宿主升级时只改一个地方**（`lib/host/`）。围栏报红只是这个目标的可验证手段，不是目标本身。推论：为了让围栏变绿而往 `lib/host/` 里塞东西，是**反向**动作，比不改更糟。

### 二、三条原则（判据的来源）

| # | 原则 | 落在哪条判据 |
|:--|:--|:--|
| 1 | 宿主**主动递过来的**（`ctx`）只能进 `lib/host` | R3 |
| 2 | 插件**主动 import 的**（`@deepseek-ai/*`）只能进 `lib/host` | R1 |
| 3 | host 外只能引用 host 的**结果**（返回值／项目自有格式） | R7 |

三条合起来 = 完全白名单：**非 `lib/host/` 文件对宿主的一切接触都必须经登记导出**。

### 三、五条已定决策（及理由）

1. **禁止一切 `ctx` 别名**（`const x = ctx`、`{ ctx }`、`ctx.inject` 的回调参数 `child`）——换名字绕过等于自我欺骗。
2. **`lib/client.js` 用文件内 `createClientHost(ctx)` 收口，且该函数纳入围栏登记**——客户端是 UM 单入口，`require` 只能解析宿主注册的模块、拿不到 `lib/host`；这是**登记过的例外**，不是隐形豁免。
3. **`lib/host` 的定义是「唯一允许接触宿主对象的目录」**，同时容纳数据适配与作用域代理——按「形状知识归属」判据，代理作用域注册与 DTO 同属一类；另开目录会让「改一个地方」失效。
4. **`ctx.inject` 在 host 外禁止，整块搬进 `lib/host`**——它的回调参数 `child` 是宿主回传的另一个 `ctx`，没有赋值语句，别名判据抓不到。这是唯一能让 R3 保持「零裸名」又不放行的做法。
5. **`schemastery` 走 boxed 包装，业务层零 `z`**——re-export 只是换 import 路径，宿主改写法业务层仍要改；boxed 之后业务层只见项目自有 API。

一句话：**`lib/host` 对外只输出项目自有的格式，宿主原始形状不外泄。**

### 四、为什么 R3 是「位置白名单」而不是「计数」

旧 R3 只数裸名 `ctx` 的成员访问，而前置断言让这些形态全部免检：

| 形态 | 为什么旧判据看不见 |
|:--|:--|
| `const child = ctx` 之后用 `child.*` | 不是裸名 `ctx` |
| `recordAgentError(payload, { ctx })` | 是对象简写，不是成员访问 |
| `ctx.inject(deps, (child) => child.effect(...))` | 回调参数 `child` 是另一个 ctx，无赋值语句 |

**所以「R3 归零」不等于收口**——它只能证明没人再写裸名。改成位置白名单后，判据变成「这个 `ctx` 站在哪个位置」，`const child = ctx` 会落在 `other` 位置直接判红。这是本项目从 R6 的演进（字段名 → 对象级五形态）已经学过一次的教训。

### 五、明确不做的（已知限制）

1. **客户端无法共用 `lib/host`**：UM 单入口所限，客户端只能文件内 `createClientHost`，与服务端各持一份适配代码。已确认接受。
2. **静态规则挡不住故意混淆**：`fs['readFileSync']`、`require('node'+':fs')` 都绕得过。目标是「不给疏忽留口子」，不是防恶意。
3. **不做运行时 Proxy**：按「过度防御」标准砍掉。
4. **boxed 不隔离 schema 语义**：宿主若改语义约束（而非 API 形状），业务层定义仍可能要调整。
5. **不设「`lib/host` 导出不得 return 宿主对象」这条静态判据**：宿主对象出逃是该层的职责本身（port／services／tools／assembly 都在把宿主能力交回），做成静态判红会把整层打红。这类形状只靠人工评审。

### 六、扩展指引：新增一处宿主接触时

1. 先把接触写进 `lib/host/` 的新模块或既有模块；
2. 需要被 host 外使用时，在 `R7.allowedExports` 给该模块登记导出名（策略型，`--update` 永不回写）；
3. 万一确实需要某个非 host 文件持有 `ctx`（例如新的客户端适配器），再在 `R3.allowedCtx` 给该文件登记位置标记（`apply`／`createHostPort`／`createClientHost`／`body:<函数名>`）；
4. **`spread` 位置永不登记**——把 `ctx` 对象本身展开出去（`{ ...ctx }`／`[...ctx]`／`f(...ctx)`）就是真实逃逸。

**不要**为了让围栏变绿去改基线数值、去改 `index.js` 里的变量名、或把代码塞进 `lib/host/` 了事。

### 七、两条本项目踩过的坑

- **删函数要同步代码地图**：`ai-代码地图.md` 的「意图速查」按函数名索引；删掉函数却不改该节，`代码地图生成.mjs --check` 会以 `[导航失效]` 失败。
- **改围栏的文档输出要重生成台账**：⑯ 的生成段是 `--print-doc` 的副本；改了 `formatDocBlock` 却不重生成，台账会静默失真。

## ① 当前基线与判读规则

| 项 | 当前值/口径 | 状态 |
|:--|:--|:--|
| DSH | `0.4.0-rc.1` | 单版本精确声明 `0.4.0-rc.1`（不放宽到正式版、其它 rc 或更旧版本）：核心插件以[核心插件 package.json](<../../package.json>)中的 `engines.dsh` 与三项 @deepseek-ai peer 为版本真源，`schemastery` peer 为 `~3.21.0` 且不参与 engines/peer 版本值并集 |
| 核心插件 | `dsh-extra-plan` `1.9.1` | 当前包契约；仓库子目录安装路径不变 |
| 预设载体 | `dsh-extra-plan-settings` 全局管理行 + 内部纯 definition（主 1 + 角色 4） | `dsh.bundle.patch` 只装载一行；只认当前规范 id/name，当前资产 definition 决定非用户内容、当前 settings 行决定用户值；当前行补齐与 gateWords 补齐口径见 [ai-机制设计](ai-机制设计.md)（唯一真源）；两个历史配置 ID 不读取、不一次性迁移、不回退、不判旧 owner、不承诺旧值，真实旧行不编辑、不删除；官方 adapter 由 settings owner 内部按主在前、角色 101..104 在后的顺序尝试挂载 5 个 definition；真实相遇效果仍 HUMAN |
| 状态判读 | `【已核实】` 表示台账静态/源码核对；`【未核实】`、`HUMAN`、`SKIP` 不得改为通过 | 当前台账纪律 |

### 双根与可信 Host 接口

- W 有两种用途口径：维护 W 取可信源树布局，不取进程 cwd、插件安装目录或普通文件 `dirname`；部署/会话 W 取运行时 `session.header.cwd`。H 只接受真实 Host ctx 的精确能力（包括 `profileContext.home`、`patchPath`、`installAnchor`、Boot 提供的 `dshHomePath`）或维护测试显式 `--host-root` 与精确目标；`profileContext.cwd` 不能充 W。多目录最小档下，部署/会话 W 的主根仍取运行时 `session.header.cwd`；额外工作区根只来自当前 session 的 session-environment 授权目录，经 `sessionQuery` 宿主接触点 `observeSession(sessionId, { projectionMode: 'all' })` 的观察租约读取 `environment` 投影（先查 `meta.error`，租约在 finally 释放），再从可选服务 `workspaceRegistry` 的 `environments.get(id)` 取 `resources[].path`，只返回纯字符串路径、不返回宿主对象；每次现取、不缓存、不跨会话复用，任一服务缺失、读取失败或无有效环境时降级为空数组。额外根逐根规范化并核对合法性、物理目录与互不包含，剔除与主 W、H 或 `installRoot` 重叠者；相对路径仍固定锚主 W，仅 workspace 用途的绝对路径在 `[workspaceRoot, ...additionalWorkspaceRoots]` 内按最长前缀根匹配，不以 `exists` 跨根试探。宿主服务键共 15 个，以 `lib/host/services.js` 的 `SERVICES`/`SERVICE_KEYS` 为唯一真源；其中 `workspaceRegistry` 是可选服务，只用于读取额外根，缺失或不可用时降级为空数组，不阻断主根路径与保存行为。保存类工具额外根在 `index.js` 的 `additionalWorkspaceRootsForExec` 返回前先经 `pathContextFor(host, cwd, roots)` 同口径剔除与 W/H/installRoot 重叠者，仅回传 `additionalWorkspaceRoots`（null→[]）；`pathContextOf` 合并只做规范化去重、回落分支仅测试兜底。
- `configEditor` 只授予其对应 profile/精确文档能力，不升格共同父目录；`installAnchor` 是 dsh 应用 `package.json` 文件，用标准解析只读宿主代码。显式 `DSH_INSTALL_ROOT`+host-preload 只作本次只读代码验证，不能代替运行时真实 Host data/adapter 根；`DSH_HOME`/`DSH_PROFILE`/`SESSION_ID` 的存在不授权，普通文件参数不自授权。
- 普通相对值、CLI 覆盖、工件、fixture、temp、home、cache、capture、report 与测试输出归 W；运行时账本按用途归 H。无盘符/drive-relative、URI、变量/NUL、前缀相似 Other、非法原始根与 native junction 在授权前拒绝；真实路径、最近存在父级与链接不能证明时拒绝。H/W 合法重叠按用途分类而非一概拒绝，Host 只读资源保护真实身份；运行时 H 只由宿主已解析的 `profileContext.home` 与 `dshHomePath()` 决议；可信来源非法或互相冲突时阻塞对应 IO，原始 `DSH_HOME` 不授权也不否决。

### 当前声明与证据口径

当前声明 dsh `0.4.0-rc.1`（精确声明 `0.4.0-rc.1`），不包含 0.4.0 正式版、其它 rc 或更旧版本。当前声明版本的证据等级、适用范围和未执行项统一记录在[当前验证状态](#当前验证状态)，静态或隔离证据不等于运行通过。更早版本只作[历史导航](ai-宿主耦合历史归档.md#当前入口)。



### 当前宿主接触面总表

| 层 | 当前活动范围 | 复核入口 |
|:--|:--|:--|
| HS 服务/注册 | HS1-HS2、HS4-HS6、HS12-HS26（含 HS20a）、HS28-HS39；HS3 保留空号说明 | 下面“当前 HS” |
| HK 钩子/组合 | HK1-HK17（含 1a/6a/6b）、HK19-HK22、HK24-HK38 | 下面“当前 HK” |
| SD 数据/布局 | SD1-SD7、SD10-A、SD11-SD33（含 SD19b）、SD35、SD37、SD37b、SD38-SD43；SD8/SD36 见历史归档；SD9/SD10/SD34 保留缺号说明 | 下面“当前 SD” |
| CF 安装配置 | CF3-CF10、CF12-CF13（CF1/CF2/CF11 保留空号说明） | 下面“当前 CF” |

## ② 当前 HS：宿主服务与注册面

| 编号 | 本仓位置 | 当前契约/升级敏感点 | 状态 |
|:--|:--|:--|:--|
| HS1 | `lib/settings.js` Config + `settings.configure` | 13 项（12 项热读 + 1 项宿主值）`.volatile()`；全局 owner 由 ConfigForms 管理 describe/update/replace/mutate，并统一拥有同步与 adapter；`settings.configure({ auto: false }, ctx.fiber)` 以宿主 fiber 为第二参绑定生命周期，`auto:false` 表示不参与自动表单投影；此第二参与 fiber 语义属升级敏感面 | 【已核实·静态】 |
| HS2 | settings 行 `dsh-extra-plan-settings` | 行 id 同时是命名空间、configForms key；`lib/client.js` 以 `host.slotRegister({ name: "plugins.bundle.config", key: "dsh-extra-plan", locale: "dsh-extra-plan-settings" })` 注册 `BundleConfigSection`，宿主按包名 key 分发；`data-plugin-section="dsh-extra-plan-settings-global"` 仅作 DOM 标记 | 【已核实·静态】 |
| HS4 | `live-config.js` 路径决议 | `configPath → DSH_EXTRA_PLAN_CONFIG_PATH → configEditor.documentPath`；不读旧预设目录 | 【已核实·静态】 |
| HS5 | `settings.js` owner → `preset-sync.js` `configEditor.edit` | 当前规范 settings 行缺项补齐/保存只 edit 唯一全局行；合法 13 项与 6 键 gateWords 重述不丢键；规范行持久化的 gateWords 缺失或非法时整组回落当前资产默认并补齐；资产损坏严格失败且零写。设置写入统一走宿主 ConfigForms `form.mutate`；自建写入端点已随兼容插件下线删除；插件不直写 patch | 【已核实·静态+专项】 |
| HS6 | `preset-definition.generated.yml` | 纯 definition 的 id/name/description/order/plugins；由生成器维护，preset-sync 交官方 adapter | 【已核实·静态】 |
| HS12 | 官方 spawn／四类 tool-subagent | 父路由继承；本仓无显式 agentOptions 行配置（仅 `assets/presets/extra-plan/agent.cordis.yml` 的 tool-subagent 行注释提及宿主可识别键与不配 agentOptions）；`agentPreset` 选择子角色组合 | 【已核实·静态】 |
| HS13 | `preset-yaml.js` `loadYaml`/`parsePresetYaml` | 预设 YAML 解析归 `preset-yaml`；核心包自有 js-yaml；parsePresetYaml 仅空 documents 返回 undefined（lib/preset-yaml.js） | 【已核实·静态】 |
| HS14 | `!!js` YAML 标签 | YAML_SCHEMA 对 `dshHomePath` 等表达式的解析 | 【已核实·静态】 |
| HS15 | `settings-contract.js` `SETTING_DEFINITIONS` + `DEFAULT_SETTINGS` | 13 项 source/row/projection 定位与 12+1 分组；默认值来自生成对象，validator/合法性与 UI metadata 仍以合同手工声明 | 【已核实·静态】 |
| HS16 | 执行器行 ID 与包名 | `tool-executor-native` 对应 `@deepseek-ai/dsh-tool-registry-native`，`tool-executor-ptc` 对应 `@deepseek-ai/dsh-tool-registry-ptc`；依据 `toolPresentationMode` 选行身份而非设 `config.mode`。主预设与每个角色分别在展开后恰一条执行器行，不允许同模式重复或混合重复；同一 scope 只允许一个 executor（重复 `setExecutor` 抛错）。 | 【已核实·静态+代码】 |
| HS17 | `client.js` `__ModuleLoader__` | loader id 必须与包名/组合图一致 | 【已核实·静态】 |
| HS18 | `client.js` `require("react")` | 共享 client module 提供 React | 【已核实·静态】 |
| HS19 | locale bind/register（语言环境绑定/注册） | 包级与行级 locale 通道 | 【已核实·静态】 |
| HS20 | `client.js` 同页配置注册面 | `EXTRA_FIELDS`/`HOST_ROW_FIELDS`/`ALL_FIELDS` 只在生成器成对标记区块内派生 UI metadata；仅注册 `plugins.bundle.config`（key=`dsh-extra-plan`），`BundleConfigSection` 渲染于本包详情页「设置」页签（自绘标题）；不注册 `plugins.detail.section`、`plugins.bundle.settings`、`plugins.row.config`、`settings.section` 或 `plugins.item`；ConfigForms 订阅稳定 namespace；表单内部双 Tab 默认通用，切换内部 Tab 丢弃旧草稿并重读快照，每次保存只提交本页实际变更字段。包级中英文 locale 的 meta.detail 指向显式打包的 README_SIM.md，替换原生文档而不改变宿主顺序；详情解析证据见[当前验证状态](#当前验证状态)，旧版本同页记录见[宿主耦合历史归档](ai-宿主耦合历史归档.md) | 【已核实·静态+专项；真实宿主 GUI 与重启 HUMAN/NOT-RUN】 |
| HS20a | 两个模型框与推理等级框的 Client 目录 | 两个模型框与推理等级框每次展开都经可选 Cordis 服务 `host.remoteModels().catalog()` 访问目录，按浏览器端 `RemoteResult.ok/value` 解包：模型框只取各成功组的模型 ID（非空字符串去重）；推理等级框按配对模型的 `model.reasoning.efforts` 派生选项（值、显示均为 `effort.id`，多提供方同名模型的 efforts 取并集去重，配对模型为空串时回落目录默认模型）。两个框共用通用 `CatalogPicker`，行为与外观一致、字段只差数据与位置（悬停与键盘活动项 `data-active=true` 的高亮统一为 `color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent)` 叠底）：均为可手填的自绘 combobox，键入时按 `option.id` 不区分大小写筛选（空串占位项始终显示）；Enter 关闭并保留手填，Tab／Shift+Tab 确认并交由浏览器移动焦点，编辑后的 Esc／框外／失焦恢复进页值或本页最近保存值；IME 组合期的按键不触发这些控制。展开即经 `onExpand` 请求目录，请求中显示 loading，失败显示目录不可用；没有目录仍能在同一字段手填并经确认后原样保存，也可主动选「默认（跟随主会话）」（模型框占位符 `modelDefault`，推理等级框占位符 `effortDefault`）。不注册新宿主接口、不改变 ConfigForms 保存合同 | 【宿主接口已核实·静态；真实 GUI HUMAN/NOT-RUN】 |
| HS21 | `client.js` `esp-*` | 本插件自持样式；不依赖旧宿主 CSS hash | 【已核实·静态】 |
| HS22 | 主题 token | 颜色/可读性依赖主题变量名 | 【已核实·静态】 |
| HS23 | settings 内部 client-carrier | 官方 Loader Group 创建唯一 pathLike child，随 settings 生命周期同步移除并触发 client graph/HMR 更新。owner 卸载停止新补写和注册，等待在途首挂与订阅队列后逆序释放，不等待后台 ConfigEditor 补写；已经进入宿主写盘/调和的工作由宿主终结 | 【已核实·静态+隔离生命周期/Loader 专项；Desktop HUMAN/NOT-RUN】 |
| HS24 | extra-plan row config | 宿主 schema 将行 config 传入 apply | 【已核实·静态】 |
| HS25 | `index.js` plugin contract | `name/inject/apply` 与 agent 预设组合 | 【已核实·静态】 |
| HS26 | HP 首轮 `tool:read` | section 与手写 F 文案须同步核对：文案为 inspect 形态示例（inspect 包裹 tools.read 与 inspect 包裹错误两种形态，保留工具名 read、程序内 tools.read 调用形态与 file_path 必填）；唯一活源是 `index.js` 的 `BOOTSTRAP_READ_HINT_FALLBACK`，`cfg.bootstrapReadHint` 非空时覆盖、空串/非字符串回退该兜底，预设 yml 不承载该文案；参数默认值与输出字段由宿主 read 契约单独核对（执行者角色 `tool-fs` 已配置 `readLimit=200`） | 【已核实·静态；行为待实机】 |
| HS28 | context-gate 宿主回归 | 当前安装根版本、生产源码 hash、公共 AgentLoop/受控 adapter；完整 raw request trace、消息 ID 新增、durable user/message 发布与 flush 落盘证据分栏记录；受控 adapter 不冒称真实 provider；截至本次台账同步，`0.4.0-rc.1` 尚无本脚本的受控宿主回归或真实链路执行记录登记，记 `NOT-RUN`，不引用旧版本结果。 | 【未核实·0.4.0-rc.1 受控回归 NOT-RUN；真实 provider/模型/GUI/生产 HUMAN/NOT-RUN】 |
| HS29 | `pe-test/_shared/host-deps.mjs` | scoped package exports 按完整 `./subpath` 解析；根入口与 `/list-agents` 分离；根包无可用 exports/main 时回退 `index.js`，显式未知子路径透传；同步/异步 hook 共用语义，生成 data URL hookSource 需 ESM 回放 | 【已核实·step-01 安装同步；真实宿主/HUMAN NOT-RUN】 |
| HS30 | 角色预设 definition（`agent.cordis.yml` 第二文档 → `preset-definition-<role>.generated.yml`） | 4 角色的 id/order 由 `ROLE_IDS`/`ROLE_ORDERS` 统一校验（身份常量不承载权限）；personaPrefix 由作者源逐字搬运（生成器只校验并原样嵌入，不改写内容）、extra-plan 行 config 由主预设同 id 行逐字复制（含 gateWords）；各角色均挂 `tool-web`（fetch:false、searchTimeoutMs:60000）与只读 `tool-cordis`，四角色 definition 均不挂 `tool-subagent-control`/`send_message`/`interrupt_agent`；main definition 保留 `tool-subagent-control`（`interrupt: false`，模型不注册中断工具；`list-agents` 子行已并入该包根入口、不再单独声明）。运行时按原始 `isSubagentChild` 对 child 的 `send_message` 直呼与 `run_code` 成员硬拒，覆盖 unknown/断链 child；main 的 send 直属父子，running 子原禁扰与自动最终结果保持；中断由用户操作。planner/reviewer/prober 的 `dsh-tool-fs` 置 write/edit=false，executor 保留 write/edit 与既有两行 shell；四个角色 definition 的派生范围跟随同一 `toolPresentationMode`（各恰一行 `tool-executor-native` 或 `tool-executor-ptc`（随 `toolPresentationMode` 派生），派生异常保留生成物默认值且不抛错）；生成物不得手改；native/PTC 双模式由宿主回归实际 mount、schemas/get 与 SDK 文本解析取证（`sdkSchemas`/`modeFor` 已删，SDK 取证改走 `tools.definitions`） | 【已核实·静态+宿主回归；真实消息/中断 HUMAN】 |
| HS31 | `pe-test/tools/step-05-角色预设宿主回归.mjs` | 两个串行独立 Context 注册原始五 ID；各模式真实 agents.create + preset mount，planner 两模式均以原 ID 与 `isPlannerChild` 核实；每角色/每模式核对控制工具缺席与 `cordis_inspect` 边界：native 下经 `getAll(agent)`/`get(name, agent)` 直接取工具面；PTC 非锚定角色读取 `tools:sdk` 段落文本并按解析出的键名判定（assembly 须并上 `ToolStep.capture` 得到的 toolStep，否则该段为空串）；PTC 锚定首轮（A=1 的 main/planner，F 相位）的最终装配 `sections` 恰为 `extra-plan-bootstrap` 与 `tool:read`，顶层 `tools` 仅 `run_code`，不发布 `tools:sdk` 段，也无 0.4 新格式 `tools.<name>`（或 `tools["名"]`）: `(args: …)` 绑定声明；`toolArgsMapPresent=false` 仅表示该新声明缺失（沿用旧字段名），断言落在声明面、顶层 tools 与 sections 结构；PTC root 的 `get`/`getAll` 只解析程序入口 `run_code`，其 `undefined` 不作为成员缺席证据；C=0 时 `cordis_inspect` 在 registry 在册而 agent 绑定缺席、无成员呈现；当前宿主中，主预设控制行及其普通/嵌套子代理的绑定、native 清单和 PTC SDK 文本均无 `interrupt_agent`，未启用本插件且显式开启中断的对照仍有该工具；Cordis 单工具仍可见（C=1）或已按 deny 过滤（C=0）；保留 roster、三键 tool-subagent、只读/可写、persona、both 回落与禁委派/list_agents；不证明真实父子投递/中断 | 【已核实·集成；真实 provider/模型/GUI/消息/中断 HUMAN】 |
| HS32 | `ctx.get(sandboxPolicy)` 与 `overrideOf(session)` | 决定同一 child 的 `sandbox/mode` 是否重复 append，并作为 SD12 幂等判定来源 | 【已核实·静态】 |
| HS33 | `inject:[systemPrompt]` 与 `ctx.systemPrompt.variable(name, provider)` | apply 期注册 gateWords 六变量；宿主严格渲染失败（缺变量或非法 provider）属升级敏感面 | 【已核实·静态】 |
| HS34 | `ctx.get(ptcRuntime).language` | run_code 渲染语言来源；服务或字段缺失时默认 `typescript` | 【已核实·静态】 |
| HS35 | `@deepseek-ai/schemastery` | Config 元数据本仓只用 `.step/.min/.max/.default/.volatile` 语义；不参与宿主 engines/peer 门控 | 【已核实·静态】 |
| HS36 | `@deepseek-ai/dsh-llm` 具名导出 `createUserMessage`/`createDeveloperMessage` | v4 producer kind 消息构造符号契约；导出符号名变更属升级敏感面 | 【已核实·静态】 |
| HS37 | `ctx.get(tools)` 公开方法面 `include`／`restrict`（方法名常量表仅这两项；本仓无 `tools.get(` 调用）；四个工具在 apply 期经 `lib/host/tool-subset.js` 自建 subset 一次注册，再由宿主 `include` 收编，每个 agent 只 set 名字集 | 方法名级契约（形状归 SD18 与 SD19）；取数不走 `tools.definitions(agent)`：`toolSchemas`／`toolDefinitions` 走宿主内部 `registrations.getAll(scope)`，`restrictableNamesOf` 走 `names(scope).restrictable`，两条通路均不进方法名常量表；`sdkSchemas`／`modeFor` 不在当前方法面；降级分支整体折叠为 `undefined`／`null`，服务或方法缺失不抛错（`include` 折叠为 `{ok:false}` 结果对象）不抛错 | 【已核实·静态】 |
| HS38 | `@deepseek-ai/dsh-agent-preset` 包解析与 `default` export | 以 `installAnchor` 的 `createRequire` 解析后交 `child.plugin` 挂载 | 【已核实·静态】 |
| HS39 | `lib/host/tools.js` 的 `restrict` 调用点与 `index.js` 首轮引导 allow 名单（`armToolRestriction`） | 宿主 `restrict` 只对继承层名字生效（own 层候选无条件可见，`restrictable` 也只收集继承层）；`0.4.0-rc.1` 安装树的 `dsh-cua` 仍经 `createScope(agent.ctx, agent)` 为每个 Agent 建立自有作用域并注册 `cua`/`cua_run_code`（`scope.tools.register`/`scope.tools.include`），配置 `offerSkill` 默认为 `true`；故首轮 allow 白名单对这两名既裁不掉、也无法 `deny`，own 层不可裁剪风险仍在。静态结论不替代真实宿主行为，实机未执行记 `NOT-RUN`。 | 【已核实·静态（0.4.0-rc.1 安装树）；实机待证 NOT-RUN】 |

### ②-A settings-only no-remount 生命周期合同

| 场景 | 允许动作 | 禁止/失败语义 | 状态 |
|:--|:--|:--|:--|
| 首次启动 | 读取唯一规范 settings 行，以合法值和默认值派生主 definition，按主 1 份 + 角色 4 份的顺序交给官方 AgentPreset | 不调用 `ConfigEditor.edit`，不依赖本地覆写或启用通知；同 ID 冲突仍可能导致挂载失败 | 【静态+隔离回归；Desktop HUMAN/NOT-RUN】 |
| 启用后自动补写 | `plugin-manager/operation` 的 `dsh-extra-plan` 成功启用通知（`settled` + `enable`，`bundle` 或 `install`，`enabled: true` 且 `applied`）在宿主管理事务和文件锁退出后送达；独立通过官方 ConfigEditor 写入，锁内重新核对 owner 与有效值 | 在途重复通知合并，完整或失效的变更在写前取消；`saved` 仅在 edit 兑现后报告，另有 `skipped`/`failed` 和耗时，不输出配置值。无通知、仅要求重启、提前退出或保存失败均不阻断预设注册，不自动重试 | 【宿主契约静态+隔离回归；Desktop HUMAN/NOT-RUN】 |
| 已注册 owner 收到通知 | 显式保存仍经官方 ConfigEditor；仅有订阅者时构造并串行交付完整 13 项 + 6 键 gateWords 快照 | Settings 与非 settings 通知都保留五份已登记预设；增量 0/0。宿主仍可经正规生命周期重载 owner | 【真 adapter/registry 隔离专项通过；生产未验证】 |
| 安全首挂补试 | 缺活动规范行或注册调用前的失败待后续通知触发；在途只做一次，不依赖结构指纹，不等待后台补写或订阅回调 | 注册开始后异常只清理已获句柄，不自动再试、不按 ID 抢占；initialMount 诊断消息含出错 ID，补偿清理异常标 rollback:<presetId> | 【项目模拟；真实故障恢复和重载未执行】 |
| 生效分组 | 12 项沿 live-config 热读；仅 `toolPresentationMode` 在 settings owner 真正重载时投影；显式保存成功后完整 6 键 `gateWords` 已持久化 | 当前 apply 词表及已挂执行器不原地替换；合法改词需重启，旧词不推进；持久值非法时以内存默认值装配，符合启用补写条件才自动保存，资产损坏严格失败且零写。真实重启与词表生效仍 HUMAN | 【已核实·专项/HUMAN】 |

## ③ 当前 HK：钩子与文件组合契约

| 编号 | 当前本仓位置/钩子 | 当前合同与风险 | 状态 |
|:--|:--|:--|:--|
| HK1 | `agent/created` | serial；模型只在 `source=startup` 选路；续聊及已有会话恢复沿用宿主选择；启动注册错误处理不变；`agent/session-start` 不在当前事件面 | 【已核实·静态】 |
| HK1a | `agent-preset/selected` / `agent/status` | 核对面：`select` 先 rebind 并发 `tools/change`，再提交事件并同步发 `agent-preset/selected(sessionId,preset)`。仅按当前驻留 Agent 与同步日志释放本 apply 自有句柄。`agent-preset/selected` 的 emit 首参是 sessionId 字符串、无作用域载体，过滤为空，作用域内监听本来就能收到，故本插件对其的订阅不需要 `global` 选项。非全局 `agent/status` 的 `running` 由当前 Agent scope 分发，早于首轮 `ToolStep.capture`，只恢复待重挂项。首次 `tools/change` 的暂态或 rebind 后提交失败不是成功切换合同。 | 【未核实·`0.4.0-rc.1` 该链源码复核与实机未执行，记 NOT-RUN】 |
| HK2 | 两处 `agent/pre-step` | waterfall（瀑布式处理）；prepend gate 在最终 decision 写入 durable user/message 前过滤 F 的两类 source，再走 C 投影/按 source.kind 的 context 去重；引导与注册兜底必须各自保留 | 【已核实·静态+集成】 |
| HK3 | `agent/request-finish` | waterfall；流异常或派发前取消可能绕过该钩子，上游监听器短路也可能使失败未到达本监听；先判 `payload.reason.kind`，仅 `error`/`aborted` 进入失败自愈：以 `{...payload, failure: payload.reason.failure, provider: payload.config?.provider}` 归一化后先 `await next()`，并在 `finally` 记录收到的失败快照及可用的 `attemptId`、`requestId`、`traceId`、`status`（RC 快照不携原始 `cause`，`causeChain` 为空）；`llm-retry` 返回 retry 时原样透传、不叠加宿主重试，未得 retry 时仅对 `INVALID_TOOL_ARGUMENTS` 工具参数不可解析做限次恢复；成功及其余原因只 `return next()` 一次，不写诊断也不注入 | 【已核实·静态】 |
| HK4 | `agent/disposed` | emit/void（发出/无返回）；监听器必须同步完成状态回收（该钩子不读事件、不写账本） | 【已核实·静态】 |
| HK5 | `system-prompt/assemble` | 三参 waterfall（瀑布式处理）；投影保留 variables | 【已核实·静态】 |
| HK6 | `agent/request` | next 后只保留已知严格启动失败屏障和原额度来源；不再探测、选路或覆盖宿主模型 | 【已核实·静态】 |
| HK6a | `model-routing.js` listModels/listProviders | strict（严格）先枚举并验证原样 ID；原样均未通过时用本轮目录验证唯一的大小写变体；同层提供方排序不变，均未通过则直接继承原父路由；legacy（兼容）仅查原有单提供方，依次匹配原样、唯一变体 | 【已核实·静态】 |
| HK6b | `model-routing.js` prepareCall/stream | 候选使用正式候选档位，真实 OK probe 仍限额 1 并完整消费，超时/abort 独立；兜底不探测主会话，直接继承其模型及实际推理档位 | 【已核实·静态】 |
| HK7 | `tools/pre-execute` | waterfall（瀑布式处理）；三锚点闸门（route/purpose/clarify）与组判定；next 默认 allow | 【已核实·静态】 |
| HK8 | 八个钩子 `payload.agent` | agentEvents fused 形状；assemble 用 context.agent、工具钩子用 exec.agent | 【已核实·静态】 |
| HK9 | tool-jobs 通知 | `source.kind='tool-jobs'` 且 `form='notice'`；插件只用有效完成通知解除当前会话的 list_agents 查询限制，去重按消息 ID | 【已核实·静态；本次变更实机待验证】 |
| HK10 | step-06 事件夹具 | 事件负载必须与真实 subagent/ask/tool 形状一致 | 【已核实·静态】 |
| HK11 | `cordis.patch.yml` 单条 insert | 核心 patch 仅一条 `dsh-extra-plan-settings` 全局行；carrier、同步与官方 adapter 均归同一 owner 内部 | 【已核实·静态】 |
| HK12 | package `dsh.bundle.patch` | 核心包只指向单一 `./cordis.patch.yml`，为单 settings 行；不存在额外的 preset patch 文件，definition 由 settings owner 读取生成资产后交官方 adapter | 【已核实·静态】 |
| HK13 | package exports | 根包、settings/client、根 locale/settings locale 当前子路径必须可解析；`./preset-sync` 根与 locale 子路径必须解析失败 | 【已核实·静态】 |
| HK14 | package `dsh.client` | platform=web、inject 顺序与 `./client` export | 【已核实·静态】 |
| HK15 | 预设 isolate | mountPreset 审计；必要/保险服务名均 `isolate: true` | 【已核实·静态】 |
| HK16 | `!!js dshHomePath` | 宿主提供 dshHomePath 与标签 schema | 【已核实·静态】 |
| HK17 | 四行 tool-subagent | 合法键仅 `provider`/`toolName`/`modelSelection`/`modelDiscovery`/`agentOptions`/`agentPreset`/`allowedAgentPresets`/`maxDepth`（宿主 Config 只有 `modelSelection` 与 `modelDiscovery`，无旧名键）；本预设四行各留三键（provider/toolName/agentPreset）并指向 4 个角色 id；persona/toolFilter 会被宿主抛错、backgroundMode 已无此键 | 【已核实·静态】 |
| HK19 | tool-subagent-control 子路径 | 宿主 exports 子路径与行名 | 【已核实·静态】 |
| HK20 | child 识别与四角色宿主 mode | header.origin/delegationDepth + subagent/descriptor 才是 child 判据（parentSession 不参与）；角色仅按当前 Session 的精确 `session.header.agentPreset` 固定宿主 mode：`extra-plan-planner`/`extra-plan-prober`=`read-only`，`extra-plan-reviewer`/`extra-plan-executor`=`workspace-write`；`descriptor.mode` 恒 `continuable`，不参与角色判定；main、其它 child、unknown、断链不选角色 mode。 | 【已核实·静态/单元/装配】当前真实工具 OS、owner、父会话 read-only 等仍按实机流程 C14 取证；旧现场见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文)。 |
| HK21 | run-code 子调用识别 | `exec.parent` 是宿主面；`exec.sub` 是本仓合成标记 | 【已核实·静态】 |
| HK22 | shell mutation | 已解析 `ToolExecution.arguments.command` 与 pwsh/bash 写判定 | 【已核实·静态】 |
| HK24 | client bridge/package | 相对路径行须满足 pathLike 扫描规则 | 【已核实·静态】 |
| HK25 | `tools/post-execute` | 仅替换失败结果 content；PostToolDecision 静态契约可核；真实 PTC 改写仍待部署 | 【已核实·静态；行为待实机】 |
| HK26 | `developer/message` append | `surfaceOp:'append'`、正整数 turn/step、自有 source.kind；仅明确工具输入 JSON 解析失败时由插件兜底，坐标非法仍可 retry 但不注入提示 | 【已核实·静态】 |
| HK27 | `agent/error` | 同步逐字错误链落盘；静态接线不等于宿主现场运行通过 | 【已核实·静态】 |
| HK28 | 委派工具参数表（当前合同） | 已无后台标志：subagent/subagent_plan/subagent_review/subagent_probe 恒为立即返回 subagentId 加完成通知；本仓闸门不再判定该参数（后台约束上移宿主层） | 【已核实·静态+两轮矩阵】 |
| HK29 | `agent/inbox/claimed` | `payload.agent` 与 `payload.message` 形状；与 `tools/pre-execute` 的 durable snapshot fallback 共用 `consumeToolJobsNotice` | 【已核实·静态】 |
| HK30 | `child.plugin(adapter, definition)` | 五点顺序挂载（主在前、角色 order 101 至 104 在后），任一失败整体回滚；依赖宿主 `ctx.plugin(plugin, config)` 返回 fiber | 【已核实·静态】 |
| HK31 | `name: cordis:group` 与 `group: true` 与 `isolate` 行形状 | `disabled: !!js process.platform` 平台条件行；行形状变更属升级敏感面 | 【已核实·静态】 |
| HK32 | `!!js` 求值域 | 表达式在 `with(ctx){eval}` 作用域内可访问 `baseUrl`、`process`、`process.getBuiltinModule` 与 `createRequire`；`dshHomePath` 由宿主注入 | 【已核实·静态】 |
| HK33 | 按 Agent 作用域派发的 post-commit `session/event` → `step/end` → 下一步工具捕获（预设作用域沿父链可达） | 宿主工具批结算并提交后同步广播 `session/event`；该广播由宿主按 Agent 作用域过滤后派发：宿主在 `sessions.enter()` 中经 `agent.ctx` 调用，会话存储是 cordis traceable 服务，方法内 `this.ctx` 即调用方 ctx，事件以该作用域为派发键；预设作用域的订阅沿父链可达，因此本插件的订阅不需要 `global` 选项。插件只在既有 `gated=true` 的锚定 F 相位首次登记：以本次 apply 的 WeakMap 关联本 apply 观察到的同一 Session 对象与 Agent，并按 apply 至多注册一次 `onCommittedStepEnd`（后续 gated 轮次不重复订阅；apply 初始不订阅，既有钩子注册顺序不变）。`lib/host/port.js` 的 `onCommittedStepEnd` 复用 `port.on`，仅在 `event.type === 'step/end'` 时同步传入对应 Session；不读 `event.data`、不做异步续接、不增加 port 方法。业务只按该映射取本 apply 的 Agent，且核对 `agent.session` 仍为同一 Session；仍以真实事件快照的首条 durable `tool/call` 判 F/L，确认 L 后先移除登记，再调用 `releaseAnchoredToolRestriction` 与 `applyToolSubset`。下个 `ToolStep.capture` 在下一步 `agent/pre-step` 开头，早于本次收尾，因此刷新只更新下一步注册视图，不改变当前步已捕获工具、不追加 SDK 或消息。无 durable `tool/call`、未登记、不同 Session、其它事件不触发；被拒或 `UNKNOWN_TOOL` 早退只有在宿主已提交 `tool/call`、快照为 L 时才迁移。`agent/disposed` 仅当登记值严格等于被销毁的 Agent 引用时才删除，不碰替换 Agent。快照/刷新失败 catch 后只留诊断，不向宿主抛出；正常 L 与 `agent/pre-step` 兜底保持原路径，探查者及 A=0 不登记。 | 【未核实·`0.4.0-rc.1` 受控宿主回归与 PTC 轨迹未执行，记 `NOT-RUN`】静态合同仅作核对面，不替代真实 provider、生产或部署；三者保持 `HUMAN`/`NOT-RUN`。 |
| HK34 | `toolNamesFor` 的 F 空集与锚定判据 | 插件工具按 agent 名字集下发，不使用注册期 `when`。`toolNamesFor(agent)` 的 F 空集只针对锚定目标：判据为 `bootstrapOn && isBootstrapPhase && (isPlannerChild 或 !isChild(live delegation))`（即 A=1 且 bootstrapOn 开启的 main/planner，与 `isAnchoredContextGate` 同源），命中才返回 `[]`、四个插件工具均隐藏；`index.js` 传入的 `isAnchoredBootstrapPhase` 直接委托 `isAnchoredContextGate`。未命中时按角色给名单：`save_plan`/`edit_plan_draft` 给规划者或非子代理，`save_probe` 给非子代理或已认领/精确 prober，`extra_plan_gate` 只给非子代理；prober、已认领匿名只读子代理、A=0 的 main/planner 首请求即含各自插件工具；探查者与 A=0 不登记 `step/end` 交接。 | 【未核实·`0.4.0-rc.1` 受控宿主回归未执行，记 `NOT-RUN`】静态合同仅作核对面；受控证据不等同于真实 provider、生产或部署，三者保持 `HUMAN`/`NOT-RUN`。 |
| HK35 | 主会话 `agent/pre-step` 追加派发通知 | 以 `userMessageOf({ source: { kind: 'plugin:dsh-extra-plan' } })` 生成 user 消息（与预算提醒注入同型），主会话（`!isSubagentChild`）把派发通知追加进 `decision.messages`。登记表进程级共享：`lib/host/dispatch-notice-bus.js` 的 `dispatchNoticeBusOf(port)` 经 `rawScopeOf(port)` 读取真作用域，优先 `agents` 服务、缺失退回 `loader` 服务，再以 `Symbol.for('cordis.original')` 解包服务实例得到稳定原对象作 WeakMap 键（解包结果不可用则保留原值，无可用键时每次返回新 Map）；主 preset 与子角色 preset 的插件实例读写同一张 Map；待通知不因条数淘汰。主会话 pre-step 注入前对 `agents.list()` 中 `header.parentSession` 等于本主会话、`header.origin` 为 `subagent` 且尚未登记的驻留子代理兜底补登记（覆盖登记晚于 pre-step 的慢路径；provider/model/reasoningEffort 优先取 `child.model.current()` 的对应字段，读取异常或字段为空时回落 `child.options` 的对应字符串，缺失为空串，已有登记不覆盖，异常只告警不阻断注入）；补登记项与既有条目一样经实时刷新与 marker 去重。文案为「角色(id) 提供方:provider 模型:model 推理等级:effort」，即 `角色(<id>) 提供方:<provider> 模型:<model> 推理等级:<effort>`（effort 即推理等级，默认显示「默认」），角色按子会话 `header.agentPreset` 映射为规划者/执行者/验收者/探查者，未知或缺失回落「子代理」，id 为子代理 session_id，effort 空串或缺失显示「默认」；同一 pre-step 的 N 条待通知合并为一条 user 消息，每行一个子代理（单条时无多余换行）；注入时 provider/model/effort 依次取 `child.model.current()` → `requestHeader().config` → 登记值：`model.current()` 的 provider/model 取非空字符串、reasoningEffort 取字符串（空串有效，表示默认），异常或取不到时保留上一级值；`requestHeader().config` 同样只以非空 provider/model 与字符串 reasoningEffort 覆盖，读取失败沿用登记值；以子代理 id 的 marker `(<id>)` 对会话事件幂等去重，`dispatchNoticeSent(events, marker)` 不设锚点，遍历快照中全部 `EVENT.USER` 的 `texts`，任一文本块含 marker 即判已注入，已含 marker 的条目只消费不重复注入，租约不可用时不注入也不消费；预算提醒的 `budgetReminderSent` 仍只扫描主会话锚点之后的 user 事件，锚点语义独立；不触碰 inbox、不唤醒、不改 `route`/`purpose`/`clarified` 三锚点、不重置计数 | 【静态合同；真实消息可见性待部署复测 `HUMAN`/`NOT-RUN`】宿主在 step 边界落盘属预算提醒同型契约；当前实现按本行合同静态核对，不作实机通过结论。 |
| HK36 | 客户端 `models.catalog` 推理等级元数据 | `lib/client.js` 经 `host.remoteModels().catalog()` 读取目录，推理等级框与模型框共用通用 `CatalogPicker`（可手填的自绘 combobox），选项在每次展开时按配对模型的 `model.reasoning.efforts` 派生（值、显示均为 `effort.id`），空值占位符 `effortDefault`（跟随主会话默认）；展开经 `onExpand` 请求目录并显示 loading／目录不可用状态，键入按 `option.id` 不区分大小写筛选，Enter 关闭并保留手填，编辑后的 Esc／框外／失焦恢复进页值或本页最近保存值，IME 组合期按键不触发这些控制；多提供方同名模型的 efforts 取并集去重，配对模型为空串时回落目录默认模型 `default.model`；当前实现不读取 `model.reasoning.defaultEffort` | 【已核实·静态】真实宿主 GUI 自绘下拉渲染与保存仍为 HUMAN/NOT-RUN |
| HK37 | `agent.model.select` 写入 `selection.reasoningEffort` 与 strict 探针 | `startup` 子代理模型解析时按角色取值：规划者及跟随规划者的验收者取 `plannerReasoningEffort`，其他子代理取 `otherAgentReasoningEffort`；非空即作为最终 `selection.reasoningEffort`，同一值传入 strict 候选探针 `prepareCall` 与全败回退；空串继承主会话。不做能力校验、不升降档；跨提供方 strict 下推理等级被拒候选仍被淘汰，单提供方路径在请求期以 `UNSUPPORTED_REASONING_EFFORT` 失败 | 【已核实·静态】各真实提供方对推理等级设置的接受/拒绝表现未实机取证，记 HUMAN/NOT-RUN |
| HK38 | 主会话 `agent/pre-step` 追加闸门状态重置提醒 | 主会话（`!isSubagentChild`）分支在派发通知之后经 `appendGateStateNotices` 调用 `gateStateNoticeTextsForEvents`：仅当本步已接纳真人新消息（`hasAdmittedHumanMessage` 识别最终 `decision.messages` 中的真人来源，即使该真人消息尚未落盘）时，用 `deriveFlowStateResetChange` 取上一窗口末态（`deriveFlowState` 自最近真人消息回放）复位为初始态（route=none、purpose=none、clarified=false）的实际差量，并用 `gateStateNoticeMessage`（`userMessageOf`，`source.kind` 固定 `plugin:dsh-extra-plan`）生成 user 消息追加进 `decision.messages`；文案固定前缀「闸门状态更新：」，只列实际变化字段的最终值（route、purpose、clarified 顺序，`字段=值` 以「、」连接）合并为一条；新消息开启新状态窗，上一窗口末态已是初始态或无变化时不注入；工具调用后的同轮步骤（未接纳真人新消息）不注入、子代理不注入；两类通知共享一次会话事件快照，先处理派发，不影响派发通知；租约不可用或 `decision.messages` 非数组时原样返回 decision；注入异常只告警，不使 pre-step 失败，也不丢已生成的派发通知。实现：`lib/gate-state-notice.js`、`lib/gate-decisions.js` 的 `deriveFlowStateResetChange`、`index.js` | 【已核实·静态】宿主在 step 边界持久化注入消息与预算提醒同型契约；本提醒的真实消息可见性待部署复测 |

HK23 当前无定义，不补造编号；HS3、HS7-HS11、HS27 与 HK18 均为空号，定义见历史归档；历史/旧钩子见归档。

## ④ 当前 SD：事件、Session 与布局形状

| 编号 | 当前形状/入口 | 升级敏感点 |
|:--|:--|:--|
| SD1 | sessions 目录与 `parentSession` 首行 | step-07 定位直接 child；v4/v3/旧日志候选 |
| SD2 | zstd MAGIC 与 `.jsonl.zstd` 三代文件名（三代名清单只在 pe-test/_shared/session-finder.mjs；zstd MAGIC 在 pe-test/_shared/zstd-frames.mjs） | 解压/帧切分与代际判定 |
| SD3 | user/message 锚点 | deriveFlowState 与 planner 预算起点 |
| SD4 | tool/call turn/step/callId/name/arguments 字符串 | JSON.parse 与 ask 判定 |
| SD5 | tool/result 与块级 `isError` | 被拒不烧预算 |
| SD6 | assistant/message usage/source provider/model | usage ledger 字段来源 |
| SD7 | PTC dispatch start/dispatch | root/parent/sub call 与 content/isError |
| SD13 | v4 request/header 不落 system 字段；system 段以独立 system/message 事件落盘（source.kind=system-prompt） | F 段=bootstrap persona（`bootstrapPersona`）与手写 tool:read 文案（`cfg.bootstrapReadHint`，空串/非字符串回退 `index.js` 的 `BOOTSTRAP_READ_HINT_FALLBACK`）两段、L 段=宿主原文（含 run_code SDK 指引）；代码对 system/message 零读取，真实判据是装配段名 tools:sdk / tools:ptc-only；旧现场见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文) |
| SD10-A | `ctx.get('sessionQuery')` 的会话观察租约 `observeSession(sessionId, options)`（宿主默认 `projectionMode` 为 `all`；`agent-session` 不传 options，`workspace-roots` 传 `{projectionMode:'all', signal}`，`agent-identity` 冷读身份传 `{projectionMode:'none', signal}`） | 返回 `SessionObservation`（extends `Disposable`，调用方 `finally` 释放）；**账本不经此租约（由启动扫描会话日志维护）**，租约用于异步钩子的 gate 判定与预算计数、`agent-identity` 读取 `observation.header.agentPreset`，以及 `workspace-roots` 经 `environment` 投影（先判 `meta.error`）取得额外工作区根供保存/草稿类工具（由 `index.js` 的 `additionalWorkspaceRootsForExec` 接入）；同步兜底（@deprecated `snapshotEvents`）的实际使用者不止两处：闸门 getState、agent-session 内部 scanEvents、gate-decisions 判定与两处钩子事件快照 |
| SD11 | `Session.requestHeader().config` | 顶层 provider/model 与 fallback（回退）来源 |
| SD12 | sandbox/mode append | 仅按当前 Session 的精确 `session.header.agentPreset` 固定四目标：`extra-plan-planner`/`extra-plan-prober`=`read-only`，`extra-plan-reviewer`/`extra-plan-executor`=`workspace-write`。三入口 `created`/`pre-step`/`pre-execute` 均先绑定后 `next`；Session隔离：本 child 的 mode 事件仅向当前 Session 追加 `mode=目标`、`source=delegation`，不读 parent/default、不共享 mode，显式 override 仅本 Session，已匹配幂等、漂移修复后 append（当前宿主继承事件也可能带 `source='delegation'`；实测同一 child 可为单条宿主继承的 `workspace-write`，也可先继承 `workspace-write` 再由插件追加目标 mode；判定按最终实际 mode 等于目标且存在 `source='delegation'` 的目标 mode 事件早于首个 `turn/start` 与首个 `tool/call`，不按第一条 delegation 事件或事件条数认定纠正）；无 policy 仍追加，不以缺 service 跳过绑定。宿主 `workspace-write` 仅是宿主 mode，不授模型 write/edit、shell mutation、control/run_code 或 MJS 权；reviewer 仍受原 write/edit、shell mutation、control、run_code 硬拒，executor 仍受自身 control、run_code、路由批准门禁。mode 不授新 save 权；save例外保留为可信 Host atomicCommit 受控例外：planner 仅 `save_plan`、已认领 prober 仅 `save_probe`，executor/reviewer 无 save；资格/合同/预算/cwd/链接/有限清理按既有口径执行，不因该例外放宽。证据按静态/单元/装配与普通Node落盘分层，真实工具OS/owner、真实Session工具隔离、真实只读保存及HUMAN均 `NOT-RUN`。
| SD14 | 会话事件入口：`lib/agent-session.js` 的 `sessionEvents`/`sessionEventDtos`（显式 events 快照优先，未传走宿主 `session.snapshotEvents()`；异步路径经 `observeSession` 租约）；父链解析走 `lib/model-routing.js` 的 `agents.get(parentSession)` | 父链与主会话 fallback（回退）；宿主快照方法缺失时返回空数组 |
| SD15 | llm.listModels | legacy（兼容） advisory（建议）/strict（严格）候选 |
| SD16 | skill-filesystem/bundledSkillDir（trustedHost=true → node:fs；watch:false） | 当前 skill 载体；旧 customSkillDirs 记录见[宿主耦合历史归档](ai-宿主耦合历史归档.md#宿主执行与设置接口历史说明) |
| SD17 | ctx.effect 生命周期 | prompt variables 与作用域释放 |
| SD18 | registrations.getAll(scope) | 当前工具可见面与引导收窄；取数在 restriction 之后 |
| SD19 | ToolRuntime.register/definition | save 工具 schema/render/execute |
| SD19b | register 抛错分类 | A 重名、B 永久定义错误、C 可重试错误 |
| SD20 | SessionHeader.cwd | save_plan 落盘基准 |
| SD21 | SessionHeader.cwd | save_probe 落盘基准 |
| SD22 | PromptAssembly | sections/contexts/tools/variables 投影 |
| SD23 | PreStepDecision | enter/reject/messages/waterfall（瀑布式处理）；F gate 精确过滤 agent-instructions/skill-catalog，L 由宿主自然重组 |
| SD24 | PreToolDecision/PostToolDecision | deny/allow 与失败 content 改写 |
| SD25 | ToolExecution | callId/rootCallId/name/arguments/parent/signal |
| SD26 | scoped 事件 subject 解析 | payload.agent/scope 注入 |
| SD27 | LlmCallConfig | provider/model/reasoning/maxTokens 屏障 |
| SD28 | TokenUsage | input/output/cache 字段（reasoning 在 lib/usage-ledger.js 命中 0） |
| SD29 | ToolResultBlock | 内容块与 isError 计费排除 |
| SD30 | ToolSchema | name/description/parameters |
| SD31 | AssembleContext | context.agent/scope |
| SD32 | ask 错误码 | 宿主仍返回这些 ask 错误码；插件不再用其做逃生标记，闸门侧由 `extra_plan_gate` 返回 `outcome=channel-error` 承接且不改动闸门状态 |
| SD33 | profile node_modules/宿主安装锚点 | step-04/step-01 依赖解析；静态入口不等于实机通过 |
| SD35 | 宿主工具名清单 | 宿主裁剪 deny 名须与实际注册工具对拍；插件路线判定名单仅 `subagent`、`subagent_fork`、`subagent_review`，不含 `workflow` 或 `ralph`。 |
| SD37 | Session.deriveMessages() | context 去重按 kind 只读取当前 Session 可见 durable message surface；catalog 比较有序 [name,description]，agent-instructions 比较非空 content JSON 形状；缺能力的 mock 不推断已发布 |
| SD37b | createUserMessage/source.kind | v4 自有 producer kind 与 id/role |
| SD38 | step-07 输出 | attempted（尝试路由）/actual provenance（实际来源）、suffix、父子行号；父 `subagent_plan` 的 `childIds=[]` 是 `step-07` 解析缺口（只做 UUID 文本匹配）。宿主已落 `subagent/catalog`（含 `childId`、`mode`、`label`、`name`），关联桥为 `catalog.label` 与 `call.arguments.description` 逐字匹配、`catalog.name` 与 `result` 的 `data.meta.name` 匹配，反查唯一 `childId` 后落到唯一 child 目录；补桥后同次 `subagent_plan` 的 `childIds` 非空、`associationComplete` 可为真，A43 可由 content-only 升级为 verified-injection |
| SD39 | agents.get(id).status | AgentRegistry.get(id)（dsh-agent）返回驻留 Agent，.status getter 真源 dsh-agent-loop：phase idle/maintenance（空闲/维护）→ 'idle'，否则 'running'（运行中）；插件经 ctx.get('agents') 查询 main `send_message` 目标运行状态，child 不进入该放行路径 |
| SD40 | ToolExecution.agent / arguments.agent | main `send_message`：`ToolExecution.agent` 为调用者；`arguments.agent` 为目标名称/路径引用（当前声明版本的唯一形状）。本轮由 `subagents.resolveName(agent, ref, exec.signal)` 解析为目标 ID，与 SD39 共用 running 判定；对已知执行者预设目标另要求 `route=executor`。child 的消息发送由 `isSubagentChild` 硬拒。此条补充 SD25 的字段表。 |
| SD41 | `configEditor.syncDocumentPath` 与 `configuration()` | 宿主 configEditor 无 `syncDocumentPath` 成员（实测宿主零命中），插件实际始终使用 `configEditor.documentPath`，故同步文档路径无有效首选源；`configuration()` 仍是插件行读取入口 |
| SD42 | 宿主行 config 键真值表 | `maxBytes`、`sampleOverCapGlobResults`、`thresholdChars/headChars/tailChars`、`allowParallelInProgress`（宿主侧 `z.boolean().required()`）、`fetch/searchTimeoutMs`、`watch`、`bundledSkillDir` |
| SD43 | ask 选项推荐后缀 | 宿主无结构化推荐字段（`AskUserQuestionOption` 只有 `label` 与 `description`），推荐等于 `label` 末尾后缀（`(Recommended)`、`(recommended)`、全角圆括号「（推荐）」、半角圆括号「(推荐)」四种写法），由 Web 端 `dsh-client-ui-user-questions` 的 `parseRecommendedLabel` 剥离后渲染推荐徽标；单选仅对首项预选、多选对全部推荐项预选，草稿与回显保留原 `label`（含后缀），提交答案 `selected` 默认剥离推荐后缀，仅碰撞时保留原 `label` 消歧；宿主工具 schema 原文要求推荐项排首位并追加 `(Recommended)`。状态【已核实·静态】 |

SD8 与 SD36 为空号并见历史归档、不补造定义；SD9 与 SD10 保留空号不补；SD34 是本插件不调用 `sessionProjections.stateOf` 的反向记录；SD13 定义为 system 段落盘形态合同。

## ⑤ 当前 CF：安装配置面

| 编号 | 当前合同 | 状态 |
|:--|:--|:--|
| CF3 | SDK renderer 只读单候选入口路径 | `dshToolsEntryPath`/`resolveToolsSdkRenderer` 负责活动 renderer 加载；preset-sync 不再提供旧 DSH_HOME 决议公共 helper | 【已核实·静态】 |
| CF4 | package `dsh.bundle.patch` 单一入口 | 只装载 `cordis.patch.yml` 的全局管理行；definition 由 owner 读生成资产后交官方 adapter | 【已核实·静态】 |
| CF5 | `dsh.client.platform=web` 与 inject | 【已核实·静态】 |
| CF6 | exports 单一公开组件 | 新 patch 只加载 settings owner；definition 资产由全局 owner 读取，package.json 只导出两条 locale 通道，raw patch 仅供当前规范行 authority/唯一性/指纹等检查，不按历史 ID 取值、不作迁移来源 | 【已核实·静态】 |
| CF7 | step-01 设置页从宿主安装目录解析依赖 | 【已核实·静态】 |
| CF8 | dependencies 仅 js-yaml | 【已核实·静态】 |
| CF9 | 临时 DSH_HOME/profile 夹具形状 | 【已核实·静态】 |
| CF10 | preset.yml 元数据与纯 definition Config | id/name/description/order/plugins 与作者源同源，definition 不含 Loader insert wrapper | 【已核实·静态】 |
| CF12 | `@deepseek-ai/*` 不进 dependencies；[核心插件 package.json](<../../package.json>)的 manifest `engines.dsh` 独占版本判定且优先于 peer，dsh/dsh-llm/dsh-agent-preset 三项 peer 与其均精确钉 `0.4.0-rc.1`；`schemastery ~3.21.0` 仍是另一口径；bundle 不兼容时是双层断裂、两门独立且同时成立：bundle 层由 `loadProfileDirectory` 抛出后进入 `skippedBundles` 并打印 `skipping profile bundle`；行层由 preflight 置 `row.disabled=true` 且 `row.group=false` 并打印 `disabling profile plugin`；宿主定位只写包名+包内相对路径+符号，不写固定行号 | 【当前声明·局部证据分层；实机与 profile 清理仍待 HUMAN】 |
| CF13 | 客户端注册面 `exports.inject=["slots","locale","configForms","remote:models"]` | 四项分别对应 `ctx.slots`、`ctx.locale`、`ctx.configForms` 与 `ctx.get('remote:models')`（目录读取经 `host.remoteModels()`）；配置槽注册见 HS20 | 【已核实·静态】 |


## ⑦ 版本声明下的风险与开放验证

1. isolate 审计：`mountPreset/leakedServices` 对未隔离 root service 抛错；必要/保险名单必须保持 `isolate: true`。
2. settings 配置：设置表单仅经 `plugins.bundle.config`（key=`dsh-extra-plan`）渲染于本包详情页「设置」页签（自绘标题）；不注册 `plugins.detail.section`、`plugins.bundle.settings`、`plugins.row.config`、`settings.section` 或 `plugins.item`；ConfigForms 订阅同一 namespace；切换内部 Tab 放弃旧草稿并读目标页当前快照，保存只 mutate 本页实际变更字段。当前 settings 行是唯一权威载体，当前资产 definition 决定非用户内容、当前 settings 行决定用户值；13 项与 gateWords 的补齐/回落口径见 [ai-机制设计](ai-机制设计.md)（唯一真源）；两个历史配置 ID 不读取、不一次性迁移、不回退、不判旧 owner、不承诺旧值，真实旧行不编辑、不删除；订阅与首挂独立，已注册 owner 对两类配置通知的 adapter register/dispose=0/0；真实相遇效果仍 HUMAN。
3. profile patch 载体：旧 `.agent-presets` 无读取方；`compatibility.json`/peer 门控可能使 bundle skipped、loader disabled。
4. 宿主名称及形状：核对 `ptcRuntime`、仅一项只读 `cordis_inspect`（单个 `query` 对象，省略即列目录）、技能配置 `bundledSkillDir` 及 `watch:false`。MCP `publicToolName` 只允许 `[A-Za-z0-9_-]`（如 `mcp__chrome-devtools-mcp__...`），不支持点或 Unicode；静态扫描核对连字符和注释遮蔽。descriptor 属 child、catalog 属 parent，按 header-first + descriptor 判身份。
5. 版本声明不等于完整验收或实机通过：以[当前验证状态](#当前验证状态)为准。当前声明版本使用相符的只读依赖前缀和冻结报告，按双根约束取证；没有相符记录时记为 `NOT-RUN` 或 `INCOMPLETE`，局部执行不得替代整套或真实验收。真实宿主、Provider、GUI 和重启仍 HUMAN 或 `NOT-RUN`；技能与 `send_message` 契约按当前版本实际证据核对。
6. session v4：`session.v4.jsonl.zstd`、自有 source.kind、developer/message 坐标和 step-07 三代候选必须保留。
7. CF12 422 开放 incident：profile 中宿主运行时副本曾导致 `tool_removal` 422；清理 profile node_modules/lock、污染会话续聊、native↔PTC 切换三项均待用户验证。当前单一全局行、内部 carrier、内存 definition/adapter 仍需用户部署后 HUMAN 验证。native↔PTC 切换的会话边界与规避见 ⑭。

### 当前部署复测项

- 首轮工具收窄、提示词投影和真实模型请求按实机流程复测；未验证的项保持 HUMAN。宿主按 `dsh-agent-loop/lib/index.js` 的 `prepareRequest` 等包路径和符号定位。
- `save_probe` 的绝对路径引用不按授权根划界，只核实存在、可读与文件类型（相对路径仍按工作区解析）；`pathContextFor` 在可信 `installAnchor` 非空时注册只读 `installRoot` 能力，不授权宿主写入。旧首测与修复过程见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文)。

### 当前验证状态

| 版本/角色 | 当前证据与边界 | 当前结论 |
|:--|:--|:--|
| `0.4.0-rc.1`（当前唯一声明） | 截至本次台账同步，尚无 `0.4.0-rc.1` 的自动预检回归、受控宿主回归或实机执行记录登记到当前验证状态；源码静态对照只按各项标注的静态合同记录，不升级为集成或实机通过；不得沿用旧版本证据。实机（真实 profile/provider/GUI/部署）未执行，记 `HUMAN`/`NOT-RUN`。 | 受控回归与实机运行证据 `NOT-RUN`；真实装载、重启、PTC、部署与 GUI 保持 `HUMAN`；局部静态证据不等同于真实 profile/provider/GUI、部署或实机运行 |

历史证据见[宿主耦合历史归档](ai-宿主耦合历史归档.md#当前入口)，不回填当前结论。

## ⑧ HUMAN 待核清单（全部未销账）

| 标识 | 待核实事项 | 后续动作 | 状态 |
|:--|:--|:--|:--|
| 1 | QuestionChannel/ApprovalChannel 静态声明与真实消息链 | 静态检查 + 部署后真实问答/审批 | 【未核实·HUMAN】 |
| 5 | 新会话当前设置沿用、两个历史配置 ID 不自动迁移 | 部署后由用户执行 `/preset`；AI 不读取、编辑或清理旧 profile 行 | 【未核实·HUMAN】 |
| S05-2 | 直接 child 的 sandbox/mode | 按[维护手册取证细则](ai-维护手册.md#真实宿主与-provider-的-human-取证)和[实机流程](ai-实机闸门测试流程.md) C14，逐帧比对角色目标与首个 tool/call 前的 mode 事件 | 【未核实·HUMAN】 |
| S06-6 | 真实模型用量 | 按[维护手册取证细则](ai-维护手册.md#真实宿主与-provider-的-human-取证)核对模型消息来源和用量四桶 | 【未核实·HUMAN】 |
| S07-5 | 模型路由 | 按[维护手册取证细则](ai-维护手册.md#真实宿主与-provider-的-human-取证)分栏核对同次设置、目录与实际模型来源 | 【未核实·HUMAN】 |
| H-UI-01 | 设置页复测 | 打开本包详情，确认「设置」页签内只有一份全局管理表单；如本包有「概述」页签，切换后确认表单不可见。按[维护手册取证细则](ai-维护手册.md#真实宿主与-provider-的-human-取证)执行设置页复测 | 【未核实·HUMAN】 |
| H-UI-02 | 模型框复测 | 按[维护手册取证细则](ai-维护手册.md#真实宿主与-provider-的-human-取证)执行模型框复测 | 【未核实·HUMAN】 |
| H-UI-03 | 推理等级框复测 | 按[维护手册取证细则](ai-维护手册.md#真实宿主与-provider-的-human-取证)执行推理等级框复测 | 【未核实·HUMAN】 |
| H-NOTICE-01 | 派发通知复测 | 按[维护手册取证细则](ai-维护手册.md#真实宿主与-provider-的-human-取证)执行派发通知复测 | 【未核实·HUMAN】 |

环境不足、权限不足或脚本输出 SKIP 不能销账；自动全通过也不能替代以上待核项。

## 当前代码落点（符号级）

- 核心入口 `index.js` 负责宿主 hook、配置快照与 session-scoped 状态；统一全局 owner 由 `lib/settings.js` 调度 `lib/preset-sync.js`，设置合同由 `lib/preset-settings.js`/`lib/settings-contract.js` 提供；`lib/client.js` 仅经 `plugins.bundle.config`（key=`dsh-extra-plan`）接线稳定 namespace 的唯一共享表单，渲染于本包详情页「设置」页签。角色身份与装配顺序由 `lib/role-contract.js` 提供，不参与权限策略。
- 当前静态核对不等于部署通过；真实 profile、消息、`/preset` 仍按本台账 HUMAN 项执行，严格入口不扩张核心/生产写入授权。

## ⑨ 升级 checklist（核对清单，顺序固定）

- 维护数据取证先显式选择 `--host-root` 与精确 `--profile`/`--file`/会话目标；会话只能用 `--session-dir`，或 `--session`+`--sessions-dir`，`--discover-children` 才开启一层发现（最多 512 候选、每个日志头 262144 字节）。无选择为 `NOT-RUN`/目标 IO 0，Host 统计最多两次稳定观察，Host archive/清理 `--apply` 零写拒绝；`DSH_INSTALL_ROOT`+host-preload 仅用于当前声明版本的只读依赖前缀。完整验收矩阵必须在源码、文档与地图冻结后，按 `0.4.0-rc.1` 使用相符的只读依赖前缀取证（不得串用旧版本前缀），依双根约束执行，并以当次完整报告逐项判定；没有相符报告/结论为 `NOT-RUN` 或 `INCOMPLETE`，局部执行不得替代完整/真实验收。AUTO 数量按实际 runner 数组为 13（12 个脚本加 1 项代码地图 --check）；正式最终回归按维护手册执行 12 个 step 脚本加 2 项独立 check，随后另跑一键 runner。

1. 针对 `0.4.0-rc.1` 按 `dsh` 命令和安装 `package.json` 只读取得绝对依赖前缀后设置 `DSH_INSTALL_ROOT`（只写占位，不写死机器盘符）；版本声明范围为 `0.4.0-rc.1`，先核实际 `dsh`/解析到的 `dsh-llm` 版本与之一致，使用相符的只读依赖前缀，没有对应依赖前缀记 `NOT-RUN`，证据不完整记 `INCOMPLETE`；不得借用其它版本的结果。真实 Web/GUI/Provider/模型/消息/重启与 PTC 实机仍 HUMAN/NOT-RUN。既有安装专用 `--dsh-root` 若表示应用包根，不与 `DSH_INSTALL_ROOT` 混用。静态先行，SKIP/HUMAN 不销账。
2. `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/step-01-设置页配置.mjs` 与同前缀的 `step-04-路由与写闸门.mjs`；确认全局 owner/configEditor 后端合同、`plugins.bundle.config` 设置页签唯一表单（key=`dsh-extra-plan`）、A09/A10/A11 与工具执行器设置。
3. `DSH_INSTALL_ROOT=<本次真实代码依赖前缀> node --import ./pe-test/_shared/host-preload.mjs pe-test/tools/一键step测试.mjs`；AUTO 数量按实际数组为 13（12 个脚本加 1 项代码地图 --check），与正式回归的 12 个 step 脚本及 2 项独立 check 区分；HUMAN/参数项按四态判读。
4. 按 HS/HK/SD/CF 当前表，先钩子 mode，再服务方法，再事件/Session 形状，再 bundle/exports/patch/isolate 契约；旧 API 只作负向核对。
5. `node pe-test/tools/代码地图生成.mjs --check`，退出码必须为 0；地图只读 W roots，临时测试 map 也在 W，人工描述/固定尾部另做对拍；纯文档改动不生成正式地图。
6. 逐条复核 ⑧ 的 HUMAN 清单；未核实状态保持，部署后由用户确认。

## ⑩ P2-4 与 gateWords 当前合同

- `agent.cordis.yml` 的十三项设置叶值由 `SETTING_DEFINITIONS` 的 sourceLocator 唯一定位；`generate-runtime-defaults.mjs#runtimeDefaultsFromTemplate/renderRuntimeDefaults` 生成 `DEFAULT_SETTINGS` 与兼容别名，运行时由 settings contract、Config/fallback、快照和 preset-sync 统一消费，不解析作者 YAML。
- 角色作者源与主预设同文件（`---` 分隔多文档）：第一文档=主预设顶层条目，第二文档=4 角色定义；人工真源收敛为 1 个文件，生成器按首个 `---` 行切分（主 definition 边界止于分隔行，角色数据取自第二文档）；`parsePresetYaml` 只取首文档，角色侧另走第二文档读取。
- `SETTING_DEFINITIONS` 的 validator/合法性与 UI metadata 仍是合同手工来源；`createDefaultSettings()` 提供非共享默认快照；当前作者 YAML 读取入口是 `lib/preset-yaml.js` 的 `parsePresetYaml`/`resolveSetting`/`captureRowSettings`（经 `lib/preset-settings.js` 再导出），判定侧只按当前资产默认参与比较。
- `client.js` 的三组字段常量只允许生成器在成对标记区块内更新；七产物的构成与校验/发布规则见 [ai-维护手册](ai-维护手册.md#p2-4-生成链)，自定义 source/output 默认关闭仓库 client，显式 client source/output 才启用。
- 迁移顺序固定为先生成并验证新导出，再切换消费者；生成器先完整 parse/validate/编译，再同目录暂存、备份、顺序发布和逆序有限回滚。`--check` 零写；失败不保留新版本，恢复失败保留首错、阶段和残留诊断。
- `preset-sync` 的 idle（空闲稳态）仅表示当前 settings 行没有需要补齐的 patch，不表示跳过当前资产装配；当前资产 definition 决定非用户内容，当前 settings 行决定用户值，合法 gateWords 派生到内存 definition；唯一全局行与历史配置 ID/旧行边界见[唯一 settings 行与保存终态维护规则](ai-维护手册.md#唯一-settings-行与保存终态维护规则)；新写入只走唯一全局行 `configEditor.edit`，不产生自有迁移台账。
- gateWords 是 YAML 六键唯一值源；apply 先 `createGateRuntime`，当前 agent scope 注册六个 `systemPrompt.variable`；deny、match、状态机和投影都消费当前词表；旧词不推进。
- `system-prompt/assemble` 的模型可见副本必须保留 variables 映射；宿主严格渲染失败、变量缺失或未知变量属于升级敏感面，静态台账不冒充实机通过。

## ⑪ 生产注入与取证合同

- `settings.js` 在 `ctx.inject(['configEditor'])` 的 child 上挂 `mountPresetSync`，同步器从 `child.configEditor` 获取 editor。`onSettledSettings` 为可选钩子，生产入口未绑定；get-only 不等于挂载成功。
- 受控 host-proxy 证据取自动回归：正常态保留外层直接访问报 `cannot get property "configEditor" without inject`、ctx.get 成功、初始 settled 先于 adapter；get-only/no-op-inject、inject-throws、child-missing-configEditor 保留结构化断言与失败定位，get-only 不得以 register=0 销账。
- 单字段触发仍核对完整十三项 values 与完整六键 gateWords，并对 Web patch 与权威行配置做同一快照对拍；旧 no-remount 结果只作历史归档，不能销当前验证状态。
- 缺少显式 `DSH_INSTALL_ROOT` 的只读代码样本记 `NOT-RUN`；缺少 `--host-root` 或精确 Host 数据选择时为 `NOT-RUN`/目标 IO 0，不由环境变量补根。真实宿主/provider/profile、GUI、消息链与重启仍保持结构化 `HUMAN`；本项目维护只写工作区，不作生产副本部署。

## ⑫ 唯一 settings 行与可关联保存终态

- canonical 权威行固定为 `id=dsh-extra-plan-settings`、`name=dsh-extra-plan/settings`；原始 YAML 读取按 ID 与规范名称捕获；显式保存通过 ConfigEditor，在写锁内核对唯一且活动的 Loader 设置行及本地覆写。两个检查作用于不同数据层，不执行旧配置迁移。
- 有 onSettledSettings 订阅才在通知时由 settledSettingsUpdate → snapshotOf 生成 13 项 values 与 6 键 gateWords 快照，并按 settledQueue 串行交付独立副本；当前 settings.js 未挂接，不构造快照。订阅失败只上报，不阻断 adapter。
- 设置保存只写唯一权威行，不生成独立备份、hash 对拍或漂移状态。
- `creativeMode` 自动验收只看 mutate 回执与权威行即时 patch 值；运行时重启、真实 profile 清理继续 `HUMAN`。

## ⑬ UI 保存与 Loader 的 volatile-only 分支

- UI 保存经宿主 ConfigForms 的 `form.mutate`；13 项设置均声明 `.volatile()`。当前 `0.4.0-rc.1` 安装树的 Cordis 4.3.0 Loader 静态核对仍含同一 volatile-only 分支：命中 `equalExceptVolatile` 等条件时替换 `fiber.rawConfig`；`_commitVolatile()` 成功使 `pending` 为空且未强制更新时才提前返回，不进入常规更新链。该静态核对不替代真实 GUI 保存、生产保存与重启验收。
- `preset-sync.js` 的监听器装在注入的 child 上。不能仅凭保存操作推定会收到事件，也不把任意更新路径一概写成不触发。
- 插件不直写 UI patch；真实 GUI、生产保存与重启仍按 HUMAN 取证。旧版 Loader 核对见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文)。

## ⑭ toolPresentationMode 切换与会话边界（当前合同）

**一、操作契约**

- 切换 `toolPresentationMode` 后重启 Harness 并**新开会话**；不把切换前的会话作为当前验收对象。
- 旧会话上游错误、切回工具数及 wire 样本只见[宿主耦合历史归档](ai-宿主耦合历史归档.md#旧宿主现场与首测原文)。现版真实会话行为仍须 HUMAN 复测。
- 边界：本条只约束 `toolPresentationMode` 切换；`creativeMode` 属 12 项热读；`runcodeCatchGate`（U9）继续热读、无需重启/新开会话，`gateWords` 则在 apply 时捕获，改词需重启 Harness（不因词表切换要求新开会话），均不改变本契约。

**二、机制链**

- 宿主 `dsh-session` 的 `ToolHistoryProjection`：baseline 固化在会话首条 `request/header`；`resume` 落盘的新 header（`reason=resume`、无 `startsSeries`）不重建 baseline（只有 `reason=series`／`startsSeries`／redeclared 才重置），故 `history.tools` 仍是 native 轮的 25 项声明。
- 宿主 `dsh-llm` 的 `toolDeclarations`：对 baseline 之外的 `tool-addition` 定义一律补 `deferLoading: true`；当前工具面里的 `run_code` 正落这一支。
- `deepseek-flash`（DeepSeek-V4.1-Flash）目录元数据 `toolUpdate: "addition-only"`：该模式裁掉所有非当前 active 的声明，裁完只剩 `run_code`，而它正是被标 deferred 的那个 ⇒ wire 上全 deferred。
- 适配器对照：`dsh-llm-deepseek` 只把 `deferLoading` 原样映射成 wire 字段 `defer_loading`，**没有** all-deferred 兜底；`dsh-llm-pi-ai` 在 `anthropic-messages` 路由且 `tools.every(deferLoading === true)` 时前置占位工具 `DeferredToolPlaceholder`，DeepSeek Messages 路由永不进入该兜底。

**三、插件侧边界（三条均封死）**

- `run_code` 是宿主保留名：`tools.register` 直接抛 `tool name "run_code" is reserved for the PTC mode presentation transport and cannot be registered or shadowed`，插件不能自建同名工具去提供非 deferred 声明。
- PTC 视图按名字 filter：`projectAssemblyForPresentation` 的 `ptcOnly` 分支只保留 `run_code`（`if (ptcOnly && tool.name !== 'run_code') return false`），插件只裁工具面、不重写 schema、不加任何标记字段。
- 插件无 baseline 与 defer 写入点：插件全仓对 `defer_loading`/`deferLoading` 零命中（仓内 `deferred()` 只是测试用 Promise 辅助），baseline 由宿主 `request/header` 决定，插件侧没有写入接口。
- 结论：三条均无绕行空间，插件没有技术规避手段；修复点只能在宿主（`ToolHistoryProjection` 按新 declaration series 重建 baseline、`toolDeclarations` 不把当前 active 定义标 deferred、`dsh-llm-deepseek` 补齐全 deferred 兜底）。

**四、当前验证状态**

- 真实宿主重启、provider、GUI、生产 profile、消息链与中断保持 HUMAN；历史现场实测/重放原文只在[宿主耦合历史归档](ai-宿主耦合历史归档.md)追溯。

**五、状态行**

【已核实·集成（复现）】：wire 形态由宿主模块在真实会话数据上重放得出，400 原文以上游返回为准；不作通过、不销任何 HUMAN 欠账。

## ⑮ settings 行定位合同与重复行风险（当前合同）

**一、定位规则（id + 规范 name）**

- settings 行按「id = `dsh-extra-plan-settings` 且 name = `dsh-extra-plan/settings`」精确定位：`lib/settings-contract.js` 的 `settingsRowLocator` 产出 `rowName: SETTINGS_ROW_NAME`，`lib/preset-yaml.js#resolveLocator` 先按 id 收集候选行、再按 name 严格相等过滤，之后才走「0 行 missing / 多行 ambiguous / 1 行读叶 ok」的既有分支。
- `resolveSetting` 只匹配规范设置名，本 descriptor 的 `locatorAliases` 为空；其它名称不参与候选匹配。
- 同 id 多行时先按 `rowName` 规范名过滤：恰一行规范名才继续读叶（叶缺失为 `missing`），0 行为 `missing`，多行规范名为 `ambiguous`；`locator` 不带 `rowName` 的旧调用（源模板行、宿主行投影等）行为与收紧前逐字一致。

**二、宿主事实（重复行不报错）**

- Cordis Loader 对同 id 条目不做唯一性校验、不报错（静默共存）：`ensureId` 只为缺 id 的条目补随机 id（且仅避让 `store` 键），入口装载与 `resolve` 均无唯一性断言，因此 profile patch 里并列的两条 `- id: dsh-extra-plan-settings` 不会被宿主拒绝。
- 同 id 的旧/非规范行即使在 raw 中共存，也不按历史 ID 取值：当前 settings locator 先按 id + 规范 name 过滤；构造期多规范命中为 `ambiguous` 严格拒绝，运行期 fail-safe 仅沿用当前 apply 快照/内置默认，不能理解为旧行迁移。

**三、装载期严格校验与运行期热读**

- 装载期（apply 构造 `createLiveConfig`）严格校验：settings 行存在且出现非法（invalid）或多命中（ambiguous）→ 直接抛 `extra-plan: settings 行校验失败：<key> = <state>（期望在 dsh-extra-plan-settings 行、name 为 dsh-extra-plan/settings 的 config 内取得合法值）`，插件拒绝装载；仅缺键（missing）告警并按当前 apply 快照/内置默认补齐，不按历史 ID 取值。该唯一规范行校验同样适用于保存路径：缺失/歧义不转为可写，插件拒绝写入。
- 整行缺席（首次安装、profile 无任何 settings 覆盖）仍按出厂形态静默：不抛错、不告警，整组取 cfg 快照。
- 运行期热读保留 fail-safe（未 captured 的键一律沿用 fallback，fallback 取值顺序不变）：ambiguous 与 invalid 只作 `warnOnce` 告警，missing 仍沿用当前 apply 快照/内置默认且不按旧 ID 寻值——配置被改坏变得可见，不再无声吞掉。

**四、当前验证状态**

- 生产 profile 清理、历史 bytes/SHA/行数、skill catalog 现场值和夹具修正经过已移入[宿主耦合历史归档](ai-宿主耦合历史归档.md)；当前不以历史现场结果销账，部署复测仍按 HUMAN 保留。

**状态行**

【已核实·静态（待部署复测）】：不作通过、不销任何 HUMAN 欠账。

## ⑯ 宿主耦合收敛边界（围栏基线）

> 本节判据为什么长成这样、什么算越过边界、哪些是刻意不做的，见文档开头的〈宿主边界收口的意图与不变量〉。

**一、围栏脚本与运行口径**

- 脚本：`pe-test/tools/step-00-宿主耦合边界围栏.mjs`。纯 W 静态检查，仅导入 Node 内置模块，不启动子进程，不依赖 `DSH_INSTALL_ROOT` 或 host-preload。直接运行只读扫描：`node pe-test/tools/step-00-宿主耦合边界围栏.mjs`；`--full` 保留完整明细，默认/compact/verbose 最多 60 条失败详情、每条最多 500 个 UTF-16 码元，另有单条省略提示。
- 一键运行器的 AUTO 首项以 `--full` 调用围栏，保留原始子输出；终端仍按一键自身上限显示。AUTO 列表和项数以运行器为准。
- 扫描 `index.js` 与递归的 `lib/**/*.js`；只读检查末行匹配 `^通过 (\d+), 失败 (\d+)$`，失败数非零时退出 1。计数取自 R1–R9 和 `selfTestCases` 及逐项结构自测，不代替运行时隔离验证。
- `--update` 是唯一写盘模式，仅更新脚本内观测型基线；`--print-doc` 只在 stdout 打印本节数值表并核对生成标记。读不到台账或标记异常时在 stderr 报告，退出 1。

**二、R1-R9 基线（由脚本 `BASELINE` 生成，手改无效）**

- 基线真源是脚本的 `BASELINE`。观测事实有变化时，先复核实际差异，再用 `node pe-test/tools/step-00-宿主耦合边界围栏.mjs --update` 回写观测型字段；用同脚本的 `--print-doc` 输出同步下方生成段。`R7.allowedExports`、`R7.internalOnlyFiles` 及 `POLICY_FIELDS` 中其他策略必须人工维护，数值表不手填。

<!-- BEGIN GENERATED: ⑯-R1-R9-BASELINE（由围栏脚本 --print-doc 生成，手改无效） -->
- R1 外部包静态 import 白名单（非相对、非 node: 说明符；node: 内建不纳入，归宿主地盘侧规则）（包级 + 文件级说明符多重集）：当前无登记项。
- R2 createRequire 白名单（标识符出现次数）：`lib/preset-yaml.js` 各 2 处；非白名单 `createRequire` 基线 0。
- R3 宿主读取点位置白名单（先剥码（剥离注释与字符串字面量）再判定，与 R6 同口径）：ctx 侧不按成员访问计数，改为逐站点位置判定 —— 位置标记四类：`apply`／`createHostPort`／`createClientHost`（作为第一实参的括号前标识符）、`body:<函数名>`（该登记函数的函数体内）、`spread`（把 ctx 对象本身展开出去：`{ ...ctx }`／`[...ctx]`／`f(...ctx)`，属真实逃逸、不可登记，登记即等于放行一次真实泄漏，故命中即判红）、以及其余一律判红的未登记位置；对象键位置的 `ctx`（`{ ctx: host }`）是键名、不携带宿主对象，不产出站点。inject 侧仍按 `inject = [...]` 声明计数（合计 4 处）。登记：`index.js` ctx 位置＝`apply`、`createHostPort`，inject 1 处、`lib/settings.js` ctx 位置＝`apply`、`createHostPort`，inject 1 处、`lib/client.js` ctx 位置＝`apply`、`createClientHost`、`body:createClientHost`，inject 1 处、`lib/client-carrier.js` ctx 位置＝无（该文件不持有宿主 ctx），inject 1 处。项目的自有 options 包（`ctxPkg`）是成员访问形态，不产出 ctx 站点，不登记。
- R4 宿主事件字面量（带引号精确 token 计数，13 项显式清单）：`tool/call`、`tool/result`、`user/message`、`assistant/message`、`system/message`、`developer/message`、`request/header`、`sandbox/mode`、`subagent/descriptor`、`subagent/catalog`、`turn/end`、`tool/ptc-dispatch`、`tool/ptc-dispatch-start`（`tool/ptc-dispatch` 不吸收 `-start`）。基线：`index.js` 5（user/message×2、developer/message×1、request/header×1、turn/end×1）、`lib/agent-runtime.js` 1（sandbox/mode）。
- R4 排除项（不计入 R4）：`agent/*` 与 `tools/*` 钩子名——agent/created、agent/pre-step、agent/request-finish、agent/disposed、agent/request、agent/inbox/claimed、agent/error、system-prompt/assemble、tools/pre-execute、tools/post-execute、model/selection、internal/update、plugin-manager/operation（这些钩子名不进 R4 事件清单，也不单独登记 R3 位置：R3 只看 ctx 站在哪个位置，不看钩子名字面量）；以及血缘行 agent-preset/selected（usage 侧自证，由 usage-ledger 侧单独判定，不并入本表）。
- R5 零触点 24 文件（R1-R4 全部必须 0 命中）：`lib/gate-words.js`、`lib/log-retention.js`、`lib/path-policy.js`、`lib/plan-draft-tool.js`、`lib/preset-defaults.generated.js`、`lib/preset-settings.js`、`lib/role-contract.js`、`lib/run-code-scanner.js`、`lib/runtime-static.js`、`lib/save-contract.js`、`lib/save-persistence.js`、`lib/save-plan-markdown-parser.js`、`lib/save-plan-model-summary.js`、`lib/save-plan-render.js`、`lib/save-plan-shared-checks.js`、`lib/save-plan-spec.js`、`lib/save-plan-validation-diagnostics.js`、`lib/save-plan-validation.js`、`lib/save-probe-validation.js`、`lib/sdk-text-cache.js`、`lib/settings-contract.js`、`lib/usage-ledger-background.js`、`lib/usage-ledger-protocol.js`、`lib/usage-ledger-worker.js`。
- R6 exec 形状直读守卫（策略型：exec 形状只允许宿主适配层读）：先剥离注释与字符串字面量，再按五类形态（任意成员 exec.x、计算成员 exec[x]、解构 const { x } = exec、展开 ...exec、遍历 Object.keys(exec) 与 for-of exec）判红；`lib/host/` 前缀免检，当前无额外豁免（仅 `lib/host/` 前缀；清单只能人工改，`--update` 永不回写）。
- R7 lib/host 导出封闭白名单（策略型 allowedExports 117 项 + internalOnlyFiles；观测型 imports）：内部独占＝`lib/host/scope-registry.js`，仅供宿主内使用；其他非 host 引用须满足登记。策略型字段只手工维护，--update 不回写。
- R8 宿主事实旁路守卫（策略型 forbiddenSpecifiers／forbiddenIdentifiers／allowedEnvReads + 观测型 facts）：非 host 文件禁止 node:os 导入、禁止 DSH_ 前缀环境变量直读与宿主根标识符；允许清单只能人工改，`--update` 不回写策略型三字段；`lib/host/` 前缀免检。
- R9 路径授权链守卫（策略型 fdPositionMethods／allowedPathArgs／allowedCallees + 观测型 callFacts）：fs 路径实参必须来自授权函数产物（member 形态或已登记 callee 的 call 形态）或登记变量（variable 形态），字面量与当场构造（join／拼接等 computed 形态）一律判红；fd 位方法豁免；pathContext 不得以含 workspaceRoot/hostDataRoot/hostCapabilities/additionalWorkspaceRoots 键的对象字面量构造；`lib/host/` 前缀免检。
<!-- END GENERATED: ⑯-R1-R9-BASELINE -->

**三、合法耦合目录**

- `lib/host/**` 是宿主适配目录。R1–R4、R6、R8、R9 对该目录免检；R5 零触点清单不得吸收该目录；R7 只免导入侧，仍核对导出登记。
- R7：实际声明与人工导出登记逐名核对。`R7.internalOnlyFiles` 中模块只供宿主内部使用，其导出登记不授予非宿主访问；非宿主对其他宿主模块的可静态定位引用仍需满足登记，整组再导出不可登记。`R7.imports` 检查缺失事实和已不在扫描范围的旧文件键。
- R8：非宿主模块的 `node:os`、`DSH_` 环境读取与宿主根标识符仍受原策略约束。`R8.facts` 检查缺失事实和陈旧文件登记。
- R9：对已识别的 fs 调用核对完整首实参，只允许策略认可的成员形态、授权调用或登记变量；当场构造与字面量不因此放行。fd 位置方法豁免，`pathContext` 对象字面量的宿主根键继续受限。`R9.callFacts` 检查缺失事实和陈旧文件登记。

历史围栏资料见[机制归档](ai-历史故障与机制归档.md#围栏完善批次登记与修正清单)。

**状态行**

【已核实·静态】：围栏基线代码全绿；不作通过、不销任何 HUMAN 欠账。
