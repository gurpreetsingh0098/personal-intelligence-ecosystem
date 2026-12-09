import type { CaptureResultDto, CreateCaptureInput } from "@pie/contracts/capture";
import type { TimelineResponseDto, TimelineMediaFilter } from "@pie/contracts/timeline";
import { timelineResponseSchema } from "@pie/contracts/timeline";
import type {
  WhatsAppImportCommitResponseDto,
  WhatsAppImportPreviewResponseDto,
} from "@pie/contracts/whatsapp-import";
import {
  whatsappImportCommitResponseSchema,
  whatsappImportPreviewResponseSchema,
} from "@pie/contracts/whatsapp-import";
import { captureResultSchema } from "@pie/contracts/capture";
import type {
  CreatorCollectionDto,
  CreatorCollectionInput,
  CreatorCollectionUpdateInput,
  CreatorCollectionsResponseDto,
  CreatorDetailDto,
  CreatorSubscriptionDto,
  CreatorSubscriptionStatus,
  CreatorWorkspaceResponseDto,
  CreatorLabelDto,
  CreatorLabelInput,
  CreatorLabelUpdateInput,
  CreatorLabelsResponseDto,
} from "@pie/contracts/creator";
import {
  creatorCollectionResponseSchema,
  creatorCollectionsResponseSchema,
  creatorDetailResponseSchema,
  creatorSubscriptionResponseSchema,
  creatorWorkspaceResponseSchema,
  creatorLabelResponseSchema,
  creatorLabelActionResponseSchema,
  creatorLabelsResponseSchema,
} from "@pie/contracts/creator";
import type {
  AssetUploadResponseDto,
  AssetVerificationResponseDto,
  ContentDetailDto,
  InboxResponseDto,
  ContentLifecycleActionResponseDto,
} from "@pie/contracts/content";
import {
  assetUploadResponseSchema,
  assetVerificationResponseSchema,
  contentDetailResponseSchema,
  inboxResponseSchema,
  contentLifecycleActionResponseSchema,
  webExtractionResponseSchema,
} from "@pie/contracts/content";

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

async function request<T>(path: string, schema: RuntimeSchema<T>, init: RequestInit = {}): Promise<T> {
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

export interface InboxQuery {
  query?: string;
  kind?: "link" | "text";
  limit?: number;
  offset?: number;
}

export interface TimelineRequest {
  page?: number;
  limit?: number;
  query?: string;
  platform?: string;
  mediaType?: TimelineMediaFilter;
  from?: string;
  to?: string;
}

export function getTimeline(
  options: TimelineRequest = {},
  signal?: AbortSignal,
): Promise<TimelineResponseDto> {
  const params = new URLSearchParams({
    page: String(options.page ?? 1),
    limit: String(options.limit ?? 24),
    mediaType: options.mediaType ?? "all",
  });
  if (options.query?.trim()) params.set("query", options.query.trim());
  if (options.platform) params.set("platform", options.platform);
  if (options.from) params.set("from", options.from);
  if (options.to) params.set("to", options.to);
  return request(`/api/timeline?${params.toString()}`, timelineResponseSchema, { signal });
}

export function getInbox(options: InboxQuery = {}, signal?: AbortSignal): Promise<InboxResponseDto> {
  const params = new URLSearchParams({
    limit: String(options.limit ?? 50),
    offset: String(options.offset ?? 0),
  });
  if (options.query?.trim()) params.set("q", options.query.trim());
  if (options.kind) params.set("kind", options.kind);
  return request(`/api/inbox?${params.toString()}`, inboxResponseSchema, { signal });
}

export function getTrashItems(
  options: { limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<InboxResponseDto> {
  const params = new URLSearchParams({
    limit: String(options.limit ?? 50),
    offset: String(options.offset ?? 0),
  });
  return request(`/api/trash?${params.toString()}`, inboxResponseSchema, { signal });
}

export function removeCapture(id: string): Promise<ContentLifecycleActionResponseDto> {
  return request(`/api/inbox/${encodeURIComponent(id)}`, contentLifecycleActionResponseSchema, {
    method: "DELETE",
  });
}

export function restoreCapture(id: string): Promise<ContentLifecycleActionResponseDto> {
  return request(`/api/trash/${encodeURIComponent(id)}/restore`, contentLifecycleActionResponseSchema, {
    method: "POST",
  });
}

export function getContentDetail(id: string, signal?: AbortSignal): Promise<ContentDetailDto> {
  return request(`/api/inbox/${encodeURIComponent(id)}`, contentDetailResponseSchema, { signal });
}

export function extractWebPage(
  contentId: string,
): Promise<{ extraction: ContentDetailDto["extractions"][number] }> {
  return request(`/api/inbox/${encodeURIComponent(contentId)}/extract`, webExtractionResponseSchema, {
    method: "POST",
  });
}

export function createCapture(input: CreateCaptureInput, idempotencyKey: string): Promise<CaptureResultDto> {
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

export async function uploadContentAsset(contentId: string, file: File): Promise<AssetUploadResponseDto> {
  let response: Response;
  try {
    response = await fetch(endpoint(`/api/inbox/${encodeURIComponent(contentId)}/assets`), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": file.type || "application/octet-stream",
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: file,
    });
  } catch {
    throw new Error("The file could not be uploaded. Check that the application API is running.");
  }

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new Error(
      getErrorMessage(payload) ?? "The file upload failed. Try again or check the server logs.",
    );
  }

  try {
    return assetUploadResponseSchema.parse(payload);
  } catch {
    throw new Error("The API returned asset data that does not match the shared response contract.");
  }
}

export function verifyContentAsset(assetId: string): Promise<AssetVerificationResponseDto> {
  return request(`/api/assets/${encodeURIComponent(assetId)}/verify`, assetVerificationResponseSchema, {
    method: "POST",
  });
}

export function contentAssetDownloadUrl(assetId: string): string {
  return endpoint(`/api/assets/${encodeURIComponent(assetId)}/download`);
}

export function contentAssetInlinePreviewUrl(assetId: string): string {
  return endpoint(`/api/assets/${encodeURIComponent(assetId)}/inline`);
}

export function contentAssetStreamUrl(assetId: string): string {
  return endpoint(`/api/assets/${encodeURIComponent(assetId)}/stream`);
}

export type CreatorWorkspaceFilter = "all" | "active" | "paused" | "unfollowed" | "not_followed";

export function getCreators(
  status: CreatorWorkspaceFilter = "all",
  query = "",
  signal?: AbortSignal,
  labelId?: string,
  collectionId?: string,
): Promise<CreatorWorkspaceResponseDto> {
  const params = new URLSearchParams({ status, q: query });
  if (labelId) params.set("labelId", labelId);
  if (collectionId) params.set("collectionId", collectionId);
  return request(`/api/creators?${params.toString()}`, creatorWorkspaceResponseSchema, { signal });
}

export function getCreatorDetail(id: string, signal?: AbortSignal): Promise<CreatorDetailDto> {
  return request(`/api/creators/${encodeURIComponent(id)}`, creatorDetailResponseSchema, { signal });
}

export function followCreator(id: string): Promise<{ subscription: CreatorSubscriptionDto | null }> {
  return request(`/api/creators/${encodeURIComponent(id)}/follow`, creatorSubscriptionResponseSchema, {
    method: "PUT",
  });
}

export function setCreatorFollowStatus(
  id: string,
  status: Extract<CreatorSubscriptionStatus, "active" | "paused">,
): Promise<{ subscription: CreatorSubscriptionDto | null }> {
  return request(`/api/creators/${encodeURIComponent(id)}/follow`, creatorSubscriptionResponseSchema, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function unfollowCreator(id: string): Promise<{ subscription: CreatorSubscriptionDto | null }> {
  return request(`/api/creators/${encodeURIComponent(id)}/follow`, creatorSubscriptionResponseSchema, {
    method: "DELETE",
  });
}

export function getCreatorLabels(): Promise<CreatorLabelsResponseDto> {
  return request("/api/creator-labels", creatorLabelsResponseSchema);
}

export function createCreatorLabel(input: CreatorLabelInput): Promise<{ label: CreatorLabelDto }> {
  return request("/api/creator-labels", creatorLabelResponseSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCreatorLabel(
  id: string,
  input: CreatorLabelUpdateInput,
): Promise<{ label: CreatorLabelDto }> {
  return request(`/api/creator-labels/${encodeURIComponent(id)}`, creatorLabelResponseSchema, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteCreatorLabel(id: string): Promise<{ success: true }> {
  return request(`/api/creator-labels/${encodeURIComponent(id)}`, creatorLabelActionResponseSchema, {
    method: "DELETE",
  });
}

export function assignCreatorLabel(creatorId: string, labelId: string): Promise<{ success: true }> {
  return request(
    `/api/creators/${encodeURIComponent(creatorId)}/labels/${encodeURIComponent(labelId)}`,
    creatorLabelActionResponseSchema,
    { method: "PUT" },
  );
}

export function removeCreatorLabel(creatorId: string, labelId: string): Promise<{ success: true }> {
  return request(
    `/api/creators/${encodeURIComponent(creatorId)}/labels/${encodeURIComponent(labelId)}`,
    creatorLabelActionResponseSchema,
    { method: "DELETE" },
  );
}

export function getCreatorCollections(signal?: AbortSignal): Promise<CreatorCollectionsResponseDto> {
  return request("/api/creator-collections", creatorCollectionsResponseSchema, { signal });
}

export function createCreatorCollection(
  input: CreatorCollectionInput,
): Promise<{ collection: CreatorCollectionDto }> {
  return request("/api/creator-collections", creatorCollectionResponseSchema, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateCreatorCollection(
  id: string,
  input: CreatorCollectionUpdateInput,
): Promise<{ collection: CreatorCollectionDto }> {
  return request(`/api/creator-collections/${encodeURIComponent(id)}`, creatorCollectionResponseSchema, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function deleteCreatorCollection(id: string): Promise<{ success: true }> {
  return request(`/api/creator-collections/${encodeURIComponent(id)}`, creatorLabelActionResponseSchema, {
    method: "DELETE",
  });
}

export function addCreatorToCollection(collectionId: string, creatorId: string): Promise<{ success: true }> {
  return request(
    `/api/creator-collections/${encodeURIComponent(collectionId)}/creators/${encodeURIComponent(creatorId)}`,
    creatorLabelActionResponseSchema,
    { method: "PUT" },
  );
}

export function removeCreatorFromCollection(
  collectionId: string,
  creatorId: string,
): Promise<{ success: true }> {
  return request(
    `/api/creator-collections/${encodeURIComponent(collectionId)}/creators/${encodeURIComponent(creatorId)}`,
    creatorLabelActionResponseSchema,
    { method: "DELETE" },
  );
}

export function reorderCreatorCollection(
  collectionId: string,
  creatorIds: string[],
): Promise<{ success: true }> {
  return request(
    `/api/creator-collections/${encodeURIComponent(collectionId)}/order`,
    creatorLabelActionResponseSchema,
    { method: "PATCH", body: JSON.stringify({ creatorIds }) },
  );
}

async function uploadWhatsAppExport<T>(
  path: string,
  file: File,
  schema: RuntimeSchema<T>,
  idempotencyKey?: string,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(endpoint(path), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(file.name),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: file,
    });
  } catch {
    throw new Error("The WhatsApp export could not be uploaded. Check that the application API is running.");
  }

  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new Error(
      getErrorMessage(payload) ?? "The WhatsApp import request failed. Try again or check the server logs.",
    );
  }

  try {
    return schema.parse(payload);
  } catch {
    throw new Error(
      "The API returned WhatsApp import data that does not match the shared response contract.",
    );
  }
}

export function previewWhatsAppExport(file: File): Promise<WhatsAppImportPreviewResponseDto> {
  return uploadWhatsAppExport("/api/imports/whatsapp/preview", file, whatsappImportPreviewResponseSchema);
}

export function commitWhatsAppExport(
  file: File,
  idempotencyKey: string,
): Promise<WhatsAppImportCommitResponseDto> {
  return uploadWhatsAppExport(
    "/api/imports/whatsapp/commit",
    file,
    whatsappImportCommitResponseSchema,
    idempotencyKey,
  );
}
