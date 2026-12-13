import { describe, expect, it } from "vitest";
import { specialtyCode } from "./labels";

describe("specialtyCode", () => {
  it.each([
    ["Tai Mũi Họng", "tai-mui-hong"],
    ["Đa khoa", "da-khoa"],
    ["  Nội tổng quát  ", "noi-tong-quat"],
    ["Răng – Hàm – Mặt", "rang-ham-mat"],
    ["Sản phụ khoa (khám thai)", "san-phu-khoa-kham-thai"],
  ])("makes %s into %s", (name, code) => {
    expect(specialtyCode(name)).toBe(code);
  });

  it("keeps to the 40 characters a code may have, without a dash at the end", () => {
    expect(specialtyCode(`${"a".repeat(39)} bệnh`)).toBe("a".repeat(39));
    expect(specialtyCode("Chuyên khoa có một cái tên rất là dài dòng và lê thê")).toHaveLength(40);
  });
});
