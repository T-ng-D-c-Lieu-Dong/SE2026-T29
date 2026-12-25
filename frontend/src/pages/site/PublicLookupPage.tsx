import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { describeError } from "../../api/client";
import { lookupPublicVisit } from "../../api/patientExperience";
import { ErrorBanner } from "../../components/Banners";
import { BookingTicketCard } from "../../components/BookingTicketCard";
import { ClipboardListIcon } from "../../components/Icons";
import type { Account, PublicVisitLookup } from "../../types";
import { SiteFrame } from "./SiteFrame";

/** Guest appointment lookup: enter booking code + phone number to open the QR e-ticket and live
 * queue status without signing in. */
export function PublicLookupPage({ account }: { account?: Account }): ReactNode {
  const [bookingCode, setBookingCode] = useState("");
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState<PublicVisitLookup | null>(null);

  const lookupMutation = useMutation({
    mutationFn: lookupPublicVisit,
    onSuccess: (data) => {
      setResult(data);
    },
    onError: () => {
      setResult(null);
    },
  });

  const error = lookupMutation.error ? describeError(lookupMutation.error) : null;

  return (
    <SiteFrame
      account={account}
      page="lookup"
      title="Tra cứu phiếu khám điện tử"
      subtitle="Nhập mã lịch khám và số điện thoại người khám để xem mã QR check-in và tiến độ hàng đợi — không cần đăng nhập."
    >
      <main className="container layout layout--single layout--narrow">
        <section className="panel" aria-labelledby="lookup-heading">
          <div className="panel__header">
            <div className="panel__title">
              <span className="panel__icon" aria-hidden="true">
                <ClipboardListIcon />
              </span>
              <div>
                <h2 id="lookup-heading">Tra cứu nhanh lịch hẹn</h2>
                <p className="panel__subtitle">
                  Hỗ trợ cả lịch đặt trực tuyến, đặt hộ người thân và đặt trực tiếp tại quầy lễ tân
                </p>
              </div>
            </div>
          </div>

          <form
            className="lookup-form"
            onSubmit={(event) => {
              event.preventDefault();
              lookupMutation.mutate({
                booking_code: bookingCode.trim().toUpperCase(),
                phone: phone.trim(),
              });
            }}
          >
            <div className="field-row">
              <label className="field">
                <span>Mã lịch khám</span>
                <input
                  name="booking_code"
                  required
                  maxLength={16}
                  placeholder="Ví dụ: K7Q2M9XA"
                  value={bookingCode}
                  onChange={(event) => {
                    setBookingCode(event.target.value.toUpperCase());
                  }}
                />
              </label>
              <label className="field">
                <span>Số điện thoại người khám</span>
                <input
                  type="tel"
                  name="phone"
                  required
                  maxLength={24}
                  placeholder="Ví dụ: 0912345678"
                  value={phone}
                  onChange={(event) => {
                    setPhone(event.target.value);
                  }}
                />
              </label>
            </div>

            {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

            <button
              type="submit"
              className="button button--primary"
              disabled={lookupMutation.isPending}
            >
              {lookupMutation.isPending ? "Đang tra cứu…" : "Tra cứu phiếu khám"}
            </button>
          </form>
        </section>

        {result ? (
          <section className="panel" aria-label="Kết quả tra cứu phiếu khám">
            <BookingTicketCard
              headline="Đã tìm thấy phiếu khám của bạn"
              subline="Để bảo mật thông tin y tế, trang tra cứu công khai chỉ hiển thị thông tin vé khám và tiến độ hàng đợi."
              data={{
                bookingCode: result.booking_code,
                startsAt: result.starts_at,
                status: result.status,
                doctor: result.doctor,
                consultationFee: result.consultation_fee,
                patientName: result.patient_name_masked,
                queueNumber: result.queue_number,
                currentQueueNumber: result.current_queue_number,
                aheadInQueue: result.ahead_in_queue,
                estimatedWaitMinutes: result.estimated_wait_minutes,
              }}
            />
          </section>
        ) : null}
      </main>
    </SiteFrame>
  );
}
