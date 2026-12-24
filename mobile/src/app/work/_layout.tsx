import Tabs from "expo-router/js-tabs";
import { CalendarDays, ClipboardList, Clock, Ellipsis, Timer } from "lucide-react-native";
import { usePickupShifts } from "@/api/roster";
import { tabIcon, useTabOptions } from "@/lib/tabs";

/** Matchbase Teams for staff: their workplace after getting the job. */
export default function WorkTabs() {
  const options = useTabOptions();
  const pickup = usePickupShifts();
  const open = pickup.data?.shifts.length ?? 0;
  return (
    <Tabs screenOptions={options}>
      <Tabs.Screen name="today" options={{ title: "Today", tabBarIcon: tabIcon(Clock) }} />
      <Tabs.Screen
        name="schedule"
        options={{ title: "Schedule", tabBarIcon: tabIcon(CalendarDays), tabBarBadge: open || undefined, tabBarAccessibilityLabel: open ? `Schedule, ${open} shifts to pick up` : "Schedule" }}
      />
      <Tabs.Screen name="requests" options={{ title: "Requests", tabBarIcon: tabIcon(ClipboardList) }} />
      <Tabs.Screen name="hours" options={{ title: "Hours", tabBarIcon: tabIcon(Timer) }} />
      <Tabs.Screen name="more" options={{ title: "More", tabBarIcon: tabIcon(Ellipsis) }} />
    </Tabs>
  );
}
