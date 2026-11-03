import "server-only";
import { assertNoSecretsInPayload, redactSecretsFromText, redactSensitiveDeep } from "@/lib/vault/redact";

/**
 * Emit-path guards: keep TFN/bank/super material out of logs, analytics,
 * notifications, and chat. Import these at boundaries — do not rely on UI alone.
 */

export function guardLogPayload(label: string, payload: unknown): unknown {
  assertNoSecretsInPayload(`log:${label}`, payload);
  return redactSensitiveDeep(payload);
}

export function guardNotificationBody(body: string): string {
  assertNoSecretsInPayload("notification", body);
  return redactSecretsFromText(body);
}

export function guardChatBody(body: string): string {
  assertNoSecretsInPayload("chat", body);
  return redactSecretsFromText(body);
}

export function guardAnalyticsPayload(event: string, payload: unknown): unknown {
  assertNoSecretsInPayload(`analytics:${event}`, payload);
  return redactSensitiveDeep(payload);
}
