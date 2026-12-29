import Tabs from "expo-router/js-tabs";
import { CalendarDays, ClipboardList, Clock, Ellipsis, Timer } from "lucide-react-native";
import { useMyShifts, usePickupShifts } from "@/api/roster";
import { useClockStatus } from "@/api/clock";
import { useShiftReminders } from "@/lib/shift-reminders";
import { tabIcon, useTabOptions } from "@/lib/tabs";
import { t } from "@/lib/i18n";

/** Matchbase Teams for staff: their workplace after getting the job. */
export default function WorkTabs() {
  const options = useTabOptions();
  const pickup = usePickupShifts();
  const open = pickup.data?.shifts.length ?? 0;
  // Shift-in-1-hour and still-clocked-in reminders, kept in step with the latest roster.
  const shifts = useMyShifts();
  const clock = useClockStatus();
  useShiftReminders(shifts.data?.shifts, clock.data?.employments);
  return (
    <Tabs screenOptions={options}>
      <Tabs.Screen name="today" options={{ title: t("Today"), tabBarIcon: tabIcon(Clock) }} />
      <Tabs.Screen
        name="schedule"
        options={{ title: t("Schedule"), tabBarIcon: tabIcon(CalendarDays), tabBarBadge: open || undefined, tabBarAccessibilityLabel: open ? `Schedule, ${open} shifts to pick up` : t("Schedule") }}
      />
      <Tabs.Screen name="requests" options={{ title: t("Time off"), tabBarIcon: tabIcon(ClipboardList) }} />
      <Tabs.Screen name="hours" options={{ title: t("Hours"), tabBarIcon: tabIcon(Timer) }} />
      <Tabs.Screen name="more" options={{ title: t("More"), tabBarIcon: tabIcon(Ellipsis) }} />
    </Tabs>
  );
}
