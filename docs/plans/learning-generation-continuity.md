# 学习页切换单元时保留流式生成

## 现象与根因

在课程学习页的“学习进度”区域切换到另一个单元时，正在生成的讲解或追问会消失。原因是 `LearningContent` 用 `key={selected}` 重建单元区域，`ExplanationPanel` 和 `ChatPanel` 随之卸载；面板内部的 `useTutorStream` 在卸载时中止请求并清空本地流式文本。浏览器断开 SSE 后，服务端按连接断开中止模型调用，未完成内容不会保存。追问请求此前还依赖课程当前的 `currentUnitId`，切换单元可能让后台追问归到错误的单元。

服务端支持在生成中更新学习状态和切换单元（`PATCH /state` 不占用生成锁），问题集中在前端把组件卸载当成取消。

## 目标行为

- 学习页内切换单元时，正在生成的讲解和追问请求继续运行；部分文本、状态和待回答的问题按单元保留在内存中。
- 切换到其他单元后，页面提示哪个单元的讲解或追问正在后台生成，并提供“回到该单元”和“停止生成/停止回答”。
- 回到发起单元时，仍在生成的流继续显示；已经完成的直接显示保存后的内容；失败或取消显示对应状态。
- 流在后台完成时，事件保存到发起单元并更新课程详情缓存，不需要停留或刷新。
- 显式停止仍中止并丢弃未完成内容；失败、空输出和意外断流仍不保存半成品。
- 离开学习页、刷新页面或切换课程仍按现有行为中止当前生成。

## 实现约定

1. **学习页流状态池**：`LearningStreamsProvider` 放在 `LearningContent` 内，以课程 ID 为 key，随学习页挂载和卸载。它用 `explanation:<unit>`、`chat:<unit>` 两个通道保存 `status`、`text`、`error`、`pendingQuestion`、`completionCount`；使用 `runTutorStream` 共享 SSE 终止语义，并以 `useSyncExternalStore` 按通道订阅，delta 不会触发整个页面重渲染。Provider 卸载时中止所有通道并递增 token。
2. **面板接入**：`ExplanationPanel` 和 `ChatPanel` 通过对应通道读取状态并开始/取消；`ChatPanel` 不再持有本地 `pendingQuestion`，输入框根据通道中正在生成或失败保留的问题初始化，成功完成后按完成计数清空。`LearningContent` 把 `applyCompleted` 交给 Provider，后台完成仍能更新课程详情缓存。
3. **后台提示**：`BackgroundStreamNotice` 只订阅“哪些通道在 streaming”的摘要；当前选中单元有流时由面板自身显示，其他单元正在生成时显示后台提示和操作按钮。
4. **追问绑定发起单元**：`POST /api/courses/:id/chat` 的请求体增加可选 `unit`；`LearningService.chat` 使用 `request.unit ?? course.progress.currentUnitId`，并在该单元的讲解、历史、`TutorAI.chat` 输入和 `chat` 事件中使用它。旧客户端省略 `unit` 时保持原行为。
5. **保持不变**：不新增事件类型、提示词、模型调用或数据库结构；示例页和针对性微课页继续使用原有的单页 `useTutorStream`，其卸载即中止的行为不变。同一课程仍只允许一个生成，生成中启动其他生成继续由现有 `generation_in_progress` 错误提示处理。

## 范围外

- 离开学习页、切换课程或刷新后的跨页面后台任务。
- 未发送的输入草稿跨单元保留。
- 自检生成/评审等非流式请求的跨单元 pending 提示（请求本身不会被中止，完成后仍会保存）。
- 生成队列或同一课程并发生成。

## 验证

- 组件测试覆盖切换单元期间讲解/追问不中止、返回后保留流式文本、后台完成更新缓存、从后台提示停止以及取消后问题保留。
- 服务端测试覆盖追问使用显式 `unit`、旧客户端省略 `unit` 的兼容行为和非法 `unit` 拒绝。
- 运行 `npm run typecheck`、完整测试和 `npm run build`。
