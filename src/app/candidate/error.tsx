"use client";

import { RouteError } from "@/components/shell/route-error";

export default function CandidateError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError {...props} />;
}
