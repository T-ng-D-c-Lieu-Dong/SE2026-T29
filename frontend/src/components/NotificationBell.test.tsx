import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as live from "../api/live";
import { renderWithClient } from "../test/render";
import { NotificationBell } from "./NotificationBell";

vi.mock("../api/live", () => ({
  fetchNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

const mocked = vi.mocked(live);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("NotificationBell", () => {
  it("shows unread count badge and marks all notifications read", async () => {
    mocked.fetchNotifications.mockResolvedValue({
      unread_count: 1,
      items: [
        {
          id: "n-1",
          kind: "visit_called",
          title: "Đến lượt khám của bạn",
          body: "STT #1 · Mời vào phòng khám.",
          visit_id: "v-1",
          is_read: false,
          created_at: "2026-12-24T09:00:00+07:00",
        },
      ],
    });
    mocked.markAllNotificationsRead.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderWithClient(<NotificationBell />);

    const trigger = await screen.findByRole("button", { name: /Thông báo \(1 chưa đọc\)/ });
    await user.click(trigger);

    expect(await screen.findByText("Đến lượt khám của bạn")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Đọc tất cả" }));
    expect(mocked.markAllNotificationsRead).toHaveBeenCalledTimes(1);
  });
});
