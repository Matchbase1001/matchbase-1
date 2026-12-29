import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Building2, CalendarClock, CalendarPlus, Search, UserRound, MessageCircle, CheckSquare, Megaphone } from "lucide-react-native";
import { useMyWork } from "@/api/teams";
import { AccountRows } from "@/components/account-rows";
import { ListRow, Screen, Section, SwitchRow, useToast, VStack } from "@/components/ui";
import { addShiftsToCalendar } from "@/lib/calendar-subscribe";
import { remindersOn, setRemindersOn } from "@/lib/shift-reminders";
import { rememberArea } from "@/lib/area";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

export default function WorkMore() {
  const work = useMyWork();
  const toast = useToast();
  const [reminders, setReminders] = useState(true);
  useEffect(() => {
    void remindersOn().then(setReminders);
  }, []);
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Section title={t("Your workplaces")}>
          {(work.data?.employments ?? []).map((e) => (
            <ListRow
              key={e.employmentId}
              title={e.orgName}
              subtitle={`${e.roleTitle}${e.workplaceLabel && e.workplaceLabel !== e.orgName ? ` · ${e.workplaceLabel}` : ""}`}
              icon={Building2}
              chevron={false}
            />
          ))}
        </Section>
        <Section title={t("Shifts")} footer={t("Reminders come from this phone: an hour before each confirmed shift, and if you're still clocked in 30 minutes after a shift ends.")}>
          <SwitchRow
            title={t("Shift reminders")}
            value={reminders}
            onValueChange={(v) => {
              setReminders(v);
              void setRemindersOn(v);
            }}
          />
          <ListRow title={t("Add shifts to my calendar")} subtitle={t("Apple or Google Calendar, kept up to date")} icon={CalendarPlus} onPress={() => void addShiftsToCalendar((m) => toast.error(m))} />
        </Section>
        <Section>
          <ListRow title={t("Checklists")} subtitle={t("Today's opening, closing and daily duties")} icon={CheckSquare} onPress={() => router.push("/checklists")} />
          <ListRow title={t("Announcements")} subtitle={t("Bulletin board: past announcements, and ask questions")} icon={Megaphone} onPress={() => router.push("/chat/board")} />
          <ListRow title={t("Team chat")} subtitle={t("Your workplace chat, messages and announcements")} icon={MessageCircle} onPress={() => router.push("/chat")} />
          <ListRow title={t("Profile")} subtitle={t("Your details and certificates, from when you applied")} icon={UserRound} onPress={() => router.push("/candidate/profile")} />
          <ListRow title={t("Usual availability")} subtitle={t("The days and times you can usually work, used for your roster")} icon={CalendarClock} onPress={() => router.push("/work/more/availability")} />
          <ListRow
            title={t("Switch to job search")}
            subtitle={t("Find and apply for other jobs")}
            icon={Search}
            onPress={() => {
              void rememberArea("candidate", "jobs");
              router.replace("/candidate/discover");
            }}
          />
        </Section>
        <AccountRows />
      </VStack>
    </Screen>
  );
}
