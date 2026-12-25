import { ArrowRightLeft, Languages, LogOut, ShieldCheck } from "lucide-react-native";
import { Alert } from "react-native";
import { useSession } from "@/auth/auth-provider";
import { ListRow, Section } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { openWeb } from "@/lib/web";
import { LANGUAGES, getLanguage, setLanguage, t } from "@/lib/i18n";

/** Mode switch (for people who are both candidates and employer members) and sign out. */
export function AccountRows() {
  const { me, mode, setMode, signOut } = useSession();
  const other = mode === "candidate" ? "employer" : "candidate";
  const canSwitch = me.modes.includes(other);
  return (
    <Section title={t("Account")} footer={`Signed in as ${me.user.email}${me.user.isDemo ? " (demo account)" : ""}.`}>
      {canSwitch ? (
        <ListRow
          title={other === "employer" ? `Switch to employer${me.activeOrg ? ` · ${me.activeOrg.orgName}` : ""}` : t("Switch to candidate")}
          icon={ArrowRightLeft}
          onPress={() => setMode(other)}
          accessibilityHint={`Shows the ${other} tabs`}
        />
      ) : null}
      <ListRow
        title={t("App language")}
        value={LANGUAGES.find((l) => l.id === getLanguage())?.label}
        icon={Languages}
        onPress={() =>
          Alert.alert(t("App language"), undefined, [
            ...LANGUAGES.map((l) => ({ text: l.label, onPress: () => setLanguage(l.id) })),
            { text: t("Cancel"), style: "cancel" as const },
          ])
        }
      />
      <ListRow
        title={t("Privacy, your data and deleting your account")}
        icon={ShieldCheck}
        accessibilityHint="Opens Matchbase's privacy page, where you can download your data or delete your account"
        onPress={() => void openWeb("/candidate/privacy")}
      />
      <ListRow
        title={t("Sign out")}
        icon={LogOut}
        destructive
        chevron={false}
        onPress={() => {
          haptic.warning();
          Alert.alert(t("Sign out?"), "You'll need to sign in again to use the app.", [
            { text: t("Cancel"), style: "cancel" },
            { text: t("Sign out"), style: "destructive", onPress: () => void signOut() },
          ]);
        }}
      />
    </Section>
  );
}
