import type { PromptSettingsService } from "../../src/server/services/prompt-settings-service.js";

const notCalled = async (): Promise<never> => {
  throw new Error("prompt settings service should not be called in these tests");
};

export const unusedPromptSettingsService: PromptSettingsService = {
  promptRegistry: {
    get: () => {
      throw new Error(
        "prompt settings registry should not be called in these tests",
      );
    },
    list: () => [],
  },
  list: () => {
    throw new Error("prompt settings service should not be called in these tests");
  },
  get: () => {
    throw new Error("prompt settings service should not be called in these tests");
  },
  update: notCalled,
  reset: notCalled,
  rollback: notCalled,
};
