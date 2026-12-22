import type { DemoPersonaId, DemoPersonasResponse } from "@contracts";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, Building, FlaskConical, UserRound, Users } from "lucide-react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, ApiError, errorMessage } from "@/api/client";
import { API_BASE_URL } from "@/api/config";
import { useAuth } from "@/auth/auth-provider";
import { appleSignInAvailable, openWebsitePage, SignInCancelled, signInOnWebsite, signInWithApple, type SignInTab } from "@/auth/sign-in-methods";
import { Logo } from "@/components/brand/logo";
import { Badge, Banner, Button, ListRow, Screen, Section, SegmentedControl, Text, TextField, VStack } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";

const PERSONA_ICON: Record<DemoPersonaId, typeof UserRound> = { owner: Building, recruiter: Users, hiring_manager: Briefcase, candidate: UserRound };

export default function SignIn() {
  const { colors, scheme } = useTheme();
  const { state, signIn, adoptSession, demoSignIn } = useAuth();
  const [tab, setTab] = useState<SignInTab>("candidate");
  const [appleReady, setAppleReady] = useState(false);
  useEffect(() => {
    void appleSignInAvailable().then(setAppleReady);
  }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  const personas = useQuery({
    queryKey: ["demo-personas"],
    queryFn: () => api.get<DemoPersonasResponse>("/auth/demo-personas"),
    retry: false,
  });
  const demoDisabled = personas.error instanceof ApiError && personas.error.code === "demo_disabled";

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      haptic.success();
    } catch (err) {
      if (err instanceof SignInCancelled) return;
      haptic.error();
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const notice = state.status === "signedOut" ? state.notice : undefined;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Screen>
          <View style={styles.hero}>
            <Logo size={28} />
            <Text variant="title2" center accessibilityRole="header">
              {tab === "candidate" ? "Sign in" : "Employer sign in"}
            </Text>
            <Text variant="subhead" color="muted" center>
              {tab === "candidate" ? "Find work, apply and clock in to your shifts." : "Hire, manage your team and approve hours."}
            </Text>
          </View>

          <SegmentedControl
            accessibilityLabel="Account type"
            value={tab}
            onChange={(v) => {
              setTab(v);
              setError(null);
            }}
            segments={[
              { value: "candidate", label: "Job seeker · Staff" },
              { value: "employer", label: "Employer" },
            ]}
          />

          {notice ? <Banner tone="warning" body={notice} /> : null}
          {error ? <Banner tone="danger" title="Couldn't sign in" body={error} /> : null}

          <VStack gap={space.md}>
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <TextField
              ref={passwordRef}
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => email && password && run("password", () => signIn(email.trim(), password, tab))}
            />
            <Button label="Sign in" loading={busy === "password"} disabled={!email || !password || !!busy} onPress={() => run("password", () => signIn(email.trim(), password, tab))} />
            <Text variant="footnote" color="primary" center onPress={() => void openWebsitePage("/forgot-password")} accessibilityRole="link">
              Forgot password?
            </Text>
          </VStack>

          <View style={styles.divider}>
            <View style={[styles.rule, { backgroundColor: colors.border }]} />
            <Text variant="footnote" color="muted">
              or
            </Text>
            <View style={[styles.rule, { backgroundColor: colors.border }]} />
          </View>

          <VStack gap={space.sm}>
            {appleReady ? (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={scheme === "dark" ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={12}
                style={styles.apple}
                onPress={() => !busy && run("apple", async () => adoptSession(await signInWithApple(tab), tab))}
              />
            ) : null}
            <Button
              label="Continue with Google"
              variant="secondary"
              loading={busy === "google"}
              disabled={!!busy}
              onPress={() => run("google", async () => adoptSession(await signInOnWebsite("google", tab), tab))}
            />
          </VStack>

          {tab === "candidate" ? (
            <VStack gap={space.xs}>
              <Button
                label="Create an account"
                variant="plain"
                loading={busy === "signup"}
                disabled={!!busy}
                onPress={() => run("signup", async () => adoptSession(await signInOnWebsite("signup", "candidate"), "candidate"))}
              />
            </VStack>
          ) : (
            <Text variant="footnote" color="muted" center>
              Employer accounts are set up by invitation. Sign in with the email your team invited, or ask your Matchbase administrator.
            </Text>
          )}

          <Text variant="caption" color="muted" center>
            By continuing you agree to the{" "}
            <Text variant="caption" color="primary" onPress={() => void openWebsitePage("/terms")}>
              Terms
            </Text>{" "}
            and{" "}
            <Text variant="caption" color="primary" onPress={() => void openWebsitePage("/privacy")}>
              Privacy Policy
            </Text>
            .
          </Text>

          {personas.data ? (
            <Section title="Try a demo persona" footer={personas.data.notice}>
              {personas.data.personas.map((p) => (
                <ListRow
                  key={p.id}
                  title={p.name}
                  subtitle={`${p.role} · ${p.description}`}
                  icon={PERSONA_ICON[p.id]}
                  disabled={!!busy}
                  accessory={busy === p.id ? <Text variant="footnote" color="muted">Signing in…</Text> : <Badge label="Demo" tone="warning" icon={FlaskConical} />}
                  onPress={() => run(p.id, () => demoSignIn(p.id))}
                  accessibilityHint="Signs in as this demo persona"
                />
              ))}
            </Section>
          ) : personas.isError && !demoDisabled ? (
            <Banner tone="neutral" title="Demo personas unavailable" body={errorMessage(personas.error)} />
          ) : null}

          {__DEV__ ? (
            <Text variant="footnote" color="muted" center>
              Server: {API_BASE_URL}
            </Text>
          ) : null}
        </Screen>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space.sm, paddingTop: space.xxl, paddingBottom: space.sm },
  divider: { flexDirection: "row", alignItems: "center", gap: space.sm },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  apple: { width: "100%", height: 50 },
});
