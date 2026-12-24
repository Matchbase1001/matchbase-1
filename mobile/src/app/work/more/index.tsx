import { router } from "expo-router";
import { Building2, CalendarClock, Search, UserRound, MessageCircle, CheckSquare } from "lucide-react-native";
import { useMyWork } from "@/api/teams";
import { AccountRows } from "@/components/account-rows";
import { ListRow, Screen, Section, VStack } from "@/components/ui";
import { rememberArea } from "@/lib/area";
import { space } from "@/theme";

export default function WorkMore() {
  const work = useMyWork();
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Section title="Your workplaces">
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
        <Section>
          <ListRow title="Checklists" subtitle="Today's opening, closing and daily duties" icon={CheckSquare} onPress={() => router.push("/checklists")} />
          <ListRow title="Team chat" subtitle="Your workplace chat, messages and announcements" icon={MessageCircle} onPress={() => router.push("/chat")} />
          <ListRow title="Profile" subtitle="Your details and certificates, from when you applied" icon={UserRound} onPress={() => router.push("/candidate/profile")} />
          <ListRow title="Usual availability" subtitle="The days and times you can usually work, used for your roster" icon={CalendarClock} onPress={() => router.push("/work/more/availability")} />
          <ListRow
            title="Switch to job search"
            subtitle="Find and apply for other jobs"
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
