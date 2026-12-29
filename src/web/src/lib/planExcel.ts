import { Workbook } from "exceljs";

export async function writePlanExcel(
  semester: number,
  curriculum: string,
  courses: { code: string; name: string; credits: number | null }[],
  totalCredits: number,
) {
  const book = new Workbook();
  const sheet = book.addWorksheet("Kế hoạch học kỳ", { views: [{ state: "frozen", ySplit: 5 }] });
  sheet.columns = [{ width: 8 }, { width: 20 }, { width: 58 }, { width: 12 }];
  sheet.mergeCells("A1:D1");
  sheet.getCell("A1").value = `Kế hoạch học kỳ ${semester}`;
  sheet.getCell("A1").font = { bold: true, size: 16 };
  sheet.addRow(["", "Khung chương trình", curriculum]);
  sheet.addRow(["", "Trạng thái", "Đã lưu"]);
  sheet.addRow([]);
  const header = sheet.addRow(["STT", "Mã học phần", "Tên học phần", "Tín chỉ"]);
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF16385E" } };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
  });
  sheet.autoFilter = { from: "A5", to: `D${5 + courses.length}` };
  courses.forEach((course, index) => {
    const row = sheet.addRow([index + 1, course.code, course.name, course.credits]);
    row.getCell(3).alignment = { wrapText: true, vertical: "middle" };
  });
  const total = sheet.addRow(["", "", "Tổng tín chỉ kỳ học", totalCredits]);
  total.font = { bold: true };
  return book.xlsx.writeBuffer();
}
