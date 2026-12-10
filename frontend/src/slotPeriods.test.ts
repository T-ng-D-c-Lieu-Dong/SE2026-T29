import { describe, expect, it } from "vitest";
import { groupSlotsByPeriod } from "./slotPeriods";

function slot(localTime: string): { starts_at: string } {
  return { starts_at: `2026-12-08T${localTime}:00+07:00` };
}

describe("groupSlotsByPeriod", () => {
  it("splits a day into dawn, morning, afternoon and evening in Vietnamese time", () => {
    const groups = groupSlotsByPeriod([
      slot("00:00"),
      slot("05:30"),
      slot("06:00"),
      slot("11:30"),
      slot("12:00"),
      slot("17:30"),
      slot("18:00"),
      slot("23:30"),
    ]);

    expect(groups.map((group) => group.label)).toEqual([
      "Rạng sáng",
      "Buổi sáng",
      "Buổi chiều",
      "Buổi tối",
    ]);
    expect(groups.map((group) => group.slots.length)).toEqual([2, 2, 2, 2]);
  });

  it("uses the booking timezone, not UTC", () => {
    // 23:30 UTC on 7 Dec is 06:30 on 8 Dec in Asia/Ho_Chi_Minh.
    const [group] = groupSlotsByPeriod([{ starts_at: "2026-12-07T23:30:00Z" }]);

    expect(group.id).toBe("morning");
  });

  it("keeps slot order and leaves out empty periods", () => {
    const groups = groupSlotsByPeriod([slot("23:00"), slot("23:30")]);

    expect(groups).toHaveLength(1);
    expect(groups[0].id).toBe("evening");
    expect(groups[0].slots.map((item) => item.starts_at)).toEqual([
      "2026-12-08T23:00:00+07:00",
      "2026-12-08T23:30:00+07:00",
    ]);
  });

  it("returns no groups for an empty day", () => {
    expect(groupSlotsByPeriod([])).toEqual([]);
  });
});
