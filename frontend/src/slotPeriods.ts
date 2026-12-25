import { hourInBookingZone } from "./time";
import type { Slot } from "./types";

export type SlotPeriodId = "dawn" | "morning" | "afternoon" | "evening";

export interface SlotPeriod<T extends Slot = Slot> {
  id: SlotPeriodId;
  label: string;
  slots: T[];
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
export function groupSlotsByPeriod<T extends Slot>(slots: readonly T[]): SlotPeriod<T>[] {
  const groups: SlotPeriod<T>[] = PERIODS.map(({ id, label }) => ({ id, label, slots: [] }));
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
