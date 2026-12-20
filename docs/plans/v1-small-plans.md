# TechTutor v1 实施：16 个可独立验收的小计划

> 状态：已批准执行。**P1、P2、P3、P4、P5、P6、P7、P8、P9、P10、P11、P12、P13、P14、P15、P16 已全部完成实现与本地验证，v1 验收通过，等待最终确认。**

## 当前进度

| 小计划 | 状态 |
| --- | --- |
| P1 工程骨架与配置 | 已完成实现与验证，待确认 |
| P2 共享契约与扩展边界 | 已完成实现与验证，待确认 |
| P3 文件存储与课程状态 | 已完成实现与验证，待确认 |
| P4 模型调用与提示词基础设施 | 已完成实现与验证，待确认 |
| P5 大纲生成与课程 API | 已完成实现与验证，待确认 |
| P6 讲解流式生成与 SSE | 已完成实现与验证，待确认 |
| P7 追问与上下文预算 | 已完成实现与验证，待确认 |
| P8 自检定义、评审与跳过 | 已完成实现与验证，待确认 |
| P9 进度、单元切换与导出 | 已完成实现与验证，待确认 |
| P10 前端底座与首页 | 已完成实现与验证，待确认 |
| P11 大纲确认页 | 已完成实现与验证，待确认 |
| P12 学习页、讲解流与追问 | 已完成实现与验证，待确认 |
| P13 自检界面、跳过与进度 | 已完成实现与验证，待确认 |
| P14 扩展契约测试与扩展文档 | 已完成实现与验证，待确认 |
| P15 提示词评测 | 已完成实现与验证，待确认 |
| P16 安全加固、开源交付与整体验收 | 已完成实现与验证，待最终确认 |

## 执行约定

- 按 P1 → P16 依赖顺序推进；有并行空间时（如 P3/P4、P10/P8）可并行，但每个小计划仍单独验收。
- 每个小计划是一个可独立合并的增量，不留下“界面有了但后端没有”“接口有了但流程不通”的半成品。
- **一次只推进一个小计划**：完成后汇报改动、测试和演示结果，得到确认后再进入下一个。
- 公共完成标准（每个计划都要满足）：
  - `npm run typecheck` 和对应测试通过；测试不访问真实模型、不需要 API Key；
  - 输入校验、失败路径、取消/中断路径明确，失败不留下半截数据；
  - 涉及 AI 时记录模型、提示词 ID/版本，输出先校验再使用；
  - 涉及界面时有加载、空、错误、取消/重试状态；涉及新功能的接口和校验同步更新；
  - 不创建 v1 之外的入口、空按钮、空路由和未实现 API；未来能力只按 P2/P4/P8 的接口预留。

## v1 完成定义与固定约束

- 目标：L1–L2，能解释、能判断。五个内容单元固定为：`problem`、`model`、`mechanism`、`implementation`、`boundary`。
- 每个单元有讲解；可选自检按需求和评分标准评审；自检可跳过且不阻挡继续；任务、提交、任务评审、示例学习不进入 v1，只预留接口。
- 面向开源用户，用户自行下载、配置自己的模型、在本机运行；不做账号、云同步、多用户协作和公网托管。
- 技术约束：Node.js 22+、TypeScript、Express、React/Vite/TanStack Query、AI SDK + 自有薄编排、版本化提示词文件、文件存储。不引入 LangChain，不先上数据库。
- 数据中记录模型与提示词版本；导出 Markdown。

## 阶段 A：基础

### P1 工程骨架与配置 — 已完成

- 范围：创建 `tech-tutor/`；npm 脚本、TypeScript 配置、Vite + Express 最小壳、SPA 回落、仅绑定 `127.0.0.1`、健康接口、环境变量读取/校验、`.env.example`、`.gitignore`、测试配置。
- 验收：不配置模型 Key 也能启动并显示未配置；`typecheck`、`test`、`build` 通过；本机端口可访问；配置的默认值和缺失必填项有测试；日志和接口不泄露 Key。
- 结果：项目骨架、配置模块、健康接口、最小 React 启动页、配置与接口测试、README 已建立。
- 本地验证：Node v24.13.1 / npm 11.12.1；`npm run typecheck` 通过；`npm test` 共 14 个测试通过；`npm run build` 通过；启动构建后的服务后，`/api/health` 返回 200 且 `configured:false`，`/` 返回前端页面。
- 依赖：无。

### P2 共享契约与扩展边界 — 已完成

- 范围：Zod/类型定义——基础与目标、五个单元 kind、大纲、课程、进度、v1 事件（讲解、对话、自检定义、自检尝试、自检跳过）、`ReviewResult`、文本 `Submission`、提示词元数据、API 错误和 SSE 事件；为后续保留活动事件类型、AI 用例、`RubricReviewer`、`VerificationStrategy`、`Submission` 的扩展边界。
- 明确自检“参考要点”只在服务端结构中出现，客户端 DTO 不含该字段；为后续任务/评审/示例的类型扩展预留 discriminated union 和注册表接口。
- 验收：有效/非法数据校验测试；前后端共用类型可编译；客户端 DTO 不包含参考要点；扩展边界的含义和约束写入文档。
- 结果：`src/shared/` 中已建立课程、学习事件、API/SSE、端口和扩展接口；客户端自检事件使用不含参考要点的 `CheckQuestion`；`docs/extensions.md` 已记录扩展方式。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 31 个测试通过；`npm run build` 通过。测试覆盖单元顺序、课程校验、自检参考要点裁剪、提交/评审结构、扩展事件类型和 SSE 载荷。
- 依赖：P1。

### P3 文件存储与课程状态 — 已完成

- 范围：`Store` 接口 + 文件适配器；`data/courses/<id>/course.json` 原子写、`activities.jsonl` 追加；列表/读取/删除；损坏 JSONL 行跳过并警告；课程 JSON 损坏不覆盖；ID 和路径校验；写入串行队列；进度推导的纯函数。
- 验收：临时目录测试覆盖原子写、追加、坏行、删除、并发写、路径穿越、课程 JSON 损坏；不依赖 HTTP 或模型。
- 结果：`FileCourseStore`、`CourseStore`、`StoreError` 和 `deriveCourseProgress` 已实现；同一课程的并发写入串行；保存和追加都会拒绝损坏的课程文件；损坏的事件行跳过并带行号警告。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 45 个测试通过；`npm run build` 通过。测试覆盖原子写、读取/列表/删除、重复创建、路径/ID 校验、损坏课程不覆盖、损坏事件行跳过与行号警告、并发追加/保存、自检参考点裁剪和进度推导。
- 依赖：P2。

### P4 模型调用与提示词基础设施 — 已完成

- 范围：`ModelRunner` 端口 + AI SDK 的 OpenAI 兼容适配器；模型配置、超时/取消、错误映射；版本化提示词文件的目录、manifest、文件哈希和加载；AI 用例接口与生成元数据；测试用假 `ModelRunner`。本计划不写最终教学提示词。
- 验收：测试不联网；提示词清单缺失/哈希不符会失败；取消、超时、鉴权、限流和网络错误有归一化测试；类型检查通过。
- 结果：`SdkModelRunner` 与 `createModelRunnerFromConfig`、提示词 manifest/registry 和生成脚本、`InMemoryAiUseCaseRegistry`、生成元数据构造函数和假 `ModelRunner` 已实现；`prompts/manifest.json` 初始为空；没有写任何最终教学提示词。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 68 个测试通过；`npm run build` 通过；`npm run prompts:manifest` 成功写出 0 个提示词版本的清单。测试覆盖提示词缺失/哈希不符、鉴权/限流/超时/取消/网络错误归一化、模型输出与流、模型配置缺失、用例注册和假模型。
- 依赖：P1、P2。

## 阶段 B：后端学习闭环

### P5 大纲生成与课程 API — 已完成

- 范围：五单元大纲提示词；`TutorAI.outline` 的 JSON 解析、Zod 校验和带具体错误的一次修复；`CourseService` 建课；`GET/POST /api/courses`、`GET /api/courses/:id`、`PATCH outline`、`DELETE`；大纲元数据和权限规则（有内容后不能改大纲）。
- 验收：用假模型跑创建课程；非法大纲修复失败时不落盘；已有内容后改大纲返回 409；列表、读取、404、删除、未配置模型的错误路径；接口集成测试通过。
- 结果：`prompts/outline/1` 提示词与清单、`TutorAI.outline`（JSON 提取、Zod 校验、一次带具体错误的修复）、`CourseService`、课程 CRUD/大纲编辑接口、共享课程响应 schema、HTTP 错误映射和临时目录集成测试已实现。`GET /api/courses` 同时返回课程和损坏课程警告；有学习内容后大纲编辑返回 409。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 14 个测试文件、95 个测试通过；`npm run build` 通过；清单包含 1 个提示词版本；启动构建产物后无模型时 `/api/health` 返回 200，创建课程返回 503 且没有产生课程数据。
- 依赖：P3、P4。

### P6 讲解流式生成与 SSE — 已完成

- 范围：讲解提示词；上下文拼装（学习者档案、大纲、当前单元）；`POST /api/courses/:id/units/:kind/explanation` 的 SSE；按课程生成锁；讲解事件落盘；已有讲解返回 409；取消和上游失败不保存半成品。
- 验收：假模型验证 `delta`/`done`/`error` 流；重复生成返回 409；并发、取消、失败不落盘；讲解元数据正确；SSE 解析和集成测试通过。
- 结果：`prompts/explain/1` 提示词、`TutorAI.explain`（学习者档案、大纲和当前单元上下文）、`LearningService.explain`、按课程生成锁、讲解 SSE 路由、事件落盘和取消处理已实现；`CourseService` 的删除和大纲编辑也会检查同一把生成锁。服务端用 `markdown-it`（关闭原始 HTML、禁用图片、限制协议）加 `sanitize-html` 生成 `done.html`，客户端不解析 Markdown。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 19 个测试文件、120 个测试通过；`npm run build` 通过；清单包含 2 个提示词版本。测试覆盖 `delta`/`done`/`error`、真实提示词加假模型端到端、重复 409、并发/删除互斥 409、上游失败和空输出不落盘、客户端断开取消、讲解元数据、Markdown XSS 防护和 SSE 解析。启动构建产物后 `/api/health` 返回 200；不存在的课程请求讲解返回 404 JSON，不启动 SSE。
- 依赖：P5。

### P7 追问与上下文预算 — 已完成

- 范围：追问提示词；上下文包含当前单元、当前讲解、最近若干轮对话和预算裁剪；`POST /api/courses/:id/chat` SSE；对话交换保存；失败和取消不保存。
- 验收：假模型验证上下文内容、历史和裁剪；单元切换后上下文正确；连续追问不丢失当前讲解；失败时不落盘；已有对话可恢复读取。
- 结果：`prompts/chat/1` 提示词、`TutorAI.chat`、`ContextBuilder`（最近 8 轮、8000 字符历史预算，当前讲解不参与裁剪）、`LearningService.chat` 和追问 SSE 路由已实现；追问使用当前单元的 `currentUnitId`、该单元讲解和该单元最近对话，成功后保存一条完整 chat 事件。`GET /api/courses/:id` 现在返回客户端安全的活动事件和损坏记录警告，自检参考要点会被裁剪；失败、空输出和取消都不保存对话。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 23 个测试文件、142 个测试通过；`npm run build` 通过；清单包含 3 个提示词版本。测试覆盖上下文内容、历史顺序和预算裁剪、单元切换后的讲解/历史选择、连续追问保留当前讲解、SSE `delta`/`done`/`error`、失败/空输出/取消不落盘、对话恢复读取、参考要点隐藏和共享生成锁。启动构建产物后 `/api/health` 返回 200；不存在的课程追问返回 404 JSON，不启动 SSE。
- 依赖：P6。

### P8 自检定义、评审与跳过 — 已完成

- 范围：`check.define` 提示词生成问题、评分标准和隐藏参考要点；`check.review` 提示词按标准输出 `ReviewResult`；`RubricReviewer` 的 v1 AI 实现；`POST .../units/:kind/check`、`POST .../checks/:checkId/attempts`、`POST .../units/:kind/skip`；多次尝试、重试；跳过不要求先生成自检。
- 验收：作答前所有 API 都不返回参考要点；评审逐条引用用户答案和标准；答案内容不能改变评审标准；跳过被记录且不阻挡流程；失败/取消不保存；评审标注为反馈而非客观验证；测试通过。
- 结果：`check.define`、`check.review` 提示词、`TutorAI.defineCheck`、`RubricReviewer` 的 v1 AI 实现、`CheckService` 和三个自检接口已实现。自检定义仅返回 `CheckQuestion`，参考要点只保存在服务端；评审固定使用服务端标准并校验返回的 `criterion` 逐条一致，尝试响应以 `assessment: "feedback"` 标注 AI 反馈而非客观验证。每次尝试单独保存，失败、无效输出和取消都不保存；跳过不要求已有自检，也不要求先生成讲解，并可继续后续自检或尝试。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 27 个测试文件、168 个测试通过；`npm run build` 通过；清单包含 5 个提示词版本。测试覆盖提示词与用例元数据、评审标准不可被答案改写、参考要点在作答前 API 和 `GET /api/courses/:id` 中隐藏、多次尝试、跳过、生成锁、失败/取消不落盘和 `assessment: "feedback"` 标注。启动构建产物后 `/api/health` 返回 200；不存在的课程请求自检、跳过或提交尝试均返回 404 JSON。
- 依赖：P6、P4、P3。

### P9 进度、单元切换与导出 — 已完成

- 范围：`PATCH /api/courses/:id/state` 更新当前单元和已完成单元；状态由事件和进度推导（讲解、自检未开始/已尝试/已跳过/已完成）；单元切换；导出 Markdown（大纲、讲解、问答、自检记录）。
- 验收：跳过不影响完成或切换；可随时回到任意单元；状态与事件一致；导出可由新进程独立读取且不丢单元；导出不包含服务端参考要点。
- 结果：共享进度视图 schema/类型、`GET /api/courses/:id` 的推导进度、`PATCH /api/courses/:id/state` 和 `GET /api/courses/:id/export` 已实现。状态更新用完整的 `{currentUnitId, completedUnits}` 替换进度，不占用生成锁，因此生成中也可以切换；跳过不阻塞完成或切换。Markdown 导出包含五个单元、讲解、问答、自检定义、每次尝试和跳过记录、AI 反馈声明和导出警告；只使用客户端事件，不包含参考要点。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 29 个测试文件、176 个测试通过；`npm run build` 通过；清单仍为 5 个提示词版本。测试覆盖进度状态与事件一致、跳过不阻塞完成/切换、生成锁持有时仍可切换、状态校验、五单元 Markdown 导出、导出不含参考要点、新 Store/Service 实例读取导出和导出 404。构建产物启动后，用落盘课程验证状态更新返回 200、导出为 Markdown 且包含五个单元；缺失课程的导出返回 404 JSON。
- 依赖：P8、P7。

## 阶段 C：前端

### P10 前端底座与首页 — 已完成

- 范围：React 应用壳、路由、TanStack Query、带 Zod 校验的 API 客户端、基础 SSE 客户端、设计 token、shadcn/ui 基础组件；模型状态提示条；创建课程表单；课程列表/继续/删除；加载、空、错误状态。
- 验收：用 MSW 模拟接口的组件测试；表单错误、空列表、加载失败可重试；未配置模型提示；创建后导航到对应课程；不暴露 Key；不引入空功能入口。
- 结果：React 应用壳、React Router、TanStack Query、带 Zod 校验的 JSON 客户端、基础 SSE 客户端、Tailwind v4 设计 token 和一套 shadcn 风格基础组件已接入；健康接口的 `health` 响应契约也由共享 schema 校验。首页已有模型状态提示和重试、创建课程表单、课程列表/继续/删除和加载/空/错误状态；创建成功后跳转到 `/courses/:id/outline`。为满足创建后导航和“继续”入口，P10 提供一个最小课程落地页（标题、技术、当前单元、完成度），完整大纲确认与学习入口留给 P11/P12；没有加入任务、导出、自检等以后才实现的入口。客户端不读取 `.env`，只从 `/api/health` 取得模型名和配置状态。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 31 个测试文件、192 个测试通过；`npm run build` 通过；清单仍为 5 个提示词版本。MSW/RTL 覆盖空列表、模型未配置、表单校验、列表加载失败重试、响应 schema 校验失败重试、健康状态重试、创建后导航、服务端错误和删除确认；SSE 解析测试覆盖跨块事件、CRLF、多行 data、未知事件和非流错误。用构建产物和落盘课程检查了 1440px 桌面首页、390px 移动首页和桌面课程落地页；首页在 390px 无横向溢出；客户端 bundle 不含 `TUTOR_API_KEY`。
- 依赖：P5、P1。

### P11 大纲确认页 — 已完成

- 范围：读取课程，展示识别范围、假设、可信度和五单元；可编辑标题/`focus` 并保存；开始学习；已有内容时只读并重定向到学习页。
- 验收：RTL/MSW 覆盖加载、校验、保存、只读、跳转、服务端拒绝修改；刷新后数据一致。
- 结果：`/courses/:id/outline` 已从 P10 的最小落地页升级为完整大纲确认页，展示技术、基础、目标、识别范围、前提假设、模型自评可信度和五单元。五单元标题和重点可编辑，保存通过 `PATCH /api/courses/:id/outline`，带字段级校验和服务端错误；保存成功后更新详情缓存并重载列表，刷新后保持修改。开始学习进入 `/courses/:id/learn?section=<当前单元>`；有未保存修改时会先保存再进入。已有学习事件或损坏记录时大纲只读，不显示编辑表单，并提供“继续学习”入口进入学习页；服务端 `outline_locked` 仍作为最终约束。为接收导航，新增最小 `/courses/:id/learn` 学习页外壳，完整讲解、追问和自检界面留给 P12/P13。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 32 个测试文件、200 个测试通过；`npm run build` 通过；清单仍为 5 个提示词版本。RTL/MSW 覆盖大纲加载、初始内容、标题/重点校验、编辑保存、刷新后数据一致、服务端拒绝修改、只读状态、继续学习跳转、开始学习跳转和带未保存修改的先保存后跳转。用构建产物检查了 1440px 桌面大纲编辑页、390px 移动大纲编辑页、只读大纲页和学习页外壳。
- 依赖：P10、P5。

### P12 学习页、讲解流与追问 — 已完成

- 范围：学习页布局和单元侧栏；URL 当前单元；开始讲解；讲解流式展示（生成中原文，完成后安全 Markdown HTML）；`MarkdownContent`；追问输入和快捷入口；取消、错误、恢复；历史记录。
- 验收：组件测试覆盖流式成功/取消/失败、单元切换、刷新恢复、历史渲染；只有 `MarkdownContent` 注入已清洗 HTML；生成过程不整页闪烁；失败不新增半截记录。
- 结果：`/courses/:id/learn` 已实现学习页布局、五单元侧栏、URL 当前单元和服务端当前单元同步；切换单元会同步 `PATCH /state`，保证追问使用正确的单元上下文。讲解支持开始生成、生成中原文、完成后服务端安全 HTML、取消、失败重试和刷新恢复；追问支持校验、快捷问题、流式回答、取消、失败重试和历史渲染。历史 HTML 通过 `GET /api/courses/:id` 新增的 `rendered` 映射读取，和 SSE `done.html` 使用同一个服务端安全渲染器；`MarkdownContent` 是前端唯一使用 `dangerouslySetInnerHTML` 的组件。新增 `useTutorStream` 管理局部流式状态，不引入全局 store。快捷入口只加入讲解/追问类，自检入口和“检查一下”留给 P13。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 34 个测试文件、212 个测试通过；`npm run build` 通过；清单仍为 5 个提示词版本。RTL/MSW 覆盖讲解/追问流式成功、取消、失败、生成中不整页闪烁、失败不保留半截记录、快捷问题、追问校验与输入保留、单元切换和状态同步、URL 回退、历史渲染和刷新恢复；静态测试确认只有 `MarkdownContent` 使用 `dangerouslySetInnerHTML`。用构建产物检查了桌面和 390px 学习页、历史讲解/追问与未生成讲解的单元。
- 依赖：P11、P6、P7。

### P13 自检界面、跳过与进度 — 已完成

- 范围：自检面板（未开始、生成中、待回答、评审中、已反馈、已跳过、重试）；评分标准展示、参考要点不展示；跳过按钮；单元完成和切换；自检/跳过进度；导出按钮。
- 验收：组件测试覆盖生成、作答、评分反馈、重试、跳过、跳过后的继续、失败重试；跳过不阻挡；进度和导出状态正确；服务端参考要点不出现在客户端数据中。
- 结果：学习页在讲解和追问之间加入自检面板，支持未开始、生成中、待回答、评审中、已反馈、已跳过和重试；展示题目与评分标准，作答后显示逐条依据、AI 反馈和下一步。跳过可在生成前或生成后使用，跳过不阻塞完成单元或切换；已跳过的题目可继续作答，跳过前的检查也可在之后重新生成。侧栏增加自检状态（未开始/待回答/已尝试/已跳过）和次数，完成状态与当前进度同步；主区域增加“完成本单元”和任务进度反馈；“检查一下”快捷入口会滚动到自检面板并启动或继续自检。侧栏增加“导出 Markdown”入口。自检复用 P8 自检接口与 P9 进度/导出接口，没有新增提示词、模型调用或服务端契约；参考要点只保留在服务端。
- 本地验证：`npm run typecheck` 通过；`npm test` 共 35 个测试文件、218 个测试通过；`npm run build` 通过；清单仍为 5 个提示词版本。RTL/MSW 覆盖自检生成中/评审中、作答、反馈、反馈后重试、生成/评审/跳过失败重试、生成前和生成后跳过、跳过后的继续、完成单元、进度、导出链接和“检查一下”快捷入口；P8 接口测试继续确认参考要点不进入客户端。用构建产物检查了有历史尝试、待回答和已跳过单元的桌面/移动学习页，以及自检进度与完成按钮。
- 依赖：P12、P8、P9。

## 阶段 D：质量与交付

### P14 扩展契约测试与扩展文档 — 已完成

- 范围：用测试专用活动类型验证“新增活动类型不改课程流程”；验证 AI 用例注册、`RubricReviewer`、`VerificationStrategy` 和 `Submission` 扩展点的类型/接口；`docs/extensions.md` 说明如何新增设计文档任务、评审、示例和客观验证；检查没有未来功能的空 UI/API。
- 验收：新增测试活动能完成存储、读取和投影；现有课程/自检核心不需要改动；不创建任务/示例的生产入口；接口文档可照做。
- 结果：新增测试专用 `test.activity` 事件（只在测试中定义），通过 `InMemoryActivityRegistry` 注册，用注入的完整事件联合 schema 通过真实 `FileCourseStore` 与现有讲解事件一起写入和读取，并通过注入的 projector 经 `toClientLearningEvents` 投影；测试客户端 schema 拒绝隐藏字段，生产默认存储也拒绝测试事件，生产事件联合、课程/自检服务和 API 没有加入测试类型。存储与投影增加最小的扩展注入点：`CourseStore<TEvent>`/`FileCourseStore<TEvent>` 可选事件 schema，以及 `toClientLearningEvents` 的自定义 projector 重载。新增 `InMemoryActivityRegistry`。AI 用例多版本、`VerificationStrategy` 实现、任务/示例/验证路径不存在等测试补齐。`test/types/extension-contracts.ts` 由 `tsconfig.contracts.json` 检查 AI 用例、`RubricReviewer`、`VerificationStrategy`、`Submission` 和活动注册契约；`npm run typecheck` 现在包含契约类型检查。扩展文档已扩写设计文档任务、任务评审、示例学习、客观验证、`Submission` 变体和 AI 用例的接入步骤及安全不变量。未新增任务/示例生产入口、提示词或模型调用。
- 本地验证：`npm run typecheck`（含契约类型检查）通过；`npm test` 共 37 个测试文件、226 个测试通过；`npm run build` 通过；提示词清单仍为 5 个版本。新增测试覆盖测试活动的注册、存储/读取、隐藏字段投影、生产默认存储仍拒绝测试事件、AI 用例多版本注册、`VerificationStrategy` 测试实现、未来任务/示例/验证 API 返回 404、未来任务页面进入 404。没有 UI 变更，因此未重复做浏览器视觉检查。
- 依赖：P13、P8。

### P15 提示词评测 — 已完成

- 范围：Promptfoo 作为开发期依赖；用自定义 provider 调用同一 `TutorAI`；固定场景集覆盖大纲、讲解、自检题和评审；确定性断言 + LLM rubric 辅助 + 人工复核；`npm run eval:prompts`；评测记录和提示词变更策略。
- 验收：需要真实模型时能生成报告并与版本对比；默认测试仍可离线通过；不复制提示词；不提交真实用户内容；报告不进入生产运行时。
- 依赖：P8（可在 P14 前并行推进）。
- 结果：新增开发期 Promptfoo 依赖（固定 `0.120.15`，兼容项目 Node 范围）和 `npm run eval:prompts`。`eval/scenarios.ts` 固定了 Kafka 合成场景，覆盖 `outline@1`、`explain@1`、`check.define@1`、`check.review@1`；`eval/providers.ts` 用 Promptfoo 自定义 provider 调用仓库真实的 `TutorAI` 和 `RubricReviewer`，judge provider 使用同一已配置模型。`eval/assertions.ts` 用共享 schema 和结构规则做确定性检查，每个场景再叠加一组 LLM rubric 辅助评语；`eval/suite.ts` 用 Promptfoo Node API 编排。评测引擎把 provider 元数据、提示词清单摘要、输出、断言理由写入 `eval/reports/` 的 JSON/Markdown 报告；目录被 `.gitignore` 忽略，且 `eval/` 不进入构建或生产服务。`--baseline` 和 `npm run eval:compare` 支持提示词版本/结果对比。未配置模型时命令明确失败退出；评测失败也会保留报告并返回非零退出码。没有复制系统提示词，场景全部为合成数据；Promptfoo 的 prompt marker 只是场景选择器。默认测试离线覆盖测试活动、provider、断言、评分器、报告和 Promptfoo 编排；新增 `docs/prompt-evaluation.md` 记录评测流程、报告格式、人工复核清单和提示词版本变更策略。固定场景按 P15 范围覆盖大纲、讲解、自检题和评审；`chat` 不在该固定场景集中。
- 本地验证：`npm run typecheck`（新增 `tsconfig.eval.json`）通过；`npm test` 共 38 个测试文件、235 个测试通过；`npm run build` 通过；提示词清单仍为 5 个版本。默认测试不联网、不需要 API Key。由于本环境没有真实模型凭据，使用临时本地 OpenAI 兼容 mock 模型运行了 `npm run eval:prompts`（4/4 通过），确认生成 JSON/Markdown 报告、Promptfoo 评分调用和带 `--baseline` 的版本比较；真实模型的模型质量和报告需要用户配置后运行。临时 mock 报告、临时配置和临时文件已清理。

### P16 安全加固、开源交付与整体验收

- 范围：安全/错误审计（CSP、Markdown 清洗、参考要点隐藏、Key/日志、路径与请求限制、仅本机绑定）；README、MIT License、`.env.example` 最终版、使用与隐私说明、`docs/ui.md` 等文档；全新复制项目后的安装和 Windows 运行；完整回归与人工验收；确认没有 v1 之外的空入口。
- 验收：`typecheck`、全部测试、构建通过；按 README 从零安装成功；未配置模型、无 Key、错误 Key、断网和取消路径符合预期；开源用户可自行配置 DeepSeek/OpenAI/Ollama 等 OpenAI 兼容模型；任务功能只在接口/类型与文档中预留。
- 依赖：全部前序计划。
- 结果：新增 MIT `LICENSE` 和 `package.json` 的 `license` 字段；重写最终 `README.md`，补齐快速开始、模型示例、生产运行、命令、数据/隐私/安全、已知边界和文档索引。`.env.example` 补充了复制和提交边界说明；新增 `docs/ui.md`（路由、页面状态、可访问性、人工验收清单）、`docs/privacy.md`（本地数据、模型请求范围、Key、删除）和 `docs/security.md`（威胁模型、控制、依赖审计、已知限制）。安全审计中把生产依赖 `zod` 从 `3.25.76` 升级到修复版本 `4.6.7`，生产依赖审计为 0 个已知漏洞；CSP 增加 `form-action 'self'`，补充了无 CORS、无 `X-Powered-By` 和 64KB 请求体上限的测试。保留仅本机 `127.0.0.1` 绑定、无认证的单用户边界，并在文档中明确不能直接暴露到网络。完整开发依赖审计仍有工具链公告（主要来自 Promptfoo、Vitest 及其传递依赖），已记录在安全文档，不进入生产运行时。没有新增任务、示例或客观验证入口。
- 本地验证：在全新临时目录复制项目（排除 `node_modules`、`dist`、`data`、`coverage`、`.env`、报告）后，`npm ci` 成功；`npm run typecheck` 通过；`npm test` 共 38 个测试文件、236 个测试通过；`npm run build` 通过。全新副本中 `npm run dev` 和 `npm start` 均能启动，未配置模型时首页/健康检查正常，`POST /api/courses` 返回 503 `model_not_configured`。使用本地 OpenAI 兼容 mock 模型验证：不配置 API Key 时创建课程成功（201），错误 Key 返回 502 `model_auth`，不可达地址返回 502 `model_network`，失败请求不产生课程数据。取消/断连路径由服务端与前端现有测试覆盖。生产依赖审计（`npm audit --omit=dev --registry=https://registry.npmjs.org`）为 0。全新副本的 `npm ci` 是 Windows 本机执行，构建产物不包含 API Key；任务/示例/验证 API 仍返回 404，未来页面进入 404。临时副本和临时数据已清理。

## 依赖顺序

```
P1 → P2 → { P3, P4 } → P5 → P6 → P7 → P8 → P9
                              ↘ P10 → P11 → P12 → P13
P8/P13 → P14；P8 → P15；全部 → P16
```

P10 可在 P5 完成后开始，与 P8/P9 并行；P15 可在 P8 完成后开始，与前端计划并行。其余按依赖推进。

## 后续小计划（本版不实施）

等 v1 稳定后，再根据同一接口拆下一阶段的独立小计划：

- F1 设计文档任务定义与出题：任务说明、交付物、评分标准、参考要点。
- F2 设计文档提交与 AI 按标准评审：复用 `ReviewResult` 和评审接口，增加提交/多次尝试 UI。
- F3 示例学习：完整示例、推理过程、常见错误，作为新活动类型接入。
- F4 客观验证：实现 `VerificationStrategy`，需要时增加隔离测试环境。

这些不进入当前实施范围，也不在这里预建页面或接口。

后续进展：F1 设计文档任务定义与出题、F2 提交与 AI 按标准评审已实现；F3 示例学习已在 2026-12-19 实现为围绕任务、首次提交后手动生成的对照示例，接口为 `POST /api/courses/:id/units/:kind/example`，页面为 `/courses/:id/examples/:kind`。F4 客观验证仍未开始。

另：2026-12-19 已实现全局提示词控制（`/prompts` 列表与编辑页、`prompt-settings.json` 历史/回滚、`/api/prompts` 接口），默认提示词文件和版本清单保持由仓库版本流程管理。

## 关键假设

- 开源使用者各自下载并运行自己的实例，单机单用户；模型由使用者配置，内容发送给其选择的模型服务商；不提供账号、云同步或托管服务。
- v1 只做 L1–L2、自检可跳过；任务/设计文档/示例/客观验证是后续阶段，接口已按 P2/P4/P8/P14 预留。
- 本机需要 Node.js 22+ 和安装依赖的网络；界面和内容以中文为主。
- 提示词质量用版本控制、固定验证和人工/模型评测持续改进；AI 反馈不能保证事实正确，也不能等同于客观验证。
- 项目只创建在本仓库目录，不依赖其他工作区目录。
