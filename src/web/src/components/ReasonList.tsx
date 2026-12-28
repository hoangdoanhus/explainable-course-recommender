import type { RecommendationReason } from "../api/schema";

const REASON_LABEL: Record<string, string> = {
  outstanding_retake: "Môn đang nợ",
  overdue: "Trễ so với lộ trình",
  on_time: "Đúng kỳ dự kiến",
  unlocks: "Mở khóa môn khác",
  strong_topic: "Chủ đề bạn học tốt",
  interest: "Chủ đề bạn quan tâm",
};

export function reasonLabel(code: string): string {
  return REASON_LABEL[code] ?? code;
}

/**
 * Bảng giải thích một gợi ý. Vẽ đúng các lý do server trả về, theo thứ tự server đã sắp (§3.3):
 * lý do không áp dụng thì vắng mặt khỏi mảng (§4.4), nên không có ô cố định nào điền 0.
 */
export function ReasonList({ reasons }: { reasons: RecommendationReason[] }) {
  if (reasons.length === 0) return <p className="hint">Chưa có giải thích cho môn này.</p>;
  return (
    <ul className="reasons">
      {reasons.map((r, i) => (
        <li key={`${r.code}-${i}`} className={`reason reason-${r.code}`}>
          <div className="reason-head">
            <span className="reason-label">{reasonLabel(r.code)}</span>
          </div>
          {r.text && <p>{r.text}</p>}
          <ReasonData code={r.code} data={r.data ?? {}} />
        </li>
      ))}
    </ul>
  );
}

function codes(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Phần chi tiết lấy từ `data` (§4.4). Mã lạ hoặc trường lạ thì bỏ qua (§9.5). */
function ReasonData({ code, data }: { code: string; data: Record<string, unknown> }) {
  const list = codes(data.course_codes);
  if (code === "unlocks" && list.length > 0)
    return (
      <p className="hint">
        Mở khóa:{" "}
        {list.map((c) => (
          <span key={c} className="mono chip-inline">
            {c}
          </span>
        ))}
      </p>
    );
  if (code === "strong_topic" && list.length > 0)
    return (
      <p className="hint">
        Tính từ các môn:{" "}
        {list.map((c) => (
          <span key={c} className="mono chip-inline">
            {c}
          </span>
        ))}
      </p>
    );
  return null;
}
