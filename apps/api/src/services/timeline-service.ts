import { sql, type Kysely } from "kysely";
import type { DatabaseSchema } from "../db/types.js";
import type {
  TimelineCardDto,
  TimelineGroupDto,
  TimelineQuery,
  TimelineResponseDto,
} from "@pie/contracts/timeline";

const MAX_LINK_CARDS_PER_MESSAGE = 20;

interface EntryRow {
  group_type: "message" | "content";
  entry_id: string;
  root_id: string;
  platform: TimelineGroupDto["platform"];
  source_at: Date | string | null;
  ingested_at: Date | string;
  source_batch_id: string | null;
  source_sequence: number | null;
  conversation_label: string | null;
  sender_label: string | null;
  raw_timestamp: string | null;
  timestamp_confidence: "unambiguous-local" | "ambiguous" | "invalid" | "unknown" | null;
  root_kind: string;
  root_status: string;
  root_title: string;
  root_summary: string | null;
  root_raw_text: string | null;
  root_canonical_url: string | null;
  root_created_at: Date | string;
  root_updated_at: Date | string;
}
interface LinkRow {
  source_message_id: string;
  position: number;
  submitted_url: string;
  total_card_count: number | string;
  content_id: string;
  kind: string;
  status: string;
  title: string;
  summary: string | null;
  raw_text: string | null;
  canonical_url: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}
function iso(value: Date | string | null): string | null {
  if (value === null) return null;
  const date = asDate(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * WhatsApp exports contain local wall-clock timestamps without a timezone.
 * mysql2 parses DATETIME as a Date using the pool's UTC setting, so use UTC
 * accessors to preserve those stored clock fields without claiming they are UTC.
 */
function localWallClock(value: Date | string | null): string | null {
  if (value === null) return null;
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(value.trim());
    if (!match) return null;
    return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.${(match[7] ?? "0").padEnd(3, "0")}`;
  }
  if (Number.isNaN(value.getTime())) return null;
  const pad = (part: number, size = 2) => String(part).padStart(size, "0");
  return `${pad(value.getUTCFullYear(), 4)}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}T${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}.${pad(value.getUTCMilliseconds(), 3)}`;
}
function itemDto(row: {
  id: string;
  kind: string;
  status: string;
  title: string;
  summary: string | null;
  raw_text: string | null;
  canonical_url: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}) {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    summary: row.summary,
    rawText: row.raw_text,
    canonicalUrl: row.canonical_url,
    createdAt: asDate(row.created_at).toISOString(),
    updatedAt: asDate(row.updated_at).toISOString(),
  };
}
function searchExpression(query: string): string {
  const tokens =
    query
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...new Set(tokens)].map((token) => `+${token}*`).join(" ");
}
function mediaFilter(filter: TimelineQuery["mediaType"]) {
  if (filter === "all") return sql`1 = 1`;
  if (filter === "image" || filter === "video")
    return sql`(
    EXISTS (SELECT 1 FROM asset_media m WHERE m.content_id = entries.root_id AND m.media_kind = ${filter})
    OR EXISTS (
      SELECT 1 FROM whatsapp_source_message_links l
      INNER JOIN content_items linked ON linked.id = l.content_id AND linked.deleted_at IS NULL
      INNER JOIN asset_media m ON m.content_id = linked.id
      WHERE entries.group_type = 'message'
        AND l.source_message_id = entries.entry_id
        AND m.media_kind = ${filter}
    )
  )`;
  if (filter === "file")
    return sql`(
    EXISTS (SELECT 1 FROM assets a WHERE a.content_id = entries.root_id AND a.role = 'original')
    OR EXISTS (
      SELECT 1 FROM whatsapp_source_message_links l
      INNER JOIN content_items linked ON linked.id = l.content_id AND linked.deleted_at IS NULL
      INNER JOIN assets a ON a.content_id = linked.id
      WHERE entries.group_type = 'message'
        AND l.source_message_id = entries.entry_id
        AND a.role = 'original'
    )
  )`;
  if (filter === "link")
    return sql`(
    entries.root_kind = 'link'
    OR EXISTS (
      SELECT 1 FROM whatsapp_source_message_links l
      INNER JOIN content_items linked ON linked.id = l.content_id AND linked.deleted_at IS NULL
      WHERE entries.group_type = 'message'
        AND l.source_message_id = entries.entry_id
    )
  )`;
  return sql`entries.root_kind = 'text'`;
}

export async function getTimeline(
  db: Kysely<DatabaseSchema>,
  options: TimelineQuery,
): Promise<TimelineResponseDto> {
  const offset = (options.page - 1) * options.limit;
  const expression = searchExpression(options.query);
  if (options.query.trim() && !expression) {
    return {
      groups: [],
      pagination: {
        page: options.page,
        limit: options.limit,
        total: 0,
        totalPages: 0,
      },
    };
  }

  let where = sql`1 = 1`;
  if (options.platform) where = sql`${where} AND entries.platform = ${options.platform}`;
  if (options.from) where = sql`${where} AND entries.source_at >= STR_TO_DATE(${options.from}, '%Y-%m-%d')`;
  if (options.to)
    where = sql`${where} AND entries.source_at < DATE_ADD(STR_TO_DATE(${options.to}, '%Y-%m-%d'), INTERVAL 1 DAY)`;
  if (options.mediaType !== "all") where = sql`${where} AND ${mediaFilter(options.mediaType)}`;
  if (expression) {
    where = sql`${where} AND EXISTS (
      SELECT 1 FROM content_items root_search
      WHERE root_search.id = entries.root_id
        AND (
          MATCH(root_search.title, root_search.summary, root_search.raw_text, root_search.canonical_url)
            AGAINST (${expression} IN BOOLEAN MODE)
          OR EXISTS (
            SELECT 1 FROM web_extractions x
            WHERE x.content_id = root_search.id
              AND MATCH(x.title, x.extracted_text) AGAINST (${expression} IN BOOLEAN MODE)
          )
          OR EXISTS (
            SELECT 1 FROM whatsapp_source_message_links l
            INNER JOIN content_items child ON child.id = l.content_id
            WHERE entries.group_type = 'message'
              AND l.source_message_id = entries.entry_id
              AND child.deleted_at IS NULL
              AND (
                MATCH(child.title, child.summary, child.raw_text, child.canonical_url)
                  AGAINST (${expression} IN BOOLEAN MODE)
                OR EXISTS (
                  SELECT 1 FROM web_extractions child_x
                  WHERE child_x.content_id = child.id
                    AND MATCH(child_x.title, child_x.extracted_text) AGAINST (${expression} IN BOOLEAN MODE)
                )
              )
          )
        )
    )`;
  }

  const cte = sql`
    WITH timeline_entries AS (
      SELECT
        'message' AS group_type,
        m.id AS entry_id,
        root.id AS root_id,
        'whatsapp' AS platform,
        m.source_message_at AS source_at,
        m.ingested_at AS ingested_at,
        m.batch_id AS source_batch_id,
        m.sequence_no AS source_sequence,
        b.conversation_label AS conversation_label,
        m.sender_label AS sender_label,
        m.raw_timestamp AS raw_timestamp,
        m.timestamp_confidence AS timestamp_confidence,
        root.kind AS root_kind,
        root.status AS root_status,
        root.title AS root_title,
        root.summary AS root_summary,
        root.raw_text AS root_raw_text,
        root.canonical_url AS root_canonical_url,
        root.created_at AS root_created_at,
        root.updated_at AS root_updated_at
      FROM whatsapp_source_messages m
      INNER JOIN whatsapp_import_batches b ON b.id = m.batch_id AND b.status = 'complete'
      INNER JOIN content_items root ON root.id = m.content_id AND root.deleted_at IS NULL

      UNION ALL

      SELECT
        'content' AS group_type,
        c.id AS entry_id,
        c.id AS root_id,
        COALESCE(latest.platform, 'manual') AS platform,
        COALESCE(latest.captured_at, c.created_at) AS source_at,
        c.created_at AS ingested_at,
        NULL AS source_batch_id,
        NULL AS source_sequence,
        NULL AS conversation_label,
        latest.sender_label AS sender_label,
        NULL AS raw_timestamp,
        NULL AS timestamp_confidence,
        c.kind AS root_kind,
        c.status AS root_status,
        c.title AS root_title,
        c.summary AS root_summary,
        c.raw_text AS root_raw_text,
        c.canonical_url AS root_canonical_url,
        c.created_at AS root_created_at,
        c.updated_at AS root_updated_at
      FROM content_items c
      LEFT JOIN (
        SELECT ranked.content_id, ranked.platform, ranked.sender_label, ranked.captured_at
        FROM (
          SELECT
            s.content_id, s.platform, s.sender_label, s.captured_at,
            ROW_NUMBER() OVER (PARTITION BY s.content_id ORDER BY s.captured_at DESC, s.id DESC) AS source_rank
          FROM source_records s
        ) ranked
        WHERE ranked.source_rank = 1
      ) latest ON latest.content_id = c.id
      WHERE c.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM whatsapp_source_messages m WHERE m.content_id = c.id)
        AND NOT EXISTS (SELECT 1 FROM whatsapp_import_batches b WHERE b.container_content_id = c.id)
        AND (
          NOT EXISTS (SELECT 1 FROM whatsapp_source_message_links l WHERE l.content_id = c.id)
          OR EXISTS (
            SELECT 1 FROM source_records independent
            WHERE independent.content_id = c.id
              AND (independent.integration IS NULL OR independent.integration <> 'whatsapp_export')
          )
        )
    )
  `;

  const count = await sql<{ total: number | string }>`
    ${cte} SELECT COUNT(*) AS total FROM timeline_entries entries WHERE ${where}
  `.execute(db);
  const total = Number(count.rows[0]?.total ?? 0);
  const page = await sql<EntryRow>`
    ${cte}
    SELECT entries.* FROM timeline_entries entries
    WHERE ${where}
    ORDER BY
      (entries.source_at IS NULL) ASC,
      entries.source_at DESC,
      entries.source_batch_id ASC,
      entries.source_sequence ASC,
      entries.entry_id ASC
    LIMIT ${options.limit} OFFSET ${offset}
  `.execute(db);
  const entries = page.rows;
  const messageIds = entries.filter((entry) => entry.group_type === "message").map((entry) => entry.entry_id);
  let links: LinkRow[] = [];
  if (messageIds.length) {
    const ids = sql.join(messageIds.map((id) => sql`${id}`));
    const result = await sql<LinkRow>`
      WITH ranked AS (
        SELECT
          l.source_message_id, l.position, l.submitted_url,
          COUNT(*) OVER (PARTITION BY l.source_message_id) AS total_card_count,
          ROW_NUMBER() OVER (PARTITION BY l.source_message_id ORDER BY l.position, l.id) AS position_rank,
          c.id AS content_id, c.kind, c.status, c.title, c.summary, c.raw_text,
          c.canonical_url, c.created_at, c.updated_at
        FROM whatsapp_source_message_links l
        INNER JOIN content_items c ON c.id = l.content_id AND c.deleted_at IS NULL
        WHERE l.source_message_id IN (${ids})
      )
      SELECT * FROM ranked
      WHERE position_rank <= ${MAX_LINK_CARDS_PER_MESSAGE}
      ORDER BY source_message_id, position_rank
    `.execute(db);
    links = result.rows;
  }

  const contentIds = [
    ...new Set([...entries.map((entry) => entry.root_id), ...links.map((link) => link.content_id)]),
  ];
  const [sources, assets, media, attributions] = contentIds.length
    ? await Promise.all([
        db
          .selectFrom("source_records")
          .select([
            "id",
            "content_id",
            "platform",
            "original_url",
            "integration",
            "sender_label",
            "captured_at",
          ])
          .where("content_id", "in", contentIds)
          .orderBy("content_id")
          .orderBy("captured_at", "desc")
          .orderBy("id", "desc")
          .execute(),
        db
          .selectFrom("assets")
          .select([
            "id",
            "content_id",
            "role",
            "original_filename",
            "media_type",
            "byte_size",
            "sha256",
            "created_at",
          ])
          .where("content_id", "in", contentIds)
          .orderBy("content_id")
          .orderBy("created_at")
          .orderBy("id")
          .execute(),
        db
          .selectFrom("asset_media")
          .selectAll()
          .where("content_id", "in", contentIds)
          .orderBy("content_id")
          .orderBy("sort_order")
          .orderBy("id")
          .execute(),
        db
          .selectFrom("content_creator_attributions")
          .selectAll()
          .where("content_id", "in", contentIds)
          .orderBy("content_id")
          .orderBy("observed_at", "desc")
          .orderBy("created_at", "desc")
          .orderBy("id", "desc")
          .execute(),
      ])
    : [[], [], [], []];

  const byContent = <T extends { content_id: string }>(rows: readonly T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows) {
      const values = map.get(row.content_id) ?? [];
      values.push(row);
      map.set(row.content_id, values);
    }
    return map;
  };
  const sourcesById = byContent(sources);
  const assetsById = byContent(assets);
  const mediaById = byContent(media);
  const attributionsById = byContent(attributions);

  function card(
    item: {
      id: string;
      kind: string;
      status: string;
      title: string;
      summary: string | null;
      raw_text: string | null;
      canonical_url: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    },
    relationship: TimelineCardDto["relationship"],
    position: number | null,
    submittedUrl: string | null,
  ): TimelineCardDto {
    const id = item.id;
    return {
      relationship,
      position,
      submittedUrl,
      content: itemDto(item),
      sources: (sourcesById.get(id) ?? []).map((s) => ({
        id: s.id,
        platform: s.platform,
        originalUrl: s.original_url,
        integration: s.integration,
        senderLabel: s.sender_label,
        capturedAt: asDate(s.captured_at).toISOString(),
      })),
      assets: (assetsById.get(id) ?? []).map((a) => ({
        id: a.id,
        role: a.role,
        filename: a.original_filename,
        mediaType: a.media_type,
        byteSize: Number(a.byte_size),
        sha256: a.sha256,
        createdAt: asDate(a.created_at).toISOString(),
      })),
      mediaAssets: (mediaById.get(id) ?? []).map((m) => ({
        id: m.id,
        originalAssetId: m.original_asset_id,
        previewAssetId: m.preview_asset_id,
        mediaKind: m.media_kind,
        processingStatus: m.processing_status,
        detectedMediaType: m.detected_media_type,
        width: m.width,
        height: m.height,
        durationMs: m.duration_ms,
        codec: m.codec,
        sortOrder: m.sort_order,
        createdAt: asDate(m.created_at).toISOString(),
      })),
      creatorAttributions: (attributionsById.get(id) ?? []).map((a) => ({
        id: a.id,
        contentId: a.content_id,
        creatorAccountId: a.creator_account_id,
        profileSnapshotId: a.profile_snapshot_id,
        sourceRecordId: a.source_record_id,
        role: a.role,
        observedCreatorName: a.observed_creator_name,
        observedProfileUrl: a.observed_profile_url,
        extractionMethod: a.extraction_method,
        confidence: a.confidence,
        evidenceLocator: a.evidence_locator,
        observedAt: asDate(a.observed_at).toISOString(),
        createdAt: asDate(a.created_at).toISOString(),
      })),
    };
  }
  const linksByMessage = new Map<string, LinkRow[]>();
  for (const link of links) {
    const values = linksByMessage.get(link.source_message_id) ?? [];
    values.push(link);
    linksByMessage.set(link.source_message_id, values);
  }

  const groups: TimelineGroupDto[] = entries.map((entry) => {
    const root = {
      id: entry.root_id,
      kind: entry.root_kind,
      status: entry.root_status,
      title: entry.root_title,
      summary: entry.root_summary,
      raw_text: entry.root_raw_text,
      canonical_url: entry.root_canonical_url,
      created_at: entry.root_created_at,
      updated_at: entry.root_updated_at,
    };
    if (entry.group_type === "content") {
      return {
        id: entry.entry_id,
        type: "content",
        platform: entry.platform,
        sourceAt: iso(entry.source_at),
        ingestedAt: asDate(entry.ingested_at).toISOString(),
        conversationLabel: null,
        message: null,
        cards: [card(root, "content", null, null)],
        totalCardCount: 1,
        hasMoreCards: false,
      };
    }
    const messageLinks = linksByMessage.get(entry.entry_id) ?? [];
    const totalLinks = Number(messageLinks[0]?.total_card_count ?? 0);
    return {
      id: entry.entry_id,
      type: "message",
      platform: "whatsapp",
      sourceAt: localWallClock(entry.source_at),
      ingestedAt: asDate(entry.ingested_at).toISOString(),
      conversationLabel: entry.conversation_label,
      message: {
        id: entry.entry_id,
        senderLabel: entry.sender_label,
        text: entry.root_raw_text ?? "",
        rawTimestamp: entry.raw_timestamp,
        sourceMessageAt: localWallClock(entry.source_at),
        timestampConfidence: entry.timestamp_confidence ?? "unknown",
      },
      cards: [
        card(root, "message", null, null),
        ...messageLinks.map((l) =>
          card(
            {
              id: l.content_id,
              kind: l.kind,
              status: l.status,
              title: l.title,
              summary: l.summary,
              raw_text: l.raw_text,
              canonical_url: l.canonical_url,
              created_at: l.created_at,
              updated_at: l.updated_at,
            },
            "link",
            l.position,
            l.submitted_url,
          ),
        ),
      ],
      totalCardCount: 1 + totalLinks,
      hasMoreCards: totalLinks > messageLinks.length,
    };
  });
  return {
    groups,
    pagination: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages: Math.ceil(total / options.limit),
    },
  };
}
