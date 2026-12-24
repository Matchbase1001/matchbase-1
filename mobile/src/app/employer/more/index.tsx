import { BarChart3, Building, Check, CreditCard, ExternalLink, FlaskConical, Puzzle, Settings, Users } from "lucide-react-native";
import { useRouter } from "expo-router";
import { rememberArea } from "@/lib/area";
import { useState } from "react";
import { API_BASE_URL } from "@/api/config";
import { errorMessage } from "@/api/client";
import { useSession } from "@/auth/auth-provider";
import { AccountRows } from "@/components/account-rows";
import { Logo } from "@/components/brand/logo";
import { Badge, Banner, ListRow, Screen, Section, Text, useToast, VStack } from "@/components/ui";
import { openWeb } from "@/lib/web";
import { space, useTheme } from "@/theme";

const WEB_LINKS = [
  { title: "Hiring simulator", subtitle: "Test requirement changes before you make them", path: "/employer/simulator", icon: FlaskConical },
  { title: "Workforce puzzle", subtitle: "Roster coverage planning", path: "/employer/workforce", icon: Puzzle },
  { title: "Analytics", subtitle: "Funnel, sources and response times", path: "/employer/analytics", icon: BarChart3 },
  { title: "Team", subtitle: "Members, roles and invitations", path: "/employer/team", icon: Users },
  { title: "Billing", subtitle: "Plan, usage and invoices", path: "/employer/billing", icon: CreditCard },
  { title: "Organisation settings", subtitle: "Pipeline, clarification limits, privacy", path: "/employer/settings", icon: Settings },
] as const;

export default function More() {
  const { me, switchOrg } = useSession();
  const { colors } = useTheme();
  const toast = useToast();
  const router = useRouter();
  const [switching, setSwitching] = useState<string | null>(null);
  const org = me.activeOrg;

  async function choose(orgId: string, name: string) {
    if (orgId === org?.orgId) return;
    setSwitching(orgId);
    try {
      await switchOrg(orgId);
      toast.success(`Switched to ${name}.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSwitching(null);
    }
  }

  return (
    <Screen>
      {org ? (
        <Section title="Organisation" footer={me.memberships.length > 1 ? "Switching organisation reloads everything for that organisation only." : undefined}>
          {me.memberships.map((m) => (
            <ListRow
              key={m.orgId}
              title={m.orgName}
              subtitle={`${m.roleLabel}${m.orgId === org.orgId ? ` · ${org.planName} plan` : ""}`}
              icon={Building}
              chevron={false}
              disabled={!!switching}
              onPress={me.memberships.length > 1 ? () => choose(m.orgId, m.orgName) : undefined}
              accessory={m.orgId === org.orgId ? <Check size={18} color={colors.primary} accessibilityLabel="Active" /> : switching === m.orgId ? <Text variant="footnote" color="muted">Switching…</Text> : m.isDemo ? <Badge label="Demo" tone="warning" icon={FlaskConical} /> : undefined}
            />
          ))}
        </Section>
      ) : null}

      <Section title="Teams" footer="Rostering, staff, clock-in and approvals for your crew.">
        <ListRow
          title="Open Matchbase Teams"
          subtitle="Schedule, people, approvals"
          icon={Users}
          onPress={() => {
            void rememberArea("employer", "teams");
            router.replace("/teams/home");
          }}
        />
      </Section>

      <Section title="Open the web dashboard" footer={`These tools are built for larger screens and open in the browser at ${API_BASE_URL}. You may need to sign in there separately.`}>
        {WEB_LINKS.map((l) => (
          <ListRow key={l.path} title={l.title} subtitle={l.subtitle} icon={l.icon} iconTone="muted" accessory={<ExternalLink size={16} color={colors.borderStrong} />} chevron={false} onPress={() => openWeb(l.path)} />
        ))}
      </Section>

      <AccountRows />

      <VStack gap={space.sm} style={{ alignItems: "center", paddingTop: space.lg }}>
        <Logo size={18} />
        <Text variant="caption" color="muted" center>
          Demo mode: notifications are in-app only. No push notifications, emails or calendar invites are sent.
        </Text>
      </VStack>
      {me.platformAdmin ? <Banner tone="neutral" body="Platform administration is available on the web only." /> : null}
    </Screen>
  );
}
