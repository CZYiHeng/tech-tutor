# 自检评审附带参考作答

## 需求与范围

自检提交后，AI 按评分标准给出的反馈需要同时带一份标准答案，供学习者作答后对照。实现为自检评审结果的新字段，不新增页面、接口或事件类型。

- 做：`check.review@3`、`ReviewResult.referenceAnswer`、自检反馈界面、Markdown 导出、固定评测、测试和文档。
- 不做：设计文档任务评审的标准答案（任务已有“示例学习”）、独立的参考作答生成入口、客观验证、数据库迁移。

## 契约与数据流

- `ReviewResult.referenceAnswer` 为可选字符串（最多 8,000 字符），用于兼容没有该字段的旧评审事件。
- 新的自检评审输出使用 `checkReviewResultSchema`：逐条 `learningPlan` 和 `referenceAnswer` 都必填；缺少或不合 schema 时评审失败，不保存尝试。
- 参考作答保存在现有 `check.attempt.data.review` 中，不新增事件；不改变尝试次数、自检状态、完成状态、进度和任务评审。
- 作答前仍使用 `CheckQuestion`，不返回 `referencePoints` 或 `referenceAnswer`；作答后的 AI 参考作答可能包含参考要点表达的知识点，这是本功能的设计边界。

## 提示词与模型输入

- 新增 `prompts/check.review/3/system.md`；`check.review@1`、`@2` 保留。
- 输入不变：`question`、`criteria`、`referencePoints`、`submission`，不额外发送单元讲解。
- 参考作答必须依据题目、公开标准和参考要点独立生成，覆盖全部标准；不得照抄或依赖学习者答案，不得编造事实，不得声称唯一正确答案或客观验证。
- 同一次评审调用同时返回逐条反馈、学习计划和参考作答；不增加模型调用次数，但每次提交会增加输出长度。

## 界面与导出

- `SelfCheckPanel` 在总体反馈/下一步之后、针对性学习计划之前显示“参考作答”区块，并标注它是 AI 根据题目、评分标准和参考要点生成，不是唯一正确答案，也不是客观验证。
- 没有 `referenceAnswer` 的旧评审记录不显示该区块；任务评审界面保持现状。
- Markdown 导出在对应自检尝试下输出参考作答和相同的 AI 标注，不输出 `referencePoints` 字段。

## 兼容性与风险

- `check.review@2` 的界面自定义版本不再位于活动提示词目录；用户如仍需自定义，应在 `check.review@3` 上重新保存。这是既有的提示词版本策略。
- 参考作答与反馈同一次生成，字段缺失或超长会使该次尝试整体失败（不保存半成品，可重试）。
- 参考作答同样由 AI 生成，可能出错；保留“不是唯一正确答案/不是客观验证”的提示，不升级为客观验证。
- 真实模型评测和人工复核仍按 `docs/prompt-evaluation.md` 执行，不发送真实用户数据。

## 验证

- 自动化：`npm run prompts:manifest`、`npm run typecheck`、完整测试、`npm run build`。
- 固定评测：`check-review-kafka-partial` 场景校验 `referenceAnswer` 是否存在且足够完整。
- 回归重点：作答前不泄露参考要点；旧评审事件仍可读取、展示和导出；任务评审不要求参考作答；进度和尝试次数不变。
