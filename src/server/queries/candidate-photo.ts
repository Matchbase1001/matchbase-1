import "server-only";
import type { ProfilePhoto } from "@/lib/domain/types";
import { dataMode } from "@/server/db";
import { StorageError } from "@/server/db/errors";
import { db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

function mapPhotoRow(row: Record<string, unknown>): ProfilePhoto {
  const mime = row.mime_type === "image/png" || row.mime_type === "image/webp" ? row.mime_type : "image/jpeg";
  return {
    storageKey: String(row.storage_key),
    mimeType: mime,
    sizeBytes: Number(row.size_bytes),
    uploadedAt: String(row.uploaded_at),
  };
}

/**
 * Profile photo metadata for a candidate.
 * Call only after the viewer is already allowed to see that person.
 */
export async function loadCandidatePhoto(candidateId: string): Promise<ProfilePhoto | undefined> {
  if (dataMode() === "demo") return db().candidates.find((candidate) => candidate.id === candidateId)?.photo;
  const { data, error } = await serviceClient().from("candidate_photos").select("*").eq("candidate_id", candidateId).maybeSingle();
  if (error) throw new StorageError(`Could not load profile photo: ${error.message}`, "unavailable", { cause: error });
  return data ? mapPhotoRow(data as Record<string, unknown>) : undefined;
}

export async function attachCandidatePhoto<T extends { id: string; photo?: ProfilePhoto }>(candidate: T | null): Promise<T | null> {
  if (!candidate) return null;
  if (candidate.photo) return candidate;
  const photo = await loadCandidatePhoto(candidate.id);
  return photo ? { ...candidate, photo } : candidate;
}

export async function attachCandidatePhotos<T extends { id: string; photo?: ProfilePhoto }>(candidates: T[]): Promise<T[]> {
  if (!candidates.length) return candidates;
  if (dataMode() === "demo") {
    return candidates.map((candidate) => {
      if (candidate.photo) return candidate;
      const photo = db().candidates.find((row) => row.id === candidate.id)?.photo;
      return photo ? { ...candidate, photo } : candidate;
    });
  }
  const missing = candidates.filter((candidate) => !candidate.photo).map((candidate) => candidate.id);
  if (!missing.length) return candidates;
  const photos = new Map<string, ProfilePhoto>();
  for (let i = 0; i < missing.length; i += 80) {
    const chunk = missing.slice(i, i + 80);
    const { data, error } = await serviceClient().from("candidate_photos").select("*").in("candidate_id", chunk);
    if (error) throw new StorageError(`Could not load profile photos: ${error.message}`, "unavailable", { cause: error });
    for (const row of data ?? []) {
      const record = row as Record<string, unknown>;
      photos.set(String(record.candidate_id), mapPhotoRow(record));
    }
  }
  return candidates.map((candidate) => {
    const photo = candidate.photo ?? photos.get(candidate.id);
    return photo ? { ...candidate, photo } : candidate;
  });
}
