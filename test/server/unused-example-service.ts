import type { ExampleService } from "../../src/server/services/example-service.js";

export const unusedExampleService: ExampleService = {
  generate: async () => {
    throw new Error("example service should not be called in these tests");
  },
};
