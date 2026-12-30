import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LandingPage } from "@/pages/candidate/LandingPage";
import { WaitingPage } from "@/pages/candidate/WaitingPage";
import { ResumePage } from "@/pages/candidate/ResumePage";
import { InstructionsPage } from "@/pages/candidate/InstructionsPage";
import { ExamPage } from "@/pages/candidate/ExamPage";
import { SubmittedPage } from "@/pages/candidate/SubmittedPage";
import { AdminLoginPage } from "@/pages/admin/AdminLoginPage";
import { AdminLayout } from "@/pages/admin/AdminLayout";
import { AdminOverviewPage } from "@/pages/admin/AdminOverviewPage";
import { ApprovalsPage } from "@/pages/admin/ApprovalsPage";
import { AllowlistPage } from "@/pages/admin/AllowlistPage";
import { ExamsPage } from "@/pages/admin/ExamsPage";
import { QuestionBuilderPage } from "@/pages/admin/QuestionBuilderPage";
import { SubmissionsPage } from "@/pages/admin/SubmissionsPage";

export function App() {
  return (
    <BrowserRouter>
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
    </BrowserRouter>
  );
}

export default App;
