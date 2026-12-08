# 固定宿主接口缺口与阶段门禁

2026-11-08 静态核查。宿主固定为 `apps/desktop-distribution/release.lock.json` 中的 DSH `0.2.1-rc.2` / `687f282e8625c6b8d11ff58211a90524be2e4317`；只读缓存 `.local/upstream/`，不修改。本登记只描述当前源码事实与阶段门禁，不代表实现或桌面验收通过。

## 宿主缺口与当前方案状态

### 历史 blocked-upstream：embedding 接口缺失（当前方案不再依赖）

- 事实：`packages/llm/*` 的公开面只有对话调用 `ctx.llm.stream(...)` / `prepareCall(...)` 与对话模型选择 `ctx.agentDefaultModel.currentSelection()`；没有 embedding 方法、结果类型、维度元数据，也没有可注册的 embedding adapter seam（`LlmAdapter` 只描述 chat 协议，`ModelModalityMap` 只有 `text`/`image`）。全量搜索 `embedding|embed(|vector` 无相关 API。
- 当前决定（2026-11-09，用户）：正式采用不依赖 embedding 的方案，以结构切片、中文词项／精确匹配、有界查询扩展、候选融合和原文核验交付。原阶段三「向量混合」与 S4 前置条件移出当前计划；该接口缺口不再阻塞当前交付，也不表示宿主已补齐接口。不新增本地模型权重、供应商直连或宿主升级。
- 当前绕过：无。不得由插件自建 HTTP 客户端冒充官方接入，也不得修改 `.local/upstream/` 或新增未登记的锚定编辑。历史向量路线所需的上游接口为：embedding 调用方法、向量结果类型（Float32/维度/usage）、embedding 模型能力与维度元数据、embedding 专用模型选择与凭据解析。
- 若后续评审决定走 `apps/desktop-distribution/build/` 锚定编辑，须按该目录 README 的 fail-closed 锚点、登记与真实桌面验证要求执行，并重新核对源码事实。
- 复核（2026-11-08，阶段三开工前）：固定 `0.2.1-rc.2` 的交付装配树 `.local/build/local-workbench-dsh` 中 `packages/llm/llm/src/index.ts`、`types.ts`、`llm-pi-ai/src/adapter.ts`、`llm-deepseek/src/models.ts` 与只读缓存逐字节一致（sha256 相同）；`LlmAdapter` 仅 `abstract stream`（`llm/src/index.ts:302`），`LlmRuntime` 无 embedding 方法或结果类型；`ModelModalityMap` 只有 `text`/`image`（`llm/src/types.ts:231-233`）；官方工具目录无 embedding/向量工具；全仓 embedding 模型 API token 命中 0（上游 `packages`/`apps`/`python` 源码树；23 处 `embedding` 均为 iframe/框架嵌入等无关注释）。配置事实：隔离验证环境 `settings.yaml.imported` 与真实 `.dsh/settings.yaml` 字节一致，唯一供应商 `llm-pi-ai/magpie`（`openai-completions`）共 26 个模型且全部 `input: [text, image]`，无 embedding 模型、维度或专用模型选择。证据：`.local/verification/knowledge-phase3/logs/s4-embedding-evidence.txt`。
- 历史决定（2026-11-08，Lead，已由上述当前决定替代阶段安排）：按 S4 失败处理，**阶段三不启动**；不采用插件自建 HTTP/直连供应商，也未授权锚定编辑新增 embedding 接入。历史重新进入条件见 `.local/verification/knowledge-phase3/REPORT.md` §9，仅保留证据入口，不作为当前任务门禁。

### 已知交付缺口（非上游）

- 阶段二：设计稿 §5.2 的“从资料页或本次参考选择‘作为需求依据’”当时未实现（“本次参考”没有条目清单，也没有采用入口）。**2026-11-09 当前阶段已实现**：知识 Host 通过公开 Remote 提供最近一轮实际注入清单，需求面板与知识整页均可发起采用，进入同一提案审阅，应用时与正文同次保存；真实桌面实例见 `.local/verification/knowledge-no-embedding/REPORT.md` §5。该项从缺口清单移除。
- 当前阶段仍未验证（不作为缺口，但不得当作已通过）：并发保存冲突、晚到索引、扩展期间发布／偏好变化、worker 中断恢复、空／部分结果桌面实例、窄窗口与英文界面复核。详见同一报告 §9。

### 历史阶段二插件间接口核查（非上游缺口）

- 阶段二开工前核查：`agent/pre-step` 本身是公开 waterfall（`packages/core/agent/src/runtime-types.ts` 的 `PreStepDecision` 与 `agent.ts` 调用点），机制可行；但「当前需求」目前只在 `packages/eadp-shell/src/host/active-document.ts` 与 session-policy 的私有闭包里，没有公开读法。
- 当时要求：阶段二开工时在 `packages/eadp-shell` 增加公开只读方法或 cordis 事件，并在 `packages/eadp-knowledge/cordis.patch.yml` 显式声明对应 service；不得直接读取 `ActiveDocuments` 内部实现。此项未完成前不宣称自动参考可交付。
- 后续记录：`.local/verification/knowledge-phase2/REPORT.md` §5 已记载 Shell 上下文 seam 与真实自动注入实例。以上缺口保留为历史核查，不作为当前未完成项；下一阶段复用当前公开接口并核对源码及受影响桌面行为，不重做已实现部分。

## 官方接口的已知限制（无需上游修改，按现有公开面处理）

| 缺口 | 处理边界 / 当前绕过 |
| --- | --- |
| Workspace.path 不可修改、attachSession 要求 cwd 相等 | 目标采用新 Workspace 登记后删除旧登记；旧历史不迁移；尚未实施 |
| 会话存储根为全局，按 cwd 分目录 | 不宣称项目目录包含原生历史；不重写存储路由 |
| ctx.fs 没有 mkdir/rename/unlink | 目标由 Host 校验 containment 后使用 Node fs；尚未实施；不声称外部进程原子性 |
| subprocess 无 sandbox 参数 | 用户点击运行可信项目代码；不能声称 DSH 隔离；AI 禁用 shell 等通道 |
| 无插件系统浏览器打开服务 | 目标依赖固定 desktop 的 window.open 外开处理；尚未验证 |
| ToolGuard 同步，不能 await 路径解析 | 使用同步路径核验；不能把异步 guard 当作有效拒绝函数 |
| 原生搜索不保证所有敏感扩展排除 | 按设计禁用不能保证过滤的 glob/grep；不能仅校验起始目录 |
| Client 侧没有公开的“选择文件”服务，只有目录选择 | 插件自己的渲染层放 `<input type="file" multiple>` 与面板内拖放读取字节；不请求上游补 |
| 拖放没有公开 API | 插件在自身面板范围内监听 drop，并 `preventDefault`/`stopPropagation`，不全局吞掉会话附件拖放 |
| `ctx.fileUpload.upload` 必须绑定 Session，且按会话暂存 | 知识导入不绑定会话，使用插件自己的 Host Remote 与 `<应用数据>/knowledge/` 存储，不复用 file-upload |
| Typert Remote 参数只能是 JSON，`Uint8Array` 只允许作为单值返回 | 导入文件以 base64 字符串传给 Host；读取图片资源用 `Promise<Uint8Array>` 返回 |
| 内置知识的原始整理卡没有随包原件 | 只保存整理正文与真实外部出处，不虚构原件、页码或“原文”身份（阶段一已按此实现契约） |

## 当前发行锚定编辑对账

所有维护文件位于 `apps/desktop-distribution/build/`，唯一装配入口 `prepare-studio-plugin.mjs` 的 `UPSTREAM_EDITS`。当前仍装配旧 Studio，尚未执行退役；这里不提前声称编辑已删除。精确锚点及失败行为保留在各文件和 [build README](../apps/desktop-distribution/build/README.md)，阶段 6 必须逐条复评。

| 维护编辑 | 缺口 / 当前用途 | 目标处置 |
| --- | --- | --- |
| desktop-plugin-edits + 入口内 project-manager / prepare-package-set 编辑 | 生产依赖、默认 bundle、附加 tarball | 改装新四插件及共享契约 |
| desktop-brand-edits | 产品身份、数据目录、标题、协议 | 保留品牌 |
| desktop-policy-edits | 更新策略 HTTP origin 与启动 IPC 顺序 | 删除失效协同策略，按引用复评 |
| desktop-startup-edits | 原生 welcome Host 认证 | 复评必要性 |
| studio-frame-edits / studio-titlebar-edits | Studio 全框布局与标题栏 | 官方 slot 组合优先，复评 |
| studio-settings-bridge-edits / studio-settings-sections-edits | 旧设置桥及分组 | 退役 |
| studio-platform-edits（secret store）及 studio-secret-store | 协同凭据 IPC | 退役，不影响 DSH 模型凭据 |
| studio-platform-edits（prepare-runtime）及 prepare-studio-tools | 随包 Node/pnpm/Git 资源 | 保留所需运行时，移除无用 Git |
| studio-platform-edits（subprocess-local） | Windows Job 进程树 fail-closed | 按新受管进程需求复评 |
| studio-browser-edits 及 browser-check/prototype-view/prototype-bridge | Chromium、内嵌画布与浏览器 IPC | 退役 |
| native-prompt-edits | 非官方 prompt/control admission 事件 | 退役，新方案不拦截原生 prompt |
| studio-packaging-edits | artifacts graph、commit receipt、Windows pack 并发、tar 路径 | 保留必要构建适配 |
| studio-typert-edits | 分批 WorkspaceAnalyzer 反射 | 保留必要构建适配 |
| model-selection-edits | 模型选择状态/交互修正 | 按官方会话复用复评 |
| primary-runtime-edits | 固定运行时校验复用 | 保留必要资源适配 |
| studio-template-edits / studio-template-transform | allowlist 模板归档与展开 | 移入 prototype，移除 preview 专用链路 |

## 环境门禁阻塞

当前为 Linux；`scripts/build-desktop.mjs:40-41` 强制原生 Windows x64。阶段 6/7 的 `pnpm build:desktop` 不能在本环境通过，不能删除或绕过平台检查，也不能用其它构建替代通过记录。此为环境阻塞，不是宿主 API 缺口；尚未执行阶段 6 构建。

## 阶段 1 新确认：默认 Workspace 初始化

`packages/client/ui-workspace/src/client/navigation.ts:463,473-475` 在 Workspace/会话为空时主动调用 `initializeDefaultWorkspace()`。Workspace Controller 配置只有 documentsDirectory / documentsLookupTimeoutMs，没有关闭初始化的公开开关。因此“首次启动首页为空且不自动创建默认项目”暂为 blocked-upstream；不得伪造 Workspace 登记或覆盖官方导航内部实现。需要上游公开禁用默认项目初始化的配置。Shell 只展示真实官方列表，不自行创建默认项目。

2026-11-06 继续执行：退出协调缺口只阻塞依赖该接口的关闭行为，不阻塞包骨架与内部导航等可独立实现。阶段 1 在隔离装配树推进，原有“停在阶段 0”记录是首次核查时点，不表示后续工作未开展；各阶段状态以静态实施记录为准。所有缺口仍不绕过，不能宣称完整目标已实现。

## 阶段 4 新确认：受管进程身份不公开

固定 rc.2 `packages/subprocess/subprocess/src/types.ts:169-196` 的普通 `SubprocessHandle` 只提供流、done、terminate 与 waitForExit，不公开 PID 或 OS 启动时间；`:257-260` 的 PID 属于 terminal handle，不能移用于普通后台原型进程。正常运行/停止可使用同一个官方 handle 管理范围；但持久化 pid+启动时间并在重启后安全辨认/停止孤儿的设计缺少公开身份/重新关联接口，标记 blocked-upstream。

当前绕过：无。不读取 provider 私有对象、不从端口猜 PID、不接管未知进程；不伪造运行记录。需要上游公开受管进程身份和可核验的恢复/终止协议。该缺口与桌面退出协调一并保留为未实现、未验证的能力，不以正常 handle 的静态类型通过冒充。

## 架构评审否决记录（非上游缺口）

2026-11-06 架构评审候选 4「三个 client 侧微 client 收敛进单一 workbench seam」否决：cordis slot 机制可能要求每能力独立 service id，硬合并有与官方 dual-face 契约冲突的风险，且收益偏审美级。未来评审勿重提；如上游公开能力聚合接口可重评。