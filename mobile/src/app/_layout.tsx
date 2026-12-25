import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { WifiOff } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ApiError } from "@/api/client";
import { AuthProvider, useAuth } from "@/auth/auth-provider";
import { usePushNotifications } from "@/lib/push";
import { Logo } from "@/components/brand/logo";
import { EmptyState, ToastProvider } from "@/components/ui";
import { useNavigationTheme } from "@/lib/navigation";
import { useTheme } from "@/theme";
import { useLanguage } from "@/lib/i18n";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Refetch stale data when the app returns to the foreground.
focusManager.setEventListener((handleFocus) => {
  if (Platform.OS === "web") return undefined;
  const sub = AppState.addEventListener("change", (s) => handleFocus(s === "active"));
  return () => sub.remove();
});
onlineManager.setOnline(true);

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      },
      mutations: { retry: false },
    },
  });
}

export default function RootLayout() {
  const [queryClient] = useState(makeQueryClient);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ToastProvider>
            <RootNavigator />
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const { state, retry } = useAuth();
  const navTheme = useNavigationTheme();
  const { colors, scheme } = useTheme();

  useEffect(() => {
    if (state.status !== "loading") void SplashScreen.hideAsync().catch(() => undefined);
  }, [state.status]);
  const lang = useLanguage();
  usePushNotifications(state.status === "signedIn", state.status === "signedIn" ? state.mode : undefined, state.status === "signedIn" ? !!state.me.user.isDemo : true);

  if (state.status === "loading") return <View style={{ flex: 1, backgroundColor: colors.background }} />;

  if (state.status === "offline") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: "center", padding: 24, gap: 24 }}>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        <View style={{ alignItems: "center" }}>
          <Logo />
        </View>
        <EmptyState icon={WifiOff} title="Can't reach Matchbase" body={state.message} actionLabel="Try again" onAction={retry} />
      </View>
    );
  }

  const signedIn = state.status === "signedIn";
  return (
    <ThemeProvider value={navTheme} key={lang}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && state.mode === "candidate"}>
          <Stack.Screen name="candidate" />
          <Stack.Screen name="work" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn && state.mode === "employer"}>
          <Stack.Screen name="employer" />
          <Stack.Screen name="teams" />
        </Stack.Protected>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="chat" />
          <Stack.Screen name="checklists" />
          <Stack.Screen name="offers" />
        </Stack.Protected>
        <Stack.Screen name="index" />
      </Stack>
    </ThemeProvider>
  );
}
