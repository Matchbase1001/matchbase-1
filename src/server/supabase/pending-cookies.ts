/** Keeps every cookie from each Supabase write. Later writes replace the same name only. */
export function mergePendingCookies<T extends { name: string }>(jar: T[], incoming: readonly T[]): void {
  for (const cookie of incoming) {
    const index = jar.findIndex((existing) => existing.name === cookie.name);
    if (index >= 0) jar[index] = cookie;
    else jar.push(cookie);
  }
}
