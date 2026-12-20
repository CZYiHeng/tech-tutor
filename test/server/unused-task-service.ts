import type { TaskService } from "../../src/server/services/task-service.js";

export const unusedTaskService: TaskService = {
  define: async () => {
    throw new Error("task service should not be called in these tests");
  },
  attempt: async () => {
    throw new Error("task service should not be called in these tests");
  },
  skip: async () => {
    throw new Error("task service should not be called in these tests");
  },
};
