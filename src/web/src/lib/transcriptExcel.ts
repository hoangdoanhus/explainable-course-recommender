import { Workbook } from "exceljs";
import type { CurriculumCourse } from "../api/schema";
import { parseScore, type Draft } from "./transcriptDraft";

const sheetName = "Bảng điểm";
const headers = ["Mã học phần", "Tên học phần", "Điểm"];

export async function writeTranscriptExcel(
  curriculum: string, courses: CurriculumCourse[], maxScore: number, draft: Draft,
) {
  const book = new Workbook();
  const sheet = book.addWorksheet(sheetName, { views: [{ state: "frozen", ySplit: 3 }] });
  sheet.columns = [{ width: 18 }, { width: 58 }, { width: 14 }];
  sheet.addRow(["Khung chương trình", curriculum]);
  sheet.addRow([`Chỉ điền cột Điểm từ 0 đến ${maxScore}. Để trống môn chưa có điểm.`]);
  sheet.mergeCells("A2:C2");
  sheet.addRow(headers).font = { bold: true };
  for (const course of courses) {
    const entry = draft[course.course_code];
    const score = entry && !entry.exempted ? parseScore(entry.score) : null;
    sheet.addRow([course.course_code, course.course_name, score]);
  }
  return book.xlsx.writeBuffer();
}

export async function readTranscriptExcel(
  file: File, curriculum: string, courses: CurriculumCourse[], maxScore: number,
): Promise<Map<string, number>> {
  if (!/\.xlsx$/i.test(file.name) || file.size > 2 * 1024 * 1024) {
    throw new Error("Hãy chọn file Excel .xlsx tối đa 2 MB.");
  }
  const book = new Workbook();
  try {
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
    await book.xlsx.load(bytes);
  } catch {
    throw new Error("Không đọc được file Excel. Hãy tải lại mẫu và lưu dưới dạng .xlsx.");
  }

  const sheet = book.getWorksheet(sheetName);
  if (!sheet || sheet.getCell("A1").value !== "Khung chương trình" ||
    headers.some((header, index) => sheet.getRow(3).getCell(index + 1).value !== header)) {
    throw new Error("File sai định dạng. Hãy dùng mẫu Excel của trang.");
  }
  if (sheet.getCell("B1").value !== curriculum) {
    throw new Error("Khung chương trình trong file khác với khung đang chọn.");
  }

  const known = new Set(courses.map((course) => course.course_code));
  const seen = new Set<string>();
  const scores = new Map<string, number>();
  sheet.eachRow((row, index) => {
    if (index <= 3) return;
    const raw = row.getCell(3).value;
    const codeCell = row.getCell(1).value;
    if ((raw == null || raw === "") && (codeCell == null || codeCell === "")) return;
    const code = typeof codeCell === "string" ? codeCell.trim().toUpperCase() : "";
    if (!known.has(code)) throw new Error(`Dòng ${index}: mã học phần không thuộc khung chương trình.`);
    if (seen.has(code)) throw new Error(`Dòng ${index}: mã học phần ${code} bị trùng.`);
    seen.add(code);
    if (raw == null || (typeof raw === "string" && !raw.trim())) return;
    const score = typeof raw === "number" ? raw : typeof raw === "string" ? parseScore(raw) : null;
    if (score === null || !Number.isFinite(score) || score < 0 || score > maxScore) {
      throw new Error(`Dòng ${index} (${code}): điểm phải là số từ 0 đến ${maxScore}.`);
    }
    scores.set(code, score);
  });
  if (!scores.size) throw new Error("File chưa có điểm để nhập.");
  return scores;
}
