import type { TranscriptCourseStatusItem } from "../api/schema";
import { B1_LABEL, collapseB1 } from "../lib/b1";
import { vn } from "../lib/format";
import type { Load } from "../lib/useApi";
import { ErrorBanner } from "./ErrorBanner";

const grades = new Map([
  ["F", "Học lại"],
  ["D", "Học cải thiện"],
  ["D+", "Học cải thiện"],
]);

export function RepeatCourses({ progress, languages, retry, include, onInclude, onUnset }: {
  progress: Load<{ courses: TranscriptCourseStatusItem[] }>;
  languages: ReadonlySet<string>;
  retry: () => void;
  include: string[];
  onInclude: (code: string) => void;
  onUnset: (code: string) => void;
}) {
  const courses = progress.state === "ok" ? collapseB1(progress.data.courses.flatMap((course) => {
    const grade = course.last_attempt?.letter_grade?.trim().toUpperCase() ?? "";
    const action = grades.get(grade);
    return action ? [{ ...course, grade, action }] : [];
  }), languages) : [];

  return (
    <section className="panel" aria-labelledby="repeat-courses-title">
      <div className="panel-head">
        <h2 id="repeat-courses-title">Các môn có thể học lại / học cải thiện</h2>
        {progress.state === "ok" && <span className="count">{courses.length}</span>}
      </div>
      {progress.state === "error" && <ErrorBanner error={progress.error} onRetry={retry} />}
      {(progress.state === "idle" || progress.state === "loading") && <p role="status">Đang tải kết quả học tập…</p>}
      {progress.state === "ok" && (courses.length === 0 ? (
        <p className="muted">Chưa có môn nào có điểm gần nhất là F, D hoặc D+.</p>
      ) : (
        <div className="recommendation-table">
          <table className="table" aria-labelledby="repeat-courses-title">
            <thead><tr>
              <th scope="col">Học phần</th>
              <th scope="col">Tín chỉ</th>
              <th scope="col">Điểm gần nhất</th>
              <th scope="col">Hình thức</th>
              <th scope="col">Thao tác</th>
            </tr></thead>
            <tbody>{courses.map((course) => {
              const isB1 = languages.has(course.course_code);
              const score = course.last_attempt?.score;
              const included = include.includes(course.course_code);
              return <tr key={course.course_code}>
                <th scope="row">
                  <strong>{isB1 ? B1_LABEL : course.course_name}</strong>
                  {!isB1 && <span className="mono muted">{course.course_code}</span>}
                </th>
                <td>{course.credits}</td>
                <td><strong>{course.grade}</strong>{score == null ? "" : ` · ${vn(score)}`}</td>
                <td>{course.action}</td>
                <td>
                  <button className="secondary small" type="button" onClick={() =>
                    included ? onUnset(course.course_code) : onInclude(course.course_code)}>
                    {included ? "Bỏ chọn học" : "Học kỳ này"}
                  </button>
                </td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      ))}
    </section>
  );
}
