import express, { type Response } from "express";
import {
  courseResponseSchema,
  courseStateUpdateInputSchema,
  createCourseInputSchema,
  entityIdSchema,
  outlineEditInputSchema,
} from "../../shared/index.js";
import type { CourseService } from "../services/course-service.js";
import { createResponseAbortSignal } from "./request-signal.js";

function courseNotFound(res: Response): void {
  res.status(404).json({
    error: { code: "course_not_found", message: "课程不存在" },
  });
}

export function createCoursesRouter(courseService: CourseService): express.Router {
  const router = express.Router();

  router.get("/", async (_req, res) => {
    const result = await courseService.list();
    res.json({ courses: result.courses, warnings: result.warnings });
  });

  router.post("/", async (req, res) => {
    const input = createCourseInputSchema.parse(req.body);
    const course = await courseService.create(input, {
      signal: createResponseAbortSignal(res),
    });
    res.status(201).json({ course });
  });

  router.get("/:id/export", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const exported = await courseService.exportMarkdown(id);
    if (!exported) {
      courseNotFound(res);
      return;
    }
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${exported.filename}"`,
    );
    res.send(exported.markdown);
  });

  router.get("/:id", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const detail = await courseService.getDetail(id);
    if (!detail) {
      courseNotFound(res);
      return;
    }
    res.json(detail);
  });

  router.patch("/:id/outline", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const input = outlineEditInputSchema.parse(req.body);
    const course = await courseService.updateOutline(id, input);
    if (!course) {
      courseNotFound(res);
      return;
    }
    res.json({ course });
  });

  router.patch("/:id/state", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const input = courseStateUpdateInputSchema.parse(req.body);
    const course = await courseService.updateState(id, input);
    if (!course) {
      courseNotFound(res);
      return;
    }
    res.json(courseResponseSchema.parse({ course }));
  });

  router.delete("/:id", async (req, res) => {
    const id = entityIdSchema.parse(req.params.id);
    const deleted = await courseService.delete(id);
    if (!deleted) {
      courseNotFound(res);
      return;
    }
    res.status(204).send();
  });

  return router;
}
