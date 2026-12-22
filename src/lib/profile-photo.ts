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

/** Largest request body the host accepts is 4.5 MB; photos are sent below this. */
export const MAX_PHOTO_REQUEST_BYTES = 4 * 1024 * 1024;

/**
 * Shrinks a photo in the browser when it is too big to send. Phone photos are
 * often 4–8 MB, and the host refuses any request over 4.5 MB before our server
 * sees it. Photos already small enough are sent untouched.
 */
export async function preparePhotoForUpload(file: File): Promise<{ file: File } | { error: string }> {
  const problem = profilePhotoSelectionError(file);
  if (problem) return { error: problem };
  if (file.size <= MAX_PHOTO_REQUEST_BYTES) return { file };
  const tooBig = { error: "This photo is too large to upload. Please choose a JPEG or PNG under 4 MB." };
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return tooBig;
  try {
    const bitmap = await createImageBitmap(file);
    for (const edge of [2560, 2048, 1600]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      if (blob && blob.size <= MAX_PHOTO_REQUEST_BYTES) {
        bitmap.close?.();
        return { file: new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) };
      }
    }
    bitmap.close?.();
    return tooBig;
  } catch {
    // The browser can't read this format (for example HEIC outside Safari).
    return tooBig;
  }
}
