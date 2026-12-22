# 提示词目录

这里的文件是运行时加载的静态提示词指令，不包含动态课程数据。动态内容由 AI 层以独立消息组装，不能拼进这些指令文件。

## 布局

```
prompts/
  manifest.json
  <promptId>/<version>/*.md
```

- `<promptId>` 示例：`outline`、`explain`、`check.define`、`check.review`、`chat`、`focus.lesson`、`task.focus.lesson`、`glossary`、`task.define`、`task.review`、`example`、`job.analyze`。
- `<version>` 示例：`1`。
- 每个版本目录直接放 `.md` 文件；文件是自包含的静态指令，不再嵌套目录。
- `manifest.json` 记录每个提示词版本的文件名与 SHA-256。修改提示词文件或新增版本后运行：

```bash
npm run prompts:manifest
```

- 加载器在创建 registry 时校验全部文件哈希；不一致会失败，不会被静默放过。
- 发布后不要原地修改某个版本；要改提示词就增加新版本，记录在新版本的生成元数据中。
- 界面的“提示词”页可以在 `TUTOR_DATA_DIR/prompt-settings.json` 保存全局自定义版本和历史，不会修改本目录的默认文件或 `manifest.json`；修改默认提示词仍需按上面的版本流程进行。
- P4 建立了基础设施；P5–P8 已加入 `outline`、`explain`、`chat`、`check.define`、`check.review` 的正式提示词版本 `1`。`check.define` 的 `referencePoints` 只在服务端保存和用于评审。`check.review@2` 增加逐条学习计划；`check.review@3` 增加作答后的参考作答（`referenceAnswer`），`check.review@1` 和 `check.review@2` 作为旧版本保留。`focus.lesson@1` 为针对性微课生成补强或延伸内容，不直接接收隐藏参考要点。`task.focus.lesson@1` 根据设计文档任务的评审反馈和学习计划生成针对性微课，只接收任务公开字段、当前提交、该条评审和当前单元讲解，不接收隐藏参考要点。`glossary@1` 根据课程大纲和最新单元讲解整理课程级关键词表，不接收隐藏参考要点、用户答案或对话历史。`task.define@1` 生成设计文档任务，`task.review@1` 按公开标准评审设计文档并给出逐条修改计划；两者的 `referencePoints` 只保存在服务端。`example@1` 围绕任务公开字段和当前单元讲解生成对照示例（完整示例、推理过程、常见错误、对照评分标准），不接收隐藏参考要点或用户提交。`job.analyze@1` 从手动粘贴的岗位描述中提炼问题、学习目标和原文证据，JD 被视为不可信资料；`repair.md` 只在程序校验失败时使用。
- 修改或新增提示词版本后，按 [提示词评测](../docs/prompt-evaluation.md) 运行固定场景评测并人工复核；报告写入被忽略的 `eval/reports/`，不提交。

格式、版本和生成元数据的更多说明见 [docs/extensions.md](../docs/extensions.md)。
