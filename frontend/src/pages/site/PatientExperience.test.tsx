import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "../../api/auth";
import * as clinic from "../../api/clinic";
import * as live from "../../api/live";
import * as patientExp from "../../api/patientExperience";
import { QrCodeSvg } from "../../components/QrCodeSvg";
import { ReviewDialog } from "../../components/ReviewDialog";
import { encodeQrMatrix } from "../../qrEncode";
import { bookedVisit, cardiologist, patientAccount, SLOT } from "../../test/fixtures";
import { renderWithClient } from "../../test/render";
import type { DoctorDetail, DoctorDirectoryItem, FamilyMember } from "../../types";
import { BookingPage } from "./BookingPage";
import { DoctorDetailPage } from "./DoctorDetailPage";
import { DoctorsDirectoryPage } from "./DoctorsDirectoryPage";
import { ProfilePage } from "./ProfilePage";
import { PublicLookupPage } from "./PublicLookupPage";
import { doctorDetailHref, doctorIdFromHash, siteHref, sitePageFromHash } from "./routes";

vi.mock("../../api/auth", () => ({
  login: vi.fn(),
  register: vi.fn(),
  logout: vi.fn(),
  updateMe: vi.fn(),
  changePassword: vi.fn(),
}));

vi.mock("../../api/clinic", () => ({
  fetchVersion: vi.fn(),
  fetchSpecialties: vi.fn(),
  fetchDoctors: vi.fn(),
  fetchDoctorSlots: vi.fn(),
  fetchDoctorAvailableDays: vi.fn(),
  bookVisit: vi.fn(),
}));

vi.mock("../../api/live", () => ({
  getBookingHolderToken: () => "test-holder-token-1234",
  fetchClinicLiveStatus: vi.fn(),
  fetchDoctorSlotMap: vi.fn(),
  createSlotHold: vi.fn(),
  releaseSlotHold: vi.fn(),
  fetchNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

vi.mock("../../api/patientExperience", () => ({
  fetchDoctorDirectory: vi.fn(),
  fetchDoctorDetail: vi.fn(),
  createVisitReview: vi.fn(),
  fetchFamilyMembers: vi.fn(),
  createFamilyMember: vi.fn(),
  updateFamilyMember: vi.fn(),
  deleteFamilyMember: vi.fn(),
  lookupPublicVisit: vi.fn(),
  fetchWaitlist: vi.fn(),
  joinWaitlist: vi.fn(),
  cancelWaitlist: vi.fn(),
}));

const mockedAuth = vi.mocked(auth);
const mockedClinic = vi.mocked(clinic);
const mockedLive = vi.mocked(live);
const mockedExp = vi.mocked(patientExp);

const directoryDoctor: DoctorDirectoryItem = {
  ...cardiologist,
  consultation_fee: 350000,
  experience_years: 15,
  bio: "Chuyên sâu tim mạch lâm sàng và kiểm soát huyết áp.",
  languages: "Tiếng Việt, Tiếng Anh",
  accepts_insurance: true,
  avg_rating: 4.9,
  review_count: 18,
  top_tags: ["Bác sĩ tận tâm", "Đúng giờ"],
  next_available_slot: SLOT,
  next_available_date: "2026-12-14",
  upcoming_slots: [{ starts_at: SLOT, ends_at: "2026-12-14T09:40:00+07:00" }],
  available_slots_today: 4,
};

const doctorDetailFixture: DoctorDetail = {
  doctor: directoryDoctor,
  reviews: {
    avg_rating: 4.9,
    review_count: 2,
    rating_breakdown: { "5": 2, "4": 0, "3": 0, "2": 0, "1": 0 },
    tag_counts: [
      { tag: "Bác sĩ tận tâm", count: 2 },
      { tag: "Giải thích dễ hiểu", count: 1 },
    ],
    items: [
      {
        id: "rev-1",
        appointment_id: "v-old",
        doctor_id: "d-1",
        reviewer_name: "Nguyễn V*** A",
        rating: 5,
        tags: ["Bác sĩ tận tâm"],
        comment: "Bác sĩ tư vấn kỹ và dễ hiểu.",
        created_at: "2026-12-10T03:00:00+00:00",
      },
    ],
  },
};

const motherMember: FamilyMember = {
  id: "fam-1",
  full_name: "Nguyễn Thị Mẹ",
  date_of_birth: "1960-03-15",
  gender: "female",
  phone: "0911222333",
  relationship: "parent",
  allergies: "Penicillin",
  chronic_conditions: "Tăng huyết áp",
  created_at: "2026-12-01T00:00:00+00:00",
};

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = "";
  mockedClinic.fetchVersion.mockResolvedValue({ release: "v2.0.0", commit_sha: "abcdef1234567" });
  mockedClinic.fetchSpecialties.mockResolvedValue([
    { id: "s-1", code: "tim-mach", name: "Tim mạch", description: "Huyết áp", is_active: true },
  ]);
  mockedClinic.fetchDoctors.mockResolvedValue([directoryDoctor]);
  mockedClinic.fetchDoctorAvailableDays.mockResolvedValue([]);
  mockedClinic.fetchDoctorSlots.mockResolvedValue([{ starts_at: SLOT }]);
  mockedLive.fetchNotifications.mockResolvedValue({ items: [], unread_count: 0 });
  mockedLive.fetchDoctorSlotMap.mockResolvedValue([
    {
      starts_at: SLOT,
      ends_at: "2026-12-14T09:40:00+07:00",
      state: "available",
      held_by_me: false,
      hold_expires_at: null,
    },
  ]);
  mockedLive.createSlotHold.mockResolvedValue({
    id: "hold-1",
    doctor_id: "d-1",
    starts_at: SLOT,
    ends_at: "2026-12-14T09:40:00+07:00",
    expires_at: "2026-12-24T10:00:00+00:00",
  });
  mockedExp.fetchDoctorDirectory.mockResolvedValue([directoryDoctor]);
  mockedExp.fetchDoctorDetail.mockResolvedValue(doctorDetailFixture);
  mockedExp.fetchFamilyMembers.mockResolvedValue([motherMember]);
  mockedExp.fetchWaitlist.mockResolvedValue([]);
});

describe("QR code generator", () => {
  it("builds a valid Version 2 QR matrix with finder patterns and renders an accessible SVG", () => {
    const matrix = encodeQrMatrix("ANTAM-VISIT:K7Q2M9XA");
    expect(matrix.length).toBe(25);
    expect(matrix[0]?.[0]).toBe(true);
    expect(matrix[3]?.[3]).toBe(true);
    expect(matrix[0]?.[24]).toBe(true);
    expect(matrix[24]?.[0]).toBe(true);

    renderWithClient(<QrCodeSvg value="ANTAM-VISIT:K7Q2M9XA" />);
    expect(screen.getByRole("img", { name: /Mã QR check-in/ })).toBeVisible();
  });
});

describe("Patient discovery routes", () => {
  it("parses doctors directory, doctor detail, lookup, and keeps #/bac-si off patient routes", () => {
    expect(sitePageFromHash("#/chuyen-gia")).toBe("doctors");
    expect(sitePageFromHash(doctorDetailHref("d-1"))).toBe("doctor-detail");
    expect(doctorIdFromHash("#/chuyen-gia/d-1?date=2026-12-25")).toBe("d-1");
    expect(sitePageFromHash(siteHref("lookup"))).toBe("lookup");
    expect(sitePageFromHash("#/bac-si")).toBe("home");
  });
});

describe("DoctorsDirectoryPage & DoctorDetailPage", () => {
  it("renders BookingCare-style cards with fees, rating, insurance, and clickable inline slots", async () => {
    const user = userEvent.setup();
    renderWithClient(<DoctorsDirectoryPage />);

    expect(await screen.findByText("ThS.BS Nguyễn Văn An")).toBeVisible();
    expect(screen.getByText(/350\.000 đ/)).toBeVisible();
    expect(screen.getByText(/4\.9 \(18\)/)).toBeVisible();
    expect(screen.getByRole("link", { name: "09:20" })).toHaveAttribute(
      "href",
      expect.stringContaining("#/dat-lich?"),
    );

    await user.click(screen.getByRole("button", { name: "Còn lịch hôm nay" }));
    expect(mockedExp.fetchDoctorDirectory).toHaveBeenLastCalledWith(
      expect.objectContaining({ availableToday: true }),
    );
  });

  it("shows verified reviews on DoctorDetailPage and allows joining waitlist when day is full", async () => {
    mockedLive.fetchDoctorSlotMap.mockResolvedValue([]);
    mockedExp.joinWaitlist.mockResolvedValue({
      id: "wl-1",
      doctor_id: "d-1",
      doctor_name: "Nguyễn Văn An",
      doctor_title: "ThS.BS",
      specialty_name: "Tim mạch",
      desired_date: "2026-12-24",
      period: "morning",
      status: "active",
      created_at: "2026-12-24T01:00:00+00:00",
      notified_at: null,
    });
    const user = userEvent.setup();
    renderWithClient(<DoctorDetailPage doctorId="d-1" account={patientAccount} />);

    expect(await screen.findByText("Bác sĩ tư vấn kỹ và dễ hiểu.")).toBeVisible();
    expect(screen.getByText(/Nguyễn V\*\*\* A/)).toBeVisible();

    await user.selectOptions(await screen.findByLabelText("Buổi mong muốn"), "morning");
    await user.click(screen.getByRole("button", { name: "Báo tôi khi có lịch trống" }));

    expect(await screen.findByRole("status")).toHaveTextContent(/Đã đăng ký nhận thông báo/);
    expect(mockedExp.joinWaitlist).toHaveBeenCalledWith(
      expect.objectContaining({ doctor_id: "d-1", period: "morning" }),
    );
  });
});

describe("PublicLookupPage", () => {
  it("looks up a visit without sign-in and shows QR ticket with live queue progress", async () => {
    mockedExp.lookupPublicVisit.mockResolvedValue({
      booking_code: "K7Q2M9XA",
      starts_at: SLOT,
      ends_at: "2026-12-14T09:40:00+07:00",
      status: "checked_in",
      doctor: bookedVisit.doctor,
      consultation_fee: 350000,
      patient_name_masked: "Trần T*** Lan",
      booking_source: "online",
      queue_number: 5,
      queue_date: "2026-12-14",
      current_queue_number: 3,
      ahead_in_queue: 1,
      estimated_wait_minutes: 30,
    });
    const user = userEvent.setup();
    renderWithClient(<PublicLookupPage />);

    await user.type(screen.getByLabelText("Mã lịch khám"), "k7q2m9xa");
    await user.type(screen.getByLabelText("Số điện thoại người khám"), "0912345678");
    await user.click(screen.getByRole("button", { name: "Tra cứu phiếu khám" }));

    expect(await screen.findByText("Đã tìm thấy phiếu khám của bạn")).toBeVisible();
    expect(screen.getByRole("img", { name: /Mã QR check-in/ })).toBeVisible();
    expect(screen.getByText(/Số thứ tự #5/)).toBeVisible();
    expect(screen.getByText(/Trần T\*\*\* Lan/)).toBeVisible();
    expect(mockedExp.lookupPublicVisit.mock.calls[0]?.[0]).toEqual({
      booking_code: "K7Q2M9XA",
      phone: "0912345678",
    });
  });
});

describe("ReviewDialog", () => {
  it("submits verified rating, quick tags, and comment", async () => {
    mockedExp.createVisitReview.mockResolvedValue({
      id: "rev-2",
      appointment_id: "v-1",
      doctor_id: "d-1",
      reviewer_name: "Trần T*** Lan",
      rating: 4,
      tags: ["Đúng giờ"],
      comment: "Khám nhanh và thân thiện",
      created_at: "2026-12-24T01:00:00+00:00",
    });
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    renderWithClient(<ReviewDialog visit={bookedVisit} onSuccess={onSuccess} onClose={vi.fn()} />);

    await user.click(screen.getByRole("radio", { name: "4 sao" }));
    await user.click(screen.getByRole("button", { name: "Đúng giờ" }));
    await user.type(screen.getByLabelText(/Nhận xét thêm/), "Khám nhanh và thân thiện");
    await user.click(screen.getByRole("button", { name: "Gửi đánh giá xác thực" }));

    expect(mockedExp.createVisitReview).toHaveBeenCalledWith("v-1", {
      rating: 4,
      tags: ["Đúng giờ"],
      comment: "Khám nhanh và thân thiện",
    });
    expect(onSuccess).toHaveBeenCalled();
  });
});

describe("BookingPage family booking & inline auth", () => {
  it("books for a saved family member and renders the QR e-ticket confirmation", async () => {
    mockedClinic.bookVisit.mockResolvedValue({
      ...bookedVisit,
      patient_id: motherMember.id,
      patient_name: motherMember.full_name,
      patient_relationship: "parent",
    });
    const user = userEvent.setup();
    renderWithClient(<BookingPage account={patientAccount} />);

    await screen.findByRole("option", { name: "Tim mạch" });
    await user.selectOptions(screen.getByLabelText("Chuyên khoa"), "Tim mạch");
    await user.click(await screen.findByRole("button", { name: /ThS\.BS Nguyễn Văn An/ }));
    await user.click(await screen.findByRole("button", { name: /09:20/ }));

    await user.click(screen.getByRole("button", { name: /Cho người thân/ }));
    await user.click(screen.getByRole("button", { name: "Đặt lịch khám" }));

    expect(await screen.findByText("Đặt lịch khám thành công!")).toBeVisible();
    expect(screen.getByRole("img", { name: /Mã QR check-in/ })).toBeVisible();
    expect(mockedClinic.bookVisit.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        doctor_id: "d-1",
        starts_at: SLOT,
        patient_id: "fam-1",
      }),
    );
  });

  it("opens inline auth modal for guests instead of leaving the booking flow", async () => {
    mockedAuth.login.mockResolvedValue(patientAccount);
    mockedClinic.bookVisit.mockResolvedValue(bookedVisit);
    const user = userEvent.setup();
    renderWithClient(<BookingPage />);

    await screen.findByRole("option", { name: "Tim mạch" });
    await user.selectOptions(screen.getByLabelText("Chuyên khoa"), "Tim mạch");
    await user.click(await screen.findByRole("button", { name: /ThS\.BS Nguyễn Văn An/ }));
    await user.click(await screen.findByRole("button", { name: /09:20/ }));
    await user.click(screen.getByRole("button", { name: "Đăng nhập để đặt lịch" }));

    const dialog = await screen.findByRole("dialog", { name: /Đăng nhập để hoàn tất đặt lịch/ });
    await user.type(within(dialog).getByLabelText("Email"), "lan@example.test");
    await user.type(within(dialog).getByLabelText("Mật khẩu"), "password123");
    await user.click(within(dialog).getByRole("button", { name: /Đăng nhập & Xác nhận đặt lịch/ }));

    expect(mockedAuth.login.mock.calls[0]?.[0]).toEqual({
      email: "lan@example.test",
      password: "password123",
    });
    expect(await screen.findByText("Đặt lịch khám thành công!")).toBeVisible();
  });
});

describe("ProfilePage family & waitlist management", () => {
  it("lists family members and lets a patient add and remove one", async () => {
    mockedExp.createFamilyMember.mockResolvedValue({
      ...motherMember,
      id: "fam-2",
      full_name: "Trần Văn Con",
      relationship: "child",
    });
    mockedExp.deleteFamilyMember.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithClient(<ProfilePage account={patientAccount} />);

    expect(await screen.findByText("Nguyễn Thị Mẹ")).toBeVisible();
    await user.type(screen.getByLabelText("Họ và tên người thân"), "Trần Văn Con");
    await user.selectOptions(screen.getByLabelText("Mối quan hệ"), "child");
    await user.type(screen.getByLabelText("Ngày sinh người thân"), "2018-05-01");
    await user.type(screen.getByLabelText("Số điện thoại liên hệ"), "0988111222");
    await user.click(screen.getByRole("button", { name: "Thêm người thân" }));

    expect(mockedExp.createFamilyMember.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ full_name: "Trần Văn Con", relationship: "child" }),
    );
    await user.click(screen.getByRole("button", { name: "Xoá" }));
    expect(mockedExp.deleteFamilyMember.mock.calls[0]?.[0]).toBe("fam-1");
  });
});
