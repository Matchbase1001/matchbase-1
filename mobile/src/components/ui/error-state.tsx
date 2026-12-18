import { TriangleAlert, WifiOff } from "lucide-react-native";
import { ApiError, errorMessage } from "@/api/client";
import { EmptyState } from "./empty-state";

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const offline = error instanceof ApiError && (error.code === "unreachable" || error.code === "timeout");
  return (
    <EmptyState
      icon={offline ? WifiOff : TriangleAlert}
      title={offline ? "Can't reach Matchbase" : error instanceof ApiError && error.status === 404 ? "Not found" : "Couldn't load this"}
      body={errorMessage(error)}
      actionLabel="Try again"
      onAction={onRetry}
    />
  );
}
