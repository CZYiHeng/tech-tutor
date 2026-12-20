import express from "express";
import { entityIdSchema, unitKindSchema } from "../../shared/index.js";
import type { ExampleService } from "../services/example-service.js";
import { runSseRoute } from "./sse-route.js";

export function createExamplesRouter(
  exampleService: ExampleService,
): express.Router {
  const router = express.Router();

  router.post("/:id/units/:kind/example", async (req, res, next) => {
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
      exampleService.generate(courseId, unitKind, handlers),
    );
  });

  return router;
}
