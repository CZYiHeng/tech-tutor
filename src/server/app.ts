import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, {
  type ErrorRequestHandler,
  type RequestHandler,
} from "express";
import { healthResponseSchema } from "../shared/index.js";
import { createCoursesRouter } from "./http/courses.js";
import { createChecksRouter } from "./http/checks.js";
import { mapError } from "./http/errors.js";
import { createExamplesRouter } from "./http/examples.js";
import { createJobPlansRouter } from "./http/job-plans.js";
import { createLearningRouter } from "./http/learning.js";
import { createModelSettingsRouter } from "./http/model-settings.js";
import { createPromptsRouter } from "./http/prompts.js";
import { createTasksRouter } from "./http/tasks.js";
import type { CourseService } from "./services/course-service.js";
import type { CheckService } from "./services/check-service.js";
import type { ExampleService } from "./services/example-service.js";
import type { JobPlanService } from "./services/job-plan-service.js";
import type { LearningService } from "./services/learning-service.js";
import type { ModelSettingsService } from "./services/model-settings-service.js";
import type { PromptSettingsService } from "./services/prompt-settings-service.js";
import type { TaskService } from "./services/task-service.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const defaultWebDistDir = path.join(projectRoot, "dist", "web");

export interface AppOptions {
  modelSettings: ModelSettingsService;
  courseService: CourseService;
  learningService: LearningService;
  checkService: CheckService;
  taskService: TaskService;
  exampleService: ExampleService;
  jobPlanService: JobPlanService;
  promptSettings: PromptSettingsService;
  webDistDir?: string;
}

const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
  );
  next();
};

function isApiPath(requestPath: string): boolean {
  return requestPath === "/api" || requestPath.startsWith("/api/");
}

export function createApp({
  modelSettings,
  courseService,
  learningService,
  checkService,
  taskService,
  exampleService,
  jobPlanService,
  promptSettings,
  webDistDir = defaultWebDistDir,
}: AppOptions): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(express.json({ limit: "64kb" }));

  app.get("/api/health", (_req, res) => {
    const model = modelSettings.status();
    res.json(
      healthResponseSchema.parse({
        status: "ok",
        configured: model.configured,
        model: model.configured ? model.model : null,
      }),
    );
  });

  app.use("/api/model-settings", createModelSettingsRouter(modelSettings));
  app.use("/api/prompts", createPromptsRouter(promptSettings));
  app.use("/api/courses", createCoursesRouter(courseService));
  app.use("/api/courses", createLearningRouter(learningService));
  app.use("/api/courses", createChecksRouter(checkService));
  app.use("/api/courses", createTasksRouter(taskService));
  app.use("/api/courses", createExamplesRouter(exampleService));
  app.use("/api/job-plans", createJobPlansRouter(jobPlanService));

  app.use("/api", (_req, res) => {
    res.status(404).json({
      error: { code: "not_found", message: "API 路径不存在" },
    });
  });

  const indexFile = path.join(webDistDir, "index.html");
  if (existsSync(indexFile)) {
    app.use(express.static(webDistDir));
    app.use((req, res, next) => {
      if (req.method === "GET" && !isApiPath(req.path) && req.accepts("html")) {
        res.sendFile(indexFile);
        return;
      }
      next();
    });
  }

  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    const payload = mapError(error);
    res.status(payload.status).json({
      error: { code: payload.code, message: payload.message },
    });
  };
  app.use(errorHandler);

  return app;
}
