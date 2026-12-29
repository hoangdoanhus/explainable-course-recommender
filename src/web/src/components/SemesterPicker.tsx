import { useId } from "react";
import { SEMESTER_OPTIONS } from "../lib/wizard";

export function SemesterPicker({ value, onChange }: {
  value: number | null;
  onChange: (count: number) => void;
}) {
  const name = useId();
  return (
    <div className="semester-grid" role="radiogroup" aria-label="Số kỳ đã học">
      {SEMESTER_OPTIONS.map((n) => (
        <label key={n} className="semester-chip">
          <input
            type="radio"
            name={name}
            value={n}
            checked={value === n}
            onChange={() => onChange(n)}
          />
          <span>{n}</span>
        </label>
      ))}
    </div>
  );
}
