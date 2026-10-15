import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: { default: "Matchbase for employers", template: "%s · Matchbase for employers" } };

export default function EmployerAuthLayout({ children }: LayoutProps<"/employers">) {
  return <AuthShell site="employer">{children}</AuthShell>;
}
