import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { describeError } from "../api/client";
import { createVisitReview } from "../api/patientExperience";
import { REVIEW_TAG_OPTIONS } from "../clinicInfo";
import { doctorLabel } from "../labels";
import { formatDate } from "../time";
import type { Visit } from "../types";
import { ErrorBanner } from "./Banners";

const RATING_LABELS: Record<number, string> = {
  1: "Chưa hài lòng",
  2: "Cần cải thiện",
  3: "Bình thường",
  4: "Hài lòng",
  5: "Rất hài lòng",
};

interface ReviewDialogProps {
  visit: Visit;
  onSuccess: () => void;
  onClose: () => void;
}

export function ReviewDialog({ visit, onSuccess, onClose }: ReviewDialogProps): ReactNode {
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(5);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      createVisitReview(visit.id, {
        rating,
        tags,
        comment: comment.trim() === "" ? null : comment.trim(),
      }),
    onSuccess: () => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["visits"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-directory"] }),
        queryClient.invalidateQueries({ queryKey: ["doctor-detail", visit.doctor.id] }),
      ]);
      onSuccess();
    },
  });

  function toggleTag(tag: string): void {
    setTags((prev) => (prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]));
  }

  const error = mutation.error ? describeError(mutation.error) : null;

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-dialog-title"
      >
        <div className="dialog__head">
          <div>
            <h2 id="review-dialog-title">Đánh giá lượt khám</h2>
            <p className="dialog__sub">
              {doctorLabel(visit.doctor)} · {visit.doctor.specialty_name} ·{" "}
              {formatDate(visit.starts_at)}
            </p>
          </div>
          <button type="button" className="button button--ghost button--sm" onClick={onClose}>
            Đóng
          </button>
        </div>

        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate();
          }}
        >
          <div className="review-stars-picker">
            <span className="review-stars-picker__label">Mức độ hài lòng của bạn</span>
            <div className="review-stars-picker__row" role="radiogroup" aria-label="Số sao">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  role="radio"
                  aria-checked={rating === star}
                  aria-label={`${star} sao`}
                  className={`star-btn${star <= rating ? " star-btn--active" : ""}`}
                  onClick={() => {
                    setRating(star);
                  }}
                >
                  ★
                </button>
              ))}
              <strong className="review-stars-picker__text">{RATING_LABELS[rating]}</strong>
            </div>
          </div>

          <div className="review-tags-picker">
            <span className="review-stars-picker__label">Điểm bạn ấn tượng (chọn nhiều)</span>
            <div className="chip-group">
              {REVIEW_TAG_OPTIONS.map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    className={`choice-chip${active ? " choice-chip--active" : ""}`}
                    onClick={() => {
                      toggleTag(tag);
                    }}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="field">
            <span>Nhận xét thêm (không bắt buộc)</span>
            <textarea
              rows={3}
              maxLength={500}
              placeholder="Chia sẻ trải nghiệm thực tế để giúp các bệnh nhân khác lựa chọn bác sĩ phù hợp…"
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
              }}
            />
          </label>

          {error ? <ErrorBanner message={error.message} traceId={error.traceId} /> : null}

          <div className="dialog__actions">
            <button type="button" className="button button--ghost" onClick={onClose}>
              Để sau
            </button>
            <button
              type="submit"
              className="button button--primary"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Đang gửi…" : "Gửi đánh giá xác thực"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
