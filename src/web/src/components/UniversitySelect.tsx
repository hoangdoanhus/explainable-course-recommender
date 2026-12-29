import type { University } from "../api/schema";
import type { Load } from "../lib/useApi";

export function UniversitySelect({ universities, value, onChange }: {
  universities: Load<University[]>;
  value: string;
  onChange(code: string): void;
}) {
  const schools = universities.state === "ok" ? universities.data : [];
  return (
    <select aria-label="Trường" value={value} disabled={schools.length === 0}
      onChange={(event) => onChange(event.target.value)}>
      <option value="">{universities.state === "loading" ? "Đang tải…" : "Chọn trường"}</option>
      {schools.map((school) => (
        <option key={school.university_code} value={school.university_code}>
          {school.name} ({school.university_code})
        </option>
      ))}
    </select>
  );
}
