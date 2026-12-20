import express from "express";
import {
  promptIdSchema,
  promptRollbackInputSchema,
  promptSettingResponseSchema,
  promptSettingsListResponseSchema,
  promptSettingUpdateSchema,
  promptVersionSchema,
} from "../../shared/index.js";
import type { PromptSettingsService } from "../services/prompt-settings-service.js";

export function createPromptsRouter(
  promptSettings: PromptSettingsService,
): express.Router {
  const router = express.Router();

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  router.get("/", (_req, res) => {
    res.json(promptSettingsListResponseSchema.parse(promptSettings.list()));
  });

  router.get("/:id/:version", (req, res, next) => {
    try {
      const id = promptIdSchema.parse(req.params.id);
      const version = promptVersionSchema.parse(req.params.version);
      res.json(
        promptSettingResponseSchema.parse(promptSettings.get(id, version)),
      );
    } catch (error) {
      next(error);
    }
  });

  router.put("/:id/:version", async (req, res) => {
    const id = promptIdSchema.parse(req.params.id);
    const version = promptVersionSchema.parse(req.params.version);
    const input = promptSettingUpdateSchema.parse(req.body);
    const result = await promptSettings.update(id, version, input);
    res.json(promptSettingResponseSchema.parse(result));
  });

  router.delete("/:id/:version", async (req, res) => {
    const id = promptIdSchema.parse(req.params.id);
    const version = promptVersionSchema.parse(req.params.version);
    const result = await promptSettings.reset(id, version);
    res.json(promptSettingResponseSchema.parse(result));
  });

  router.post("/:id/:version/rollback", async (req, res) => {
    const id = promptIdSchema.parse(req.params.id);
    const version = promptVersionSchema.parse(req.params.version);
    const input = promptRollbackInputSchema.parse(req.body);
    const result = await promptSettings.rollback(id, version, input);
    res.json(promptSettingResponseSchema.parse(result));
  });

  return router;
}
