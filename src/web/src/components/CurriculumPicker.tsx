import { useState } from "react";
import type { CurriculumSummary } from "../api/schema";

// `faculty_code`/`faculty_name` có từ API-9 (hợp đồng v1 1.2.0); khung chưa gán khoa trả `null`.
export type SelectableCurriculum = CurriculumSummary;
const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

export function CurriculumPicker({ curricula, value, onChange, cards = false }: {
  curricula: SelectableCurriculum[]; value: string; onChange(code: string): void; cards?: boolean;
}) {
  const [faculty, setFaculty] = useState("");
  const [major, setMajor] = useState("");
  const [query, setQuery] = useState("");
  const active = curricula.filter((c) => c.status === "active");
  const selected = active.find((course) => course.curriculum_code === value);
  const faculties = new Map(active.map((c) => [c.faculty_code ?? "unknown", c.faculty_name ?? "Chưa có thông tin khoa"]));
  const inFaculty = active.filter((c) => !faculty || (c.faculty_code ?? "unknown") === faculty);
  const majors = new Map(inFaculty.map((c) => [c.major_code, c.major_name]));
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  const shown = inFaculty.filter((c) => {
    const searchable = normalize(`${c.major_name} ${c.major_code} ${c.curriculum_code}`);
    return (!major || c.major_code === major) && terms.every((term) => searchable.includes(term));
  });
  return <div className="curriculum-picker">
    <label>Tìm theo tên ngành
      <input type="search" placeholder="Ví dụ: khoa học dữ liệu" value={query} onChange={(event) => {
        setQuery(event.target.value);
        setMajor("");
      }} onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (terms.length && shown.length === 1) onChange(shown[0].curriculum_code);
      }} />
    </label>
    <label>Khoa<select value={faculty || (selected ? selected.faculty_code ?? "unknown" : "")} onChange={(e) => { setFaculty(e.target.value); setMajor(""); onChange(""); }}>
      <option value="">Tất cả khoa</option>
      {[...faculties].map(([code, name]) => <option key={code} value={code}>{name}</option>)}
    </select></label>
    <label>Ngành<select value={major || selected?.major_code || ""} onChange={(e) => { setMajor(e.target.value); onChange(""); }}>
      <option value="">Tất cả ngành</option>
      {[...majors].map(([code, name]) => <option key={code} value={code}>{name}</option>)}
    </select></label>
    {!cards && terms.length > 0 && shown.length > 0 && (
      <div className="curriculum-search-results">
        <p className="hint" role="status">{shown.length} khung phù hợp</p>
        <ul aria-label="Kết quả tìm ngành">{shown.map((course) => (
          <li key={course.curriculum_code}>
            <button type="button" className="secondary small"
              aria-pressed={value === course.curriculum_code}
              onClick={() => onChange(course.curriculum_code)}>
              <strong>{course.major_name}</strong>
              <span>{course.name} · khóa từ {course.effective_from_cohort} · {course.curriculum_code}</span>
            </button>
          </li>
        ))}</ul>
      </div>
    )}
    {cards ? <div className="option-cards">{shown.map((c) => <label key={c.curriculum_code} className="option-card">
      <input type="radio" name="curriculum" value={c.curriculum_code} checked={value === c.curriculum_code} onChange={() => onChange(c.curriculum_code)} />
      <span className="option-body"><strong>{c.major_name}</strong>
        <span className="muted">{c.name} · khóa từ {c.effective_from_cohort}{c.effective_to_cohort ? ` đến ${c.effective_to_cohort}` : ""}</span>
        <span className="option-meta"><span>{c.total_credits} tín chỉ</span><span>{c.standard_semesters} kỳ chuẩn</span><span className="mono">{c.curriculum_code}</span></span>
      </span>
    </label>)}</div> : <label>Chương trình đào tạo<select required value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Chọn khung chương trình</option>
      {value && !shown.some((c) => c.curriculum_code === value) && <option value={value} disabled>{value} (ngoài bộ lọc)</option>}
      {shown.map((c) => <option key={c.curriculum_code} value={c.curriculum_code}>{c.major_name} · {c.name} · khóa từ {c.effective_from_cohort} · {c.curriculum_code}</option>)}
    </select></label>}
    {shown.length === 0 && <p role="status">Không có khung phù hợp. Hãy đổi khoa, ngành hoặc từ tìm kiếm.</p>}
  </div>;
}
