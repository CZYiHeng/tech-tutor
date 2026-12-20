import type { CheckService } from "../../src/server/services/check-service.js";

export const unusedCheckService: CheckService = {
  define: async () => {
    throw new Error("check service should not be called in these tests");
  },
  attempt: async () => {
    throw new Error("check service should not be called in these tests");
  },
  skip: async () => {
    throw new Error("check service should not be called in these tests");
  },
};
