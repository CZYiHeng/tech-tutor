import express from "express";
import {
  chatRequestSchema,
  entityIdSchema,
  focusLessonRequestSchema,
  glossaryResponseSchema,
  unitKindSchema,
} from "../../shared/index.js";
import type { LearningService } from "../services/learning-service.js";
import { createResponseAbortSignal } from "./request-signal.js";
import { runSseRoute } from "./sse-route.js";

export function createLearningRouter(
  learningService: LearningService,
): express.Router {
  const router = express.Router();

  router.post("/:id/units/:kind/explanation", async (req, res, next) => {
    let courseId;
    let unitKind;
    try {
      courseId = entityIdSchema.parse(req.params.id);
      unitKind = unitKindSchema.parse(req.params.kind);
    } catch (error) {
      next(error);
      return;
    }

    await runSseRoute(res, next, (handlers) =>
      learningService.explain(courseId, unitKind, handlers),
    );
  });

  router.post("/:id/chat", async (req, res, next) => {
    let courseId;
    let input;
    try {
      courseId = entityIdSchema.parse(req.params.id);
      input = chatRequestSchema.parse(req.body);
    } catch (error) {
      next(error);
      return;
    }

    await runSseRoute(res, next, (handlers) =>
      learningService.chat(courseId, input, handlers),
    );
  });

  router.post("/:id/focus-lessons", async (req, res, next) => {
    let courseId;
    let input;
    try {
      courseId = entityIdSchema.parse(req.params.id);
      input = focusLessonRequestSchema.parse(req.body);
    } catch (error) {
      next(error);
      return;
    }

    await runSseRoute(res, next, (handlers) =>
      learningService.focusLesson(courseId, input, handlers),
    );
  });

  router.post("/:id/glossary", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const result = await learningService.glossary(courseId, {
      signal: createResponseAbortSignal(res),
    });
    res
      .status(result.created ? 201 : 200)
      .json(glossaryResponseSchema.parse({ event: result.event }));
  });

  router.put("/:id/glossary", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const result = await learningService.glossary(courseId, {
      regenerate: true,
      signal: createResponseAbortSignal(res),
    });
    res
      .status(200)
      .json(glossaryResponseSchema.parse({ event: result.event }));
  });

  return router;
}
