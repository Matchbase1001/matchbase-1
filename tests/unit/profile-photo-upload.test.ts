import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { runWithDataMode } from "@/server/db/mode";
import { removeStoredFile, storeProfilePhoto } from "@/server/services/storage";

const saved: string[] = [];

afterEach(async () => {
  await runWithDataMode("demo", async () => {
    for (const key of saved.splice(0)) await removeStoredFile(key);
  });
});

async function noisyJpeg(width: number, height: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 31 + (i % 251)) & 255;
  return sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
}

describe("profile photo upload", () => {
  it("keeps a small photo as the original file", async () => {
    const bytes = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 20, g: 90, b: 160 } },
    })
      .jpeg()
      .toBuffer();
    const stored = await runWithDataMode("demo", () =>
      storeProfilePhoto(new File([new Uint8Array(bytes)], "small.jpg", { type: "image/jpeg" }), { ownerId: "cand_phototest" }),
    );
    saved.push(stored.storageKey);
    expect(stored.mimeType).toBe("image/jpeg");
    expect(stored.sizeBytes).toBe(bytes.byteLength);
    expect(stored.storageKey.endsWith(".jpg")).toBe(true);
  });

  it("stores a photo larger than 2 MB as a smaller JPEG", async () => {
    const bytes = await noisyJpeg(2400, 1800);
    expect(bytes.byteLength).toBeGreaterThan(2_097_152);
    const stored = await runWithDataMode("demo", () =>
      storeProfilePhoto(new File([new Uint8Array(bytes)], "large.jpg", { type: "image/jpeg" }), { ownerId: "cand_phototest" }),
    );
    saved.push(stored.storageKey);
    expect(stored.mimeType).toBe("image/jpeg");
    expect(stored.sizeBytes).toBeGreaterThan(0);
    expect(stored.sizeBytes).toBeLessThanOrEqual(2_097_152);
    expect(stored.storageKey.endsWith(".jpg")).toBe(true);
  });
});
