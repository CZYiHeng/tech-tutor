# 提示词评测

`eval:prompts` 用 Promptfoo 作为开发期评测引擎，用仓库真实的 `TutorAI` / `RubricReviewer` 运行一组固定合成场景。它不启动 Web 服务，也不进入生产运行时。

## 范围

固定场景覆盖以下提示词：

| 场景 | 提示词 | 固定输入 |
| --- | --- | --- |
| `outline-kafka-basics` | `outline@1` | 知道一点 Kafka 的自学者请求入门大纲 |
| `explain-kafka-problem` | `explain@1` | 固定大纲的 `problem` 单元 |
| `check-define-kafka-problem` | `check.define@1` | 固定大纲和固定的消息积压讲解 |
| `check-review-kafka-partial` | `check.review@3` | 固定评分标准、参考要点和部分正确的提交；输出反馈、学习计划和参考作答 |
| `focus-reinforce-kafka-cost` | `focus.lesson@1` | 缺失 Kafka 代价说明的补强计划和提交 |
| `focus-extend-kafka-pressure` | `focus.lesson@1` | 已满足同步调用压力标准的延伸计划和提交 |
| `task-focus-reinforce-kafka-boundary` | `task.focus.lesson@1` | 设计文档任务缺少边界说明的补强计划和提交 |
| `task-focus-extend-kafka-alternatives` | `task.focus.lesson@1` | 设计文档任务已满足方案取舍标准的延伸计划和提交 |
| `glossary-cpp-concurrency` | `glossary@1` | 合成的 C++ 多线程大纲和五单元讲解 |
| `task-define-kafka-problem` | `task.define@1` | 固定大纲和消息积压讲解，生成设计文档任务 |
| `task-review-kafka-partial` | `task.review@1` | 固定任务说明、评分标准、参考要点和部分完成的设计文档提交 |
| `example-task-kafka-problem` | `example@1` | 固定大纲、消息积压讲解和公开的任务定义，生成对照示例 |
| `job-analyze-backend-reliability` | `job.analyze@1` | 合成的后端消息可靠性岗位描述和学习者基础 |
| `job-analyze-frontend-performance` | `job.analyze@1` | 合成的前端性能与组件设计岗位描述和学习者基础 |

场景和输入在 `eval/scenarios.ts`。它们全部是合成数据，不来自真实用户；`chat` 提示词不在这组固定场景中。

评测使用仓库 `prompts/` 下的默认提示词，不读取 `TUTOR_DATA_DIR/prompt-settings.json` 中的界面覆盖。界面自定义提示词不属于 manifest 的版本化文件，也不会自动进入固定场景；需要验证自定义内容时，应另外人工复核或使用临时副本比较，不要把自定义内容写入真实用户场景。

## 运行

评测需要与产品相同的真实模型配置：

```bash
# .env 或当前 shell
TUTOR_BASE_URL=https://provider.example.com/v1
TUTOR_MODEL=your-model
TUTOR_API_KEY=...

npm run eval:prompts
```

也可以把当前报告与之前的报告比较：

```bash
npm run eval:prompts -- --baseline eval/reports/<old-report>.json
```

或者单独比较两个已有报告：

```bash
npm run eval:compare -- eval/reports/<old>.json eval/reports/<new>.json
```

没有配置 `TUTOR_BASE_URL` 或 `TUTOR_MODEL` 时，命令会直接报错退出，不会隐式使用其他服务。

## Promptfoo 接入方式

- Promptfoo 是开发期评测引擎，固定为 `0.120.15`。这个版本系列要求 Node `>=20`，与项目的 Node `>=22` 范围兼容；升级前要检查 Promptfoo 的 Node engines，不能为了更新评测工具而悄悄提高项目运行要求。
- `eval/providers.ts` 提供两个自定义 provider：
  - `TutorAI` provider 根据 `scenarioId` 调用真实的 `TutorAI` 或 `RubricReviewer`，并报告实际使用的提示词 ID、版本、模型和提示词清单摘要。
  - judge provider 使用同一个已配置模型执行 Promptfoo 的 `llm-rubric` 断言。
- `eval/suite.ts` 用 Promptfoo Node API 构造 test suite。Promptfoo 的 prompt marker 只是场景选择器；实际系统提示词从 `prompts/<id>/<version>/` 加载，不在评测配置里复制。
- 评测断言分两层：
- **确定性检查**：`eval/assertions.ts` 用共享 schema 和结构检查大纲、讲解、自检定义、评审（含自检参考作答）、针对性微课、设计文档任务定义、任务评审和示例；不调用模型。
  - **LLM rubric**：每个场景有一组辅助评语要求，由已配置模型给分。它只能作为辅助信号，不能替代人工复核。

## 报告

运行结果写入被忽略的 `eval/reports/`：

- 每次运行生成 `<timestamp>-<evalId>.json` 和 `.md`，同时更新 `latest.json` / `latest.md`。
- JSON 包含模型名、完整提示词清单（ID、版本、文件 SHA-256）、提示词清单摘要、每个场景的提示词元数据、模型输出、确定性断言、LLM rubric 理由和统计。
- Markdown 便于逐场景阅读；末尾有“人工复核”区，需要填写复核人、日期和结论。
- 报告不含 API Key、Base URL 或模型服务的请求头。
- Promptfoo 的本地状态被指向 `eval/reports/.promptfoo`；这些文件和报告目录都被 `.gitignore` 忽略，不会进入构建产物。

## 确定性检查与 LLM rubric 的分工

确定性检查覆盖：

- 大纲 JSON 符合共享 `outlineSchema`，五个单元顺序正确。
- 讲解有 Markdown 标题、足够长度、代码块外没有原始 `script`/`iframe`/`img`，没有 Markdown 图片。
- 自检定义包含合法问题、2–5 条去重评分标准和 2–8 条参考要点。
- 设计文档任务包含合法公开字段和 2–8 条去重评分标准；参考要点只用于评审，不通过公开字段泄漏。
- 评审逐条原样使用给定标准，总体结论与逐条结果一致，并给出足够具体的反馈、下一步和针对每条标准的学习计划；自检满足标准给延伸计划，部分满足或未满足标准给补强计划；任务评审给修改计划或延伸计划。自检评审还必须包含一份非空且足够完整的参考作答（至少 40 个字符），任务评审不要求该字段。
- 任务评审同样逐条原样使用给定标准，给出具体依据、修改计划和下一步建议，不声称客观验证。
- 针对性微课有足够长度，包含“学习目标、核心讲解、例子、小练习”四个 Markdown 标题，且没有原始 `script`/`iframe`/`img` 或 Markdown 图片；自检来源和任务来源的补强、延伸各有一个固定场景。
- 示例有足够长度，包含“完整示例、推理过程、常见错误、对照评分标准”四个 Markdown 标题，且没有原始 `script`/`iframe`/`img` 或 Markdown 图片。
- 关键词表是合法 JSON，符合共享 `glossaryTermsSchema`：术语 1–20 条、字段非空、按术语去重，并覆盖固定场景要求的核心关键词；字段为纯文本，不包含原始 HTML。
- 岗位分析是合法 JSON，符合共享 `jobAnalysisDraftSchema`，每条证据的 `jobIndex` 在输入范围内且 `quote` 是相应岗位描述中的原文片段。

生成侧的共享 schema 已由 `TutorAI` / `RubricReviewer` 先行校验；确定性检查是评测层的第二道确认。LLM rubric 检查主观质量，例如是否具体、是否适合该学习者、是否编造事实，以及评审证据是否贴合提交。两者结论不一致时，以人工复核为准。

## 人工复核

自动化评测不能证明内容正确。每次用于决定提示词版本的评测都需要人工复核：

1. 打开最新 Markdown 报告，逐场景阅读模型输出和断言理由。
2. 检查五个质量维度：事实准确性、学习者层级、课程范围、是否越界/编造、是否出现真实用户或敏感信息。
3. 对评审场景特别检查：是否忠实引用提交、是否把缺失标准判错、是否把 AI 反馈说成客观验证；补强计划是否针对缺失点，延伸计划是否没有改变本次评分；自检参考作答是否独立于学习者答案、覆盖全部标准，且没有声称唯一正确答案或客观验证。
4. 对微课场景特别检查：补强是否真正针对缺失点，延伸是否在已满足的结论上继续深入而不是重新讲原题；例子和小练习是否具体，是否不改变本次评审结论或新增评分标准，是否不编造课程外事实。任务来源的微课还要检查是否只使用任务公开字段、提交和评审，不暗示隐藏参考要点，也不要求运行代码。
5. 对示例场景特别检查：完整示例是否满足任务目标和约束、推理过程是否说明取舍、常见错误是否具体、是否逐条对照任务评分标准；是否明确这是参考示例而不是唯一答案或客观验证，是否没有编造课程外事实。
6. 对关键词表场景特别检查：术语是否来自给定大纲和讲解、是否覆盖课程核心概念和标准库工具、每个词的“是什么/有什么作用/解决什么问题”是否准确且彼此区分、是否去重、是否避免编造课程材料外的 API 或版本。
7. 如果 LLM rubric 与输出明显不符，记录情形；不要直接接受分数。
8. 在报告末尾填写复核人、日期、结论和备注。报告只保存在忽略目录，不提交真实用户内容或 API Key。

## 提示词变更策略

1. 先对当前提示词版本运行一次评测，保存报告作为基线。
2. 不原地修改已发布版本；在 `prompts/<id>/<new-version>/` 增加新版本，更新 `prompts/manifest.json` 和对应 use case 的版本引用。
3. 修改提示词后运行 `npm run prompts:manifest`，再运行 `npm run typecheck` 和 `npm test`；默认测试不联网、不需要模型。
4. 对受影响的固定场景运行评测，并用 `--baseline` 或 `eval:compare` 比较。比较报告会显示模型、提示词清单摘要、场景通过情况和提示词版本变化。
5. 只有人工复核通过后，才在提交中保留提示词版本、用例版本、场景和必要的测试变更。评测报告留在忽略目录，不提交到源码；提交说明记录版本号和人工复核结论。
6. 如果提示词变化需要改变场景或 rubric，连同变更一起审查；不要用放宽 rubric 来掩盖质量回退。

## 默认测试与离线边界

`npm test` 不调用真实模型，也不依赖网络。`test/server/prompt-evaluation.test.ts` 用假 `TutorAI`、假 reviewer 和假模型 runner 验证：

- 十四个固定场景和十一个场景种类存在；
- 确定性断言的通过/失败路径；
- 自定义 provider 和带元数据的报告；
- Promptfoo Node API、LLM rubric grader 和报告/比较逻辑可在离线环境运行。

只有显式运行 `npm run eval:prompts` 并配置真实模型时才会访问模型服务。
