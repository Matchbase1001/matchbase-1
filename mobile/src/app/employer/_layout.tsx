import Tabs from "expo-router/js-tabs";
import { Bell, Briefcase, CalendarClock, Ellipsis, LayoutDashboard } from "lucide-react-native";
import { useNotifications } from "@/api/queries";
import { tabIcon, useTabOptions } from "@/lib/tabs";

export default function EmployerTabs() {
  const options = useTabOptions();
  const notifications = useNotifications();
  const unread = notifications.data?.unread ?? 0;
  return (
    <Tabs screenOptions={options}>
      <Tabs.Screen name="dashboard" options={{ title: "Dashboard", tabBarIcon: tabIcon(LayoutDashboard) }} />
      <Tabs.Screen name="jobs" options={{ title: "Jobs", tabBarIcon: tabIcon(Briefcase) }} />
      <Tabs.Screen name="interviews" options={{ title: "Interviews", tabBarIcon: tabIcon(CalendarClock) }} />
      <Tabs.Screen
        name="notifications"
        options={{ title: "Notifications", tabBarIcon: tabIcon(Bell), tabBarBadge: unread || undefined, tabBarAccessibilityLabel: unread ? `Notifications, ${unread} unread` : "Notifications" }}
      />
      <Tabs.Screen name="more" options={{ title: "More", tabBarIcon: tabIcon(Ellipsis) }} />
    </Tabs>
  );
}
