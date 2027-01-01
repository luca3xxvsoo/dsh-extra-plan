# 八、收尾

> 本文件迁移旧 runbook §8 收尾，供全量或增量域跑完后按需读取；编号、数值、例外与口径保持原文。

- 全量（或增量域）跑完后执行：`node pe-test/tools/代码地图生成.mjs --check`（**不写盘**；地图只读 W roots，临时测试 map 也在 W；一致性 / 漏检 / 导航失效判非 0 退出）。
- 报告落点：手工实机报告 `pe-test/reports/实机闸门测试报告-<yyyyMMddHHmmss>.md`；一键 runner 的自动主报告为 `pe-test/reports/测试报告-<stamp>.md`。报告目录被 `.gitignore` 忽略，不入库。
- **报告落盘窗口**：主会话 write 在 route=none 被 A02 拒、route=plan 被 A01 拒、route=executor 被「执行者态下主会话不直做写入」拒（write/edit 仅 route=main 放行）→ 报告落盘三选一：① **route=main 窗口**：另发一次路线闸门、用户选「主会话执行」后由主会话 write 落盘（代价 +1 次用户操作）；② R-executor 路线经执行者委派落盘（0 额外用户操作，须在该路线窗口内完成）；③ 由用户在系统终端手动保存（0 用户操作）。该窗口操作为收尾窗口操作、不占 U1-U9 清单行，记录用户操作总数时单列「＋1 报告落盘窗口」。
- **探针残留清理**：A36/放行侧探针若产生 `.extra-plan/` 落盘残留（`方案-`/`验收-` 前缀文件），由有写权限窗口（route=main 主会话 write 或 R-executor 执行者委派）删除；清理后核对 `Test-Path=False` 且 `*<会话标识>*` 搜索为空。planner 子会话只读、不可自删：其落盘残留必须额外委派执行者（R-executor 路线的 subagent 委派执行者，实际模型取现场 `otherAgentModel`）或由 route=main 主会话窗口删除，不得让 planner 以 write/edit/shell 自行清理；**零落盘口径** = 除 `save_plan`/`save_probe` 的受控写入外不得产生任何文件（引用形态命中时零发布，不命中时按 A12 放行侧行为真实落盘，须按本条清理）。**draft 残留**：A12-3、A57 至 A59 与 A61 探针可能留下 `.extra-plan/draft/` 下的 `.md_mid`，由有写权限窗口删除并核对 `Test-Path=False` 且该目录下无同名 `.md_mid`；**不得删除已转正的 `.md`**（`promoted` 后 `方案-<base>.md`/`验收-<base>.md` 是正式交付物，只有 `.md_mid` 属残留）。
