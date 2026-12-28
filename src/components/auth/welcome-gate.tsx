import { WelcomeToMatchbase } from "@/components/auth/welcome-to-matchbase";
import { welcomePending } from "@/server/auth/welcome";

/** Shows the first-account welcome on whatever page signup already redirected to. */
export async function WelcomeGate() {
  if (!(await welcomePending())) return null;
  return <WelcomeToMatchbase open />;
}
