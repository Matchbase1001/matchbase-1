import { router } from "expo-router";
import { Briefcase, Building2, CalendarCog, Check, ExternalLink, MapPin, Plus, QrCode, Receipt, Sparkles, Wallet, Eye } from "lucide-react-native";
import { useTeamsOverview } from "@/api/teams";
import { AccountRows } from "@/components/account-rows";
import { ListRow, Screen, Section, VStack } from "@/components/ui";
import { rememberArea, setTeamsWorkspace, useTeamsWorkspace } from "@/lib/area";
import { openWeb } from "@/lib/web";
import { space, useTheme } from "@/theme";

export default function TeamsMore() {
  const { colors } = useTheme();
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const current = overview.data?.workspace?.id;
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Section title="Workspaces" footer="Each store or venue has its own staff, roster, clock-in area and timesheets.">
          {(overview.data?.workspaces ?? []).map((w) => (
            <ListRow
              key={w.id}
              title={w.label}
              subtitle={[w.location, w.industry ? w.industry[0]!.toUpperCase() + w.industry.slice(1) : null].filter(Boolean).join(" · ")}
              icon={Building2}
              chevron={false}
              accessory={w.id === current ? <Check size={18} color={colors.primary} accessibilityLabel="Selected" /> : undefined}
              onPress={() => setTeamsWorkspace(w.id)}
            />
          ))}
          {overview.data?.workspace ? (
            <ListRow
              title="Clock-in area"
              subtitle={overview.data.workspace.clockArea ? `${overview.data.workspace.clockArea.radiusM} m around ${overview.data.workspace.label}` : "Not set: staff can clock in anywhere"}
              icon={MapPin}
              onPress={() => router.push("/teams/more/clock-area")}
            />
          ) : null}
          <ListRow title="How staff clock in" subtitle="GPS, QR code, or both · tap ? to compare" icon={QrCode} onPress={() => router.push("/teams/more/clock-method")} />
          <ListRow title="What staff see" subtitle="Address, arrival notes and who's on with them" icon={Eye} onPress={() => router.push("/teams/more/staff-info")} />
          <ListRow title="New workspace" icon={Plus} onPress={() => router.push("/teams/more/workspace-new")} />
        </Section>
        <Section title="Rostering">
          <ListRow title="Auto-roster" subtitle="Build, check and publish the week" icon={Sparkles} onPress={() => router.push("/teams/schedule/auto")} />
          <ListRow title="Staff needed" subtitle="Opening hours, people needed, shift length, cancel and approval rules" icon={CalendarCog} onPress={() => router.push("/teams/more/staffing")} />
        </Section>
        <Section title="On the website" footer="Payroll and exports are easier on a bigger screen.">
          <ListRow title="Payroll" subtitle="Pay runs and payslips" icon={Wallet} iconTone="muted" chevron={false} accessory={<ExternalLink size={16} color={colors.borderStrong} />} onPress={() => openWeb("/employer/payroll")} />
          <ListRow title="Export timesheets" subtitle="Xero, Employment Hero, MYOB" icon={Receipt} iconTone="muted" chevron={false} accessory={<ExternalLink size={16} color={colors.borderStrong} />} onPress={() => openWeb("/employer/time/export")} />
        </Section>
        <Section>
          <ListRow
            title="Switch to Hiring"
            subtitle="Jobs, applicants and interviews"
            icon={Briefcase}
            onPress={() => {
              void rememberArea("employer", "hiring");
              router.replace("/employer/dashboard");
            }}
          />
        </Section>
        <AccountRows />
      </VStack>
    </Screen>
  );
}
