import { useState, type ReactNode } from "react";
import { CLINIC_FAQS } from "../clinicInfo";

export function ClinicFaq(): ReactNode {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section className="panel faq-section" aria-labelledby="faq-heading">
      <div className="panel__header">
        <div>
          <h2 id="faq-heading">Câu hỏi thường gặp</h2>
          <p className="panel__subtitle">
            Giải đáp nhanh về quy trình đặt khám, BHYT, đổi/huỷ lịch và đặt hộ người thân
          </p>
        </div>
      </div>
      <div className="faq-list">
        {CLINIC_FAQS.map((item, idx) => {
          const isOpen = openIdx === idx;
          return (
            <div key={item.q} className={`faq-item${isOpen ? " faq-item--open" : ""}`}>
              <button
                type="button"
                className="faq-item__trigger"
                aria-expanded={isOpen}
                onClick={() => {
                  setOpenIdx(isOpen ? null : idx);
                }}
              >
                <span>{item.q}</span>
                <span className="faq-item__chevron" aria-hidden="true">
                  {isOpen ? "−" : "+"}
                </span>
              </button>
              {isOpen ? <p className="faq-item__answer">{item.a}</p> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
