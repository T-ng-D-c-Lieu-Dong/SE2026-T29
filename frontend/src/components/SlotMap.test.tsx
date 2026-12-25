import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithClient } from "../test/render";
import { SlotMap } from "./SlotMap";

describe("SlotMap", () => {
  it("renders legend, disables booked/held/off slots, and selects available slot", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    const expires = new Date(Date.now() + 4 * 60_000).toISOString();

    renderWithClient(
      <SlotMap
        entries={[
          {
            starts_at: "2026-12-25T08:00:00+07:00",
            ends_at: "2026-12-25T08:30:00+07:00",
            state: "booked",
            held_by_me: false,
            hold_expires_at: null,
          },
          {
            starts_at: "2026-12-25T08:30:00+07:00",
            ends_at: "2026-12-25T09:00:00+07:00",
            state: "held",
            held_by_me: false,
            hold_expires_at: expires,
          },
          {
            starts_at: "2026-12-25T09:00:00+07:00",
            ends_at: "2026-12-25T09:30:00+07:00",
            state: "available",
            held_by_me: false,
            hold_expires_at: null,
          },
          {
            starts_at: "2026-12-25T09:30:00+07:00",
            ends_at: "2026-12-25T10:00:00+07:00",
            state: "time_off",
            held_by_me: false,
            hold_expires_at: null,
          },
        ]}
        isLoading={false}
        error={null}
        selectedSlot="2026-12-25T09:00:00+07:00"
        holdExpiresAt={expires}
        disabled={false}
        onSelect={onSelect}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText(/Trống \(1\)/)).toBeVisible();
    expect(screen.getByText(/Đã đặt \(1\)/)).toBeVisible();
    expect(screen.getByTestId("hold-banner")).toHaveTextContent(/Đang giữ khung giờ 09:00/);
    expect(screen.getByRole("button", { name: /^08:00/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^08:30/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^09:30/ })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "09:00" }));
    expect(onSelect).toHaveBeenCalledWith("2026-12-25T09:00:00+07:00");
  });
});
