import { AuthShell } from "@/components/auth/auth-screens";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return <AuthShell site="seeker">{children}</AuthShell>;
}
