import express from "express";
import {
  modelConnectionTestRequestSchema,
  modelConnectionTestResponseSchema,
  modelSettingsUpdateSchema,
  modelSettingsViewSchema,
} from "../../shared/index.js";
import type { ModelSettingsService } from "../services/model-settings-service.js";
import { createResponseAbortSignal } from "./request-signal.js";

export function createModelSettingsRouter(
  modelSettings: ModelSettingsService,
): express.Router {
  const router = express.Router();

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", (_req, res) => {
    res.json(modelSettingsViewSchema.parse(modelSettings.status()));
  });

  router.put("/", async (req, res) => {
    const input = modelSettingsUpdateSchema.parse(req.body);
    const settings = await modelSettings.update(input);
    res.json(modelSettingsViewSchema.parse(settings));
  });

  router.delete("/", async (_req, res) => {
    const settings = await modelSettings.removeSavedConfig();
    res.json(modelSettingsViewSchema.parse(settings));
  });

  router.post("/test", async (req, res) => {
    modelConnectionTestRequestSchema.parse(req.body);
    await modelSettings.testConnection({
      signal: createResponseAbortSignal(res),
    });
    res.json(modelConnectionTestResponseSchema.parse({ ok: true }));
  });

  return router;
}
