/** Largest profile photo the server will accept. Keep the Server Action body limit above this. */
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/**
 * Broad file-picker filter. `image/*` shows the photos already in the user's
 * folders; the HEIC/HEIF tokens keep iPhone photos selectable on Windows,
 * where those files are often missing from the image MIME list.
 */
export const PROFILE_PHOTO_ACCEPT = "image/*,.heic,.heif";

export function profilePhotoSelectionError(file: File): string | null {
  if (file.size <= 0) return "Choose a photo to upload.";
  if (file.size > MAX_PHOTO_BYTES) return "Photos must be 8 MB or smaller.";
  return null;
}

/** Message for a Server Action that failed before our own checks, such as the body-size limit. */
export function profilePhotoUploadError(err: unknown): string {
  const message = err instanceof Error ? err.message : "";
  if (/body exceeded/i.test(message)) return "Photos must be 8 MB or smaller.";
  return "That photo couldn't be uploaded. Please try again.";
}
