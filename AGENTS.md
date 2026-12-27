# AGENTS.md

## 项目
DSH 插件「工作台」：给每个会话按工作台限制可用工具，提供 `request_tool` 临时申请、设置页与 `/workbench` 命令。纯 ESM JavaScript，无构建步骤；宿主侧 `src/`，浏览器侧 `client/client.js`（手写，无打包器）。要求 Node >= 20（`package.json` engines）。开发与 e2e 实测版本为 DSH 0.3.0-rc.2。

## 命令
| 任务 | 命令 | 出处 |
| --- | --- | --- |
| 单元测试 | `node --test` | package.json scripts.test |
| 沙箱内测试 | `node --test --experimental-test-isolation=none` | 本机实测：默认隔离在受限沙箱下 `spawn EPERM` |
| 端到端 | `$env:DSH_BIN='D:\Software\Agent\DeepseekHarness\dsh\resources\runtime\cli\bin\dsh.cmd'; node scripts/e2e/run.mjs` | package.json scripts.e2e、README |
| 依赖安装 | 未验证（无 lockfile；`node_modules/` 已存在） | 根目录清单 |

无 lint / typecheck / CI 配置，不要假设存在。

## 结构
- `src/index.js` — 插件入口：`name`、`inject`、`apply`；注册投影、目录段、`request_tool`、命令、HTTP，监听 agent/session 事件。
- `src/mask.js` — `MaskEngine`：按会话建 `tools.restrict({ allow })`，allow = CORE ∪ 全局 ∪ 工作台 ∪ 临时授权。
- `src/session.js` — 纯函数：扫描会话日志里的选择/冻结事件，写入 plugin record。
- `src/projection.js` — `workbench` 会话投影（key/stateVersion/stateSchema/init/apply/wire）。
- `src/store.js`、`src/config.js` — `workbenches.json` 读写、校验、原子保存；损坏时降级只读。
- `src/catalog.js` — 系统提示「其他已安装的工具」段（只列不可用工具）。
- `src/request-tool.js` — `request_tool`：原生审批 + `engine.grant`，本轮有效。
- `src/http.js` — `/dsh-toolset/api`：GET `state`/`tools`，POST `select`/`bench*`/`global`/`tools/reorder`。
- `src/command.js` — `/workbench` 命令。
- `client/client.js` — 浏览器侧：composer 胶囊、会话头标签、设置页；只用 `react` 与 `ctx.slots`。
- `test/*.test.js` — 与 `src/` 同名的 `node:test` 单测（77 个）。
- `scripts/e2e/` — 真实 CLI e2e（mock-llm + approver，15 项检查）。
- `docs/DECISIONS.md` — 41 条决策（D1–D41）；改行为前先读。

## 规范
- ESM + JSDoc；无 TypeScript、无打包步骤。
- 用户可见文案中文，代码注释英文，错误信息中文（如 `src/store.js:21`）。
- 纯逻辑（store/config/session）不依赖 cordis，可直接单测；宿主侧服务通过 `ctx.*` 获取。
- 浏览器侧只能 require 基座模块 `react`（`client/client.js:1-4` 的约定）。
- `dsh.client` 在 `package.json` 的 `dsh` 字段声明；`platform: "web"` 才会被宿主加载。

## 红线
- 不改持久化事件名 `plugin:dsh-toolset/selected`、`plugin:dsh-toolset/frozen`（`src/core.js:33-34`）：已写入会话日志，改名等于丢历史。
- restrict 前必须先按 `toolNames(ctx.tools, agent).restrictable` 过滤（`docs/DECISIONS.md:58`，D9）。
- 改掩码一律先 dispose 旧 restrict 再建新的（`docs/DECISIONS.md:64`，D10）。
- `/dsh-toolset/api` 前缀（`src/http.js:128`）与 `plugin-data/dsh-toolset` 目录名（`src/config.js:22`）是稳定契约。
- `tmp/` 是 gitignore 的探针目录，`node_modules/` 也不提交。

## 验证
- 完成前跑 `node --test` 全绿（77 个）；涉及宿主 API、审批、工具掩码的改动再跑 e2e（15 项全过）。
- 没有 CI，以上是本地门槛。

## 已知坑
- DSH 0.3.0-rc.2 已移除 `ctx.tools.view`。创建会话时不要读取工具表。首轮用 `getAll(agent)` 捕获定义，提示词优先使用本步骤的 `toolStep.declarations`。继承工具名由 `src/tool-registry.js` 统一处理，升级时用桌面端自带的运行时跑 e2e。
- 受限沙箱里 `node --test` 默认隔离会 `spawn EPERM`；用 `--experimental-test-isolation=none` 或放开文件策略。
- e2e 依赖 `DSH_BIN` 指向已安装 CLI；默认路径写死在 README，换机器要改。
- 本机 desktop profile 已于 2026-12-15 重新启用（此前因旧版在 rc.5 里新建第二个会话会崩而被禁用，`agents.isOwnedBy` 已删除）。
- DSH 0.2.2-rc.5 删除了 `ctx.agents.isOwnedBy`；父子关系改读 `agent.session.header` 的 `parentSession`，并用 `origin === "subagent"` 排除历史普通 fork。rc.5 的升级指南没列这条，别只照指南判断兼容性。
- DSH 0.3 把 `appendPluginRecord` 从 `@deepseek-ai/dsh-session` 移到 `@deepseek-ai/dsh-session-store`；peerDependencies 必须声明它，才能由 DSH 运行时解析加载。

## 文档
- `README.md` — 安装、使用与架构。
- `docs/DECISIONS.md` — 决策记录。
- `docs/design.md`、`docs/plan.md` — 设计与计划。
