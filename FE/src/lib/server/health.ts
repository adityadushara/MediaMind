import { getSupabaseAdmin } from "./supabaseAdmin";
import { getApiKey } from "./geminiModels";
import { getStorageBucket } from "./storage";
import { missingColumnFromError } from "./schemaFallback";

/**
 * Public health payload. Internal names (models, bucket, migration columns) stay
 * in server logs so an anonymous caller learns only whether the app is healthy.
 */
export interface HealthReport {
  status: "healthy" | "degraded";
  version: string;
  database: "connected" | "error";
  storage: "available" | "unavailable" | "unknown";
  ai: { configured: boolean };
  schema: { pending: boolean };
}

export async function buildHealthReport(): Promise<HealthReport> {

  let database: HealthReport["database"] = "connected";
  try {
    const { error } = await getSupabaseAdmin()
      .from("library_items")
      .select("id", { count: "exact", head: true })
      .limit(1);
    if (error) {
      database = "error";
      console.error("Health database check failed", error.code ?? "unknown");
    } else {
    }
  } catch (err) {
    database = "error";
    console.error("Health database check failed", err instanceof Error ? err.name : "unknown");
  }

  let storage: HealthReport["storage"] = "unknown";
  const bucket = getStorageBucket();
  try {
    const { error } = await getSupabaseAdmin().storage.getBucket(bucket);
    if (error) {
      storage = "unavailable";
    } else {
      storage = "available";
    }
  } catch (err) {
    storage = "unavailable";
    console.error("Health storage check failed", err instanceof Error ? err.name : "unknown");
  }

  const aiConfigured = Boolean(getApiKey());

  // Detect migrations that have not been applied to this database. The app
  // degrades gracefully, but the operator should know why some fields are only
  // recoverable from JSONB metadata.
  const pendingSchema: string[] = [];
  const schemaProbes: Array<{ table: string; column: string }> = [
    { table: "library_items", column: "direct_url" },
    { table: "library_items", column: "subcategory" },
    { table: "library_items", column: "favorite" },
    { table: "library_items", column: "archived" },
    { table: "library_items", column: "tags" },
    { table: "library_items", column: "collections" },
    { table: "identification_candidates", column: "direct_url" },
    { table: "identification_candidates", column: "suggested_subcategory" },
  ];
  const schemaTables = ["news_articles", "news_briefings", "automation_rules", "notifications"];
  for (const probe of schemaProbes) {
    try {
      const { error } = await getSupabaseAdmin()
        .from(probe.table)
        .select(probe.column)
        .limit(1);
      if (error && missingColumnFromError(error)) {
        pendingSchema.push(`${probe.table}.${probe.column}`);
      }
    } catch {
      // Ignore probe failures; the main database check already reports them.
    }
  }
  for (const table of schemaTables) {
    try {
      const { error } = await getSupabaseAdmin().from(table).select("id").limit(1);
      if (error && (error.code === "PGRST205" || /schema cache|could not find the table/i.test(error.message))) {
        pendingSchema.push(`table ${table}`);
      }
    } catch {
      // Ignore probe failures; the main database check already reports them.
    }
  }

  const status: HealthReport["status"] =
    database === "connected" && aiConfigured && pendingSchema.length === 0
      ? "healthy"
      : "degraded";

  if (pendingSchema.length > 0) {
    console.warn(`[Health] Pending migrations for: ${pendingSchema.join(", ")}`);
  }

  return {
    status,
    version: "1.1.0",
    database,
    storage,
    ai: { configured: aiConfigured },
    schema: { pending: pendingSchema.length > 0 },
  };
}
