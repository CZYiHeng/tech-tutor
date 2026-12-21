import { Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell.js";
import { CourseOutlinePage } from "./pages/CourseOutlinePage.js";
import { ExamplePage } from "./pages/ExamplePage.js";
import { FocusLessonPage } from "./pages/FocusLessonPage.js";
import { GlossaryPage } from "./pages/GlossaryPage.js";
import { HomePage } from "./pages/HomePage.js";
import { JobPlanPage } from "./pages/JobPlanPage.js";
import { JobPlansPage } from "./pages/JobPlansPage.js";
import { LearningPage } from "./pages/LearningPage.js";
import { NotFoundPage } from "./pages/NotFoundPage.js";
import { PromptEditorPage } from "./pages/PromptEditorPage.js";
import { PromptSettingsPage } from "./pages/PromptSettingsPage.js";
import { SettingsPage } from "./pages/SettingsPage.js";
import { TaskPage } from "./pages/TaskPage.js";

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/courses/:id/outline" element={<CourseOutlinePage />} />
        <Route path="/courses/:id/learn" element={<LearningPage />} />
        <Route path="/courses/:id/tasks/:kind" element={<TaskPage />} />
        <Route path="/courses/:id/examples/:kind" element={<ExamplePage />} />
        <Route
          path="/courses/:id/focus/:attemptId/:criterionIndex"
          element={<FocusLessonPage />}
        />
        <Route path="/courses/:id/glossary" element={<GlossaryPage />} />
        <Route path="/jobs" element={<JobPlansPage />} />
        <Route path="/jobs/:id" element={<JobPlanPage />} />
        <Route path="/prompts" element={<PromptSettingsPage />} />
        <Route path="/prompts/:id/:version" element={<PromptEditorPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </AppShell>
  );
}
