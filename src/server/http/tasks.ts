import express from "express";
import {
  entityIdSchema,
  taskAttemptInputSchema,
  taskAttemptResponseSchema,
  taskSkipResponseSchema,
  taskSpecResponseSchema,
  unitKindSchema,
} from "../../shared/index.js";
import type { TaskService } from "../services/task-service.js";
import { createResponseAbortSignal } from "./request-signal.js";

export function createTasksRouter(taskService: TaskService): express.Router {
  const router = express.Router();

  router.post("/:id/units/:kind/task", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const unitKind = unitKindSchema.parse(req.params.kind);
    const result = await taskService.define(courseId, unitKind, {
      signal: createResponseAbortSignal(res),
    });

    res
      .status(result.created ? 201 : 200)
      .json(taskSpecResponseSchema.parse({ task: result.task }));
  });

  router.post("/:id/tasks/:taskId/attempts", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const taskId = entityIdSchema.parse(req.params.taskId);
    const input = taskAttemptInputSchema.parse(req.body);
    const result = await taskService.attempt(
      courseId,
      taskId,
      input.submission,
      { signal: createResponseAbortSignal(res) },
    );

    res.status(201).json(
      taskAttemptResponseSchema.parse({
        event: result.event,
        assessment: result.assessment,
      }),
    );
  });

  router.post("/:id/units/:kind/task/skip", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const unitKind = unitKindSchema.parse(req.params.kind);
    const event = await taskService.skip(courseId, unitKind);

    res.status(201).json(taskSkipResponseSchema.parse({ event }));
  });

  return router;
}
