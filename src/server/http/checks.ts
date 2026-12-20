import express from "express";
import {
  checkAttemptInputSchema,
  checkAttemptResponseSchema,
  checkQuestionResponseSchema,
  checkSkipResponseSchema,
  entityIdSchema,
  unitKindSchema,
} from "../../shared/index.js";
import type { CheckService } from "../services/check-service.js";
import { createResponseAbortSignal } from "./request-signal.js";

export function createChecksRouter(checkService: CheckService): express.Router {
  const router = express.Router();

  router.post("/:id/units/:kind/check", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const unitKind = unitKindSchema.parse(req.params.kind);
    const result = await checkService.define(courseId, unitKind, {
      signal: createResponseAbortSignal(res),
    });

    res
      .status(result.created ? 201 : 200)
      .json(checkQuestionResponseSchema.parse({ check: result.check }));
  });

  router.post("/:id/checks/:checkId/attempts", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const checkId = entityIdSchema.parse(req.params.checkId);
    const input = checkAttemptInputSchema.parse(req.body);
    const result = await checkService.attempt(
      courseId,
      checkId,
      input.submission,
      { signal: createResponseAbortSignal(res) },
    );

    res
      .status(201)
      .json(
        checkAttemptResponseSchema.parse({
          event: result.event,
          assessment: result.assessment,
        }),
      );
  });

  router.post("/:id/units/:kind/skip", async (req, res) => {
    const courseId = entityIdSchema.parse(req.params.id);
    const unitKind = unitKindSchema.parse(req.params.kind);
    const event = await checkService.skip(courseId, unitKind);

    res.status(201).json(checkSkipResponseSchema.parse({ event }));
  });

  return router;
}
