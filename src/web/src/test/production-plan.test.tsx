import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { createApiClient, createMockClient } from "../api/client";
import { createLiveAccountClient } from "../api/v2/client";
import { createMockAccountClient } from "../api/v2/mock";
import type { AccountClient } from "../api/v2/types";
import { CurriculumPicker } from "../components/CurriculumPicker";
import curricula from "../api/mocks/seed/curricula.json";

const CODE = "HUS-7480113QTD-2022";
const publicClient = createMockClient();
async function prepared() {
  const api = createMockAccountClient();
  await api.register({ email: "test@example.test", password: "fake-password-only" });
  await api.profile({ curriculum_code: CODE });
  await api.saveTranscript({ semesters_completed: 2, results: [] });
  return api;
}
function at(path: string, accountClient: AccountClient) {
  return render(<MemoryRouter initialEntries={[path]}><App client={publicClient} accountClient={accountClient} /></MemoryRouter>);
}
beforeEach(() => localStorage.clear());
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("WEB-14 production", () => {
  it("uses live transport in production even without an explicit mode", () => {
    expect(createApiClient({ PROD: true } as ImportMetaEnv).mode).toBe("live");
  });
  it.each(["/students", "/students/HUS/123/profile"])("hides sample pages and notices on %s", async (path) => {
    vi.stubEnv("PROD", true);
    at(path, createMockAccountClient());
    await screen.findByRole("heading", { name: "Không tìm thấy trang" });
    expect(screen.queryByRole("link", { name: "Sinh viên mẫu" })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/mock|giả lập/i);
    expect(screen.getByRole("link", { name: "Chính sách dữ liệu" })).toHaveAttribute("href", "/chinh-sach-du-lieu");
  });
  it("requires policy consent before registration", async () => {
    const api = createMockAccountClient(); const register = vi.spyOn(api, "register"); at("/dang-ky", api);
    await userEvent.type(await screen.findByLabelText("Email"), "test@example.test");
    await userEvent.type(screen.getByLabelText("Mật khẩu"), "fake-password-only");
    await userEvent.click(screen.getByRole("button", { name: "Đăng ký" }));
    expect(register).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: /Tôi đồng ý/ })).toBeRequired();
  });
  it("filters active curricula by faculty, major and accent-insensitive search", async () => {
    const onChange = vi.fn();
    render(<CurriculumPicker value="" onChange={onChange} curricula={curricula.map((c, i) => ({ ...c, faculty_code: `F${i}`, faculty_name: `Khoa ${i}` }))} />);
    await userEvent.selectOptions(screen.getByLabelText("Khoa"), "F1");
    expect(screen.queryByRole("option", { name: /Khoa học dữ liệu/ })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Tìm theo tên ngành"), "may tinh");
    expect(screen.getByRole("option", { name: new RegExp(CODE) })).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith("");
  });
});

describe("WEB-12 saved plans", () => {
  it("saves recommendations as a plan and displays server check", async () => {
    const api = await prepared(); const save = vi.spyOn(api, "savePlan"); at("/cua-toi/goi-y", api);
    await userEvent.click(await screen.findByRole("button", { name: /^Lưu làm kế hoạch kỳ/ }));
    await screen.findByRole("heading", { name: "Kế hoạch học kỳ 3" });
    expect(save).toHaveBeenCalledWith(3, expect.objectContaining({ course_codes: ["MAT2505", "MAT2407"], min_credits: 15, max_credits: 20 }));
    expect(await screen.findByText(/Kế hoạch có 17 tín chỉ/)).toBeInTheDocument();
  });
  it("shows saved courses without course or credit editing", async () => {
    const api = await prepared();
    await api.savePlan(3, { course_codes: ["MAT2505", "MAT2407"] });
    at("/cua-toi/ke-hoach", api);
    expect(await screen.findByText("MAT2505", { selector: ".plan-course .mono" })).toBeInTheDocument();
    expect(screen.getByText("MAT2407", { selector: ".plan-course .mono" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Thêm môn|Bỏ môn|Bỏ MAT|Hoàn tác/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Chọn môn từ trang Gợi ý" })).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: /Tín chỉ/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Lưu kế hoạch" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xuất Excel" })).toBeInTheDocument();
  });
  it("asks before changing a curriculum that owns plans", async () => {
    const api = await prepared(); await api.savePlan(3, { course_codes: ["MAT2505"] }); const change = vi.spyOn(api, "profile");
    at("/tai-khoan", api);
    await userEvent.selectOptions(await screen.findByLabelText("Chương trình đào tạo"), "HUS-7460108-2022");
    await userEvent.click(screen.getByRole("button", { name: "Lưu khung chương trình" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Đổi khung và xóa kế hoạch" });
    expect(change).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Giữ khung hiện tại" }));
    expect((await api.plans()).plans).toHaveLength(1);
  });
  it("keeps a past-semester plan read-only", async () => {
    const api = await prepared(); await api.savePlan(3, { course_codes: ["MAT2505"] });
    await api.saveTranscript({ semesters_completed: 3, results: [] });
    const save = vi.spyOn(api, "savePlan"); at("/cua-toi/ke-hoach?ky=3", api);
    await screen.findByRole("heading", { name: "Kế hoạch học kỳ 3" });
    expect(screen.queryByRole("button", { name: "Lưu kế hoạch" })).not.toBeInTheDocument();
    expect(screen.getByText("MAT2505", { selector: ".plan-course .mono" })).toBeInTheDocument(); expect(save).not.toHaveBeenCalled();
  });
  it("keeps account deletion available without the combined data download", async () => {
    at("/tai-khoan", await prepared());
    await screen.findByRole("heading", { name: "Xóa tài khoản" });
    expect(screen.queryByRole("button", { name: "Tải dữ liệu tài khoản" })).not.toBeInTheDocument();
  });
  it("shows an empty state for semesters without a saved plan", async () => {
    const api = await prepared(); const save = vi.spyOn(api, "savePlan");
    const { unmount } = at("/cua-toi/ke-hoach?ky=9", api);
    await screen.findByText("Chưa có kế hoạch đã lưu cho kỳ 9.");
    expect(screen.queryByRole("button", { name: "Lưu kế hoạch" })).not.toBeInTheDocument();
    unmount(); at("/cua-toi/ke-hoach?ky=1", api);
    await screen.findByText("Chưa có kế hoạch đã lưu cho kỳ 1.");
    expect(screen.queryByRole("button", { name: "Lưu kế hoạch" })).not.toBeInTheDocument(); expect(save).not.toHaveBeenCalled();
  });
  it("opens the next semester and lists it among the semester links", async () => {
    at("/cua-toi/ke-hoach", await prepared());
    await screen.findByRole("heading", { name: "Kế hoạch học kỳ 3" });
    expect(screen.getByText("Chưa có kế hoạch đã lưu cho kỳ 3.")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Kỳ 3 · kỳ tới" })).toHaveAttribute("aria-current", "page");
  });
  it("puts the save action above the explanations and sends skip and include", async () => {
    const api = await prepared(); const recommend = vi.spyOn(api, "recommendations"); at("/cua-toi/goi-y", api);
    const save = await screen.findByRole("button", { name: /^Lưu làm kế hoạch kỳ/ });
    const firstReason = screen.getByRole("heading", { name: "Gợi ý cho kỳ 3" });
    expect(save.compareDocumentPosition(firstReason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("2 môn được gợi ý")).toBeInTheDocument();
    expect(save).toHaveAccessibleName("Lưu làm kế hoạch kỳ 3");
    await userEvent.click(screen.getAllByRole("button", { name: "Chưa học kỳ này" })[0]);
    await vi.waitFor(() => expect(recommend).toHaveBeenLastCalledWith(expect.objectContaining({ skip: ["MAT2505"], include: [] }), expect.anything()));
  });
  it("asks to clear a non-empty transcript before switching curriculum", async () => {
    const api = await prepared();
    await api.saveTranscript({ semesters_completed: 2, results: [{ course_code: "MAT2505", semester: 1, score: 8 }] });
    await api.savePlan(3, { course_codes: ["MAT2407"] });
    const profile = vi.spyOn(api, "profile"); at("/tai-khoan", api);
    await userEvent.selectOptions(await screen.findByLabelText("Chương trình đào tạo"), "HUS-7460108-2022");
    await userEvent.click(screen.getByRole("button", { name: "Lưu khung chương trình" }));
    await screen.findByRole("alertdialog", { name: "Đổi khung và xóa bảng điểm" });
    expect(screen.queryByRole("alertdialog", { name: "Đổi khung và xóa kế hoạch" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); expect(profile).not.toHaveBeenCalled();
  });
  it("rejects undo after 300 seconds or an intervening save", async () => {
    const api = await prepared(); await api.savePlan(3, { course_codes: ["MAT2505", "MAT2407"] });
    const first = await api.removeCourses(3, ["MAT2407"]);
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(first.undo.expires_at) + 1);
    await expect(api.undoPlan(3, first.undo.undo_token)).rejects.toMatchObject({ code: "undo_unavailable", details: { reason: "expired" } });
    vi.restoreAllMocks();
    await api.savePlan(3, { course_codes: ["MAT2505", "MAT2407"] });
    const second = await api.removeCourses(3, ["MAT2407"]);
    await api.savePlan(3, { course_codes: [], version: second.plan.version });
    await expect(api.undoPlan(3, second.undo.undo_token)).rejects.toMatchObject({ code: "undo_unavailable", details: { reason: "plan_changed" } });
  });
  it("sends version, removal codes and undo token through live transport", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response("{}", { status: 200 })); vi.stubGlobal("fetch", fetch);
    const api = createLiveAccountClient();
    await api.savePlan(3, { course_codes: ["X"], version: 7 }); await api.removeCourses(3, ["X"]); await api.undoPlan(3, "token");
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(["/v2/me/plans/3", "/v2/me/plans/3/remove", "/v2/me/plans/3/undo"]);
    expect(fetch.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string))).toEqual([{ course_codes: ["X"], version: 7 }, { course_codes: ["X"] }, { undo_token: "token" }]);
  });

});
