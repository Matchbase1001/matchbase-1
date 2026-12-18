import { ArrowRightLeft, LogOut } from "lucide-react-native";
import { Alert } from "react-native";
import { useSession } from "@/auth/auth-provider";
import { ListRow, Section } from "@/components/ui";
import { haptic } from "@/lib/haptics";

/** Mode switch (for people who are both candidates and employer members) and sign out. */
export function AccountRows() {
  const { me, mode, setMode, signOut } = useSession();
  const other = mode === "candidate" ? "employer" : "candidate";
  const canSwitch = me.modes.includes(other);
  return (
    <Section title="Account" footer={`Signed in as ${me.user.email}${me.user.isDemo ? " (demo account)" : ""}.`}>
      {canSwitch ? (
        <ListRow
          title={other === "employer" ? `Switch to employer${me.activeOrg ? ` · ${me.activeOrg.orgName}` : ""}` : "Switch to candidate"}
          icon={ArrowRightLeft}
          onPress={() => setMode(other)}
          accessibilityHint={`Shows the ${other} tabs`}
        />
      ) : null}
      <ListRow
        title="Sign out"
        icon={LogOut}
        destructive
        chevron={false}
        onPress={() => {
          haptic.warning();
          Alert.alert("Sign out?", "You'll need to sign in again to use the app.", [
            { text: "Cancel", style: "cancel" },
            { text: "Sign out", style: "destructive", onPress: () => void signOut() },
          ]);
        }}
      />
    </Section>
  );
}
