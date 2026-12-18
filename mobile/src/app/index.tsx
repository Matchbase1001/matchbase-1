import { Redirect } from "expo-router";
import { useAuth } from "@/auth/auth-provider";

export default function Index() {
  const { state } = useAuth();
  if (state.status !== "signedIn") return <Redirect href="/sign-in" />;
  return <Redirect href={state.mode === "candidate" ? "/candidate/discover" : "/employer/dashboard"} />;
}
