import Tabs from "expo-router/js-tabs";
import { CalendarClock, CalendarDays, Clock, Compass, FileText, Inbox, UserRound } from "lucide-react-native";
import { useClockStatus } from "@/api/clock";
import { useInbox } from "@/api/queries";
import { tabIcon, useTabOptions } from "@/lib/tabs";

export default function CandidateTabs() {
  const options = useTabOptions();
  const inbox = useInbox();
  // The Clock tab only shows for people an employer has added to a team.
  const clock = useClockStatus();
  const onTeam = (clock.data?.employments.length ?? 0) > 0;
  const waiting = inbox.data
    ? inbox.data.clarifications.pending.length + inbox.data.invitations.filter((i) => i.status === "pending").length + inbox.data.interviews.filter((i) => i.canRespond && i.status === "proposed").length
    : 0;
  return (
    <Tabs screenOptions={options}>
      <Tabs.Screen name="discover" options={{ title: "Discover", tabBarIcon: tabIcon(Compass) }} />
      <Tabs.Screen name="applications" options={{ title: "Applications", tabBarIcon: tabIcon(FileText) }} />
      <Tabs.Screen
        name="inbox"
        options={{ title: "Inbox", tabBarIcon: tabIcon(Inbox), tabBarBadge: waiting || undefined, tabBarAccessibilityLabel: waiting ? `Inbox, ${waiting} waiting for you` : "Inbox" }}
      />
      {/* Clock lives inside the Work tab; its own route stays for links and notifications. */}
      <Tabs.Screen name="clock" options={{ title: "Clock", tabBarIcon: tabIcon(Clock), href: null }} />
      <Tabs.Screen name="shifts" options={{ title: "Work", tabBarIcon: tabIcon(CalendarDays), href: onTeam ? undefined : null, tabBarAccessibilityLabel: "Open Work" }} />
      <Tabs.Screen name="availability" options={{ title: "Availability", tabBarIcon: tabIcon(CalendarClock) }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: tabIcon(UserRound) }} />
    </Tabs>
  );
}
