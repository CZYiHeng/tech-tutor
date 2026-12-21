// @vitest-environment jsdom

import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { screen, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import "./setup.js";
import { renderApp } from "./render-app.js";
import {
  JOB_DESCRIPTION_SAMPLE,
  makeCourse,
  makeDetailResponse,
  makeJobPlan,
  makeJobPlanListResponse,
  makeListResponse,
} from "./fixtures.js";

const API = "http://localhost:3000";
const MODEL = "demo-model";
const server = setupServer();

configure({ asyncUtilTimeout: 5000 });

function healthHandler(configured = true) {
  return http.get(`${API}/api/health`, () =>
    HttpResponse.json({
      status: "ok",
      configured,
      model: configured ? MODEL : null,
    }),
  );
}

function coursesHandler(courses = [] as ReturnType<typeof makeCourse>[]) {
  return http.get(`${API}/api/courses`, () =>
    HttpResponse.json(makeListResponse(courses)),
  );
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  server.use(
    healthHandler(),
    coursesHandler(),
    http.get(`${API}/api/job-plans`, () =>
      HttpResponse.json(makeJobPlanListResponse([])),
    ),
  );
});

describe("job plan pages", () => {
  it("lists job plans and supports adding and removing JD fields", async () => {
    const plan = makeJobPlan();
    server.use(
      http.get(`${API}/api/job-plans`, () =>
        HttpResponse.json(makeJobPlanListResponse([plan])),
      ),
    );
    const { user } = renderApp({ route: "/jobs" });

    expect(
      await screen.findByRole("heading", {
        name: "后端开发工程师（消息方向）",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /查看问题/ })).toHaveAttribute(
      "href",
      `/jobs/${plan.id}`,
    );

    await user.click(screen.getByRole("button", { name: "添加岗位描述" }));
    expect(screen.getByLabelText("岗位描述 2")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "删除岗位描述 2" }),
    );
    expect(screen.queryByLabelText("岗位描述 2")).not.toBeInTheDocument();

    for (let index = 0; index < 4; index += 1) {
      await user.click(screen.getByRole("button", { name: "添加岗位描述" }));
    }
    expect(screen.getByLabelText("岗位描述 5")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "添加岗位描述" }),
    ).toBeDisabled();
  });

  it("creates a plan from pasted JDs and navigates to its detail", async () => {
    const plan = makeJobPlan();
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/api/job-plans`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ plan }, { status: 201 });
      }),
      http.get(`${API}/api/job-plans/${plan.id}`, () =>
        HttpResponse.json({ plan }),
      ),
    );
    const { user } = renderApp({ route: "/jobs" });
    await screen.findByText("还没有岗位学习计划");

    await user.type(screen.getByLabelText("岗位描述 1"), JOB_DESCRIPTION_SAMPLE);
    await user.click(screen.getByRole("button", { name: /分析岗位描述/ }));

    expect(
      await screen.findByRole("heading", {
        name: "后端开发工程师（消息方向）",
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent(`/jobs/${plan.id}`);
    expect(bodies).toEqual([
      {
        jobDescriptions: [JOB_DESCRIPTION_SAMPLE],
        level: "beginner",
      },
    ]);
  });

  it("validates empty JDs without posting", async () => {
    const posts: unknown[] = [];
    server.use(
      http.post(`${API}/api/job-plans`, async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json({ plan: makeJobPlan() }, { status: 201 });
      }),
    );
    const { user } = renderApp({ route: "/jobs" });
    await screen.findByText("还没有岗位学习计划");

    await user.click(screen.getByRole("button", { name: /分析岗位描述/ }));

    expect(await screen.findByText("岗位描述不能为空")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
  });

  it("shows the model-not-configured state", async () => {
    server.use(healthHandler(false));
    renderApp({ route: "/jobs" });

    expect(
      await screen.findByText("模型配置完成后才能分析岗位描述。"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /分析岗位描述/ }),
    ).toBeDisabled();
  });

  it("retries the job plan list after a loading failure", async () => {
    const plan = makeJobPlan();
    let attempts = 0;
    server.use(
      http.get(`${API}/api/job-plans`, () => {
        attempts += 1;
        if (attempts === 1) {
          return HttpResponse.json(
            { error: { code: "internal_error", message: "服务器内部错误" } },
            { status: 500 },
          );
        }
        return HttpResponse.json(makeJobPlanListResponse([plan]));
      }),
    );
    const { user } = renderApp({ route: "/jobs" });

    expect(await screen.findByText("岗位计划加载失败")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));

    expect(
      await screen.findByRole("heading", {
        name: "后端开发工程师（消息方向）",
      }),
    ).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("shows problems, evidence and a linked course on the detail page", async () => {
    const course = makeCourse("course-job-0001");
    const plan = makeJobPlan("job-plan-web-0002", {
      courseLinks: [
        {
          problemId: "job-problem-web-0001",
          courseId: course.id,
          createdAt: "2026-12-20T00:00:00.000Z",
        },
      ],
    });
    server.use(
      coursesHandler([course]),
      http.get(`${API}/api/job-plans/${plan.id}`, () =>
        HttpResponse.json({ plan }),
      ),
    );
    renderApp({ route: `/jobs/${plan.id}` });

    expect(
      await screen.findByRole("heading", {
        name: "后端开发工程师（消息方向）",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "保证消息不丢失并处理重复消费" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("负责消息系统可靠性，处理消息积压与重复消费。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /继续学习/ })).toHaveAttribute(
      "href",
      `/courses/${course.id}/outline`,
    );
  });

  it("marks a linked course as deleted and allows creating a new one", async () => {
    const plan = makeJobPlan("job-plan-web-0003", {
      courseLinks: [
        {
          problemId: "job-problem-web-0001",
          courseId: "course-deleted-0001",
          createdAt: "2026-12-20T00:00:00.000Z",
        },
      ],
    });
    server.use(
      http.get(`${API}/api/job-plans/${plan.id}`, () =>
        HttpResponse.json({ plan }),
      ),
    );
    renderApp({ route: `/jobs/${plan.id}` });

    expect(
      await screen.findByText("关联课程已删除，可重新生成。"),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: /生成课程/ }).length,
    ).toBeGreaterThan(0);
  });

  it("generates a course from a problem and opens its outline", async () => {
    const course = makeCourse("course-created-by-job-0001");
    const plan = makeJobPlan("job-plan-web-0004");
    const updatedPlan = makeJobPlan(plan.id, {
      courseLinks: [
        {
          problemId: "job-problem-web-0001",
          courseId: course.id,
          createdAt: "2026-12-20T00:00:00.000Z",
        },
      ],
    });
    const courseRequests: string[] = [];
    server.use(
      http.get(`${API}/api/job-plans/${plan.id}`, () =>
        HttpResponse.json({ plan }),
      ),
      http.post(
        `${API}/api/job-plans/${plan.id}/problems/:problemId/course`,
        ({ request }) => {
          courseRequests.push(request.url);
          return HttpResponse.json(
            { plan: updatedPlan, course },
            { status: 201 },
          );
        },
      ),
      http.get(`${API}/api/courses/${course.id}`, () =>
        HttpResponse.json(makeDetailResponse(course)),
      ),
    );
    const { user } = renderApp({ route: `/jobs/${plan.id}` });

    await screen.findByRole("heading", {
      name: "保证消息不丢失并处理重复消费",
    });
    await user.click(screen.getAllByRole("button", { name: "生成课程" })[0]!);

    expect(await screen.findByText("课程创建成功")).toBeInTheDocument();
    expect(courseRequests).toEqual([
      expect.stringContaining(
        `/api/job-plans/${plan.id}/problems/job-problem-web-0001/course`,
      ),
    ]);
  });

  it("confirms and deletes a job plan without deleting courses", async () => {
    const plan = makeJobPlan();
    let deleted = false;
    server.use(
      http.get(`${API}/api/job-plans`, () =>
        HttpResponse.json(
          makeJobPlanListResponse(deleted ? [] : [plan]),
        ),
      ),
      http.delete(`${API}/api/job-plans/${plan.id}`, () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = renderApp({ route: "/jobs" });
    await screen.findByRole("heading", {
      name: "后端开发工程师（消息方向）",
    });

    await user.click(screen.getByRole("button", { name: "删除" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("删除《后端开发工程师（消息方向）》？"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/不会删除已生成的课程/),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "确认删除" }),
    );

    expect(await screen.findByText("还没有岗位学习计划")).toBeInTheDocument();
    expect(deleted).toBe(true);
  });

  it("shows a not-found message for a missing job plan", async () => {
    server.use(
      http.get(`${API}/api/job-plans/job-plan-missing-0001`, () =>
        HttpResponse.json(
          {
            error: {
              code: "job_plan_not_found",
              message: "岗位学习计划不存在",
            },
          },
          { status: 404 },
        ),
      ),
    );

    renderApp({ route: "/jobs/job-plan-missing-0001" });

    expect(
      await screen.findByRole("heading", { name: "岗位学习计划不存在" }),
    ).toBeInTheDocument();
  });
});
