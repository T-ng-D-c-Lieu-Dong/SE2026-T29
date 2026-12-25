/** Public clinic details, patient-friendly symptom shortcuts, FAQs, and preparation checklists. */
export const CLINIC_INFO = {
  name: "Phòng khám Đa khoa An Tâm",
  shortName: "An Tâm Clinic",
  tagline: "Đặt lịch khám trực tuyến · Không phải xếp hàng",
  headline: "Khám đúng giờ, không phải xếp hàng chờ",
  intro:
    "Tìm bác sĩ chuyên khoa phù hợp theo triệu chứng, xem lịch trống theo thời gian thực và nhận phiếu khám QR ngay lập tức.",
  address: "Số 128 Nguyễn Thị Minh Khai, Phường Võ Thị Sáu, Quận 3, TP. Hồ Chí Minh",
  mapsUrl: "https://maps.google.com/?q=128+Nguyen+Thi+Minh+Khai+Quan+3+TP+HCM",
  hotline: "1900 6868",
  emergencyNote:
    "Trường hợp cấp cứu (đau tức ngực dữ dội, khó thở, ngất xỉu, chấn thương nặng), vui lòng gọi ngay 115 hoặc đến khoa Cấp cứu gần nhất.",
  openingHours: [
    { days: "Thứ 2 – Thứ 6", hours: "07:30 – 17:30" },
    { days: "Thứ 7, Chủ nhật", hours: "07:30 – 11:30" },
  ],
  hoursNote: "Đặt lịch trực tuyến miễn phí 24/7. Thanh toán trực tiếp tại phòng khám.",
} as const;

export const SYMPTOM_SHORTCUTS = [
  { label: "Sốt · Ho · Mệt mỏi", query: "sốt" },
  { label: "Đau ngực · Huyết áp", query: "huyết áp" },
  { label: "Khám trẻ em", query: "trẻ em" },
  { label: "Dị ứng · Da liễu", query: "dị ứng" },
  { label: "Viêm xoang · Đau họng", query: "viêm xoang" },
  { label: "Đau lưng · Xương khớp", query: "đau lưng" },
] as const;

export const QUICK_REASON_CHIPS = [
  "Khám sức khoẻ tổng quát",
  "Tái khám theo hẹn",
  "Sốt, ho, đau họng",
  "Đau đầu, mất ngủ, chóng mặt",
  "Đau tức ngực / đo huyết áp",
  "Đau dạ dày, rối loạn tiêu hoá",
  "Đau nhức xương khớp",
] as const;

export const REVIEW_TAG_OPTIONS = [
  "Bác sĩ tận tâm",
  "Giải thích dễ hiểu",
  "Đúng giờ",
  "Chuyên môn cao",
  "Phòng khám sạch sẽ",
  "Thân thiện với trẻ em",
] as const;

export const PRE_VISIT_CHECKLIST = [
  "Có mặt trước giờ hẹn 15 phút và đưa mã QR hoặc mã lịch tại quầy lễ tân.",
  "Mang theo CCCD/CMND và thẻ BHYT (nếu khám theo diện bảo hiểm).",
  "Mang theo đơn thuốc đang sử dụng hoặc kết quả xét nghiệm gần nhất (nếu có).",
  "Nếu dự kiến xét nghiệm máu/mỡ máu, nên nhịn ăn 8 tiếng trước khi khám (uống nước lọc bình thường).",
] as const;

export const CLINIC_FAQS = [
  {
    q: "Đặt lịch khám trực tuyến có mất phí đặt chỗ không?",
    a: "Hoàn toàn miễn phí. Bạn chỉ thanh toán chi phí khám theo đúng giá niêm yết công khai khi đến khám tại phòng khám.",
  },
  {
    q: "Tôi có thể đặt lịch khám hộ cho bố mẹ hoặc con nhỏ không?",
    a: "Có. Trong mục Hồ sơ cá nhân hoặc ngay tại bước Xác nhận đặt lịch, bạn có thể lưu hồ sơ người thân để đặt khám hộ — bệnh án và dị ứng của từng người được tách riêng hoàn toàn.",
  },
  {
    q: "Tôi đến phòng khám thì cần làm thủ tục gì?",
    a: "Bạn chỉ cần mở Phiếu khám điện tử (có mã QR và mã 8 ký tự) trong mục Lịch của tôi hoặc Tra cứu lịch, đưa cho lễ tân quét để nhận Số thứ tự (STT) vào thẳng phòng khám.",
  },
  {
    q: "Nếu bận đột xuất thì đổi hoặc huỷ lịch thế nào?",
    a: "Bạn có thể đổi sang giờ/ngày khác hoặc huỷ lịch trực tiếp trong mục Lịch của tôi miễn phí trước giờ khám ít nhất 2 tiếng (hoặc trong vòng 15 phút sau khi vừa đặt).",
  },
  {
    q: "Khi bác sĩ đã kín lịch hôm nay thì phải làm sao?",
    a: "Bạn có thể bấm 'Nhảy tới ngày trống gần nhất' hoặc đăng ký 'Báo tôi khi có lịch trống' — hệ thống sẽ gửi thông báo ngay lập tức nếu có bệnh nhân khác huỷ lịch.",
  },
] as const;

/** The hotline as a `tel:` link: digits only. */
export function hotlineHref(hotline: string = CLINIC_INFO.hotline): string {
  return `tel:${hotline.replace(/[^\d+]/g, "")}`;
}
