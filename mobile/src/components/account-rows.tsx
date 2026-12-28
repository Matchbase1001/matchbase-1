import { ArrowRightLeft, CircleHelp, Languages, LogOut, ShieldCheck, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Alert } from "react-native";
import { api, errorMessage } from "@/api/client";
import { useSession } from "@/auth/auth-provider";
import { ListRow, Section } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { openWeb } from "@/lib/web";
import { LANGUAGES, getLanguage, setLanguage, t } from "@/lib/i18n";

/**
 * Delete the signed-in account (App Store guideline 5.1.1(v)). Two confirmations,
 * then the account is deleted on the server and the app signs out.
 */
export function useDeleteAccount() {
  const { signOut } = useSession();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await api.post("/me/delete-account", { confirm: "DELETE" });
      await signOut();
      Alert.alert(t("Your account was deleted"), t("Thanks for using Matchbase. You can make a new account at any time."));
    } catch (err) {
      Alert.alert(t("Couldn't delete your account"), errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const ask = () => {
    haptic.warning();
    Alert.alert(
      t("Delete your account?"),
      t(
        "Your login, profile, résumé, photo, saved documents and team access are removed. Employers you worked for keep your hours and pay records, because the law requires it. Applications you already sent stay with that employer.",
      ),
      [
        { text: t("Cancel"), style: "cancel" },
        {
          text: t("Continue"),
          style: "destructive",
          onPress: () =>
            Alert.alert(t("This can't be undone"), t("Delete your Matchbase account permanently?"), [
              { text: t("Cancel"), style: "cancel" },
              { text: t("Delete permanently"), style: "destructive", onPress: () => void run() },
            ]),
        },
      ],
    );
  };
  return { ask, busy };
}

/** Mode switch (for people who are both candidates and employer members) and sign out. */
export function AccountRows() {
  const { me, mode, setMode, signOut } = useSession();
  const del = useDeleteAccount();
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
        title={t("Privacy and your data")}
        icon={ShieldCheck}
        accessibilityHint="Opens Matchbase's privacy page, where you can download your data"
        onPress={() => void openWeb("/candidate/privacy")}
      />
      <ListRow title={t("Help and support")} icon={CircleHelp} onPress={() => void openWeb("/support")} />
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
      <ListRow title={del.busy ? t("Deleting…") : t("Delete my account")} icon={Trash2} destructive chevron={false} disabled={del.busy} onPress={del.ask} />
    </Section>
  );
}
