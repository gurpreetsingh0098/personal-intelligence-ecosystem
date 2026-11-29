import type { CaptureResultDto, CreateCaptureInput } from "@pie/contracts/capture";
import { captureResultSchema } from "@pie/contracts/capture";
import type { ContentDetailDto, InboxResponseDto } from "@pie/contracts/content";
import { contentDetailResponseSchema, inboxResponseSchema } from "@pie/contracts/content";

type RuntimeSchema<T> = {
  parse(value: unknown): T;
};

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

function endpoint(path: string): string {
  return API_BASE_URL + path;
}

function getErrorMessage(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || !("error" in value)) return undefined;
  const error = value.error;
  if (!error || typeof error !== "object" || !("message" in error)) return undefined;
  return typeof error.message === "string" ? error.message : undefined;
}

async function request<T>(
  path: string,
  schema: RuntimeSchema<T>,
  init: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(endpoint(path), {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new Error("The API could not be reached. Check that the application API is running.");
  }

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new Error(
      getErrorMessage(payload) ?? "The API request failed. Try again or check the server logs.",
    );
  }

  try {
    return schema.parse(payload);
  } catch {
    throw new Error("The API returned data that does not match the shared response contract.");
  }
}

export function getInbox(signal?: AbortSignal): Promise<InboxResponseDto> {
  return request("/api/inbox?limit=50", inboxResponseSchema, { signal });
}

export function getContentDetail(id: string, signal?: AbortSignal): Promise<ContentDetailDto> {
  return request(`/api/inbox/${encodeURIComponent(id)}`, contentDetailResponseSchema, { signal });
}

export function createCapture(
  input: CreateCaptureInput,
  idempotencyKey: string,
): Promise<CaptureResultDto> {
  return request("/api/captures", captureResultSchema, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(input),
  });
}

export async function checkReadiness(signal?: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch(endpoint("/health/ready"), {
      headers: { Accept: "application/json" },
      signal,
    });
    return response.ok;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return false;
  }
}
