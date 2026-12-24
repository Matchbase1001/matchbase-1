import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useClockStatus } from "@/api/clock";
import { useAuth } from "@/auth/auth-provider";
import { lastArea } from "@/lib/area";
import { useTheme } from "@/theme";

/** Opens the area used last. Staff with a job start in Work; employers in Hiring unless they last used Teams. */
export default function Index() {
  const { state } = useAuth();
  const { colors } = useTheme();
  const mode = state.status === "signedIn" ? state.mode : null;
  const [area, setArea] = useState<string | null | undefined>(undefined);
  const clock = useClockStatus();
  useEffect(() => {
    if (!mode) return;
    void lastArea(mode).then((a) => setArea(a ?? null));
  }, [mode]);
  if (state.status !== "signedIn") return <Redirect href="/sign-in" />;
  if (area === undefined) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  if (state.mode === "employer") return <Redirect href={area === "teams" ? "/teams/home" : "/employer/dashboard"} />;
  if (area === "jobs") return <Redirect href="/candidate/discover" />;
  if (area === "work") return <Redirect href="/work/today" />;
  // First launch: staff with a team go to Work, job seekers to Discover.
  if (clock.isPending) return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  return <Redirect href={(clock.data?.employments.length ?? 0) > 0 ? "/work/today" : "/candidate/discover"} />;
}
