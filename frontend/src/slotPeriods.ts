import { hourInBookingZone } from "./time";
import type { Slot } from "./types";

export type SlotPeriodId = "dawn" | "morning" | "afternoon" | "evening";

export interface SlotPeriod {
  id: SlotPeriodId;
  label: string;
  slots: Slot[];
}

const PERIODS: readonly { id: SlotPeriodId; label: string; startHour: number }[] = [
  { id: "dawn", label: "Rạng sáng", startHour: 0 },
  { id: "morning", label: "Buổi sáng", startHour: 6 },
  { id: "afternoon", label: "Buổi chiều", startHour: 12 },
  { id: "evening", label: "Buổi tối", startHour: 18 },
];

/**
 * Groups slots by time of day in the booking timezone. Slots keep their order inside a
 * period, periods stay in chronological order and periods without slots are left out.
 */
export function groupSlotsByPeriod(slots: readonly Slot[]): SlotPeriod[] {
  const groups: SlotPeriod[] = PERIODS.map(({ id, label }) => ({ id, label, slots: [] }));
  for (const slot of slots) {
    const hour = hourInBookingZone(slot.starts_at);
    let index = PERIODS.length - 1;
    while (index > 0 && hour < PERIODS[index].startHour) {
      index -= 1;
    }
    groups[index].slots.push(slot);
  }
  return groups.filter((group) => group.slots.length > 0);
}
