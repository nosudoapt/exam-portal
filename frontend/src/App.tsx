import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { lazy, Suspense, type ComponentType } from "react";
import { LandingPage } from "@/pages/candidate/LandingPage";
const WaitingPage = lazy(() => import("@/pages/candidate/WaitingPage").then((m) => ({ default: m.WaitingPage as ComponentType })));
const ResumePage = lazy(() => import("@/pages/candidate/ResumePage").then((m) => ({ default: m.ResumePage as ComponentType })));
const InstructionsPage = lazy(() => import("@/pages/candidate/InstructionsPage").then((m) => ({ default: m.InstructionsPage as ComponentType })));
const ExamPage = lazy(() => import("@/pages/candidate/ExamPage").then((m) => ({ default: m.ExamPage as ComponentType })));
const SubmittedPage = lazy(() => import("@/pages/candidate/SubmittedPage").then((m) => ({ default: m.SubmittedPage as ComponentType })));
const AdminLoginPage = lazy(() => import("@/pages/admin/AdminLoginPage").then((m) => ({ default: m.AdminLoginPage as ComponentType })));
const AdminLayout = lazy(() => import("@/pages/admin/AdminLayout").then((m) => ({ default: m.AdminLayout as ComponentType })));
const AdminOverviewPage = lazy(() => import("@/pages/admin/AdminOverviewPage").then((m) => ({ default: m.AdminOverviewPage as ComponentType })));
const ApprovalsPage = lazy(() => import("@/pages/admin/ApprovalsPage").then((m) => ({ default: m.ApprovalsPage as ComponentType })));
const AllowlistPage = lazy(() => import("@/pages/admin/AllowlistPage").then((m) => ({ default: m.AllowlistPage as ComponentType })));
const ExamsPage = lazy(() => import("@/pages/admin/ExamsPage").then((m) => ({ default: m.ExamsPage as ComponentType })));
const QuestionBuilderPage = lazy(() => import("@/pages/admin/QuestionBuilderPage").then((m) => ({ default: m.QuestionBuilderPage as ComponentType })));
const SubmissionsPage = lazy(() => import("@/pages/admin/SubmissionsPage").then((m) => ({ default: m.SubmissionsPage as ComponentType })));

function RouteLoading() {
  return (
    <div role="status" className="flex min-h-[40vh] items-center justify-center bg-[#FAFAF7] text-sm text-[#4E5468]">
      Loading...
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoading />}>
      <Routes>
        {/* Candidate routes */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/waiting" element={<WaitingPage />} />
        <Route path="/resume" element={<ResumePage />} />
        <Route path="/instructions" element={<InstructionsPage />} />
        <Route path="/exam" element={<ExamPage />} />
        <Route path="/submitted" element={<SubmittedPage />} />

        {/* Admin routes */}
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminOverviewPage />} />
          <Route path="approvals" element={<ApprovalsPage />} />
          <Route path="allowlist" element={<AllowlistPage />} />
          <Route path="exams" element={<ExamsPage />} />
          <Route path="exams/:examId/questions" element={<QuestionBuilderPage />} />
          <Route path="submissions" element={<SubmissionsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
