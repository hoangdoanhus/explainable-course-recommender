import type { CurriculumCourse } from "../api/schema";

export const B1_LABEL = "Ngoại ngữ B1";

export function b1Codes(courses: CurriculumCourse[]) {
  return new Set(courses.filter((course) => course.block_name === B1_LABEL).map((course) => course.course_code));
}

export function collapseB1<T extends { course_code: string }>(courses: T[], codes: ReadonlySet<string>) {
  const first = courses.find((course) => codes.has(course.course_code));
  return courses.filter((course) => !codes.has(course.course_code) || course === first);
}
