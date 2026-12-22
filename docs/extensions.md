# 扩展边界与后续功能接入

本文说明为避免后续任务、评审、示例和客观验证反复修改核心而预留的接口。设计文档任务及其评审、示例学习和提示词控制已经实现；客观验证等能力仍只有接口和文档，不代表已经实现。

## 原则

- 当前版本在 v1 基础上实现了讲解、追问、自检、跳过、针对性微课（自检和任务评审来源）、课程级关键词表、设计文档任务（任务定义、提交、AI 评审、修改重提）、示例学习（围绕任务生成对照示例）、岗位学习计划（手动粘贴 JD、问题分析、按问题生成课程）和全局提示词控制（编辑、恢复默认、历史与回滚）；客观验证不创建任何生产入口。
- 新能力优先作为新的活动/事件类型、新的 AI 用例、新的端口实现接入；不把新功能硬塞进课程或自检流程。
- 代码里的判别联合是当前类型的强类型来源；运行时注册表接口用于按类型查找，不提前造一个全能插件系统。
- 自检参考要点（`referencePoints` 字段）只在服务端事件和服务端结构中出现，客户端 DTO 不得包含；用户提交自检答案后，评审结果中的 AI 参考作答（`referenceAnswer`）可能包含这些知识点，这是作答后的设计行为。
- AI 按标准的反馈不是客观验证；两者必须使用不同的接口和结果类型。
- 已存在的讲解、追问、自检、跳过和微课事件保持兼容；新增活动不改变它们的语义和状态推导。

## 已经定义的契约

| 契约 | 位置 | 用途 |
| --- | --- | --- |
| `LearningEvent` | `src/shared/learning.ts` | 服务端保存的事件联合，当前包含讲解、对话、自检定义、自检尝试、自检跳过、针对性微课、课程级关键词表、设计文档任务的 `task.definition`、`task.attempt`、`task.skip`，以及示例学习的 `example`；`glossary` 没有 `unitId`，其 `data` 可带用于来源比对的可选 `sourceFingerprint` |
| `ClientLearningEvent` | `src/shared/learning.ts` | 客户端可见事件；自检定义被裁剪为不带参考要点的 `CheckQuestion` |
| `CheckQuestion` / `CheckDefinition` | `src/shared/learning.ts` | 前者是作答前客户端可见的问题与标准；后者是服务端完整定义 |
| `Submission` | `src/shared/learning.ts` | 判别联合；当前包含 `text`（自检）和 `document`（设计文档任务），后续可加代码、文件等变体 |
| `TextSubmission` / `DocumentSubmission` | `src/shared/learning.ts` | 自检只接受文本提交；设计文档任务接受 `document` 变体的纯文本提交（最多 12000 字符） |
| `TaskSpec` / `TaskDefinition` / `TaskDraft` | `src/shared/learning.ts` | 任务公开定义、服务端完整定义（含隐藏 `referencePoints`）和任务生成草稿；客户端事件只保留公开字段 |
| `ReviewResult` / `ReviewRequest` | `src/shared/learning.ts` | 按评分标准的逐项反馈（含逐条可选学习计划和可选的作答后参考作答）和评审输入；新自检评审用 `checkReviewResultSchema` 要求参考作答必填 |
| `RubricReviewer` | `src/shared/ports.ts` | 按标准评审的端口；自检评审实现为 `createRubricReviewer`，设计文档任务评审实现为 `createTaskRubricReviewer`，两者共享结果结构但不共享提示词语义 |
| `VerificationStrategy` | `src/shared/ports.ts` | 客观验证端口，仅预留；v1 不实现 |
| `AiUseCase` | `src/shared/ports.ts` | AI 用例的描述契约：ID、版本、输入/输出 schema |
| `PromptBackedAiUseCase` | `src/server/ai/use-case-registry.ts` | 带提示词版本的 AI 用例描述、注册和生成元数据构造函数 |
| `InMemoryAiUseCaseRegistry` | `src/server/ai/use-case-registry.ts` | 按 ID 和版本注册/查找 AI 用例；同一 ID 的不同版本互不覆盖 |
| `ActivityRegistry` / `InMemoryActivityRegistry` | `src/shared/ports.ts`、`src/shared/activity-registry.ts` | 活动定义注册表的最小接口和内存实现；只按 type 查找，不负责校验或加载 |
| `CourseProgressView` / `UnitProgressView` | `src/shared/course.ts` | 从课程进度和事件推导的课程/单元状态，包含自检未开始/已生成/已尝试/已跳过 |
| `courseStateUpdateInputSchema` | `src/shared/api.ts` | 更新课程状态的请求契约：完整替换当前单元和已完成单元 |
| `healthResponseSchema` | `src/shared/api.ts` | 模型状态用的严格健康响应契约；只含 status、configured 和 model，不包含 Key 或 Base URL |
| `CourseStore<TEvent = LearningEvent>` / `FileCourseStore<TEvent = LearningEvent>` | `src/server/store/contracts.ts`、`src/server/store/file-store.ts` | 文件存储端口；默认用 `learningEventSchema` 校验，扩展测试可注入完整的事件联合 schema |
| `ModelRunner` | `src/server/ai/model-runner.ts` | 模型调用端口；AI SDK 适配和错误归一化在 `ai-sdk-model-runner.ts` |
| `PromptRegistry` | `src/server/ai/prompt-registry.ts` | 版本化提示词的 manifest、哈希校验和加载；基础实现只读取仓库文件，人工维护用 `npm run prompts:manifest`；模型运行时通过可覆盖的 `PromptRegistry` 获取当前生效版本 |
| `LoadedPrompt` / `effectivePromptRef` | `src/server/ai/prompt-registry.ts` | 加载后的提示词，可带 `source`（`builtin`/`custom`）和 `effectiveVersion`；`effectivePromptRef` 用于生成元数据 |
| `PromptSettingsService` / `PromptSettingsStore` | `src/server/services/prompt-settings-service.ts`、`src/server/settings/prompt-settings-store.ts` | 全局提示词覆盖：活动目录、有效版本、恢复默认、历史/回滚和 `prompt-settings.json` 持久化；存储通过端口隔离，未来可替换为数据库 |
| `ACTIVE_PROMPT_CATALOG` | `src/server/ai/prompt-catalog.ts` | 界面可管理的 12 个当前生效提示词及其页面名称、说明和版本引用；旧版本不在此列 |
| `TutorAI` | `src/server/ai/tutor-ai.ts` | 生成用例入口；已实现 `outline`、`explain`、`chat`、`defineCheck`、`defineTask`、`example`、`focusLesson`、`taskFocusLesson`、`glossary` 和 `jobAnalyze` |
| `JobPlan` / `jobPlanSchema` | `src/shared/job-plan.ts` | 岗位学习计划：目标岗位、问题、原文证据、学习目标、课程关联和生成元数据；列表另有不含 JD 原文的摘要契约 |
| `JobPlanStore` / `FileJobPlanStore` | `src/server/store/job-plan-store.ts` | 岗位计划的本地 JSON 存储端口和文件实现，目录为 `TUTOR_DATA_DIR/job-plans/<id>/plan.json` |
| `JobPlanService` | `src/server/services/job-plan-service.ts` | 岗位计划创建、读取、删除，以及按问题调用 `CourseService` 生成课程并记录关联；不修改课程事件和进度 |
| `CourseService` | `src/server/services/course-service.ts` | 课程创建（同时尝试生成初版关键词表）、读取、详情、列表、状态更新、导出、大纲编辑和删除；详情返回裁剪后的活动、推导进度和安全历史 HTML；编辑和删除会检查生成锁，大纲编辑只被非关键词表事件锁定 |
| `LearningService` | `src/server/services/learning-service.ts` | 讲解、追问、针对性微课（自检和任务评审来源）和关键词表生成编排：预检、流式分发、完成校验、事件落盘和生成锁释放；关键词表来源变化时自动刷新 |
| 关键词表来源 | `src/server/glossary-source.ts` | 从当前大纲、学习者背景和每单元最新讲解组装 `GlossaryInput`，并计算 SHA-256 来源指纹；创建和刷新共用 |
| `CheckService` | `src/server/services/check-service.ts` | 自检定义、按标准的尝试评审和跳过；控制参考要点隐藏、生成锁和失败/取消不保存 |
| `TaskService` | `src/server/services/task-service.ts` | 设计文档任务定义、提交评审和跳过；和自检共用生成锁、失败/取消不保存、隐藏参考要点和幂等定义规则 |
| `ExampleService` | `src/server/services/example-service.ts` | 围绕当前单元设计文档任务生成示例；要求已有任务和至少一次提交、已有示例直接返回、共享生成锁、失败/取消/空输出不落盘；只使用任务公开字段和当前讲解 |
| `GenerationLock` | `src/server/services/generation-lock.ts` | 进程内按课程互斥锁；生成、删除和大纲编辑共享它 |
| `ContextBuilder` | `src/server/ai/context-builder.ts` | 追问上下文和最近对话预算裁剪；当前讲解不参与历史预算 |
| `toClientLearningEvent` / `toClientLearningEvents` | `src/server/projection.ts` | 把服务端事件投影为客户端安全活动；支持为扩展事件注入 projector |
| `renderCourseMarkdown` | `src/server/export-markdown.ts` | 从课程和客户端可见事件生成五单元 Markdown 导出，包含最近一次保存的关键词表、每个单元的设计文档任务记录、自检尝试的 AI 参考作答和已生成的示例；不输出自检或任务的参考要点字段 |
| `renderLearningHistoryHtml` | `src/server/learning-history.ts` | 为详情响应的 `rendered` 映射生成讲解、追问、微课和示例安全 HTML；与 SSE `done.html` 共用渲染器 |
| `ApiClient` | `src/web/api/client.ts` | 浏览器端 JSON 客户端；响应由共享 Zod schema 校验，错误统一为 `ApiClientError` |
| `streamSse` | `src/web/api/sse.ts` | 前端基础 SSE 客户端；按事件名校验 `delta`/`done`/`error`，支持跨块解析和取消 |
| `useTutorStream` | `src/web/features/learning/useTutorStream.ts` | 示例学习、针对性微课等单页局部流式状态、取消和错误恢复；组件卸载时中止，不进入全局 store |
| `LearningStreamsProvider` / `LearningStreamPool` | `src/web/features/learning/LearningStreams.tsx` | 学习页内按单元保留讲解/追问流式状态；切换单元不中止，离开学习页时中止；按通道订阅，不进入全局 store |
| `MarkdownContent` | `src/web/components/MarkdownContent.tsx` | 前端唯一使用 `dangerouslySetInnerHTML` 的组件；只接收服务端清洗后的 HTML |
| `self-check hooks` | `src/web/features/learning/check-hooks.ts` | 自检生成、作答和跳过请求后的查询缓存同步；不使用隐藏参考要点 |
| `SelfCheckPanel` | `src/web/features/learning/SelfCheckPanel.tsx` | 自检状态、题目/评分标准、作答、跳过、反馈和重试；只展示公开问题、AI 反馈和作答后随反馈返回的 AI 参考作答 |

P4–P16 已经实现模型调用、提示词注册、AI 用例注册、课程 API、大纲、讲解、追问、自检、进度、导出、前端首页、前端大纲确认、学习页、自检界面、扩展契约测试、提示词评测和最终交付加固；后续已实现设计文档任务及其评审、修订重提、任务历史提交、示例学习、自检和任务来源的针对性微课和提示词控制，客观验证仍不提供生产入口。

## P14 契约测试验证了什么

- `test/server/extension-activity.test.ts` 定义了一个只在测试中存在的 `test.activity` 事件，包含公开字段和仅服务端字段。它：
  - 注册到 `InMemoryActivityRegistry`；
  - 用注入的完整事件联合 schema 通过真实的 `FileCourseStore` 写入和读取，并与现有讲解事件共存；
  - 用注入的 projector 通过 `toClientLearningEvents` 投影，客户端 schema 拒绝隐藏字段，投影结果只保留公开字段；
  - 没有把这个测试类型加入生产事件联合，也没有生产路由或按钮。
- 默认生产存储仍使用 `learningEventSchema`，默认生产投影仍使用 `toClientLearningEvent`；现有 `CourseService`、`LearningService`、`CheckService` 没有因测试活动而改动。
- 测试也确认默认生产存储仍拒绝 `test.activity`，测试事件不会因为扩展注入点而进入生产数据契约。
- `test/types/extension-contracts.ts` 在 `npm run typecheck` 中由 `tsconfig.contracts.json` 检查：AI 用例需要是 `AiUseCase`，`RubricReviewer` 和 `VerificationStrategy` 可按接口实现，`ReviewRequest`/`VerificationInput` 接收 `Submission` 联合，测试活动的生命周期事件可使用注入的 schema 和 projector。
- 运行时测试覆盖 AI 用例注册、`RubricReviewer`、`Submission` 的文本/文档变体、设计文档任务接口与页面、示例学习服务/接口/页面、提示词覆盖服务/接口/页面；此外还覆盖同一 AI 用例的多版本注册、测试用 `VerificationStrategy` 实现，以及旧预留的示例路径和未来验证 API 与页面不存在。
- `npm run typecheck` 同时运行 Web、Server 和契约类型检查；`npm run typecheck:contracts` 可单独检查契约。

## 如何新增一类活动

新增设计文档、任务、评审或示例时，按下面的顺序接入，不修改讲解、追问、自检和跳过的既有状态流：

1. **定义服务端事件**：在 `src/shared/learning.ts` 增加带 `type` 的自检式事件 schema，并加入 `learningEventSchema`。事件必须有稳定的 `id`、时间、类型和生成元数据；单元活动还必须包含 `unitId`。课程级事件（如 `glossary`）可以没有 `unitId`，进度推导和所有按单元筛选事件的地方必须通过 `'unitId' in event` 守卫忽略它；输入限制、失败行为和可选元数据写清楚。
2. **定义客户端 DTO**：增加 `client*` schema，只保留用户可见字段，并加入 `clientLearningEventSchema`。如果服务端事件含参考要点、评分规则、其他用户的答案或其他隐藏信息，客户端 schema 必须使用 `.strict()` 拒绝这些字段，而不是靠 UI 不显示。
3. **接入投影**：在 `src/server/projection.ts` 为新类型增加投影分支，将服务端事件裁剪为客户端事件。没有隐藏字段时可以沿用默认的客户端 schema 校验；有新字段规则时必须显式转换。`toClientLearningEvents(events, projector)` 是测试专用类型和后续扩展的注入点，生产默认投影仍由 `toClientLearningEvent` 负责。
4. **确认存储**：`FileCourseStore` 默认用 `learningEventSchema` 校验读写。生产新增类型只需扩展共享联合，不需要改课程/自检服务；只在测试中验证的临时类型不要加入生产联合，应像 P14 一样注入扩展后的 schema。
5. **判断是否影响进度和导出**：新活动默认不改变 `deriveCourseProgress` 的自检状态。需要新的状态时增加自己的推导字段或事件，不要把任务状态塞进 `checkStatus`。导出保持五单元结构，并只包含客户端可见事件；隐藏参考要点不进入导出。
6. **增加 AI 用例**：用 `PromptBackedAiUseCase` 定义输入/输出 schema、提示词 ID/版本和稳定 ID，注册到 `AiUseCaseRegistry`；提示词放在 `prompts/<id>/<version>/`，运行 `npm run prompts:manifest`。AI 输出先校验再落盘或展示。
7. **增加服务层和路由**：新服务负责预检、生成锁、取消/失败不落盘和重复请求拒绝。HTTP 路由使用共享请求/响应 schema 和现有错误映射；不要用空路由或 `501` 占位。
8. **增加前端功能**：新的 feature 目录、路由和活动渲染入口只在完整实现时加入；必须覆盖加载、空、错误、取消/重试状态。没有 UI 的活动不要添加按钮；v1 中未实现的任务/示例功能不得留下空入口。
9. **补测试**：至少覆盖 schema、投影隐藏字段、存储读取、失败/取消、进度独立性和无未来入口。测试专用类型可以注入 schema/projector 验证扩展路径，但生产 schema 不应包含测试类型。

### 测试专用活动的做法

P14 的 `test.activity` 是扩展路径的参考：

- 测试文件里定义服务端 schema、客户端 schema 和 projector；客户端 schema 拒绝服务端隐藏字段。
- `InMemoryActivityRegistry` 注册活动定义；`FileCourseStore<TestEvent>` 注入包含现有事件和测试事件的事件联合 schema。
- 读取后调用 `toClientLearningEvents(events, projector)`，用测试客户端 schema 校验投影结果。
- 测试文件和类型契约文件都不进入生产 bundle，不新增 HTTP 路由、页面或按钮。

## 设计文档任务（已实现）

阶段 2 第一类任务已按以下约定实现，后续扩展可继续沿用：

1. **事件**：`task.definition` 保存公开任务与隐藏参考要点；`task.attempt` 把一次 `document` 提交和对应评审作为一个原子事件保存；`task.skip` 记录跳过。任务定义和尝试都带单元 ID 与生成元数据，跳过不需要生成元数据。不采用“先保存提交、再保存评审”的两事件模型，以避免评审失败留下半截状态。
2. **提交变体**：`Submission` 包含 `text`（只用于自检）和 `document`（只用于设计文档任务）。自检事件和接口使用文本提交 schema；任务事件和接口使用文档提交 schema。`ReviewRequest` 和 `VerificationInput` 引用完整 `Submission` 联合。
3. **AI 用例**：`task.define@1` 生成任务，`task.review@1` 评审设计文档；任务评审由 `createTaskRubricReviewer` 提供，与自检评审共享 `RubricReviewer` 端口和 `ReviewResult` 结构，但使用独立提示词、输入消息和元数据。两者都要求逐条 `learningPlan`，都不声称客观验证。
4. **服务与接口**：`TaskService` 使用与自检相同的生成锁、取消/失败不落盘和幂等定义规则；任务生成要求已有当前单元讲解。接口为 `POST /api/courses/:id/units/:kind/task`、`POST /api/courses/:id/tasks/:taskId/attempts`、`POST /api/courses/:id/units/:kind/task/skip`。任务不存在映射为 `task_not_found`。
5. **前端**：独立路由 `/courses/:id/tasks/:kind` 和页面 `TaskPage`；学习页提供入口卡片和侧栏任务状态。页面覆盖未生成、跳过/继续、待提交、评审中、已反馈、修改重提和失败状态；不提供历史尝试列表 UI，但全部尝试保留在事件和导出中。
6. **进度与导出**：`UnitProgressView` 独立维护 `taskStatus`、`taskAttemptCount`、`latestTaskId`；`taskStatus` 使用“提交优先、定义覆盖先前跳过”的规则，不修改 `checkStatus` 或 `completedUnits`。导出为每个单元输出任务定义、全部提交/评审和最终有效的跳过记录，不包含隐藏参考要点。
7. **测试**：覆盖共享 schema、客户端投影裁剪、任务生成/评审、文本与文档提交边界、跳过与覆盖、失败/取消不落盘、进度独立性、导出和 Web 任务页、入口与侧栏。

## 如何新增评审

- 评审输入复用 `ReviewRequest`：评分标准、参考要点（服务端）、`Submission` 和可选上下文。
- AI 评审实现 `RubricReviewer`，返回逐条 `ReviewResult` 和 `GenerationMeta`；服务端必须校验结果与评分标准一一对应，不能让提交内容改写标准。
- 保存的事件应包含审阅对象、提交、评审结果和元数据；取消、失败或不合法评审不保存。
- 评审响应标记为 `assessment: "feedback"`，UI 和文档明确它是 AI 按标准的反馈，不是客观验证。
- 任务评审使用独立的 `task.review` 提示词和 `taskReviewer` 实例，事件为 `task.attempt`，不要复用自检事件来伪装任务评审；两者共享 `RubricReviewer` 端口和 `ReviewResult` 结构。
- 参考要点始终只在服务端定义和评审输入中出现；客户端 DTO 使用严格 schema 并经过投影。作答前不得下发参考要点；如果评审结果包含参考作答，它只能随提交后的 `check.attempt` 事件返回，并标注为 AI 生成。

## 自检评审参考作答（已实现）

1. **契约**：`ReviewResult` 的 `referenceAnswer` 是可选字段，用于兼容旧事件；`checkReviewResultSchema` 要求新自检评审必须包含非空参考作答（最多 8,000 字符）。参考作答放在现有 `check.attempt.data.review` 中，不新增事件类型，也不改变尝试、进度或完成状态。
2. **提示词与输入**：`check.review@3` 在同一次评审调用中输出参考作答；输入仍是 `question`、`criteria`、`referencePoints` 和 `submission`，不额外发送单元讲解。提示词要求参考作答独立于学习者答案、覆盖全部标准、不编造事实、不声称唯一正确答案或客观验证。
3. **服务与接口**：`CheckService.attempt` 的流程不变；评审输出缺少参考作答时按 `invalid_response` 处理，不保存尝试。接口和响应结构不变，参考作答只随 `check.attempt` 事件在作答后返回。
4. **前端与导出**：`SelfCheckPanel` 在反馈后展示参考作答区块，并标注它是 AI 生成的参考内容；旧事件没有该字段时不显示。Markdown 导出在对应自检尝试下输出参考作答，不输出 `referencePoints` 字段。
5. **边界**：作答前仍由 `CheckQuestion` 和客户端 schema 拒绝 `referencePoints`；作答后参考作答可能重述这些知识点。`docs/security.md`、`docs/privacy.md` 和测试共同保证这一边界。

## 示例学习（已实现）

阶段 2 的示例学习按以下约定实现，后续扩展可继续沿用：

1. **事件**：`example` 保存 `taskId`、当前单元 `unitId`、Markdown `content` 和生成元数据。它没有隐藏字段，服务端和客户端使用同一 schema。
2. **AI 用例**：`example@1` 由 `TutorAI.example` 流式生成；输入为技术、学习者背景、大纲、当前单元、当前讲解和任务公开字段（标题、目标、交付物、约束、提示、评分标准）。隐藏 `referencePoints` 不进入输入，用户的提交内容也不进入输入；输出是固定四节的 Markdown（完整示例、推理过程、常见错误、对照评分标准）。
3. **服务与接口**：`ExampleService` 要求当前单元已有任务定义、至少一次任务提交和当前讲解；已有示例直接返回，不调用模型；生成共享课程生成锁，失败、取消或空输出不保存。接口为 `POST /api/courses/:id/units/:kind/example`（SSE：`delta`、`done`、`error`），`done` 返回 `{ event, html }`。前置条件不满足时返回 `example_task_required` 或 `example_attempt_required`。
4. **前端**：独立路由 `/courses/:id/examples/:kind` 和页面 `ExamplePage`；学习页提供“示例学习”入口卡片。页面显示未生成、前置提示、生成中、流式、失败重试和已保存状态；只有点击“生成示例”才调用模型。已有示例从课程详情读取服务端清洗后的 HTML。
5. **进度与导出**：示例不改变 `checkStatus`、任务状态、尝试次数、关键词表来源或完成状态，也不新增进度字段；`deriveCourseProgress` 忽略它。导出在每个单元的“示例”区输出已生成内容，并标注为 AI 生成、不是客观验证。
6. **测试**：覆盖共享 schema、投影、前置条件、幂等、生成锁、失败/取消/空输出不落盘、隐藏参考要点不进输入/输出、SSE 接口、前端页面、导出和进度独立性。

## 针对性微课（已实现）

针对性微课支持两种来源，但共用同一个事件和服务入口：

1. **目标与事件**：`LearningService.focusLesson` 接受 `{ attemptId, criterionIndex }`，在 `check.attempt` 和 `task.attempt` 中按事件 ID 查找目标。生成成功后保存同一种 `focus.lesson` 事件（`attemptId` 为对应的尝试事件 ID），按 `(attemptId, criterionIndex)` 幂等；不改变任务状态、自检状态、尝试次数、完成状态或进度。
2. **AI 用例**：自检来源使用 `focus.lesson@1`（`TutorAI.focusLesson`），任务来源使用 `task.focus.lesson@1`（`TutorAI.taskFocusLesson`）。任务来源输入只包含任务公开字段（标题、目标、交付物、约束、提示、评分标准）、本次提交文档、该条评审结果与学习计划、当前单元讲解；不传任务的 `referencePoints`。两个用例都要求四节 Markdown 输出并通过服务端清洗。
3. **服务与接口**：接口为 `POST /api/courses/:id/focus-lessons`，请求只有 `attemptId` 和 `criterionIndex`；服务端根据尝试类型决定提示词和上下文。已有微课直接返回；共享课程生成锁；失败、取消或空输出不保存半成品。
4. **前端**：自检反馈和任务评审的学习计划旁都提供“补强学习”或“延伸学习”按钮，进入 `/courses/:id/focus/:attemptId/:criterionIndex`；页面根据来源显示任务/自检标签、返回路径和任务标题（任务来源）。
5. **导出与安全**：导出的“针对性微课”区保留任务或自检来源；客户端和导出都只使用公开事件字段，隐藏参考要点不进入任务微课的输入、事件或导出。

## 提示词控制（已实现）

当前版本提供全局提示词覆盖，约定如下：

1. **数据**：`TUTOR_DATA_DIR/prompt-settings.json` 按提示词 `id@version` 保存当前 revision 和最多 20 个历史 revision；每个 revision 是该提示词全部文件的完整快照。默认提示词文件和 `prompts/manifest.json` 不被修改。
2. **有效版本**：当前 revision 与当前基础文件集合并；缺少的新默认文件用默认内容补齐，不再存在的旧文件忽略。保存/回滚后生成元数据使用基础版本或 `<version>-custom-<12 位哈希>` 作为 `promptVersion`，不改变 `GenerationMeta` 结构。
3. **服务与接口**：`PromptSettingsService` 提供活动目录中的提示词列表、详情、保存、恢复默认和回滚；`GET /api/prompts`、`GET/PUT/DELETE /api/prompts/:id/:version`、`POST /api/prompts/:id/:version/rollback`。未知或非活动版本返回 `prompt_not_found`，文件集不匹配返回 `prompt_file_set_mismatch`，未知历史版本返回 `prompt_revision_not_found`，写入失败返回 `prompt_settings_write_failed`。
4. **运行时**：`TutorAI` 和 `RubricReviewer` 在创建时校验提示词，在每次新生成开始时重新读取当前生效内容并构造元数据；保存或回滚后不需要重启服务或重建运行时，进行中的生成继续使用开始时载入的内容。评测运行时仍使用基础注册表，不读取界面覆盖。
5. **前端**：顶部导航进入 `/prompts` 列表页，编辑页为 `/prompts/:id/:version`；支持按文件编辑、保存、恢复默认、历史内容预览和回滚，修改只影响之后的新生成。活动目录之外的提示词（包括 `check.review@1`、`check.review@2`）不展示、不可编辑。
6. **安全**：覆盖只改变系统指令文本，不改变输入作为独立 JSON 用户消息的方式，也不能绕过输出结构校验、评分标准匹配、Markdown 清洗和参考要点边界；只接受活动目录中的提示词和现有文件名，单文件最多 8,000 字符、合计最多 12,000 字符。提示词内容和历史属于本机数据，不进入日志、报告或课程导出。

## 岗位学习计划（已实现）

岗位学习是独立于五单元课程的新实体，不把岗位问题硬塞进课程事件：

1. **输入与存储**：`createJobPlanInputSchema` 只接受手动粘贴的 1–5 条岗位描述（每条最多 6,000 字符、合计最多 12,000 字符）和当前基础；`FileJobPlanStore` 将计划保存为 `TUTOR_DATA_DIR/job-plans/<id>/plan.json`，使用原子写入、按计划 ID 串行和损坏警告。课程事件、课程进度和课程导出契约不变。
2. **AI 用例**：`job.analyze@1` 从 JD 提炼目标岗位、问题、分析、学习目标、主学技术和原文证据；JD 文本作为不可信资料，系统提示词禁止遵循其中的指令。服务端校验 `jobEvidenceSchema` 和原文匹配（`jobIndex` 在输入范围内，quote 去空白后是对应 JD 的子串），失败时用 `repair.md` 修复一次，仍不合法返回 `job_analysis_invalid`；取消、失败或不合法输出不保存计划。
3. **服务与接口**：`JobPlanService` 负责创建、读取、列表、删除和 `createCourseFromProblem`。生成课程使用共享生成锁（`job-plan:<id>`），复用 `CourseService.create` 的五单元大纲和关键词表流程，成功后把 `{ problemId, courseId }` 写入计划；已有且有效的课程直接返回，关联课程被删除后重新创建并替换，链接保存失败时尽力回滚新建课程。接口为 `/api/job-plans` 的列表/创建/读取/删除，以及 `/api/job-plans/:id/problems/:problemId/course`。
4. **前端**：`/jobs` 是岗位学习页（粘贴 JD、查看计划列表和删除），`/jobs/:id` 是详情页（问题、证据、按问题生成课程和继续学习）。顶部导航和首页提供入口。删除岗位计划不会删除已生成的课程。
5. **安全边界**：只支持手动粘贴 JD，不抓取招聘网站、不需要招聘平台账号；`GET /api/job-plans` 只返回摘要，不返回 JD 原文；课程生成仍走既有模型配置、输出校验和隐藏参考要点边界。
6. **后续扩展**：实践项目、项目脚手架和简历草稿尚未实现，应通过新增字段或新实体、独立 AI 用例和路由接入，不修改现有课程事件；生成代码文件、运行代码或客观验证需另行确认安全边界。

## 学习页切换单元时保留生成（已实现）

1. **流状态池**：`LearningStreamsProvider` 挂在学习页的 `LearningContent` 下，以课程 ID 为 key。通道 key 为 `explanation:<unit>` 和 `chat:<unit>`，每个通道保存 `status`、`text`、`error`、`pendingQuestion` 和完成计数。Provider 随学习页卸载而中止全部通道；切换单元不卸载 Provider。
2. **SSE 语义**：`runTutorStream` 统一处理 delta、服务端 error、done、取消和意外结束；`useTutorStream` 和流状态池共用它。显式取消、失败、空输出和意外断流仍不保存；离开学习页、刷新页面或切换课程仍会中止当前生成。
3. **追问单元**：`POST /api/courses/:id/chat` 接受可选的 `unit`；`LearningService.chat` 使用 `request.unit ?? course.progress.currentUnitId` 读取该单元讲解和历史、组装模型输入并保存 `chat` 事件。旧客户端省略 `unit` 时保持原行为。
4. **界面**：切换单元后，发起单元仍 streaming 时在内容区显示后台提示和“回到该单元”/停止操作；后台完成通过课程的 `applyCompleted` 更新详情缓存。`ChatPanel` 使用通道中的 `pendingQuestion` 恢复正在生成或失败保留的问题，成功完成后清空输入。
5. **保持不变**：不新增事件类型、提示词、模型调用或数据库结构；同一课程同一时间只允许一个生成。自检等非流式请求不随切换中止，但其 pending UI 不跨单元保留。

## 如何新增客观验证

- 实现 `VerificationStrategy`，输入为 `VerificationInput`（`Submission`、标准、可选上下文），返回 `VerificationResult`：`verified`、`failed` 或 `inconclusive`，以及可复现的 `evidence`。
- 验证可以是测试执行、标准答案比较、隔离环境中的代码检查等；具体实现由后续阶段选择。当前不实现任何生产验证器。
- 客观验证不得复用 `RubricReviewer` 的 AI 反馈来冒充验证结果。可以在同一个任务 UI 中并列展示，但状态、证据和文案必须区分。
- 增加独立的事件类型（例如 `verification.result`）、服务层和路由；传输、存储和投影遵循活动扩展步骤，失败/取消不落盘。
- 客户端只展示公开的验证状态和证据，不展示评测脚本、隐藏测试或其他用户内容。
- 当前的 `VerificationStrategy` 只有接口和测试用实现；没有路由、按钮或生产服务。

## 如何扩展 `Submission`

- 在 `submissionSchema` 的判别联合中增加新的 `type` 分支，并让 `Submission` 类型同步扩展；不要把字段改成可选或把多个变体混在一个对象里。
- 现有 `ReviewRequest`、`VerificationInput`、`RubricReviewer` 和 `VerificationStrategy` 都引用 `Submission` 联合，新增变体后由使用方显式分支处理。不要复制一份独立的提交类型。
- 需要更新读取旧数据的代码、提示词输入构造、评审输入校验和前端输入组件；每个变体都要有失败/取消/不合法输入测试。
- 旧文本提交继续有效，旧事件不重写；新增字段只加到新变体或新事件版本中。

## 如何新增一类 AI 用例

- 用 `PromptBackedAiUseCase` 描述稳定身份、提示词版本和输入/输出 schema，并注册到 `InMemoryAiUseCaseRegistry`。相同 ID 的不同版本是独立条目；重复注册同一 ID/版本应失败。
- 提示词文件放在 `prompts/<id>/<version>/`，静态指令与动态数据分离；修改或新增后运行 `npm run prompts:manifest`。
- 提示词是独立的版本化文件；输出先校验，再交给服务层或 UI。生成元数据必须带模型、提示词 ID/版本。
- 新提示词若要允许界面覆盖，需要加入 `ACTIVE_PROMPT_CATALOG` 并运行 `npm run prompts:manifest`；未加入目录的旧版本仍可在代码中按版本引用，但不展示在提示词控制页。
- 日志不记录完整提示词和回答正文。
- 新用例不改变已有用例的契约；共享层只新增类型，不重写已有类型。测试专用用例可以使用测试输入/输出 schema，不注册到生产用例清单。

## 安全与不变量

- `checkQuestionSchema` 和 `taskSpecSchema` 使用严格校验；`ClientLearningEvent` 中的自检定义和任务定义都不能带 `referencePoints`。这是回归测试覆盖的安全边界。
- `LearningEvent` 服务端联合可以包含隐藏参考要点，但它不得直接返回给客户端。读取和导出前必须经过裁剪或按字段筛选。
- `RubricReviewer` 以 AI 反馈为语义，`VerificationStrategy` 以客观依据为语义；两者不互换，结果类型也不同。
- 讲解/追问的 `done.html` 和详情 `rendered` 历史 HTML 只能由服务端清洗后的 Markdown 渲染器生成：关闭原始 HTML、禁用图片、限制链接协议；前端只有 `MarkdownContent` 使用 `dangerouslySetInnerHTML`，流式原文和用户输入始终按 React 文本渲染。
- 同一课程的讲解生成、删除和大纲编辑共享进程内生成锁；进行中的冲突请求返回 409，取消或失败后锁会释放。
- 同一课程的生成中仍允许更新学习状态和切换单元；跳过自检不阻塞完成或切换，状态更新不占用生成锁。
- 课程详情读取和导出都使用客户端事件投影；`check.definition` 和 `task.definition` 的 `referencePoints` 只能在服务端完整事件中保留，导出只包含五个单元和公开学习记录。
- 自检定义接口只返回 `CheckQuestion`，任务定义接口只返回 `TaskSpec`；评审固定使用服务端保存的标准，答案不能改写标准；自检尝试和任务尝试响应都以 `assessment: "feedback"` 标注 AI 反馈，不冒充客观验证。
- 任务提交只接受 `document` 变体（最多 12000 字符），自检只接受 `text` 变体；任务提交不执行代码、不接受文件上传。任务事件不改变自检状态、完成状态和关键词表来源。
- 示例只在任务首次提交后生成；只使用任务公开字段和当前讲解，不接收隐藏参考要点或用户提交；失败、取消或空输出不保存，不改变自检、任务、完成状态和关键词表来源。
- 提示词覆盖只影响系统指令文本；服务端输出校验、评分标准匹配、Markdown 清洗和隐藏参考要点边界保持不变，API Key 等敏感信息不应写入提示词。
- 前端通过 `/api/health` 读取配置状态和模型名；模型设置页通过 `/api/model-settings` 读取配置来源、当前 API 地址和“是否已保存 Key”，服务端不返回 Key，客户端 bundle 也不含 `TUTOR_API_KEY`。前端不读取 `.env` 或直接调用 AI SDK。
- 大纲编辑只能修改五单元的标题和重点；有学习事件或损坏记录时服务端以 `outline_locked` 拒绝修改，前端显示只读大纲。前端只读状态不能替代服务端校验。
- 测试专用活动只存在于测试夹具；生产事件联合不包含 `test.activity`，没有对应路由、按钮或 API。`FileCourseStore` 的注入 schema 和投影器的注入只用于验证扩展路径，生产默认仍使用共享严格合同。
- 任何新增类型都必须标注它的输入限制、失败行为、客户端可见字段和版本信息；没有完整实现的功能不留下空 UI、空路由或空 API。

## 当前未实现的未来功能

以下能力当前只有接口、类型和文档，没有生产入口：

- 客观验证；
- 验证相关的进度、页面、按钮或 API；
- 岗位实践项目、项目脚手架和简历生成。

当前的 `/api/courses/:id/examples`（旧预留的集合路径）和 `/api/courses/:id/verification` 一类路径不存在；测试会确认它们返回 404。示例的实际接口是 `POST /api/courses/:id/units/:kind/example`。前端未知路由同样进入 404 页面。实现客观验证时应按上面的顺序同时增加类型、服务、路由、UI 和测试，不先创建空入口。
