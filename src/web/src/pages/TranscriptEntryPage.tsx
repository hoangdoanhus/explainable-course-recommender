import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, type ApiClient } from "../api/client";
import type { CurriculumCourse, TranscriptIn } from "../api/schema";
import type { TranscriptBody } from "../api/transcript";
import { ErrorBanner } from "../components/ErrorBanner";
import { IconSearch } from "../components/Icons";
import { vn } from "../lib/format";
import {
  clampDraft,
  fieldTarget,
  fromBody,
  incompleteRows,
  loadDraft,
  saveDraft,
  toBody,
  type Draft,
  type DraftField,
  type DraftRow,
} from "../lib/transcriptDraft";
import { useApi } from "../lib/useApi";
import { choiceQuery, isComplete, readChoice } from "../lib/wizard";

type RowErrors = Record<string, Partial<Record<DraftField, string>>>;
type Summary =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; error: unknown; other: [string, string][] };

export function TranscriptEntryPage({ client }: { client: ApiClient }) {
  const [params] = useSearchParams();
  const choice = readChoice(params);
  if (!isComplete(choice)) return <Navigate to={`/${choiceQuery(choice)}`} replace />;
  return (
    <TranscriptEntry
      key={`${choice.uni}/${choice.curriculum}`}
      client={client}
      uni={choice.uni}
      curriculum={choice.curriculum}
      semesters={choice.semesters!}
    />
  );
}

export interface TranscriptPersistence {
  initial: TranscriptIn;
  save(body: TranscriptBody): Promise<void>;
}

export function TranscriptEntry({
  client,
  uni,
  curriculum,
  semesters,
  persistence,
  semesterControl,
}: {
  client: ApiClient;
  uni: string;
  curriculum: string;
  semesters: number;
  persistence?: TranscriptPersistence;
  /** Ô sửa số kỳ của trang tài khoản; luồng dùng thử chọn số kỳ ở bước 3 nên để trống. */
  semesterControl?: ReactNode;
}) {
  const [detail, retryDetail] = useApi((s) => client.curriculum(uni, curriculum, s), [client, uni, curriculum]);
  const [list, retryList] = useApi((s) => client.curriculumCourses(uni, curriculum, s), [client, uni, curriculum]);
  const courses = useMemo(() => (list.state === "ok" ? list.data.courses : []), [list]);

  // `stored` giữ nguyên kỳ học đã lưu; chỉ `draft` (bản hiển thị/gửi đi) bị kẹp theo số kỳ hiện tại,
  // để đổi số kỳ xuống rồi lên lại hoặc về 0 không làm mất bản nháp.
  const [stored, setStored] = useState<Draft>(() =>
    persistence ? fromBody(persistence.initial)?.draft ?? {} : loadDraft(uni, curriculum));
  const draft = useMemo(() => clampDraft(stored, semesters), [stored, semesters]);
  const [query, setQuery] = useState("");
  const [block, setBlock] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<RowErrors>({});
  const [summary, setSummary] = useState<Summary>({ state: "idle" });
  const [fileError, setFileError] = useState("");
  const [fileNotice, setFileNotice] = useState("");
  const [fileBusy, setFileBusy] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!persistence) saveDraft(uni, curriculum, semesters, stored);
  }, [uni, curriculum, semesters, stored, persistence]);

  const maxScore = detail.state === "ok" ? detail.data.max_score : undefined;
  const blocksInList = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of courses) if (!seen.has(c.block_code)) seen.set(c.block_code, c.block_name);
    return [...seen];
  }, [courses]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return courses.filter(
      (c) =>
        (!block || c.block_code === block) &&
        (!q || c.course_code.toLowerCase().includes(q) || c.course_name.toLowerCase().includes(q)),
    );
  }, [courses, query, block]);
  const filtering = query.trim() !== "" || block !== "";
  const groups = useMemo(() => {
    const byBlock = new Map<string, CurriculumCourse[]>();
    for (const course of visible) {
      const group = byBlock.get(course.block_code);
      if (group) group.push(course);
      else byBlock.set(course.block_code, [course]);
    }
    return [...byBlock];
  }, [visible]);

  const b1Courses = courses.filter((course) => course.block_name === "Ngoại ngữ B1");
  const selectedB1 = b1Courses.filter((course) => draft[course.course_code]);
  const b1Limit = "Chỉ được chọn tối đa một môn Ngoại ngữ B1.";

  const tickedCredits = courses.reduce((sum, c) => sum + (draft[c.course_code] ? c.credits : 0), 0);
  const tickedCount = Object.keys(draft).length;

  function change(next: Draft) {
    setStored(next);
    setErrors({});
    if (summary.state !== "idle") setSummary({ state: "idle" });
  }
  function toggle(c: CurriculumCourse, on: boolean) {
    const next = { ...stored };
    if (on) {
      next[c.course_code] = {
        semester: defaultSemester(c, semesters),
        score: "",
        exempted: false,
      };
    } else delete next[c.course_code];
    change(next);
  }
  function edit(code: string, patch: Partial<DraftRow>) {
    change({ ...stored, [code]: { ...stored[code], ...patch } });
  }

  async function submit() {
    if (selectedB1.length > 1) {
      setFileError(`${b1Limit} Hãy bỏ chọn các môn dư.`);
      return;
    }
    const missing = incompleteRows(draft);
    if (missing.length) {
      setErrors(Object.fromEntries(missing.map((code) => [code, { score: "Nhập điểm." }])));
      setSummary({ state: "idle" });
      document.getElementById(`row-${missing[0]}`)?.scrollIntoView?.({ block: "center" });
      return;
    }
    const { body, codes } = toBody(draft, courses, semesters);
    setErrors({});
    setSummary({ state: "loading" });
    try {
      if (persistence) {
        await persistence.save(body);
        navigate("/cua-toi/tien-trinh");
      } else {
        const data = await client.transcript(uni, curriculum, body);
        navigate(`/tom-tat${choiceQuery({ uni, curriculum, semesters })}`, { state: { data } });
      }
    } catch (error) {
      const rowErrors: RowErrors = {};
      const other: [string, string][] = [];
      if (error instanceof ApiError) {
        for (const [path, message] of Object.entries(error.fieldErrors)) {
          const target = fieldTarget(path, codes);
          if (target)
            rowErrors[target.course] = {
              ...rowErrors[target.course],
              [target.field]: message,
            };
          else other.push([path, message]);
        }
      }
      setErrors(rowErrors);
      setSummary({ state: "error", error, other });
    }
  }

  const back = persistence ? "/tai-khoan" : `/${choiceQuery({ uni, curriculum, semesters })}`;

  async function exportFile(template: boolean) {
    if (maxScore === undefined) return;
    setFileError("");
    setFileNotice("");
    setFileBusy(true);
    try {
      const { writeTranscriptExcel } = await import("../lib/transcriptExcel");
      const bytes = await writeTranscriptExcel(curriculum, courses, maxScore, template ? {} : draft);
      const url = URL.createObjectURL(new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${template ? "mau-bang-diem" : "bang-diem"}-${curriculum}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      setFileError("Không tạo được file Excel. Vui lòng thử lại.");
    } finally {
      setFileBusy(false);
    }
  }

  async function importFile(file: File) {
    if (maxScore === undefined || semesters === 0) return;
    setFileError("");
    setFileNotice("");
    setFileBusy(true);
    try {
      const { readTranscriptExcel } = await import("../lib/transcriptExcel");
      const scores = await readTranscriptExcel(file, curriculum, courses, maxScore);
      if (b1Courses.filter(({ course_code }) => draft[course_code] || scores.has(course_code)).length > 1) {
        throw new Error(`${b1Limit} Kiểm tra file và các môn đã chọn trên bảng điểm.`);
      }
      setStored((current) => {
        const next = { ...current };
        for (const course of courses) {
          const code = course.course_code;
          const score = scores.get(code);
          if (score === undefined) continue;
          next[code] = {
            semester: current[code]?.semester ?? defaultSemester(course, semesters),
            score: String(score),
            exempted: false,
          };
        }
        return next;
      });
      setErrors({});
      setSummary({ state: "idle" });
      setQuery("");
      setBlock("");
      setOpenGroups({});
      setFileNotice(`Đã điền điểm cho ${scores.size} môn. Kiểm tra bảng điểm trước khi lưu.`);
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Không nhập được file Excel.");
    } finally {
      setFileBusy(false);
    }
  }

  return (
    <div className="transcript">
      <section className="panel transcript-head">
        <div className="panel-head">
          <div>
            <h2>{persistence ? "Bảng điểm của tôi" : "Bước 4 · Nhập bảng điểm"}</h2>
            <p>
              {detail.state === "ok" ? detail.data.major_name : curriculum} · <span className="mono">{curriculum}</span>
              {!semesterControl && ` · đã học ${semesters} kỳ`}
            </p>
          </div>
          <div className="head-actions">
            {semesterControl}
            <button type="button" className="secondary small"
              disabled={fileBusy || list.state !== "ok" || maxScore === undefined}
              onClick={() => void exportFile(true)}>
              Tải mẫu Excel
            </button>
            <label className="button-link small">
              Nhập file Excel
              <input
                type="file"
                accept=".xlsx"
                disabled={fileBusy || list.state !== "ok" || maxScore === undefined || semesters === 0}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void importFile(file);
                }}
              />
            </label>
            <button type="button" className="secondary small"
              disabled={fileBusy || list.state !== "ok" || maxScore === undefined}
              onClick={() => void exportFile(false)}>
              Xuất file Excel
            </button>
            <Link to={back} className="button-link small">
              {persistence ? "Đổi khung" : "Sửa lựa chọn"}
            </Link>
          </div>
        </div>
        {fileNotice && <p className="banner info" role="status">{fileNotice}</p>}
        {fileError && (
          <p className="banner error" role="alert">
            {fileError}
          </p>
        )}
        {detail.state === "error" && <ErrorBanner error={detail.error} onRetry={retryDetail} />}
        {list.state === "error" && <ErrorBanner error={list.error} onRetry={retryList} />}
        {semesters === 0 ? (
          <p className="banner info">
            Bạn chưa học xong kỳ nào nên chưa có môn để nhập. Bấm {persistence ? "Lưu bảng điểm" : "Xem tóm tắt"} để
            xem lộ trình từ kỳ 1.
          </p>
        ) : (
          <p className="hint">
            Chọn môn đã học và nhập điểm lần học gần nhất (thang {maxScore !== undefined ? vn(maxScore, 1) : "…"}). Các môn được xếp theo thứ tự trong khung chương trình.
          </p>
        )}

        {semesters > 0 && (
          <div className="transcript-tools">
            <label className="search">
              <span className="sr-only">Tìm theo mã hoặc tên môn</span>
              <IconSearch />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm theo mã hoặc tên môn"
              />
            </label>
            <label>
              <span className="sr-only">Lọc theo khối</span>
              <select aria-label="Lọc theo khối" value={block} onChange={(e) => setBlock(e.target.value)}>
                <option value="">Tất cả khối</option>
                {blocksInList.map(([code, name]) => (
                  <option key={code} value={code}>
                    {code} · {name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="ghost" disabled={tickedCount === 0} onClick={() => change({})}>
              Bỏ chọn tất cả
            </button>
          </div>
        )}
      </section>

      {semesters > 0 && list.state === "loading" && <p className="muted">Đang tải danh sách môn…</p>}
      {semesters > 0 && list.state === "ok" && courses.length === 0 && (
        <p className="muted">Khung này chưa có học phần nào.</p>
      )}
      {semesters > 0 && list.state === "ok" && courses.length > 0 && visible.length === 0 && (
        <p className="muted">Không có môn nào khớp bộ lọc.</p>
      )}

      {semesters > 0 &&
        groups.map(([label, items]) => {
          const ticked = items.filter((c) => draft[c.course_code]).length;
          const open = filtering || (openGroups[label] ?? true);
          return (
            <details
              key={label}
              className="panel transcript-group"
              open={open}
              onToggle={(e) => {
                const now = e.currentTarget.open;
                if (!filtering) setOpenGroups((g) => (g[label] === now ? g : { ...g, [label]: now }));
              }}
            >
              <summary>
                <h3>{label} · {items[0].block_name}
                  {items[0].block_name === "Ngoại ngữ B1" && " (chọn tối đa 1)"}
                </h3>
                <span className={ticked ? "group-count has" : "group-count"}>
                  {ticked}/{items.length} môn đã chọn
                </span>
              </summary>
              <ul className="course-rows">
                {items.map((c) => (
                  <CourseRow
                    key={c.course_code}
                    course={c}
                    row={draft[c.course_code]}
                    disabled={fileBusy || (c.block_name === "Ngoại ngữ B1" &&
                      selectedB1.length > 0 && !draft[c.course_code])}
                    errors={errors[c.course_code]}
                    maxScore={maxScore}
                    onToggle={(on) => toggle(c, on)}
                    onEdit={(patch) => edit(c.course_code, patch)}
                  />
                ))}
              </ul>
            </details>
          );
        })}

      <div className="transcript-bar">
        <span>
          Đã chọn <strong>{tickedCount}</strong> môn · <strong>{tickedCredits}</strong> tín chỉ
        </span>
        <button
          type="button"
          className="primary"
          disabled={fileBusy || summary.state === "loading" || (semesters > 0 && list.state !== "ok")}
          onClick={submit}
        >
          {summary.state === "loading" ? (persistence ? "Đang lưu…" : "Đang tính…") : (persistence ? "Lưu bảng điểm" : "Xem tóm tắt")}
        </button>
      </div>

      {Object.keys(errors).length > 0 && summary.state === "idle" && (
        <p className="banner error" role="alert">
          Còn {Object.keys(errors).length} môn đã chọn nhưng chưa có điểm. Nhập điểm ở các dòng tô đỏ.
        </p>
      )}
      {summary.state === "error" && (
        <>
          <ErrorBanner error={summary.error} onRetry={submit} />
          {summary.other.length > 0 && (
            <ul className="banner error">
              {summary.other.map(([path, message]) => (
                <li key={path}>
                  <span className="mono">{path}</span>: {message}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function defaultSemester(course: CurriculumCourse, semesters: number) {
  return Math.min(Math.max(course.recommended_semester ?? semesters, 1), semesters);
}

function CourseRow({
  course: c,
  row,
  disabled,
  errors,
  maxScore,
  onToggle,
  onEdit,
}: {
  course: CurriculumCourse;
  row: DraftRow | undefined;
  disabled: boolean;
  errors: Partial<Record<DraftField, string>> | undefined;
  maxScore: number | undefined;
  onToggle: (on: boolean) => void;
  onEdit: (patch: Partial<DraftRow>) => void;
}) {
  const id = `row-${c.course_code}`;
  const invalid = errors && Object.keys(errors).length > 0;
  return (
    <li id={id} className={`course-row${row ? " ticked" : ""}${invalid ? " invalid" : ""}`}>
      <label className="course-pick">
        <input type="checkbox" disabled={disabled} checked={Boolean(row)} onChange={(e) => onToggle(e.target.checked)} />
        <span>
          <strong>{c.course_name}</strong>
          <span className="course-meta">
            <span className="mono">{c.course_code}</span> · {c.credits} tín chỉ · khối {c.block_code}
            {!c.is_required && " · tự chọn"}
          </span>
        </span>
      </label>
      {row && (
        <div className="course-inputs">
          <label>
            Điểm
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={maxScore}
              step={0.1}
              value={row.score}
              placeholder={row.exempted ? "Đã miễn" : undefined}
              aria-label={`Điểm ${c.course_code}`}
              aria-invalid={Boolean(errors?.score) || undefined}
              onChange={(e) => onEdit({ score: e.target.value, exempted: false })}
            />
          </label>
        </div>
      )}
      {invalid && (
        <ul className="row-errors" role="alert">
          {Object.entries(errors!).map(([field, message]) => (
            <li key={field}>{message}</li>
          ))}
        </ul>
      )}
    </li>
  );
}
