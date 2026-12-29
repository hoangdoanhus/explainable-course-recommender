import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { ApiClient } from "../api/client";
import { CurriculumPicker } from "../components/CurriculumPicker";
import { ErrorBanner } from "../components/ErrorBanner";
import { IconArrowRight } from "../components/Icons";
import { SemesterPicker } from "../components/SemesterPicker";
import { UniversitySelect } from "../components/UniversitySelect";
import { useApi } from "../lib/useApi";
import { choiceQuery, isComplete, readChoice, type WizardChoice } from "../lib/wizard";

/**
 * WEB-5 (#39): trang chủ là wizard để sinh viên tự nhập bảng điểm.
 * Chọn trường, khung chương trình và số kỳ trước khi nhập bảng điểm tại /bang-diem.
 * Không lưu gì lên server: lựa chọn nằm trên URL.
 */
export function TranscriptWizardPage({ client }: { client: ApiClient }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const choice = readChoice(params);

  const [universities, retryUniversities] = useApi((s) => client.universities(s), [client]);
  const { uni, curriculum, semesters } = choice;

  const [curricula, retryCurricula] = useApi(uni ? (s) => client.curricula(uni, s) : null, [client, uni]);
  const chosenCurriculum =
    curricula.state === "ok" ? curricula.data.find((c) => c.curriculum_code === curriculum) : undefined;

  function update(next: WizardChoice) {
    setParams(new URLSearchParams(choiceQuery(next)), { replace: true });
  }

  const step = !uni ? 1 : !chosenCurriculum ? 2 : semesters === null ? 3 : 4;
  const ready = isComplete(choice) && Boolean(chosenCurriculum);

  return (
    <div className="wizard">
      <section className="wizard-intro">
        <p className="eyebrow-pill">Cố vấn học tập · AI-07</p>
        <h2 className="landing-title">Kỳ tới nên học môn gì, và vì sao?</h2>
        <p className="landing-lead">
          Nhập bảng điểm theo khung chương trình của bạn để nhận danh sách học phần cho kỳ tới, kèm lý do cho từng môn.
          Không cần tài khoản; bảng điểm không được lưu trên máy chủ.
        </p>
        <ol className="wizard-steps" aria-label="Chuẩn bị bảng điểm">
          {["Chọn trường", "Chọn khung chương trình", "Số kỳ đã học"].map((label, i) => (
            <li
              key={label}
              className={i + 1 < step ? "done" : i + 1 === step ? "current" : undefined}
              aria-current={i + 1 === step ? "step" : undefined}
            >
              <span className="wizard-dot" aria-hidden="true">{i + 1 < step ? "✓" : ""}</span>
              {label}
            </li>
          ))}
        </ol>
      </section>

      <section className="panel wizard-card">
        <fieldset className="wizard-field">
          <legend>
            Trường
          </legend>
          {universities.state === "error" && <ErrorBanner error={universities.error} onRetry={retryUniversities} />}
          {universities.state === "ok" && universities.data.length === 0 && (
            <p className="muted">Hệ thống chưa có trường nào.</p>
          )}
          <UniversitySelect universities={universities} value={uni}
            onChange={(code) => update({ uni: code, curriculum: "", semesters: null })} />
        </fieldset>

        {uni && (
          <fieldset className="wizard-field">
            <legend>
              Khung chương trình
            </legend>
            {curricula.state === "loading" && <p className="muted">Đang tải khung chương trình…</p>}
            {curricula.state === "error" && <ErrorBanner error={curricula.error} onRetry={retryCurricula} />}
            {curricula.state === "ok" && curricula.data.length === 0 && (
              <p className="muted">Trường này chưa có khung chương trình nào.</p>
            )}
            {curricula.state === "ok" && curricula.data.length > 0 && (
              <CurriculumPicker key={uni} cards curricula={curricula.data} value={curriculum}
                onChange={(code) => {
                  const selected = curricula.data.find((item) => item.curriculum_code === code);
                  update({ uni: selected?.university_code ?? uni, curriculum: code, semesters });
                }} />
            )}
            {curriculum && curricula.state === "ok" && !chosenCurriculum && (
              <p className="banner warn">Không có khung {curriculum} ở trường này, hãy chọn lại.</p>
            )}
          </fieldset>
        )}

        {chosenCurriculum && (
          <fieldset className="wizard-field">
            <legend>
              Bạn đã học xong bao nhiêu kỳ?
            </legend>
            <p className="hint">
              Chọn 0 nếu bạn mới vào trường. Khung này có {chosenCurriculum.standard_semesters} kỳ chuẩn.
            </p>
            <SemesterPicker value={semesters} onChange={(count) => update({ uni, curriculum, semesters: count })} />
          </fieldset>
        )}

        <button
          type="button"
          className="primary wizard-next"
          disabled={!ready}
          onClick={() => navigate(`/bang-diem${choiceQuery(choice)}`)}
        >
          Bước 1 · Nhập bảng điểm <IconArrowRight />
        </button>
        {!import.meta.env.PROD && <p className="hint wizard-alt">
          Chỉ muốn xem thử? <Link to="/students">Dùng sinh viên mẫu</Link>
        </p>}
        <p className="hint wizard-alt">
          Muốn lưu bảng điểm cho lần sau? <Link to="/dang-ky">Tạo tài khoản</Link> hoặc <Link to="/dang-nhap">đăng nhập</Link>.
        </p>
      </section>
    </div>
  );
}
