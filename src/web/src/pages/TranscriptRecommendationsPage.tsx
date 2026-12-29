import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { ApiError, type ApiClient } from "../api/client";
import type { TranscriptRecommendationBody, TranscriptRecommendations } from "../api/transcript";
import type { AccountClient } from "../api/v2/types";
import { ErrorBanner } from "../components/ErrorBanner";
import { IconSliders } from "../components/Icons";
import { RepeatCourses } from "../components/RepeatCourses";
import { ReasonList } from "../components/ReasonList";
import { PriorityOrder, priorityWeights, transcriptPriorities, type Priority } from "../components/PriorityOrder";
import { StatusBadge } from "../lib/status";
import { B1_LABEL, b1Codes, collapseB1 } from "../lib/b1";
import { clampDraft, fieldTarget, incompleteRows, loadDraft, toBody } from "../lib/transcriptDraft";
import { useApi } from "../lib/useApi";
import { choiceQuery, isComplete, readChoice } from "../lib/wizard";

/** Phần body ngoài bảng điểm: những gì người dùng chỉnh trên màn này. */
type Options = Omit<TranscriptRecommendationBody, "semesters_completed" | "results"> & {
  skip: string[];
  include: string[];
};

const NOT_SELECTED_LABEL: Record<string, string> = {
  skipped: "Bạn để lại kỳ sau",
  block_full: "Khối tự chọn đã đủ tín chỉ",
  credit_budget: "Vượt số tín chỉ tối đa",
};

/**
 * Bước 3 (WEB-7, #39): gợi ý kỳ kế tiếp cho bảng điểm tự nhập (§6.11). Bảng điểm lấy từ bản nháp
 * của bước 1; màn này chỉ thêm khoảng tín chỉ, trọng số, `skip` và `include`. Mọi thứ hạng, điểm,
 * lý do và câu chữ đến từ server.
 */
export function TranscriptRecommendationsPage({ client }: { client: ApiClient }) {
  const [params] = useSearchParams();
  const choice = readChoice(params);
  if (!isComplete(choice)) return <Navigate to={`/${choiceQuery(choice)}`} replace />;
  return (
    <TranscriptRecs
      key={`${choice.uni}/${choice.curriculum}/${choice.semesters}`}
      client={client}
      uni={choice.uni}
      curriculum={choice.curriculum}
      semesters={choice.semesters!}
    />
  );
}

export function TranscriptRecs({
  client,
  uni,
  curriculum,
  semesters,
  accountApi,
  planAction,
}: {
  client: ApiClient;
  uni: string;
  curriculum: string;
  semesters: number;
  accountApi?: AccountClient;
  planAction?: (data: TranscriptRecommendations, courseCodes: string[], optionsKey: string) => ReactNode;
}) {
  const [list, retryList] = useApi((s) => client.curriculumCourses(uni, curriculum, s), [client, uni, curriculum]);
  // Bước 1 chặn dòng thiếu điểm, nhưng vào thẳng /goi-y (URL, nút Back, bản nháp cũ) vẫn gặp được.
  // toBody bỏ qua các dòng đó nên vẫn gợi ý, kèm cảnh báo rõ môn nào bị bỏ và đường về sửa.
  const { transcript, missing } = useMemo(() => {
    if (accountApi || list.state !== "ok") return { transcript: null, missing: [] as string[] };
    const draft = clampDraft(loadDraft(uni, curriculum), semesters);
    return { transcript: toBody(draft, list.data.courses, semesters), missing: incompleteRows(draft) };
  }, [accountApi, list, uni, curriculum, semesters]);

  const [progress, retryProgress] = useApi(
    accountApi ? (signal) => accountApi.progress(signal)
      : transcript ? (signal) => client.transcript(uni, curriculum, transcript.body, signal) : null,
    [accountApi, client, uni, curriculum, semesters, transcript],
  );

  const [opts, setOpts] = useState<Options>({ skip: [], include: [] });
  const optionsKey = JSON.stringify(opts);
  const [result, retry] = useApi(
    accountApi ? (signal) => accountApi.recommendations(opts, signal)
      : transcript ? (signal) => client.recommendTranscript(uni, curriculum, { ...transcript.body, ...opts }, signal) : null,
    [accountApi, client, uni, curriculum, semesters, transcript, optionsKey],
  );

  const [minCredits, setMinCredits] = useState("");
  const [maxCredits, setMaxCredits] = useState("");
  const [priority, setPriority] = useState<Priority[] | null>(null);

  function apply(e: FormEvent) {
    e.preventDefault();
    setOpts(({ skip, include }) => ({
      skip,
      include,
      ...(minCredits.trim() ? { min_credits: Number(minCredits) } : {}),
      ...(maxCredits.trim() ? { max_credits: Number(maxCredits) } : {}),
      ...(priority ? { weights: priorityWeights(priority) } : {}),
    }));
  }
  function reset() {
    setMinCredits("");
    setMaxCredits("");
    setPriority(null);
    setOpts({ skip: [], include: [] });
  }
  // Một mã chỉ nằm ở một trong hai danh sách (§6.11), nên chuyển sang danh sách này thì bỏ khỏi danh sách kia.
  const without = (o: Options, code: string) => ({
    ...o,
    skip: o.skip.filter((c) => c !== code),
    include: o.include.filter((c) => c !== code),
  });
  const skip = (code: string) =>
    setOpts((o) => ({
      ...without(o, code),
      skip: [...without(o, code).skip, code],
    }));
  const include = (code: string) =>
    setOpts((o) => ({
      ...without(o, code),
      include: [...without(o, code).include, code],
    }));
  const unset = (code: string) => setOpts((o) => without(o, code));

  const catalog = list.state === "ok" ? list.data.courses : [];
  const languages = b1Codes(catalog);
  const names = new Map(catalog.map((c) => [c.course_code, languages.has(c.course_code) ? B1_LABEL : c.course_name]));
  const query = choiceQuery({ uni, curriculum, semesters });
  const back = accountApi ? "/cua-toi" : `/bang-diem${query}`;
  const summaryLink = accountApi ? "/cua-toi/tien-trinh" : `/tom-tat${query}`;

  return (
    <div className="transcript recommendation-step">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Bước 3 · Gợi ý kỳ tới</h2>
            <p>
              <span className="mono">{curriculum}</span> · đã học {semesters} kỳ
              {transcript && ` · ${transcript.body.results.length} môn trong bảng điểm`}
            </p>
          </div>
          <div className="head-actions">
            <Link to={summaryLink} className="button-link">Tóm tắt bảng điểm</Link>
            <Link to={back} className="button-link">Quay lại sửa bảng điểm</Link>
          </div>
        </div>
        {list.state === "error" && <ErrorBanner error={list.error} onRetry={retryList} />}
        {missing.length > 0 && (
          <p className="banner warn" role="status">
            Chưa có điểm cho <span className="mono">{missing.join(", ")}</span> nên các môn này chưa được tính vào
            bảng điểm gợi ý. <Link to={back}>Nhập điểm</Link>
          </p>
        )}
      </section>

      <div className="split">
        <aside className="panel controls sticky">
          {result.state === "ok" && planAction?.(
            result.data, collapseB1(result.data.items ?? [], languages).map((course) => course.course_code), optionsKey,
          )}
          <form className="recommendation-controls" onSubmit={apply}>
            <div className="controls-head">
              <IconSliders />
              <h2>Điều chỉnh</h2>
            </div>
            <label>
              Tín chỉ tối thiểu
              <input
                type="number"
                min={10}
                placeholder="10"
                value={minCredits}
                onChange={(e) => setMinCredits(e.target.value)}
              />
            </label>
            <label>
              Tín chỉ tối đa
              <input
                type="number"
                min={10}
                placeholder="20"
                value={maxCredits}
                onChange={(e) => setMaxCredits(e.target.value)}
              />
            </label>
            <PriorityOrder order={priority ?? transcriptPriorities} onChange={setPriority} />
            <Chosen title="Chưa học kỳ này" codes={collapseB1(opts.skip.map((course_code) => ({ course_code })), languages).map((c) => c.course_code)}
              names={names} onRemove={(code) => languages.has(code) ? languages.forEach(unset) : unset(code)} />
            <Chosen title="Chắc chắn học kỳ này" codes={opts.include} names={names} onRemove={unset} />
            <div className="row controls-actions">
              <button type="submit" className="primary">
                Áp dụng
              </button>
              <button type="button" className="secondary" onClick={reset}>
                Đặt lại
              </button>
            </div>
          </form>
        </aside>

        <div className="results">
          {(result.state === "loading" || result.state === "idle") && list.state !== "error" && (
            <div className="panel skeleton-list" role="status">
              <span className="sr-only">Đang tải gợi ý…</span>
              <span />
              <span />
              <span />
            </div>
          )}
          {result.state === "error" && (
            <RecsError error={result.error} codes={transcript?.codes ?? []} opts={opts} onRetry={retry} back={back} />
          )}
          {result.state === "ok" && (
            <Results repeatCourses={<RepeatCourses progress={progress} retry={retryProgress} languages={languages}
                include={opts.include} onInclude={include} onUnset={unset} />}
              languages={languages} courseNames={names} data={result.data} include={opts.include} onSkip={skip} onInclude={include} onUnset={unset} />
          )}
        </div>
      </div>
    </div>
  );
}

function Chosen({
  title,
  codes,
  names,
  onRemove,
}: {
  title: string;
  codes: string[];
  names: Map<string, string>;
  onRemove: (code: string) => void;
}) {
  if (codes.length === 0) return null;
  return (
    <>
      <h4>{title}</h4>
      <ul className="chips">
        {codes.map((c) => (
          <li key={c}>
            {names.get(c) ?? c}{" "}
            <button type="button" className="icon" aria-label={`Bỏ ${c}`} onClick={() => onRemove(c)}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** 422: `results[i]` đổi về mã môn của bảng điểm, `skip[i]`/`include[i]` về mã đã chọn trên màn này. */
function RecsError({
  error,
  codes,
  opts,
  onRetry,
  back,
}: {
  error: unknown;
  codes: string[];
  opts: Options;
  onRetry: () => void;
  back: string;
}) {
  const fields = error instanceof ApiError ? Object.entries(error.fieldErrors) : [];
  const label = (path: string) => {
    const row = fieldTarget(path, codes);
    if (row) return `bảng điểm, môn ${row.course}`;
    const m = /^(skip|include)\[(\d+)\]$/.exec(path);
    const code = m && opts[m[1] as "skip" | "include"][Number(m[2])];
    return code ? `${m![1] === "skip" ? "chưa học kỳ này" : "chắc chắn học"}: ${code}` : path;
  };
  const inTranscript = fields.some(([path]) => fieldTarget(path, codes));
  return (
    <>
      <ErrorBanner error={error} onRetry={fields.length ? undefined : onRetry} />
      {fields.length > 0 && (
        <ul className="field-errors" aria-label="Trường bị lỗi">
          {fields.map(([path, msg]) => (
            <li key={path}>
              <span className="mono">{label(path)}</span>: {msg}
            </li>
          ))}
        </ul>
      )}
      {inTranscript && (
        <Link to={back} className="button-link">
          Sửa bảng điểm
        </Link>
      )}
    </>
  );
}

/** Kết quả gợi ý dùng chung cho luồng dùng thử (§6.11 v1) và gợi ý của tài khoản (§6.10 v2): cùng một pipeline. */
export function Results({
  data,
  languages,
  repeatCourses,
  courseNames,
  include,
  onSkip,
  onInclude,
  onUnset,
}: {
  data: TranscriptRecommendations;
  languages: ReadonlySet<string>;
  repeatCourses: ReactNode;
  courseNames: ReadonlyMap<string, string>;
  include: string[];
  onSkip: (code: string) => void;
  onInclude: (code: string) => void;
  onUnset: (code: string) => void;
}) {
  const { warnings = [] } = data;
  const items = collapseB1(data.items ?? [], languages);
  const hasB1 = items.some((course) => languages.has(course.course_code));
  const isOtherCourse = (course: { course_code: string }) => !languages.has(course.course_code);
  const not_selected = collapseB1(
    (data.not_selected ?? []).filter((course) => !hasB1 || isOtherCourse(course)), languages,
  );
  const b1Listed = hasB1 || not_selected.some((course) => languages.has(course.course_code));
  const not_eligible = collapseB1(
    (data.not_eligible ?? []).filter((course) =>
      course.status !== "passed" && (!b1Listed || isOtherCourse(course))), languages,
  );
  const skipCourse = (code: string) => {
    if (!languages.has(code)) return onSkip(code);
    for (const course of [...(data.items ?? []), ...(data.not_selected ?? [])]) {
      if (languages.has(course.course_code)) onSkip(course.course_code);
    }
  };
  const resetCourse = (code: string) => {
    if (!languages.has(code)) return onUnset(code);
    for (const language of languages) onUnset(language);
  };
  // Danh sách "chưa xếp" tự mở khi có môn để lại kỳ sau, và giữ nguyên trạng thái mở sau đó: đóng tự động ngay
  // lúc người dùng vừa bấm "Đưa lại vào gợi ý" trong chính danh sách này sẽ làm mất chỗ đang thao tác.
  const [foldOpen, setFoldOpen] = useState(false);
  const hasSkipped = not_selected.some((course) => course.reason === "skipped");

  return (
    <>
      {data.what_if && (
        <p className="banner warn" role="status">
          Đang xem <strong>kịch bản giả định</strong> theo các môn bạn đánh dấu. Bảng điểm không thay đổi.
        </p>
      )}
      {warnings.length > 0 && (
        <div className="banner warn">
          <strong>Kiểm tra lại</strong>
          <ul>
            {warnings.map((w, i) => (
              <li key={`${w.code}-${w.course_code ?? i}`}>{w.text}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2>Gợi ý cho kỳ {data.target_semester}</h2>
          <p>
            {items.length} trong {data.candidate_count} môn đủ điều kiện
          </p>
        </div>
        <p className="rec-summary" data-testid="credit-window">
          {data.credit_window.text}
        </p>
        {items.length === 0 ? (
          <p className="muted">Không có môn nào để gợi ý ở kỳ này.</p>
        ) : (
          // Giữ đúng thứ tự server trả về (§3.3).
          <ol className="recs compact-recs">
            {items.map((it) => (
              <li key={it.course_code} className="rec">
                <div className="rec-head">
                  <div className="rec-title">
                    <strong>{languages.has(it.course_code) ? B1_LABEL : it.course_name}</strong>{" "}
                    {!languages.has(it.course_code) && <span className="mono muted">{it.course_code}</span>}
                    <div className="hint">
                      {it.credits} tín chỉ · khối {it.block_code} · <StatusBadge status={it.status} />
                      {include.includes(it.course_code) && " · bạn chọn học"}
                    </div>
                  </div>
                </div>
                <details className="rec-why">
                  <summary>Vì sao gợi ý môn này</summary>
                  <ReasonList reasons={it.reasons ?? []} />
                </details>
                {include.includes(it.course_code) ? (
                  <button type="button" className="ghost small" onClick={() => onUnset(it.course_code)}>
                    Bỏ chọn học
                  </button>
                ) : (
                  <button type="button" className="ghost small" onClick={() => skipCourse(it.course_code)}>
                    Chưa học kỳ này
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {repeatCourses}

      <details className="panel fold" open={foldOpen || hasSkipped} onToggle={(e) => setFoldOpen(e.currentTarget.open)}>
        <summary>
          <h2>Đủ điều kiện nhưng không gợi ý</h2>
          <span className="count">{not_selected.length}</span>
        </summary>
        {not_selected.length === 0 ? (
          <p className="muted">Mọi môn đủ điều kiện đều đã có trong danh sách gợi ý.</p>
        ) : (
          <div className="recommendation-table">
            <table className="table" aria-label="Đủ điều kiện nhưng không gợi ý">
              <thead>
                <tr>
                  <th scope="col">Học phần</th>
                  <th scope="col">Tín chỉ</th>
                  <th scope="col">Lý do không gợi ý</th>
                  <th scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {not_selected.map((course) => {
                  const isB1 = languages.has(course.course_code);
                  return (
                    <tr key={course.course_code}>
                      <th scope="row">
                        <strong>{isB1 ? B1_LABEL : course.course_name}</strong>
                        {!isB1 && <span className="mono muted">{course.course_code}</span>}
                      </th>
                      <td>{course.credits}</td>
                      <td>{NOT_SELECTED_LABEL[course.reason] ?? course.text}</td>
                      <td>
                        <div className="unselected-actions">
                          <button type="button" className="secondary small" onClick={() => onInclude(course.course_code)}>
                            Học kỳ này
                          </button>
                          {course.reason === "skipped" && (
                            <button type="button" className="ghost small" onClick={() => resetCourse(course.course_code)}>
                              Đưa lại vào gợi ý
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </details>

      <details className="panel fold">
        <summary>
          <h2>Chưa đủ điều kiện học</h2>
          <span className="count">{not_eligible.length}</span>
        </summary>
        {not_eligible.length === 0 ? (
          <p className="muted">Không có môn nào trong mục này.</p>
        ) : (
          <div className="recommendation-table">
            <table className="table" aria-label="Chưa đủ điều kiện học">
              <thead>
                <tr>
                  <th scope="col">Học phần</th>
                  <th scope="col">Tín chỉ</th>
                  <th scope="col">Lý do chưa đủ điều kiện</th>
                </tr>
              </thead>
              <tbody>
                {not_eligible.map((course) => {
                  const isB1 = languages.has(course.course_code);
                  return (
                    <tr key={course.course_code}>
                      <th scope="row">
                        <strong>{isB1 ? B1_LABEL : course.course_name}</strong>
                        {!isB1 && <span className="mono muted">{course.course_code}</span>}
                      </th>
                      <td>{course.credits}</td>
                      <td>
                        {course.missing_prerequisites?.length ? (
                          <div className="missing-requirements">
                            <strong>Tiên quyết còn thiếu</strong>
                            <ul>
                              {course.missing_prerequisites.map((group, index) => (
                                <li key={index}>
                                  {group.length > 1 && <span className="hint">Đạt một trong các môn sau</span>}
                                  {group.map((code, option) => (
                                    <div className="prerequisite-option" key={code}>
                                      {option > 0 && <span className="prerequisite-or">hoặc</span>}
                                      <span className="mono">{code}</span>
                                      {courseNames.has(code) && <span>{courseNames.get(code)}</span>}
                                    </div>
                                  ))}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : <StatusBadge status={course.status} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </>
  );
}
