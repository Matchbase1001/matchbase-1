import { Share2 } from "lucide-react-native";
import { Share } from "react-native";
import { Button } from "@/components/ui";

/** Opens the phone's share sheet (Messages, WhatsApp, Instagram, KakaoTalk, email …) with the job's apply link. */
export function ShareJobButton({ title, orgName, url, variant = "secondary" }: { title: string; orgName?: string; url?: string; variant?: "secondary" | "plain" }) {
  if (!url) return null;
  const message = `${title}${orgName ? ` at ${orgName}` : ""}: apply on Matchbase ${url}`;
  return <Button label="Share job" variant={variant} size="small" icon={Share2} onPress={() => void Share.share({ message, url, title }).catch(() => undefined)} />;
}
