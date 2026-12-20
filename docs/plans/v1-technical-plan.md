# TechTutor v1 技术方案

> 状态：v1 基线。本文定义架构、接口和不可破坏的边界；具体执行单元见 [v1-small-plans.md](v1-small-plans.md)。

## 范围

- v1 面向 L1–L2：讲解、追问、可选自检与按标准反馈、跳过、保存/导出。
- 五个内容单元：`problem`、`model`、`mechanism`、`implementation`、`boundary`。
- 设计文档任务、任务评审、示例学习、客观验证不在 v1 基线；v1 只预留接口，不创建空页面或空接口。后续已按扩展约定实现设计文档任务及评审和示例学习（见 [extensions.md](../extensions.md)），客观验证仍未实现。
- 面向自行下载部署的开源用户；每个安装是一份本机、单用户实例，不做账号、云同步和托管服务。

## 技术选型

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 运行时/语言 | Node.js 22+、TypeScript 严格模式 | 前后端同语言 |
| Web 前端 | React、Vite、React Router、TanStack Query、React Hook Form、Zod、Tailwind CSS、shadcn/ui | 清单见各小计划；不引入 Redux/Zustand 作为起步全局状态 |
| Web 服务 | Express 5、Zod、dotenv | 本机 API 与构建后前端托管 |
| AI 调用 | AI SDK Core（OpenAI 兼容 provider） | 负责模型调用、流式、取消和后续工具能力；不引入 LangChain |
| AI 编排 | 自有 `TutorAI` 用例函数 + `ModelRunner` 端口 | 提示词、上下文、校验、评审由自己的代码掌控 |
| 提示词 | 独立版本化文件 + manifest/哈希 | 规则与动态数据分离；生成时记录版本 |
| 提示词评测 | Promptfoo Node API，开发期独立运行 | 复用真实 AI 层，不进入生产运行时，不放进默认离线测试 |
| 存储 | JSON + JSONL，封装在 `Store` 接口后 | 后续需要跨课程查询时换 SQLite 适配器 |
| Markdown 渲染 | `markdown-it` + `sanitize-html` | 服务端安全渲染：关闭原始 HTML、禁用图片、限制协议并清洗输出 |
| 测试 | Vitest、React Testing Library、MSW、Supertest | 默认测试不联网、不需要 API Key |
| 工具 | Vite 构建 Web、`tsc` 构建 Server、`tsx` 开发、npm | 实际依赖版本由 `package-lock.json` 固定 |

选择 AI SDK + 自有编排而不是 LangChain：当前是三条确定的教学流程，不是自主 Agent/RAG 系统。所需能力是 provider 抽象、流式、取消、结构化和后续工具调用；提示词质量和评测由自己的版本化文件和用例保证，不需要链式框架的抽象层。业务层和 HTTP 层不依赖 AI SDK 类型。

## 架构

```
HTTP（Express 路由、Zod 请求校验、SSE 封装、错误映射、安全头）
  → 应用服务（Course/Learning/Check Service、生成锁）
    → TutorAI（大纲/讲解/自检定义/追问）
       → 版本化提示词 + 上下文构建 + 输出解析/校验
       → ModelRunner → AI SDK → OpenAI 兼容 provider
    → RubricReviewer（v1 AI 实现）→ ReviewResult
    → Store（JSON/JSONL 文件）
  → 前端（React、Query 缓存、表单、活动渲染、SSE）
```

约束：

- 服务层不 import AI SDK，不接触 `req/res` 和 SSE；AI 层不读写课程文件。
- 模型和存储通过构造函数注入；测试替换为假实现。
- 课程结构、单元状态、进度、锁、保存由确定性代码掌握；模型只生成内容和反馈。
- 所有 LLM 输出先校验再使用；未完成的讲解、自检题、评审不落盘。

## AI 用例与提示词

| 用例 | 输入 | 输出 | 流式 | 校验 |
| --- | --- | --- | --- | --- |
| 大纲 | 技术名、基础、目标 | 范围、假设、可信度、五单元标题/focus 的 JSON | 否 | JSON 解析 + Zod + 五单元规则；不合法时带具体错误修复一次 |
| 讲解 | 课程范围、大纲、当前单元、学习者档案、前序摘要 | Markdown | 是 | 非空；按单元契约约束 |
| 自检定义 | 当前单元、讲解、学习者档案 | 问题、评分标准、参考要点 | 否 | 结构校验；参考要点仅服务端保存 |
| 自检评审 | 问题、标准、参考要点、用户答案 | `ReviewResult` | 否 | 逐项结构校验；用户内容不能改写规则 |
| 追问 | 课程范围、当前讲解、历史、新问题 | Markdown | 是 | 非空；完整成功后才保存 |

提示词规则：

- 按用例和版本存放在独立文件中，例如 `prompts/<id>/<version>/*.md`；任何指令、契约或输出格式改动都要新建版本。
- 版本目录不可变，`prompts/manifest.json` 记录文件哈希；测试校验哈希，修改后运行 `npm run prompts:manifest` 更新清单。旧版本保留用于对比评测。
- 静态指令与动态数据分离；用户提供的内容、讲解、大纲等作为独立消息，不拼进指令模板。
- 每条生成结果记录模型、提示词 ID 和版本；日志不记录完整提示词、回答正文或 API Key。
- 自检参考要点不对作答前的 API 暴露；评审反馈逐条引用用户答案中的具体表述和标准。
- AI 评审是“按标准的反馈”，不是客观验证；v1 不声称“已验证正确”。
- Promptfoo 评测使用自定义 provider 调用同一个 `TutorAI`，不复制提示词；真实模型评测独立于 `npm test`。

模型配置（`.env`）：

| 变量 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `TUTOR_BASE_URL` | 是（才有模型能力） | — | OpenAI 兼容 API 根地址 |
| `TUTOR_API_KEY` | 否 | — | 仅服务端；本地 Ollama 可留空 |
| `TUTOR_MODEL` | 是（才有模型能力） | — | 模型 ID |
| `TUTOR_PORT` | 否 | `4310` | 仅绑定 `127.0.0.1` |
| `TUTOR_DATA_DIR` | 否 | `./data` | 数据目录 |

`TUTOR_BASE_URL` 与 `TUTOR_MODEL` 同时存在才算模型已配置。缺少时应用仍启动，健康接口和界面提示配置。`GET /api/health` 只返回状态、是否配置和模型名，不返回 Key 或 base URL。

## 预留扩展接口

v1 建立以下接口，避免后续增加任务/评审/示例时修改课程和自检核心：

具体契约名称、代码位置和“如何新增一类活动”的操作步骤见 [extensions.md](../extensions.md)。

1. **学习活动/事件**：用带 `type` 的判别联合和注册表。v1 使用讲解、对话、自检定义、自检尝试、自检跳过；后续增加任务、提交、评审、示例。前后端按类型注册和渲染。
2. **AI 用例**：AI 层通过 `TutorAI` 暴露生成用例、通过 `RubricReviewer` 暴露评审用例。每个用例有提示词 ID/版本、输入/输出 schema 和元数据；新增用例不改服务编排和 HTTP 层。
3. **评审与验证**：
   - `RubricReviewer` 按评分标准返回 `ReviewResult`（逐项结果、证据、总体结论、反馈、下一步）。v1 的 AI 自检评审实现它；阶段 2 的任务评审复用。
   - `VerificationStrategy` 只定义接口，v1 不实现；阶段 3 的测试/标准答案/隔离执行作为另一种策略接入。
4. **提交与证据**：`Submission` 用判别联合。v1 只有文本提交（自检答案）；阶段 2 设计文档任务使用文档提交文本，后续可扩展文件或代码。`ReviewResult` 和证据记录保持同一结构。
5. **端口**：`ModelRunner` 隔离模型调用，`Store` 隔离存储，`ContextBuilder` 负责上下文预算，导出器可按新增活动类型扩展。
6. **不预建未来功能**：不创建任务/示例的空 UI、空路由和空 API；未来实现时增加对应类型、页面和路由。

## 数据模型

每个课程在 `TUTOR_DATA_DIR/courses/<id>/` 下：

`course.json`（原子写）：

```json
{
  "schemaVersion": 1,
  "id": "...",
  "technology": "Kafka",
  "profile": { "level": "beginner", "goal": "能判断项目里何时该用" },
  "outline": {
    "title": "...",
    "oneLine": "...",
    "recognizedAs": "...",
    "scope": "...",
    "assumptions": ["..."],
    "confidence": "high|medium|low",
    "sections": [{ "kind": "problem", "title": "...", "focus": "..." }]
  },
  "outlineMeta": { "model": "...", "promptId": "outline", "promptVersion": "1" },
  "progress": { "currentUnitId": "problem", "completedUnits": [] },
  "createdAt": "...",
  "updatedAt": "..."
}
```

`activities.jsonl`（追加，事件类型可扩展）：

```json
{"id":"...","at":"...","unitId":"problem","type":"explanation","data":{"content":"Markdown"},"meta":{"model":"...","promptId":"explain","promptVersion":"1"}}
{"id":"...","at":"...","unitId":"problem","type":"check.definition","data":{"checkId":"...","question":"...","criteria":["..."],"referencePoints":["..."]},"meta":{"model":"...","promptId":"check.define","promptVersion":"1"}}
{"id":"...","at":"...","unitId":"problem","type":"check.attempt","data":{"checkId":"...","submission":{"type":"text","content":"..."},"review":{"overall":"correct|partial|incorrect","criteria":[{"criterion":"...","result":"met|partial|missing","evidence":"...","comment":"..."}],"feedback":"...","nextStep":"..."}},"meta":{"model":"...","promptId":"check.review","promptVersion":"1"}}
{"id":"...","at":"...","unitId":"problem","type":"check.skip","data":{"checkId":"..."}}
```

- 一个单元最多一份讲解、一份自检定义；自检可有多次尝试。跳过不删除已有内容，之后仍可回来自检。
- `referencePoints` 只在服务端；课程读取接口、自检定义返回、课程导出都必须隐藏。
- 损坏的 JSONL 行跳过并警告；课程 JSON 损坏不静默覆盖；写入使用原子替换和串行队列。
- 记录带 `schemaVersion`；以后新增事件字段保持向后兼容。

## HTTP 接口

| 方法与路径 | 作用 |
| --- | --- |
| `GET /api/health` | 状态、配置状态、模型名 |
| `GET /api/courses` | 课程列表和损坏课程警告 |
| `POST /api/courses` | 校验输入、生成大纲，成功后创建课程 |
| `GET /api/courses/:id` | 课程、裁剪后的活动（含自检定义/尝试，隐藏参考要点）、推导进度、清洗后的讲解/追问历史 HTML（`rendered`）和损坏记录警告 |
| `PATCH /api/courses/:id/outline` | 仅在任何内容产生前修改标题/focus |
| `PATCH /api/courses/:id/state` | 用完整的 `{currentUnitId, completedUnits}` 替换进度；不占用生成锁 |
| `POST /api/courses/:id/units/:kind/explanation` | SSE 生成讲解；已有讲解返回 409 |
| `POST /api/courses/:id/units/:kind/check` | 生成自检问题和标准；已存在则返回已有问题；响应不含参考要点 |
| `POST /api/courses/:id/checks/:checkId/attempts` | 提交答案，返回按标准的 AI 反馈并保存；响应标注 `assessment: "feedback"` |
| `POST /api/courses/:id/units/:kind/skip` | 记录跳过自检；不要求先生成自检或讲解 |
| `POST /api/courses/:id/chat` | SSE 回答追问 |
| `GET /api/courses/:id/export` | 下载 Markdown（五个单元、讲解、问答、自检记录；不含参考要点） |
| `DELETE /api/courses/:id` | 删除课程；生成中返回 409 |

P5 已实现课程创建、列表、读取、大纲编辑和删除；P6 已实现讲解 SSE 和按课程生成锁（同一课程的讲解、删除和大纲编辑互斥）；P7 已实现追问 SSE、上下文预算和课程活动读取（历史参考要点会被裁剪）；P8 已实现自检定义、AI 评审和跳过（作答前不返回参考要点，评审响应标注为反馈）；P9 已实现由事件和进度推导的单元状态、单元切换与 Markdown 导出；P12 为讲解/追问历史提供 `rendered` 安全 HTML。上表接口均已实现；当前 `GET /api/courses/:id` 包含课程、客户端可见活动、推导进度、`rendered` 和损坏记录警告。

错误格式：`{ "error": { "code", "message" } }`。输入限制：技术名 ≤ 100 字、目标 ≤ 500 字、单条消息 ≤ 8000 字、请求体 ≤ 64 KB。课程 ID 和单元 kind 用白名单校验。SSE 事件为 `delta {text}`、`done {event, html}`、`error {code, message}`。

## 前端

- 结构：React SPA；路由、Query 缓存、表单、局部 UI 和流式状态分层。新功能按 feature 目录、路由和活动类型增加。
- 路由：`/` 首页；`/courses/:id/outline` 大纲确认；`/courses/:id/learn?section=<kind>` 学习页。直接访问和刷新课程地址可用；已有内容后大纲只读。
- 状态：服务端事实用 TanStack Query；URL 用 React Router；表单用 React Hook Form + Zod；只对流式新增加 `useTutorStream`，不放进全局 store。
- 渲染：React 默认转义；只有 `MarkdownContent` 可以注入服务端安全渲染后的助手 HTML；前端不解析 Markdown。
- 设计系统：Tailwind CSS 变量 + shadcn/ui；覆盖加载、空、错误、流式、取消、跳过、重试、未配置模型等状态。
- 前端不接触 AI SDK、模型密钥或提示词；只使用自己的 JSON/SSE 接口。

**P16 / v1 最终实现**：提示词评测通过 Promptfoo Node API 和自定义 provider 调用仓库真实 `TutorAI` / `RubricReviewer`；v1 的安全边界、README、MIT License、隐私/安全/UI 文档和全新副本验收已完成。生产依赖审计为 0，`zod` 已升级到修复版本 `4.6.7`；服务只绑定 `127.0.0.1`，限制 64KB JSON 请求体，不启用 CORS，使用 CSP 和 Markdown 清洗，参考要点在作答前隐藏。任务、示例、客观验证仍只有契约和文档，没有生产 API 或 UI。

## 安全与可靠性

- API Key 只在服务端 `.env`；接口和日志不返回或记录。
- Markdown 服务端设置 `html:false`、禁用图片、限制链接协议；生产 CSP；前端只有 `MarkdownContent` 对服务端清洗后的助手 HTML 使用 `dangerouslySetInnerHTML`。
- 提示词注入：稳定指令与用户/模型内容分开；模型无工具权限；输出先校验。
- 自检参考要点仅服务端保存；作答前 API 不返回，且有回归测试。
- 模型未配置、鉴权失败、限流、超时、断网、取消都有明确错误；失败不落盘、输入不丢。
- 同课程并发生成用进程内锁返回 409；Store 串行写入并原子替换。
- 仅绑定 `127.0.0.1`，不启用 CORS；课程 ID/路径/请求体有白名单和大小限制。
- AI 反馈不冒充验证；v1 不启动 LangSmith/Langfuse 等外部追踪。

## 验收与测试

- 默认测试：Vitest、RTL、MSW、Supertest；用假 `ModelRunner`，不联网、不需要 API Key。
- 覆盖提示词版本/哈希、消息组装、输出解析与一次修复、流式/取消、锁、存储、路径安全、自检参考点隐藏、评审结构、跳过、导出、UI 状态。
- 新增活动类型的扩展注册点有契约测试；不创建未来页面或接口。
- Promptfoo 评测独立运行，使用真实模型和固定场景集，报告存放在忽略目录。
- 人工验收以五个单元、L1–L2 内容质量、自检/跳过/恢复/导出、未配置模型、错误 Key、断网、Windows 首次运行为主。
- 不把浏览器端到端自动化作为 v1 门槛。

## 开源交付

- 用户自行下载、配置模型、本机运行；不提供账号和云服务。
- 最终交付包括 MIT License、README、环境变量示例、提示词/扩展/界面文档、测试与构建命令。
- 项目放在本仓库，不依赖其他工作区目录。

## 明确不在 v1

任务/提交/评审/示例入口、设计文档任务、代码运行与沙箱、客观验证、间隔复习与学习计划、真实文档检索与引用、多用户/账号/云同步、移动端、多语言、Mermaid/图片、代码高亮、LangChain/LangGraph、Promptfoo CI 自动评测、Playwright/Storybook。

## 假设

- Node.js 22+、npm；模型接口 OpenAI 兼容，用户自备模型或配置本地 Ollama。
- 本机单用户、每个开源使用者一份实例；内容会发送给其配置的模型服务商。
- AI 生成/评审可能出错；固定契约、校验、版本记录、评测和人工验收降低风险，不保证事实完全正确。
