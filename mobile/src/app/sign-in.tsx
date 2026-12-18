import type { DemoPersonaId, DemoPersonasResponse } from "@contracts";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, Building, FlaskConical, UserRound, Users } from "lucide-react-native";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, ApiError, errorMessage } from "@/api/client";
import { API_BASE_URL } from "@/api/config";
import { useAuth } from "@/auth/auth-provider";
import { Logo } from "@/components/brand/logo";
import { Badge, Banner, Button, ListRow, Screen, Section, Text, TextField, VStack } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";

const PERSONA_ICON: Record<DemoPersonaId, typeof UserRound> = { owner: Building, recruiter: Users, hiring_manager: Briefcase, candidate: UserRound };

export default function SignIn() {
  const { colors } = useTheme();
  const { state, signIn, demoSignIn } = useAuth();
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
              Sign in
            </Text>
            <Text variant="subhead" color="muted" center>
              Hiring decisions with the evidence behind them, for candidates and employers.
            </Text>
          </View>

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
              onSubmitEditing={() => email && password && run("password", () => signIn(email.trim(), password))}
            />
            <Button label="Sign in" loading={busy === "password"} disabled={!email || !password || !!busy} onPress={() => run("password", () => signIn(email.trim(), password))} />
          </VStack>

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

          <Text variant="footnote" color="muted" center>
            Server: {API_BASE_URL}
          </Text>
        </Screen>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space.sm, paddingTop: space.xxl, paddingBottom: space.sm },
});
