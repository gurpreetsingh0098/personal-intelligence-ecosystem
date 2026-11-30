import { webExtractionPayloadSchema, type WebExtractionPayloadDto } from "@pie/contracts/content";
import type { WebPageExtractor } from "./web-extraction-service.js";

export class ProcessorUnavailableError extends Error {
  constructor() {
    super("The webpage extraction processor is unavailable. Check that the processor container is healthy.");
    this.name = "ProcessorUnavailableError";
  }
}

export class ProcessorExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProcessorExtractionError";
  }
}

function processorErrorMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object" || !("detail" in payload)) return undefined;
  return typeof payload.detail === "string" ? payload.detail : undefined;
}

export class ProcessorWebPageExtractor implements WebPageExtractor {
  private readonly endpoint: string;

  constructor(
    baseUrl: string,
    private readonly timeoutMs = 20_000,
  ) {
    this.endpoint = new URL("/extract/webpage", baseUrl).toString();
  }

  async extract(url: string): Promise<WebExtractionPayloadDto> {
    let response: Response;
    try {
      response = await fetch(this.endpoint, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ url }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new ProcessorUnavailableError();
    }

    const payload: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      if (response.status === 400 || response.status === 413 || response.status === 422) {
        throw new ProcessorExtractionError(
          processorErrorMessage(payload) ?? "The webpage could not be extracted.",
        );
      }
      throw new ProcessorUnavailableError();
    }

    const parsed = webExtractionPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new ProcessorUnavailableError();
    return parsed.data;
  }
}
