import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { SavedPlan } from "../api/v2/types";
import { ErrorBanner } from "../components/ErrorBanner";
import { useAccount } from "../lib/account";
import { B1_LABEL, b1Codes } from "../lib/b1";
import { downloadExcel } from "../lib/downloadExcel";
import { useApi } from "../lib/useApi";
import { TranscriptRecs } from "./TranscriptRecommendationsPage";
import type { TranscriptRecommendations } from "../api/transcript";

const MAX_SEMESTER = 12;
/** Các kỳ đã có kế hoạch, cộng kỳ kế tiếp nếu chưa có, theo thứ tự tăng dần. */
function semesterLinks(plans: { semester: number }[], next: number): number[] {
  const all = new Set(plans.map((p) => p.semester));
  if (next <= MAX_SEMESTER) all.add(next);
  return [...all].sort((a, b) => a - b);
}

export function MyRecommendationsPage({ client }: { client: ApiClient }) {
  const { api, session } = useAccount();
  const profile = session?.profile;
  if (!profile) return <Navigate to="/tai-khoan" replace />;
  return (
    <TranscriptRecs key={`${session.user.user_id}/${profile.curriculum_code}/${profile.semesters_completed}`}
      client={client} uni={profile.university_code} curriculum={profile.curriculum_code}
      semesters={profile.semesters_completed} accountApi={api}
      planAction={(data, codes, optionsKey) => (
        <SaveRecommendedPlan key={optionsKey} data={data} codes={codes} />
      )}
    />
  );
}

function SaveRecommendedPlan({ data, codes }: { data: TranscriptRecommendations; codes: string[] }) {
  const { api } = useAccount();
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [overwrite, setOverwrite] = useState<SavedPlan | null>(null);
  const target = data.target_semester;

  async function save(confirmed = false) {
    setBusy(true);
    setError(null);
    try {
      let current = overwrite;
      if (!confirmed) {
        try { current = await api.plan(target); }
        catch (error) { if (!(error instanceof ApiError && error.code === "plan_not_found")) throw error; }
        if (current) { setOverwrite(current); return; }
      }
      await api.savePlan(target, {
        course_codes: codes,
        min_credits: data.credit_window.min_credits,
        max_credits: data.credit_window.max_credits,
        ...(current ? { version: current.version } : {}),
      });
      navigate(`/cua-toi/ke-hoach?ky=${target}`);
    } catch (error) {
      setError(error);
      if (error instanceof ApiError && error.code === "plan_version_conflict") setOverwrite(null);
    } finally {
      setBusy(false);
    }
  }

  return <div className="plan-action">
    {codes.length ? <div>
      <p className="plan-figure"><strong>{data.credit_window.total_credits}</strong> tín chỉ</p>
      <p className="plan-figure-meta">{codes.length} môn được gợi ý</p>
    </div> : <p>Chưa có môn để lưu vào kế hoạch.</p>}
    <button className="primary" disabled={busy || !codes.length} onClick={() => void save()}>Lưu làm kế hoạch kỳ {target}</button>
    {overwrite && <div role="alertdialog" aria-label="Thay kế hoạch hiện tại" className="confirm-box">
      <p>Kỳ {target} đã có kế hoạch. Lưu danh sách này sẽ thay các môn đang có.</p>
      <div className="row">
        <button disabled={busy} onClick={() => void save(true)}>Thay kế hoạch</button>
        <button className="ghost" disabled={busy} onClick={() => setOverwrite(null)}>Giữ kế hoạch hiện tại</button>
      </div>
    </div>}
    {error !== null && <ErrorBanner error={error} />}
  </div>;
}

export function MyPlanPage({ client }: { client: ApiClient }) {
  const { session } = useAccount();
  const [params] = useSearchParams();
  const profile = session!.profile;
  if (!profile) return <Navigate to="/tai-khoan" replace />;
  const next = profile.semesters_completed + 1;
  const semester = Number(params.get("ky") ?? next);
  // §6.11: `semester` từ 1 đến 12.
  if (!Number.isInteger(semester) || semester < 1 || semester > MAX_SEMESTER) {
    return <section className="panel"><p role="alert">Học kỳ không hợp lệ.</p><Link to={`/cua-toi/ke-hoach?ky=${Math.min(next, MAX_SEMESTER)}`}>Mở kế hoạch kỳ kế tiếp</Link></section>;
  }
  return <PlanView key={`${profile.curriculum_code}/${semester}`} semester={semester} next={next} client={client} curriculum={profile.curriculum_code} />;
}

function PlanView({ semester, next, client, curriculum }: { semester: number; next: number; client: ApiClient; curriculum: string }) {
  const { api } = useAccount();
  const [loaded, retry] = useApi(async (s) => {
    try { return await api.plan(semester, s); }
    catch (e) { if (e instanceof ApiError && e.code === "plan_not_found") return null; throw e; }
  }, [api, semester]);
  const [list] = useApi((s) => api.plans(s), [api]);
  const [catalog, retryCatalog] = useApi((s) => client.curriculumCourses("HUS", curriculum, s), [client, curriculum]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  if (loaded.state === "error") return <ErrorBanner error={loaded.error} onRetry={retry} />;
  if (loaded.state !== "ok") return <p role="status">Đang tải kế hoạch…</p>;
  const plan = loaded.data;
  const codes = plan?.course_codes ?? [];
  const courses = catalog.state === "ok" ? catalog.data.courses : [];
  const languages = b1Codes(courses);
  const byCode = new Map(courses.map((course) => [course.course_code, course]));
  const totalCredits = plan?.check.total_credits ?? 0;

  async function exportPlan() {
    setExporting(true);
    setExportError("");
    try {
      const { writePlanExcel } = await import("../lib/planExcel");
      const courses = codes.map((code) => ({
        code,
        name: languages.has(code) ? B1_LABEL : byCode.get(code)?.course_name ?? code,
        credits: byCode.get(code)?.credits ?? null,
      }));
      const bytes = await writePlanExcel(semester, curriculum, courses, totalCredits);
      downloadExcel(bytes, `ke-hoach-ky-${semester}-${curriculum}.xlsx`);
    } catch {
      setExportError("Không xuất được kế hoạch Excel. Vui lòng thử lại.");
    } finally {
      setExporting(false);
    }
  }

  return <div className="account-page">
    <section className="panel">
      <div className="panel-head">
        <h2>Kế hoạch học kỳ {semester}</h2>
        <div className="head-actions">
          {list.state === "ok" && <nav aria-label="Kế hoạch các kỳ" className="semester-tabs">{semesterLinks(list.data.plans ?? [], next).map((k) =>
            <Link key={k} aria-current={k === semester ? "page" : undefined} to={`/cua-toi/ke-hoach?ky=${k}`}>Kỳ {k}{k === next ? " · kỳ tới" : ""}</Link>)}</nav>}
          {plan && <button type="button" className="secondary small"
            disabled={exporting || !codes.length || catalog.state !== "ok"} onClick={() => void exportPlan()}>
            {exporting ? "Đang xuất…" : "Xuất Excel"}
          </button>}
        </div>
      </div>
      {!plan && <p role="status">Chưa có kế hoạch đã lưu cho kỳ {semester}.</p>}
      {catalog.state === "error" && <ErrorBanner error={catalog.error} onRetry={retryCatalog} />}
      {exportError && <p className="banner error" role="alert">{exportError}</p>}
    </section>
    {plan && <div className="plan-layout">
      <section className="panel plan-courses">
        <h3>Các môn dự định học</h3>
        {codes.length === 0 ? <p className="muted">Chưa có môn nào trong kế hoạch.</p> : (
          <ul>{codes.map((code) => <li key={code}>
            <span className="plan-course"><strong>{languages.has(code) ? B1_LABEL : byCode.get(code)?.course_name ?? code}</strong>{" "}{!languages.has(code) && <span className="mono muted">{code}</span>}</span>
            <span className="plan-course-credits">{byCode.get(code)?.credits ?? "–"} tín chỉ</span>
          </li>)}</ul>
        )}
      </section>
      <aside className="panel plan-check" aria-label="Kiểm tra kế hoạch">
        <h3>Tổng tín chỉ</h3>
        <p className="plan-figure"><strong>{totalCredits}</strong> tín chỉ</p>
        <p><span className={`status-tag ${plan.check.valid ? "status-active" : "status-draft"}`}>{plan.check.valid ? "Hợp lệ" : "Cần điều chỉnh"}</span></p>
        {((plan.check.violations ?? []).length > 0 || (plan.check.warnings ?? []).length > 0) && <ul className="check-list">
          {(plan.check.violations ?? []).map((v, i) => <li key={i} className="violation">{v.text}</li>)}
          {(plan.check.warnings ?? []).map((w, i) => <li key={`w${i}`}>{w.text}</li>)}
        </ul>}
      </aside>
    </div>}
  </div>;
}
