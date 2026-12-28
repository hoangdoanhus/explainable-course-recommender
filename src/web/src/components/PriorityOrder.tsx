import type { WeightKey } from "../api/schema";

const criteria = {
  retake: { label: "Môn cần học lại", keys: ["outstanding_retake"] },
  schedule: { label: "Môn đúng lộ trình", keys: ["on_time", "overdue"] },
  unlocks: { label: "Môn mở khóa học phần sau", keys: ["unlocks"] },
  strong: { label: "Chủ đề bạn học tốt", keys: ["strong_topic"] },
  interest: { label: "Chủ đề bạn quan tâm", keys: ["interest"] },
} as const satisfies Record<string, { label: string; keys: readonly WeightKey[] }>;

export type Priority = keyof typeof criteria;
export const transcriptPriorities: readonly Priority[] = ["retake", "schedule", "unlocks", "strong"];
export const studentPriorities: readonly Priority[] = [...transcriptPriorities, "interest"];

export function priorityWeights(order: readonly Priority[]): Record<string, number> {
  const weights = [3, 2, 1.5, 1, 0.5];
  return Object.fromEntries(order.flatMap((criterion, index) =>
    criteria[criterion].keys.map((key) => [key, weights[index]] as const),
  ));
}

export function PriorityOrder({ order, onChange }: {
  order: readonly Priority[];
  onChange(order: Priority[]): void;
}) {
  function move(from: number, to: number) {
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    onChange(next);
  }

  return (
    <fieldset className="priority-order">
      <legend>Thứ tự ưu tiên</legend>
      <p className="hint">Tiêu chí ở trên được ưu tiên hơn khi xếp gợi ý.</p>
      <ol>
        {order.map((criterion, index) => {
          const { label } = criteria[criterion];
          return (
            <li key={criterion}>
              <span className="priority-position">{index + 1}</span>
              <span>{label}</span>
              <div className="priority-arrows">
                <button type="button" className="icon" disabled={index === 0}
                  aria-label={`Đưa ${label.toLowerCase()} lên`} onClick={() => move(index, index - 1)}>↑</button>
                <button type="button" className="icon" disabled={index === order.length - 1}
                  aria-label={`Đưa ${label.toLowerCase()} xuống`} onClick={() => move(index, index + 1)}>↓</button>
              </div>
            </li>
          );
        })}
      </ol>
    </fieldset>
  );
}
