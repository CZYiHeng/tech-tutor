# 安全审计说明

TechTutor v1 是面向单用户的本机工具。它不是带账号和权限体系的多人服务，也不是面向公网部署的 Web 应用。本文记录当前安全边界、已实施的控制和仍然存在的风险。

## 威胁模型

- 运行环境是用户自己的电脑；服务只监听本机 `127.0.0.1`。
- 使用者可以访问本地文件系统、`.env` 和 `TUTOR_DATA_DIR` 下的模型设置与提示词设置文件。
- 课程输入、对话、模型输出和模型服务响应都可能包含不可信内容。
- 项目不提供登录、授权、配额或远程管理接口。

因此，v1 不声称可以安全地暴露在公网或共享网络中。若需要远程访问，应由用户在项目之外增加认证、TLS、反向代理访问控制和网络隔离，并重新评估风险。

## 已实施的控制

| 范围 | 控制 |
| --- | --- |
| 网络边界 | HTTP 服务在 `src/server/index.ts` 中只绑定 `127.0.0.1`；不启用 CORS，不返回 `Access-Control-Allow-Origin`。 |
| 请求大小 | `express.json({ limit: "64kb" })` 限制 JSON 请求体；超限映射为 `413 payload_too_large`。 |
| 输入契约 | 共享 Zod schema 校验创建课程、更新进度、自检答案、设计文档提交、大纲编辑、针对性微课目标、示例的课程与单元路径，以及提示词保存/回滚等输入；自检只接受 `text`，任务只接受 `document`（最多 12000 字符）；提示词只接受活动目录中的提示词和现有文件名，单文件最多 8000 字符、合计最多 12000 字符；错误只返回稳定的校验摘要。 |
| 文件路径 | 课程 ID 经过格式校验；文件存储只访问课程数据目录下的受控路径。默认拒绝测试活动和其他非生产事件类型。 |
| API Key | 可来自 `.env` 或界面保存的 `model-settings.json`；只在服务端使用。设置接口和 `/api/health` 都不返回 Key；`/api/health` 不返回 Base URL，模型设置页为编辑需要会显示配置来源和当前 API 地址。Key 不进入客户端存储、报告或日志。 |
| 模型设置接口 | 仅提供 `GET/PUT/DELETE /api/model-settings` 和 `POST /api/model-settings/test`；响应设置 `Cache-Control: no-store`，不启用 CORS，测试接口要求 JSON 请求体。PUT 在更换地址时拒绝沿用旧 Key。 |
| 提示词控制 | 只提供当前活动提示词的查看、保存、恢复默认和回滚；不支持新建提示词 ID/版本或任意文件名；`prompt-settings.json` 使用原子写入和串行化，损坏时回退默认并显示 warning；响应设置 `Cache-Control: no-store`。提示词覆盖只改变系统指令文本，不改变输入作为独立 JSON 用户消息的方式，也不能绕过输出结构校验、评分标准匹配、Markdown 清洗和参考要点边界。提示词内容和历史留在本机，不进入日志或课程导出。 |
| 模型错误 | 模型服务错误映射为固定错误码和用户可读消息；不向浏览器透传供应商原始响应、请求体或堆栈。 |
| 模型输出 | 模型输出按不可信内容处理：React 默认转义，讲解、微课和示例 Markdown 使用允许列表清洗；关键词表、任务定义、设计文档评审字段由共享 schema 校验长度和结构，作为纯文本展示和导出；不提供工具执行、Shell、文件写入或外部脚本执行入口。 |
| Markdown | 服务端使用 `sanitize-html` 的允许列表，移除脚本、iframe、事件属性、危险协议和图片等；客户端只渲染服务端已清洗或完成的 HTML，流式阶段按文本渲染。 |
| 参考要点 | 自检和设计文档任务的 `referencePoints` 只在服务端保存，作答/提交前不会通过课程详情、题目、任务定义接口或客户端 schema 暴露；提交后才进入服务端评审流程。自检评审在作答后的结果中附带 AI 生成的参考作答（`referenceAnswer`），它可能包含参考要点表达的知识点；作答前不会返回参考作答或参考要点字段。自检和任务来源的针对性微课都不接收隐藏参考要点：自检只使用公开的评审反馈、计划和当前单元内容，任务只使用任务公开字段、本次提交、该条评审和当前单元讲解；示例只使用任务公开字段和当前讲解，不接收隐藏参考要点或用户提交；关键词表只使用大纲和最新讲解，不接收参考要点、用户答案或对话历史。 |
| 输出内容 | 自检反馈（含参考作答）、任务评审、针对性微课、示例和关键词表标记为 AI 生成的学习辅助材料，不作为客观验证；验证没有生产 API 或页面。任务评审响应以 `assessment: "feedback"` 标注，不冒充客观验证。 |
| 响应头 | 设置 `X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 和 CSP；CSP 限制脚本、连接、表单提交、对象和框架来源。 |
| 运行配置 | `.env` / `.env.*`（`.env.example` 除外）、`data/`（包括 `model-settings.json`）、`dist/`、`coverage/`、`eval/reports/`、`.promptfoo/` 等运行产物被 `.gitignore` 忽略。 |
| 提示词评测 | 评测使用固定合成场景；默认测试使用假 `TutorAI`/假模型 runner，不访问真实模型；报告被忽略且不进入生产构建。 |

## 依赖审计

2026-12-15 在 Node 24.13.1 上运行：

```bash
npm audit --omit=dev --registry=https://registry.npmjs.org
```

生产依赖结果为 **0 个已知漏洞**。此前对 `zod@3.25.76` 的审计发现高严重度公告（[GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)），已升级到修复版本 `zod@4.6.7` 并通过完整测试。

同日完整审计（包含开发依赖）报告 35 条公告：17 moderate、11 high、7 critical，主要集中在 Promptfoo、Vitest 及其传递依赖。它们不在生产构建产物或运行路径中，但会影响开发机上的测试/评测工具。Promptfoo 固定为 `0.120.15` 是为了保持项目声明的 Node 22+ 兼容范围；更高版本要求更新的 Node。升级这些工具需要单独安排兼容性验证。

开发依赖的安全边界：

- 不要把不可信的仓库、脚本或评测输入放到已安装这些开发工具的同一开发机环境中运行。
- `npm run eval:prompts` 只使用仓库内的合成场景和用户配置的模型；不要把真实用户数据加入评测。
- 若在共享开发机或 CI 中运行，请使用隔离环境，并单独评估开发依赖公告。

## 已知限制

- 没有账号、认证、授权、速率限制或审计日志；请只在本机单用户使用。
- 本地课程、`.env` 和 `model-settings.json` 没有静态加密；模型设置文件中的 API Key 是明文，依赖操作系统文件权限保护。Unix 上写入时使用 `0600`，Windows 上由系统 ACL 决定。
- 模型服务接收用户主动触发的课程和对话内容，详见 [privacy.md](privacy.md)。
- `TUTOR_BASE_URL` 是用户配置的远程地址；只应指向信任的服务，远程服务应使用 HTTPS。不要把服务端配置成自动访问不可信地址。
- v1 不对提示词注入提供额外运行时隔离；模型输出只作为课程内容展示，不执行工具或命令。
- 生产依赖审计结果为 0 表示没有当时已知的生产依赖公告，不代表不存在未知漏洞；发布前应重新运行审计。

## 验证位置

- 安全响应头、CORS 和请求体限制：`test/server/app.test.ts`
- Markdown 清洗与边界：`test/server/markdown.test.ts`、`test/web/markdown-boundary.test.ts`
- 模型错误映射、鉴权、限流、超时、断网：`test/server/http-errors.test.ts`、`test/server/ai-sdk-model-runner.test.ts`
- 取消和断连：`test/server/explanation-api.test.ts`、`test/web/learning.test.tsx`
- 参考要点作答前隐藏和参考作答：`test/server/check-api.test.ts`、`test/server/check-service.test.ts`、`test/server/rubric-reviewer.test.ts`、`test/server/export-markdown.test.ts`、`test/shared/learning.test.ts`
- 设计文档任务输入/评审边界、参考要点隐藏和失败不落盘：`test/server/task-service.test.ts`、`test/server/task-api.test.ts`、`test/server/task-reviewer.test.ts`、`test/server/projection.test.ts`、`test/shared/learning.test.ts`
- 针对性微课输入边界、锁、失败不落盘和接口校验：`test/server/focus-lesson.test.ts`、`test/server/focus-lesson-api.test.ts`、`test/server/ai-focus-lesson.test.ts`
- 示例学习输入边界、隐藏参考要点不进输入/输出、锁、失败不落盘、接口、前端和导出：`test/server/example-service.test.ts`、`test/server/example-api.test.ts`、`test/server/ai-example.test.ts`、`test/web/example.test.tsx`、`test/server/export-markdown.test.ts`
- 提示词控制的契约、存储、服务、运行时解析、接口和前端：`test/shared/prompt-settings.test.ts`、`test/server/prompt-settings-store.test.ts`、`test/server/prompt-settings-service.test.ts`、`test/server/prompt-override-runtime.test.ts`、`test/server/prompt-settings-api.test.ts`、`test/web/prompts.test.tsx`
- 关键词表 schema、输入边界、来源指纹、锁、幂等、创建时自动生成、失败不落盘、接口和前端：`test/shared/glossary.test.ts`、`test/server/glossary.test.ts`、`test/server/course-service.test.ts`、`test/server/glossary-api.test.ts`、`test/server/ai-glossary.test.ts`、`test/web/glossary.test.tsx`
- 路径与存储限制：`test/server/store.test.ts`
- 提示词评测和 Key 不进入报告：`test/server/prompt-evaluation.test.ts`
- 模型设置存储、Key 与运行时切换：`test/server/model-settings-store.test.ts`、`test/server/model-settings-service.test.ts`
- 模型设置接口、无 CORS/`no-store`、测试连接和前端设置页：`test/server/model-settings-api.test.ts`、`test/web/settings.test.tsx`
