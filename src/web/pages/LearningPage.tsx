import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CircleAlert, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import type {
  ClientLearningEvent,
  CourseDetailResponse,
  UnitKind,
} from "../../shared/index.js";
import { getErrorMessage } from "../api/client.js";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "../components/ui/alert.js";
import { Button } from "../components/ui/button.js";
import {
  Card,
  CardContent,
  CardHeader,
} from "../components/ui/card.js";
import { Skeleton } from "../components/ui/skeleton.js";
import { CourseErrorCard } from "../features/courses/CourseErrorCard.js";
import {
  courseKeys,
  useCourseDetail,
  useUpdateState,
} from "../features/courses/hooks.js";
import { courseLearnPath } from "../features/courses/paths.js";
import { ExampleEntry } from "../features/examples/ExampleEntry.js";
import { BackgroundStreamNotice } from "../features/learning/BackgroundStreamNotice.js";
import { ChatPanel } from "../features/learning/ChatPanel.js";
import { ExplanationPanel } from "../features/learning/ExplanationPanel.js";
import { LearningStreamsProvider } from "../features/learning/LearningStreams.js";
import {
  SelfCheckPanel,
  type SelfCheckPanelHandle,
} from "../features/learning/SelfCheckPanel.js";
import { UnitCompletionControl } from "../features/learning/UnitCompletionControl.js";
import { UnitSidebar } from "../features/learning/UnitSidebar.js";
import { TaskEntry } from "../features/tasks/TaskEntry.js";
import type { DoneStreamPayload } from "../features/learning/useTutorStream.js";
import {
  UNIT_KIND_LABELS,
  isUnitKind,
  sectionTitle,
} from "../lib/labels.js";

type ExplanationEvent = Extract<ClientLearningEvent, { type: "explanation" }>;
type ChatEvent = Extract<ClientLearningEvent, { type: "chat" }>;

export function LearningPage() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? "";
  const detail = useCourseDetail(id);

  return (
    <div className="space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        返回课程列表
      </Link>

      {detail.isPending ? <LearningLoading /> : null}

      {detail.isError ? (
        <CourseErrorCard
          error={detail.error}
          isFetching={detail.isFetching}
          onRetry={() => {
            void detail.refetch();
          }}
        />
      ) : null}

      {detail.data ? <LearningContent detail={detail.data} /> : null}
    </div>
  );
}

function LearningLoading() {
  return (
    <div className="space-y-4">
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        正在加载学习页…
      </p>
      <div className="grid gap-8 lg:grid-cols-[15.75rem_minmax(0,1fr)] lg:gap-14">
        <div className="space-y-4" aria-hidden="true">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-1 w-full" />
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
        <div className="space-y-4" aria-hidden="true">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Card>
            <CardHeader className="space-y-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-24" />
              <Skeleton className="h-4 w-full" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-36 w-full" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="space-y-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-4 w-full" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function LearningContent({ detail }: { readonly detail: CourseDetailResponse }) {
  const { course, activities, rendered } = detail;
  const id = course.id;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateState = useUpdateState(id);
  const updateStateRef = useRef(updateState.mutateAsync);
  updateStateRef.current = updateState.mutateAsync;

  const requestedSection = searchParams.get("section");
  const selected = isUnitKind(requestedSection)
    ? requestedSection
    : course.progress.currentUnitId;
  const isRequestedSection = isUnitKind(requestedSection);
  const needsSync = course.progress.currentUnitId !== selected;

  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncTargetRef = useRef<UnitKind | null>(null);
  const selfCheckRef = useRef<SelfCheckPanelHandle>(null);

  const performSync = useCallback(
    async (target: UnitKind) => {
      if (syncTargetRef.current === target) return;
      syncTargetRef.current = target;
      setSyncing(true);
      setSyncError(null);
      try {
        await updateStateRef.current({
          currentUnitId: target,
          completedUnits: course.progress.completedUnits,
        });
      } catch (error) {
        setSyncError(getErrorMessage(error));
      } finally {
        syncTargetRef.current = null;
        setSyncing(false);
      }
    },
    [course.progress.completedUnits],
  );

  useEffect(() => {
    if (!isUnitKind(requestedSection)) {
      navigate(courseLearnPath(id, course.progress.currentUnitId), {
        replace: true,
      });
      return;
    }
    if (requestedSection === course.progress.currentUnitId) {
      setSyncError(null);
      return;
    }
    void performSync(requestedSection);
  }, [
    course.progress.currentUnitId,
    id,
    navigate,
    performSync,
    requestedSection,
  ]);

  const applyCompleted = useCallback(
    (payload: DoneStreamPayload) => {
      queryClient.setQueryData<CourseDetailResponse>(
        courseKeys.detail(id),
        (current) => {
          if (!current) return current;
          const renderedMap = {
            ...current.rendered,
            [payload.event.id]: payload.html,
          };
          if (current.activities.some((event) => event.id === payload.event.id)) {
            return { ...current, rendered: renderedMap };
          }

          const next = {
            ...current,
            activities: [...current.activities, payload.event],
            rendered: renderedMap,
          };
          if (payload.event.type !== "explanation") return next;
          const explanationEvent = payload.event;

          return {
            ...next,
            progress: {
              ...current.progress,
              units: current.progress.units.map((unit) =>
                unit.unitId === explanationEvent.unitId
                  ? { ...unit, explanationAvailable: true }
                  : unit,
              ),
            },
          };
        },
      );
    },
    [id, queryClient],
  );

  const handleSelectUnit = (kind: UnitKind) => {
    if (kind === selected) return;
    setSyncError(null);
    navigate(courseLearnPath(id, kind));
  };

  const retrySync = () => {
    if (isRequestedSection) {
      void performSync(requestedSection);
    }
  };

  const stateSyncing = needsSync || syncing;
  const unitEvents = activities.filter(
    (event): event is Extract<ClientLearningEvent, { unitId: UnitKind }> =>
      "unitId" in event && event.unitId === selected,
  );
  const explanation =
    unitEvents
      .filter((event): event is ExplanationEvent => event.type === "explanation")
      .at(-1) ?? null;
  const chats = unitEvents.filter(
    (event): event is ChatEvent => event.type === "chat",
  );
  const taskDefinition = unitEvents
    .filter(
      (event): event is Extract<ClientLearningEvent, { type: "task.definition" }> =>
        event.type === "task.definition",
    )
    .at(-1);
  const taskAttempted =
    taskDefinition !== undefined &&
    unitEvents.some(
      (event) =>
        event.type === "task.attempt" &&
        event.data.taskId === taskDefinition.data.taskId,
    );
  const hasExample =
    taskDefinition !== undefined &&
    unitEvents.some(
      (event) =>
        event.type === "example" &&
        event.data.taskId === taskDefinition.data.taskId,
    );
  const explanationHtml = explanation ? rendered[explanation.id] ?? "" : "";
  const section = course.outline.sections.find(
    (item) => item.kind === selected,
  );
  const unitProgress = detail.progress.units.find(
    (unit) => unit.unitId === selected,
  );
  const unitNumber = String(
    course.outline.sections.findIndex((item) => item.kind === selected) + 1,
  ).padStart(2, "0");

  const scrollToSelfCheck = () => {
    selfCheckRef.current?.start();
    document
      .getElementById("self-check-panel")
      ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  return (
    <LearningStreamsProvider key={id} onDone={applyCompleted}>
      <div className="grid gap-8 lg:grid-cols-[15.75rem_minmax(0,1fr)] lg:items-start lg:gap-14">
        <UnitSidebar
          course={course}
          selected={selected}
          progress={detail.progress}
          disabled={stateSyncing}
          onSelect={handleSelectUnit}
        />

        <div className="min-w-0 space-y-6">
          {syncError ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <AlertTitle>无法切换到当前单元</AlertTitle>
                  <AlertDescription>{syncError}</AlertDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={syncing}
                  onClick={retrySync}
                >
                  {syncing ? "正在重试…" : "重试"}
                </Button>
              </div>
            </Alert>
          ) : null}

          {!syncError && stateSyncing ? (
            <p
              role="status"
              className="text-sm text-muted-foreground"
            >
              正在切换到当前单元…
            </p>
          ) : null}

          <BackgroundStreamNotice
            course={course}
            selected={selected}
            onSelect={handleSelectUnit}
          />

          <div key={selected} className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-2">
                <p className="eyebrow">
                  第 {unitNumber} 单元 · {UNIT_KIND_LABELS[selected]}
                </p>
                <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] sm:text-4xl">
                  {sectionTitle(course, selected)}
                </h1>
                {section ? (
                  <p className="max-w-2xl border-l-2 border-l-warning pl-3.5 text-[13.5px] leading-relaxed text-ink-soft">
                    <span className="font-medium text-foreground">本单元重点：</span>
                    {section.focus}
                  </p>
                ) : null}
              </div>
              <UnitCompletionControl
                course={course}
                unit={selected}
                disabled={stateSyncing}
              />
            </div>

            <ExplanationPanel
              key={`explanation-${selected}`}
              courseId={id}
              unit={selected}
              explanation={explanation}
              html={explanationHtml}
              disabled={stateSyncing}
            />
            {unitProgress ? (
              <SelfCheckPanel
                key={`check-${selected}`}
                ref={selfCheckRef}
                courseId={id}
                unit={selected}
                explanationAvailable={explanation !== null}
                events={unitEvents}
                progress={unitProgress}
                disabled={stateSyncing}
              />
            ) : null}
            {unitProgress ? (
              <TaskEntry
                courseId={id}
                unitKind={selected}
                progress={unitProgress}
              />
            ) : null}
            {unitProgress ? (
              <ExampleEntry
                courseId={id}
                unitKind={selected}
                hasTaskDefinition={taskDefinition !== undefined}
                hasTaskAttempt={taskAttempted}
                hasExample={hasExample}
              />
            ) : null}
            <ChatPanel
              key={`chat-${selected}`}
              courseId={id}
              unit={selected}
              chats={chats}
              rendered={rendered}
              explanationExists={explanation !== null}
              disabled={stateSyncing}
              onCheck={scrollToSelfCheck}
            />
          </div>
        </div>
      </div>
    </LearningStreamsProvider>
  );
}
