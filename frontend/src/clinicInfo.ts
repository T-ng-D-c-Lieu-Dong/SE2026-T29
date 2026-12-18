/** What the home page says about the clinic. Edit this file to change it, then build and deploy:
 * it is not stored in the database. Specialties, doctors and rooms come from the API. */
export const CLINIC_INFO = {
  name: "Phòng khám đa khoa",
  tagline: "Đặt lịch khám trực tuyến",
  headline: "Khám đúng giờ, không phải xếp hàng chờ",
  intro:
    "Xem bác sĩ và giờ khám còn trống của từng chuyên khoa, đặt lịch trong vài bước và nhận mã lịch để đọc cho lễ tân khi đến.",
  address: "Số 1 Đường Mẫu, Phường Mẫu, TP. Hồ Chí Minh",
  hotline: "1900 0000",
  openingHours: [
    { days: "Thứ 2 – Thứ 6", hours: "07:00 – 17:00" },
    { days: "Thứ 7, Chủ nhật", hours: "07:00 – 11:30" },
  ],
  /** One line under the opening hours. */
  hoursNote: "Giờ khám của từng bác sĩ xem ở trang Đặt lịch.",
} as const;

/** The hotline as a `tel:` link: digits only. */
export function hotlineHref(hotline: string = CLINIC_INFO.hotline): string {
  return `tel:${hotline.replace(/[^\d+]/g, "")}`;
}
