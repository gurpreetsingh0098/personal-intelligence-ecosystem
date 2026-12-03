import { z } from "zod";

const mediaProcessResponseSchema = z.object({
  supported: z.literal(true),
  mediaKind: z.enum(["image", "video"]),
  detectedMediaType: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"]),
  width: z.number().int().min(1).max(12_000),
  height: z.number().int().min(1).max(12_000),
  durationMs: z.number().int().positive().nullable(),
  codec: z.string().max(32).nullable(),
  derivativeRole: z.enum(["thumbnail", "preview"]),
  derivativeMediaType: z.literal("image/jpeg"),
  derivativeBase64: z.string().min(1).max(1_100_000),
});

export interface ProcessedMediaAsset {
  mediaKind: "image" | "video";
  detectedMediaType: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/webm";
  width: number;
  height: number;
  durationMs: number | null;
  codec: string | null;
  derivativeRole: "thumbnail" | "preview";
  derivativeMediaType: "image/jpeg";
  derivativeBytes: Buffer;
}

export interface MediaAssetProcessor {
  process(storageKey: string, byteSize: number): Promise<ProcessedMediaAsset | null>;
}

export class MediaProcessorUnavailableError extends Error {
  constructor() {
    super("The local media preview worker is unavailable.");
    this.name = "MediaProcessorUnavailableError";
  }
}

export class ProcessorMediaAssetProcessor implements MediaAssetProcessor {
  private readonly endpoint: string;

  constructor(
    baseUrl: string,
    private readonly timeoutMs = 30_000,
  ) {
    this.endpoint = new URL("/media/process", baseUrl).toString();
  }

  async process(storageKey: string, byteSize: number): Promise<ProcessedMediaAsset | null> {
    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ storageKey, byteSize }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new MediaProcessorUnavailableError();
    }

    if (response.status === 415) return null;
    if (!response.ok) throw new MediaProcessorUnavailableError();

    const payload: unknown = await response.json().catch(() => undefined);
    const parsed = mediaProcessResponseSchema.safeParse(payload);
    if (!parsed.success) throw new MediaProcessorUnavailableError();

    const bytes = Buffer.from(parsed.data.derivativeBase64, "base64");
    if (
      bytes.byteLength < 4 ||
      bytes.byteLength > 768 * 1024 ||
      bytes.toString("base64") !== parsed.data.derivativeBase64 ||
      !bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    ) {
      throw new MediaProcessorUnavailableError();
    }

    return {
      mediaKind: parsed.data.mediaKind,
      detectedMediaType: parsed.data.detectedMediaType,
      width: parsed.data.width,
      height: parsed.data.height,
      durationMs: parsed.data.durationMs,
      codec: parsed.data.codec,
      derivativeRole: parsed.data.derivativeRole,
      derivativeMediaType: parsed.data.derivativeMediaType,
      derivativeBytes: bytes,
    };
  }
}
