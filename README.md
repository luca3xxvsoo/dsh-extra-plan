# 按需规划模式

**兼容性**：DSH = v0.4.0-rc.1。旧版本兼容详见Releases

## 1. 主要功能

1. **五角色闭环**：**主会话**统筹 → **探查者**找线索 → **规划者**出方案 → **执行者**修改 → **验收者**复核
2. **授权硬闸门**：未经授权时只读不写，无需手动切换会话权限
3. **自定义模型**：各角色自选模型，同名模型可跨供应商自动选路
4. **强校验方案**：定方案时逐项校验，不合规不落盘
5. **双模式兼容**：官方 PTC / 创造模式，设置内一键切换

## 2. 安装及卸载方式（面向 DSH 环境用户）

### 安装步骤

1. dsh web - 插件 - 添加插件 - dsh-extra-plan@1.9.1 - 立即启用
2. **重启 DSH 进程**使插件生效
3. 新建会话，在预设列表中选择「按需规划模式」

### 卸载步骤

1. dsh plugin --profile web remove dsh-extra-plan
2. **重启 DSH 进程**

## 3. 仓库结构

```
dsh-extra-plan/
├── assets/presets/extra-plan/
│   ├── agent.cordis.yml                                      # 预设主配置（persona/工具/插件行/delegation）
│   ├── preset-definition.generated.yml                       # 纯预设 definition 生成资产
│   ├── preset-definition-extra-plan-executor.generated.yml   # 执行者角色预设 definition（生成物）
│   ├── preset-definition-extra-plan-planner.generated.yml    # 规划者角色预设 definition（生成物）
│   ├── preset-definition-extra-plan-reviewer.generated.yml   # 验收者角色预设 definition（生成物）
│   ├── preset-definition-extra-plan-prober.generated.yml     # 探查者角色预设 definition（生成物）
│   └── preset.yml                                            # 预设元信息（GUI 显示名称与描述）
├── lib/                                                      # 模块目录
│   ├── host/                                                 # 宿主耦合适配层：唯一允许直接接触宿主的目录
│   │   ├── agent-preset.js                                   # 官方 AgentPreset adapter 动态加载的唯一出口：createRequire 与 @deepseek-ai/dsh-agent-preset 的加载只在本文件
│   │   ├── agent-identity.js                                 # 目标会话预设身份：读 agent.session.header.agentPreset 与 sessionQuery 观察租约的唯一出口
│   │   ├── assembly.js                                       # 装配投影：PromptAssembly 形状与宿主 SDK 渲染入口的唯一读取点
│   │   ├── contract.js                                       # 事件与会话 DTO 契约：形状真源与纯校验函数
│   │   ├── dispatch-notice-bus.js                            # 派遣通知总线：跨 preset 共享的待通知表
│   │   ├── llm-message.js                                    # dsh-llm 消息构造的唯一出口：宿主消息工厂只在本文件引用
│   │   ├── model-selection.js                                # 模型选择及校验候选组合
│   │   ├── paths.js                                          # 宿主路径事实：profile 事实与 hostCapabilities 的唯一实现（纯路径规范化在 path-policy.js）
│   │   ├── plugin-mount.js                                   # 插件挂载与宿主 fiber 形状的唯一真源（lib/host 之外不得直接触达 fiber）
│   │   ├── port.js                                           # 宿主作用域入口：port 是项目自有且冻结的对象，host 外只持有它、不持有宿主作用域
│   │   ├── prune-state.js                                    # 诊断日志清理状态的唯一登记处：状态在模块级 WeakMap，键为 scope-registry 取到的真 root
│   │   ├── schema.js                                         # 宿主 schemastery 的唯一出口：业务层只见 F 构造器与 boxed 链式 API，宿主 z 本体不外露
│   │   ├── scope-registry.js                                 # 作用域对象与真 root 的唯一登记处（仅 lib/host 内部使用，host 外不得 import）
│   │   ├── services.js                                       # 宿主服务访问：15 个服务键与统一 getter
│   │   ├── session-events.js                                 # 会话事件：宿主原始事件行 → DTO 的唯一适配器
│   │   ├── tool-execution.js                                 # 工具执行对象：ToolExecution → 16 键 DTO 的唯一转换点
│   │   ├── tool-subset.js                                    # 工具子集 registry：被宿主 tools.include 收编的源，按 agent 名字集取数
│   │   ├── tools.js                                          # 工具面方法：include／restrict 的唯一取用点
│   │   ├── usage-log.js                                      # 会话日志：zstd 多帧解帧与 v4 JSONL 行解析
│   │   └── workspace-roots.js                                # 多目录工作区只读事实来源
│   ├── agent-runtime.js                                      # 角色运行态：createAgentRuntime 的 per-apply 判定与缓存
│   ├── agent-session.js                                      # 角色判定：sessionEvents/isSubagentChild 唯一来源
│   ├── assembly-presentation.js                              # 展示投影：A/C/M 投影与 skill catalog
│   ├── client-carrier.js                                     # 配置组件内部 Client 载体，不形成公开组件
│   ├── client.js                                             # 设置页前端 UI
│   ├── extra-plan-gate-tool.js                               # 闸门工具：extra_plan_gate，选项由插件按词表生成
│   ├── gate-decisions.js                                     # 闸门纯决策：路由/目的/澄清与只读判定
│   ├── gate-state-notice.js                                  # 闸门状态重置提醒
│   ├── gate-words.js                                         # 闸门词契约：字段规格/整组校验/运行时派生
│   ├── live-config.js                                        # 热修改支持模块
│   ├── log-retention.js                                      # 日志裁剪：除账本外的日志2天前数据删除
│   ├── model-routing.js                                      # 子代理模型选择：planner/非 planner 路由解析
│   ├── path-policy.js                                        # 路径策略：工作区读写；探查与 save_plan 源核实可按显式绝对路径只读访问外部文件
│   ├── plan-draft-tool.js                                    # edit_plan_draft：修改草稿、复验并转正
│   ├── planner-budget.js                                     # 探查预算：用量计数与提醒/耗尽文案
│   ├── preset-defaults.generated.js                          # 构建期生成：13 项 DEFAULT_SETTINGS 默认值（含 exploreBudget）
│   ├── preset-settings.js                                    # 设置项 descriptor 与 YAML 处理 facade（供迁移复用）
│   ├── preset-sync.js                                        # 设置补齐、预设投影与官方适配器挂载
│   ├── preset-yaml.js                                        # 预设 YAML 解析、定位与保格式改写纯模块
│   ├── role-contract.js                                      # 角色身份常量表
│   ├── run-code-scanner.js                                   # run_code 无宿主状态词法与调用点扫描
│   ├── run-code-static.js                                    # run_code：静态解析与理由函数
│   ├── runtime-diagnostics.js                                # 诊断路径解析、同步 JSONL 追加与回合错误记录
│   ├── runtime-lifecycle.js                                  # session 生命周期与计数状态工厂
│   ├── runtime-static.js                                     # 静态纯函数：显式参数 helper
│   ├── save-contract.js                                      # save_plan/save_probe：合同常量与 Markdown 渲染
│   ├── save-persistence.js                                   # save_plan/save_probe：原子提交与替换
│   ├── save-plan-markdown-parser.js                          # save_plan：Markdown 卷首、任务块与字段解析
│   ├── save-plan-model-summary.js                            # save_plan：适配器 + 依赖注入
│   ├── save-plan-shared-checks.js                            # save_plan：字符串判断与解析共享函数库
│   ├── save-plan-render.js                                   # save_plan：中间模型 → 方案/验收 Markdown 渲染（字段值单行化）
│   ├── save-plan-spec.js                                     # save_plan：结构化 spec 的 schema、规范化派生与检查表映射
│   ├── save-plan-validation-diagnostics.js                   # save_plan：解析与校验共用的诊断构造
│   ├── save-plan-validation.js                               # save_plan：方案与验收合同校验、诊断汇总与派遣摘要
│   ├── save-probe-validation.js                              # save_probe：参数与路径/range/evidence 校验
│   ├── save-source-verification.js                           # 保存与草稿共用：按声明编码核实源文件，并核实证据引用
│   ├── save-tool-factories.js                                # save_plan/save_probe：工具定义
│   ├── sdk-text-cache.js                                     # tools:sdk缓存复用
│   ├── settings-contract.js                                  # 设置项单一合同：键、默认值、校验与元数据
│   ├── settings.js                                           # 设置页宿主端
│   ├── subagent-mcp-policy.js                                # 子代理 MCP 装配隔离：限制继承工具和按需加载入口，随工具变更刷新，并过滤 MCP 提示
│   ├── shell-mutation.js                                     # 写操作判定：跨平台命令解码与写形态
│   ├── usage-ledger-background.js                            # usage 账本：调度管理
│   ├── usage-ledger-protocol.js                              # usage 账本：主线程与后台归档 Worker 共用的内部传输协议
│   ├── usage-ledger-worker.js                                # usage 账本：执行入口
│   └── usage-ledger.js                                       # usage 账本
├── locale/
│   ├── settings/
│   │   ├── en.json
│   │   └── zh.json
│   ├── en.json
│   └── zh.json
├── pe-test/                                                  # 自检/取证工具
│   ├── README.md                                             # 自检/取证工具介绍
│   ├── _shared/
│   │   ├── host-deps.mjs
│   │   ├── host-preload.mjs
│   │   ├── plan-text.mjs
│   │   ├── session-finder.mjs
│   │   ├── session-fixture.mjs
│   │   ├── test-output.mjs
│   │   ├── v4-tool-result.mjs
│   │   ├── workspace-paths.mjs
│   │   └── zstd-frames.mjs
│   ├── docs/                                                 # AI文档
│   │   ├── ai-概览.md
│   │   ├── ai-机制设计.md
│   │   ├── ai-流程备查.md
│   │   ├── ai-维护手册.md
│   │   ├── ai-实机闸门测试流程.md
│   │   ├── ai-无需修复的问题.md
│   │   ├── ai-宿主耦合台账.md
│   │   ├── ai-宿主耦合历史归档.md
│   │   ├── ai-历史故障与机制归档.md
│   │   └── ai-代码地图.md
│   └── tools/                                                # 测试工具
│       ├── 一键step测试.mjs
│       ├── step-00-跨平台写拦截.mjs
│       ├── step-00-全流程回归.mjs
│       ├── step-00-报告输出回归.mjs
│       ├── step-00-宿主耦合边界围栏.mjs
│       ├── step-01-宿主工具挂载对齐.mjs
│       ├── step-01-设置迁移.mjs
│       ├── step-01-设置页配置.mjs
│       ├── step-01-预设完整性.mjs
│       ├── step-04-工具清单查看.mjs
│       ├── step-04-context-gate宿主回归.mjs
│       ├── step-04-路由与写闸门.mjs
│       ├── step-05-会话解码.mjs
│       ├── step-05-角色预设宿主回归.mjs
│       ├── step-05-子代理MCP隔离回归.mjs
│       ├── step-06-08-v4取证回归.mjs
│       ├── step-06-线索落盘.mjs
│       ├── step-06-真实会话查看.mjs
│       ├── step-07-子代理模型与引导取证.mjs
│       ├── step-99-用量统计.mjs
│       └── 代码地图生成.mjs
├── scripts/generate-runtime-defaults.mjs                     # 构建期生成器：13 项设置默认值 → runtime js、主 definition、4 个角色 definition、client 字段（共 7 个产物）
├── cordis.patch.yml
├── index.js                                                  # 三级闸门：路由/目的/澄清 + apply 接线
├── package.json
├── README.md                                                 # 本文档
├── READAI.md                                                 # AI 入口导航（分层）
└── LICENSE                                                   # MIT 许可
```

## 4. 许可

本项目基于 **MIT License** 发布

## 5. 平台实测说明

仅在 **Windows 环境实测正常**，**Linux/macOS 尚未在真实环境验证**
