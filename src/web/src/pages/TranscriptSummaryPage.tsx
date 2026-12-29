import { useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import type { ApiClient } from "../api/client";
import type { CurriculumDetail } from "../api/schema";
import type { GraduationCondition } from "../api/v2/types";
import type { Transcript } from "../api/transcript";
import { ErrorBanner } from "../components/ErrorBanner";
import { ProgressBar } from "../components/ProgressBar";
import { B1_LABEL } from "../lib/b1";
import { vn } from "../lib/format";
import { StatusBadge } from "../lib/status";
import { clampDraft, incompleteRows, loadDraft, toBody } from "../lib/transcriptDraft";
import { useApi, type Load } from "../lib/useApi";
import { choiceQuery, isComplete, readChoice } from "../lib/wizard";

export function TranscriptSummaryPage({ client }: { client: ApiClient }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const choice = readChoice(params);
  if (!isComplete(choice)) return <Navigate to={`/${choiceQuery(choice)}`} replace />;
  return <SummaryPage key={location.key} client={client} uni={choice.uni} curriculum={choice.curriculum}
    semesters={choice.semesters!} initial={(location.state as { data?: Transcript } | null)?.data} />;
}

function SummaryPage({ client, uni, curriculum, semesters, initial }: {
  client: ApiClient;
  uni: string;
  curriculum: string;
  semesters: number;
  initial?: Transcript;
}) {
  const query = choiceQuery({ uni, curriculum, semesters });
  const back = `/bang-diem${query}`;
  const [draft] = useState(() => clampDraft(loadDraft(uni, curriculum), semesters));
  const incomplete = !initial && incompleteRows(draft).length > 0;
  const [result, retry] = useApi(
    initial || incomplete ? null : (signal) => client.transcript(uni, curriculum, toBody(draft, [], semesters).body, signal),
    [client, uni, curriculum, semesters, initial, incomplete, draft],
  );
  const [detail] = useApi((signal) => client.curriculum(uni, curriculum, signal), [client, uni, curriculum]);
  return <SummaryView curriculum={curriculum} semesters={semesters} detail={detail}
    result={initial ? { state: "ok", data: initial } : result} retry={retry} incomplete={incomplete}
    back={back} next={`/goi-y${query}`} />;
}

export function SummaryView({ curriculum, semesters, detail, result, retry, incomplete = false, back, next }: {
  curriculum: string;
  semesters: number;
  detail: Load<CurriculumDetail>;
  result: Load<Transcript & { graduation_conditions?: GraduationCondition[] }>;
  retry: () => void;
  incomplete?: boolean;
  back: string;
  next: string;
}) {
  const [filter, setFilter] = useState("all");
  const t = result.state === "ok" ? result.data : undefined;
  const blocks = detail.state === "ok" ? detail.data.blocks ?? [] : [];
  const blockNames = new Map(blocks.map((block) => [block.block_code, block.block_name]));
  const recorded = t?.courses.filter((course) => course.last_attempt || course.status === "passed" || course.status === "retake") ?? [];
  const visible = recorded.filter((course) => filter === "all" || course.status === filter);
  const retakes = recorded.filter((course) => course.status === "retake");

  return (
    <section className="transcript summary-page" aria-labelledby="summary-title">
      <header className="panel summary-header">
        <div className="panel-head">
          <div>
            <p className="summary-step">Bước 2</p>
            <h2 id="summary-title">Tóm tắt bảng điểm</h2>
            <p>{detail.state === "ok" ? detail.data.major_name : curriculum} · Đã học {semesters} kỳ</p>
          </div>
          <div className="head-actions">
            <Link className="button-link" to={back}>Sửa bảng điểm</Link>
            {t && <Link className="button-link summary-next" to={next}>Bước 3 · Xem gợi ý</Link>}
          </div>
        </div>
      </header>
      {incomplete && <p className="banner warn">Một số môn đã chọn chưa có điểm. <Link to={back}>Về bảng điểm để bổ sung</Link>.</p>}
      {result.state === "error" && <ErrorBanner error={result.error} onRetry={retry} />}
      {!t && !incomplete && result.state !== "error" && <p role="status">Đang tổng hợp bảng điểm…</p>}
      {t && <>
        <dl className="stat-grid panel summary-metrics">
          <div className="stat">
            <dt>Tín chỉ tích lũy</dt><dd>{t.credits_earned} / {t.total_credits}</dd>
            <ProgressBar value={t.credits_earned} max={t.total_credits} label="Tín chỉ tích lũy" />
            <small>Còn {Math.max(0, t.total_credits - t.credits_earned)} tín chỉ theo khung</small>
          </div>
          <div className="stat"><dt>Điểm trung bình (thang 4)</dt><dd>{t.gpa == null ? "Chưa có điểm" : vn(t.gpa)}</dd></div>
          <div className="stat"><dt>Môn đã đạt</dt><dd>{t.summary.passed}</dd></div>
          <div className={`stat${t.credits_outstanding ? " stat-warn" : ""}`}>
            <dt>Tín chỉ đang nợ</dt><dd>{t.credits_outstanding}</dd>
          </div>
        </dl>

        <div className="summary-columns">
          <section className="panel">
            <h3>Kỳ tới: kỳ {t.target_semester}</h3>
            <ul className="summary-facts">
              <li><span>Môn đủ điều kiện học</span><strong>{t.summary.eligible}</strong></li>
              <li><span>Môn còn thiếu tiên quyết</span><strong>{t.summary.missing_prerequisite}</strong></li>
              <li><span>Giới hạn tín chỉ mỗi kỳ</span><strong>{t.max_credits_per_term}</strong></li>
            </ul>
          </section>
          <section className="panel">
            <h3>Môn cần học lại</h3>
            {(t.outstanding_courses ?? []).length === 0 ? <p className="muted">Bạn hiện không có môn cần học lại.</p> : (
              <ul className="summary-facts">
                {(t.outstanding_courses ?? []).map((code) => {
                  const course = retakes.find((entry) => entry.course_code === code);
                  return <li key={code}><span><span className="mono">{code}</span> {course?.course_name}</span>
                    {course?.last_attempt?.score != null && <strong>{vn(course.last_attempt.score)} điểm</strong>}</li>;
                })}
              </ul>
            )}
          </section>
        </div>

        {(t.warnings ?? []).length > 0 && <section className="banner warn">
          <h3>Cần kiểm tra</h3>
          <ul>{(t.warnings ?? []).map((warning, index) => <li key={index}>{warning.text}</li>)}</ul>
        </section>}

        {(t.blocks ?? []).length > 0 && <section className="panel transcript-summary">
          <h3>Tiến độ theo khối kiến thức</h3>
          <ul className="block-progress">
            {(t.blocks ?? []).map((block) => (
              <li key={block.block_code}>
                <span className="block-progress-title">
                  <span className="mono">{block.block_code}</span>
                  <span>{blockNames.get(block.block_code) ?? "Khối kiến thức"}</span>
                </span>
                <div className="block-progress-value">
                  <span><strong>{block.earned_credits}</strong> / {block.required_credits} tín chỉ</span>
                  <ProgressBar value={block.earned_credits} max={block.required_credits}
                    label={blockNames.get(block.block_code) ?? block.block_code} />
                </div>
                {!block.counts_toward_total && <small>Khối ngoài tổng tín chỉ tích lũy</small>}
              </li>
            ))}
          </ul>
        </section>}

        {t.graduation_conditions !== undefined && <section className="panel">
          <h3>Điều kiện tốt nghiệp ngoài tổng tín chỉ</h3>
          {t.graduation_conditions.length === 0 ? <p className="muted">Khung này không có điều kiện riêng.</p> : (
            <ul className="conditions">{t.graduation_conditions.map((condition) => (
              <li key={condition.block_code} className={condition.met ? "met" : "unmet"}>
                <div className="condition-head">
                  <strong>{condition.block_name}</strong>
                  <span className={`status-tag ${condition.met ? "status-active" : "status-draft"}`}>
                    {condition.met ? "Đã đạt" : "Chưa đạt"}
                  </span>
                </div>
                <p>{condition.text}</p>
                {!!condition.missing_courses?.length && <p className="hint">Còn thiếu: {condition.missing_courses.join(", ")}</p>}
              </li>
            ))}</ul>
          )}
        </section>}

        <section className="panel">
          <div className="panel-head">
            <h3>Kết quả từng môn</h3>
            {recorded.length > 0 && <label>Trạng thái
              <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="all">Tất cả</option><option value="passed">Đã đạt</option><option value="retake">Cần học lại</option>
              </select>
            </label>}
          </div>
          {visible.length === 0 ? <p className="muted">{recorded.length ? "Không có môn nào ở trạng thái này." : "Chưa có kết quả học tập."}</p> : (
            <div className="summary-table">
              <table className="table">
                <thead><tr><th scope="col">Học phần</th><th scope="col">Tín chỉ</th><th scope="col">Điểm gần nhất</th><th scope="col">Kết quả</th></tr></thead>
                <tbody>{visible.map((course) => {
                  const isB1 = blockNames.get(course.block_code) === B1_LABEL;
                  return <tr key={course.course_code}>
                    <td>{isB1 ? B1_LABEL : course.course_name}{!isB1 && <> <span className="mono muted">{course.course_code}</span></>}</td>
                    <td>{course.credits}</td>
                    <td>{course.last_attempt?.score == null ? "—" : vn(course.last_attempt.score)}</td>
                    <td><StatusBadge status={course.status} /></td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          )}
        </section>
      </>}
    </section>
  );
}
