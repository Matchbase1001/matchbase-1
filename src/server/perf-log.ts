/**
 * TEMPORARY Phase 0 timing logs. Prefixed [PERF] so they are easy to find and delete.
 * Remove this file and every import of it after the performance investigation.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export function perfStart(): number {
  return performance.now();
}

export function perfLog(label: string, started: number, extra?: string): void {
  const ms = Math.round(performance.now() - started);
  console.log(extra ? `[PERF] ${label} ${ms}ms ${extra}` : `[PERF] ${label} ${ms}ms`);
}

export async function perfSpan<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const started = perfStart();
  try {
    return await fn();
  } finally {
    perfLog(label, started);
  }
}

function wrapBuilder(builder: object, label: string): object {
  return new Proxy(builder, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === "then" && typeof value === "function") {
        return (onFulfilled?: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
          const started = perfStart();
          return (value as (a?: unknown, b?: unknown) => Promise<unknown>).call(
            target,
            (result: unknown) => {
              perfLog(label, started);
              return onFulfilled ? onFulfilled(result) : result;
            },
            (err: unknown) => {
              perfLog(`${label} error`, started);
              return onRejected ? onRejected(err) : Promise.reject(err);
            },
          );
        };
      }
      if (typeof value === "function") {
        return (...args: unknown[]) => {
          const result = (value as (...a: unknown[]) => unknown).apply(target, args);
          if (result && typeof result === "object" && typeof (result as { then?: unknown }).then === "function") {
            return wrapBuilder(result as object, label);
          }
          return result;
        };
      }
      return value;
    },
  });
}

const AUTH_METHODS = new Set(["getUser", "getSession", "signInWithPassword", "signOut", "refreshSession", "exchangeCodeForSession"]);

/** Wraps a Supabase client so every query and auth call prints a [PERF] line. */
export function wrapPerfClient(client: SupabaseClient, kind: string): SupabaseClient {
  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "from") {
        return (table: string) => wrapBuilder(target.from(table) as object, `${kind}.from(${table})`);
      }
      if (prop === "rpc") {
        return (fn: string, args?: object, opts?: object) =>
          wrapBuilder(target.rpc(fn, args as never, opts as never) as object, `${kind}.rpc(${fn})`);
      }
      if (prop === "auth") {
        const auth = target.auth;
        return new Proxy(auth, {
          get(authTarget, authProp, authReceiver) {
            const value = Reflect.get(authTarget, authProp, authReceiver);
            if (typeof authProp === "string" && AUTH_METHODS.has(authProp) && typeof value === "function") {
              return async (...args: unknown[]) => {
                const started = perfStart();
                try {
                  return await (value as (...a: unknown[]) => Promise<unknown>).apply(authTarget, args);
                } finally {
                  perfLog(`${kind}.auth.${authProp}`, started);
                }
              };
            }
            return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(authTarget) : value;
          },
        });
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  }) as SupabaseClient;
}
