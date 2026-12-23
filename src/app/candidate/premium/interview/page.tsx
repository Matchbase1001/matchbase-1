import { redirect } from "next/navigation";

export default async function PremiumInterviewRedirect({ searchParams }: { searchParams: Promise<{ session?: string }> }) {
  const session = (await searchParams).session;
  redirect(session ? `/candidate/interview?session=${session}` : "/candidate/interview");
}
