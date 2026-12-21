import "dotenv/config";
import type { ModelSettingsView } from "../shared/index.js";
import {
  createPromptRegistry,
  createStandardModelRuntimeFactory,
} from "./ai/index.js";
import { createApp } from "./app.js";
import { loadConfig, type AppConfig } from "./config.js";
import { createCheckService } from "./services/check-service.js";
import { createCourseService } from "./services/course-service.js";
import { createExampleService } from "./services/example-service.js";
import { createJobPlanService } from "./services/job-plan-service.js";
import { InMemoryGenerationLock } from "./services/generation-lock.js";
import { createLearningService } from "./services/learning-service.js";
import { createModelSettingsService } from "./services/model-settings-service.js";
import { createPromptSettingsService } from "./services/prompt-settings-service.js";
import { createTaskService } from "./services/task-service.js";
import {
  createFileModelSettingsStore,
  createFilePromptSettingsStore,
} from "./settings/index.js";
import { createFileCourseStore, createFileJobPlanStore } from "./store/index.js";

async function main(): Promise<void> {
  let config: AppConfig;
  try {
    config = loadConfig();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
    return;
  }

  let app: ReturnType<typeof createApp>;
  let startupModelSettings: ModelSettingsView | null = null;
  try {
    const prompts = await createPromptRegistry();
    const promptSettings = await createPromptSettingsService({
      baseRegistry: prompts,
      store: createFilePromptSettingsStore(config.dataDir),
    });
    const modelSettings = await createModelSettingsService({
      envModel: config.model,
      store: createFileModelSettingsStore(config.dataDir),
      runtimeFactory: createStandardModelRuntimeFactory(
        promptSettings.promptRegistry,
      ),
    });
    startupModelSettings = modelSettings.status();
    if (startupModelSettings.warning !== null) {
      console.warn("模型设置文件读取异常，已回退到 .env 或未配置状态。");
    }
    const generationLock = new InMemoryGenerationLock();
    const store = createFileCourseStore(config.dataDir);
    const courseService = createCourseService({
      store,
      tutorAI: modelSettings.tutorAI,
      generationLock,
    });
    const learningService = createLearningService({
      store,
      tutorAI: modelSettings.tutorAI,
      generationLock,
    });
    const checkService = createCheckService({
      store,
      tutorAI: modelSettings.tutorAI,
      reviewer: modelSettings.rubricReviewer,
      generationLock,
    });
    const taskService = createTaskService({
      store,
      tutorAI: modelSettings.tutorAI,
      reviewer: modelSettings.taskReviewer,
      generationLock,
    });
    const exampleService = createExampleService({
      store,
      tutorAI: modelSettings.tutorAI,
      generationLock,
    });
    const jobPlanService = createJobPlanService({
      store: createFileJobPlanStore(config.dataDir),
      tutorAI: modelSettings.tutorAI,
      courseService,
      generationLock,
    });
    app = createApp({
      modelSettings,
      courseService,
      learningService,
      checkService,
      taskService,
      exampleService,
      jobPlanService,
      promptSettings,
    });
  } catch (error) {
    console.error("初始化失败：", error instanceof Error ? error.message : error);
    process.exitCode = 1;
    return;
  }

  const server = app.listen(config.port, "127.0.0.1", () => {
    console.log(`TechTutor API: http://127.0.0.1:${config.port}`);
    const model = startupModelSettings;
    if (model?.configured) {
      console.log(
        `模型：${model.model}（${model.source === "ui" ? "界面配置" : ".env"}）`,
      );
    } else {
      console.log(
        "模型尚未配置：可在页面顶部模型状态中进入模型设置，或通过 .env 配置。",
      );
    }
  });

  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      console.error(`端口 ${config.port} 已被占用，请修改 TUTOR_PORT。`);
    } else {
      console.error("服务器启动失败：", error.message);
    }
    process.exitCode = 1;
  });

  const shutdown = (): void => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

void main();
