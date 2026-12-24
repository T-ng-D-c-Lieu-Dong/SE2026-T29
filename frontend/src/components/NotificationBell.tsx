import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../api/live";
import { formatDateTime } from "../time";

export function NotificationBell(): ReactNode {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);

  const query = useQuery({
    queryKey: ["notifications"],
    queryFn: () => fetchNotifications(20),
    refetchInterval: 20_000,
    retry: 0,
  });

  const markOneMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const unread = query.data?.unread_count ?? 0;
  const items = query.data?.items ?? [];

  return (
    <div className="notif-bell">
      <button
        type="button"
        className="button button--on-dark button--sm notif-bell__trigger"
        aria-label={unread > 0 ? `Thông báo (${unread} chưa đọc)` : "Thông báo"}
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev);
        }}
      >
        Thông báo
        {unread > 0 ? <span className="notif-bell__badge">{unread}</span> : null}
      </button>

      {open ? (
        <div className="notif-popover" role="region" aria-label="Danh sách thông báo">
          <div className="notif-popover__head">
            <strong>Thông báo</strong>
            {unread > 0 ? (
              <button
                type="button"
                className="button button--ghost button--sm"
                disabled={markAllMutation.isPending}
                onClick={() => {
                  markAllMutation.mutate();
                }}
              >
                Đọc tất cả
              </button>
            ) : null}
          </div>

          {items.length === 0 ? (
            <p className="notif-popover__empty">Chưa có thông báo nào.</p>
          ) : (
            <ul className="notif-list">
              {items.map((item) => (
                <li
                  key={item.id}
                  className={`notif-item${item.is_read ? "" : " notif-item--unread"}`}
                >
                  <button
                    type="button"
                    className="notif-item__btn"
                    onClick={() => {
                      if (!item.is_read) {
                        markOneMutation.mutate(item.id);
                      }
                      setOpen(false);
                    }}
                  >
                    <span className="notif-item__title">{item.title}</span>
                    <span className="notif-item__body">{item.body}</span>
                    <span className="notif-item__time">{formatDateTime(item.created_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
