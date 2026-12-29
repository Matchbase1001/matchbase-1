import Tabs from "expo-router/js-tabs";
import { CalendarDays, CheckCheck, Ellipsis, House, Users } from "lucide-react-native";
import { useTeamsOverview } from "@/api/teams";
import { useTeamsWorkspace } from "@/lib/area";
import { tabIcon, useTabOptions } from "@/lib/tabs";

/** Matchbase Teams for employers: run the crew after hiring. */
export default function TeamsTabs() {
  const options = useTabOptions();
  const ws = useTeamsWorkspace();
  const overview = useTeamsOverview(ws);
  const a = overview.data?.approvals;
  const waiting = a ? a.shifts + a.leave + a.timesheets + (a.fixes ?? 0) : 0;
  return (
    <Tabs screenOptions={options}>
      <Tabs.Screen name="home" options={{ title: "Home", tabBarIcon: tabIcon(House) }} />
      <Tabs.Screen name="schedule" options={{ title: "Schedule", tabBarIcon: tabIcon(CalendarDays) }} />
      <Tabs.Screen name="people" options={{ title: "Employees", tabBarIcon: tabIcon(Users) }} />
      <Tabs.Screen
        name="approvals"
        options={{ title: "Approvals", tabBarIcon: tabIcon(CheckCheck), tabBarBadge: waiting || undefined, tabBarAccessibilityLabel: waiting ? `Approvals, ${waiting} waiting` : "Approvals" }}
      />
      <Tabs.Screen name="more" options={{ title: "More", tabBarIcon: tabIcon(Ellipsis) }} />
    </Tabs>
  );
}
