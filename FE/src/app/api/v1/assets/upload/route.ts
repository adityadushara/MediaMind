import { NextRequest, NextResponse, after } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";
import { CVService } from "@/lib/server/cvService";
import { processJob } from "@/lib/server/processJob";
import { getStorageBucket, getStorageClient, uploadImage } from "@/lib/server/storage";
import { missingColumnFromError, withColumnFallback } from "@/lib/server/schemaFallback";
import crypto from "crypto";

// Vercel Hobby caps functions at 60s; the extraction pipeline retries inside
// this budget. Raise this on plans that allow longer executions.
export const maxDuration = 60;

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/gif": "gif",
  "image/bmp": "bmp",
};

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json(
      { detail: "Unauthorized - Please sign in to upload screenshots" },
      { status: 401 }
    );
  }

  const db = createAuthenticatedClient(user.token);
  const idempotencyKey = req.headers.get("idempotency-key")?.trim() || null;
  const forceReupload = req.nextUrl.searchParams.get("force_reupload") === "true";

  try {
    const files = (await req.formData()).getAll("files");
    if (files.length === 0) {
      return NextResponse.json({ detail: "No files uploaded" }, { status: 400 });
    }

    const assets = [];
    const errors: Array<{ file_name: string; error: string }> = [];
    let hadServerFailure = false;

    for (const [index, file] of files.entries()) {
      const fileName = typeof file === "string" ? "screenshot" : file.name || "screenshot";
      try {
        if (typeof file === "string" || file.size === 0) {
          errors.push({ file_name: fileName, error: "File is empty or missing" });
          continue;
        }
        if (file.size > MAX_FILE_SIZE_BYTES) {
          errors.push({ file_name: fileName, error: "File exceeds the 15 MB upload limit" });
          continue;
        }

        const fileKey = idempotencyKey && files.length > 1
          ? crypto.createHash("sha256").update(`${index}:${idempotencyKey}`).digest("hex")
          : idempotencyKey;
        const findAsset = async (column: "idempotency_key" | "sha256_hash", value: string) =>
          db.from("source_assets").select("id").eq("user_id", user.id).eq(column, value)
            .order("created_at", { ascending: false }).limit(1).maybeSingle();

        let existingAsset = null;
        if (fileKey) {
          const { data, error } = await findAsset("idempotency_key", fileKey);
          if (error && missingColumnFromError(error) !== "idempotency_key") throw error;
          existingAsset = data;
        }

        let storage: "bucket" | "inline" | undefined;
        let assetId = existingAsset?.id;
        if (!assetId) {
          const buffer = Buffer.from(await file.arrayBuffer());
          const mimeType = CVService.detectImageMime(buffer);
          if (!mimeType) {
            errors.push({
              file_name: fileName,
              error: "File is not a supported image (JPEG, PNG, WebP, AVIF, HEIC, GIF, BMP)",
            });
            continue;
          }

          const sha256 = CVService.computeSha256(buffer);
          if (!forceReupload) {
            const { data, error } = await findAsset("sha256_hash", sha256);
            if (error) throw error;
            existingAsset = data;
            assetId = existingAsset?.id;
          }

          if (!assetId) {
            const extension = MIME_EXTENSIONS[mimeType] || "jpg";
            const storageKey = `${user.id}/${crypto.randomUUID()}.${extension}`;
            const upload = await uploadImage(db, storageKey, buffer, mimeType);
            storage = upload.storedInBucket ? "bucket" : "inline";
            assetId = crypto.randomUUID();
            const { error } = await withColumnFallback(
              {
                id: assetId,
                user_id: user.id,
                file_path: upload.path,
                file_name: file.name || `screenshot.${extension}`,
                file_size_bytes: buffer.length,
                mime_type: mimeType,
                sha256_hash: sha256,
                ...(fileKey ? { idempotency_key: fileKey } : {}),
                created_at: new Date().toISOString(),
              },
              (payload) => db.from("source_assets").insert(payload),
              `source_assets insert (${assetId})`
            );
            if (error) {
              if (upload.storedInBucket && /^(?:(?:22|23|42)[0-9A-Z]{3}|PGRST204)$/.test(error.code ?? "")) {
                try {
                  const { error: cleanupError } = await getStorageClient(db).storage
                    .from(getStorageBucket()).remove([upload.path]);
                  if (cleanupError) throw cleanupError;
                } catch {
                  console.error(`[Upload] Could not clean up the storage object for rejected asset ${assetId}`);
                }
              }
              throw error;
            }
          }
        }

        let libraryItemId: string | null = null;
        if (existingAsset) {
          const [{ data: latestJob, error: jobLookupError }, { data: linkedSource }] = await Promise.all([
            db.from("processing_jobs").select("id, status").eq("source_asset_id", assetId)
              .eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
            db.from("item_sources").select("library_item_id").eq("source_asset_id", assetId).limit(1).maybeSingle(),
          ]);
          if (jobLookupError) throw jobLookupError;
          libraryItemId = linkedSource?.library_item_id ?? null;
          if (latestJob) {
            assets.push({
              asset_id: assetId,
              file_name: fileName,
              job_id: latestJob.id,
              status: latestJob.status,
              is_duplicate: true,
              library_item_id: libraryItemId,
            });
            continue;
          }
        }

        const jobId = crypto.randomUUID();
        const { error: jobError } = await db.from("processing_jobs").insert({
          id: jobId,
          user_id: user.id,
          source_asset_id: assetId,
          status: "queued",
          retry_count: 0,
          max_retries: 3,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        if (jobError) {
          // Keep the saved original: re-uploading the same file finds this asset
          // and creates the missing job instead of losing the evidence.
          console.error(`[Upload] Could not queue a job for asset ${assetId}`, jobError.code ?? "unknown");
          throw jobError;
        }

        if (!libraryItemId) {
          const initialItemId = crypto.randomUUID();
          try {
            const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ").trim();
            const title = cleanName && !cleanName.toLowerCase().startsWith("screenshot")
              ? cleanName.charAt(0).toUpperCase() + cleanName.slice(1)
              : "Uploaded Screenshot";
            const { error: itemError } = await db.from("library_items").insert({
              id: initialItemId,
              user_id: user.id,
              title,
              creator: null,
              content_type: "other",
              consumption_status: "want_to_consume",
              overview: "AI is analyzing screenshot details...",
              cover_image_url: null,
              verification_status: "unverified",
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
            if (itemError) throw itemError;
            const { error: linkError } = await db.from("item_sources").insert({
              id: crypto.randomUUID(),
              library_item_id: initialItemId,
              source_asset_id: assetId,
              created_at: new Date().toISOString(),
            });
            if (linkError) throw linkError;
            libraryItemId = initialItemId;
          } catch {
            console.warn("[Upload] Could not create a library placeholder for a queued screenshot");
            try {
              const { error } = await db.from("library_items").delete()
                .eq("id", initialItemId).eq("user_id", user.id);
              if (error) throw error;
            } catch {
              console.error(`[Upload] Could not clean up library placeholder ${initialItemId}`);
            }
          }
        }

        assets.push({
          asset_id: assetId,
          file_name: fileName,
          job_id: jobId,
          status: "queued",
          is_duplicate: false,
          library_item_id: libraryItemId,
          storage,
        });

        try {
          after(async () => {
            try {
              await processJob(jobId, user.token);
            } catch {
              console.error(`[Upload] Background processing crashed for job ${jobId}`);
            }
          });
        } catch {
          console.error(`[Upload] Could not schedule background processing for queued job ${jobId}`);
        }
      } catch {
        hadServerFailure = true;
        console.error("[Upload] Could not save a screenshot or queue its processing job");
        errors.push({ file_name: fileName, error: "Could not save the screenshot or queue its processing job" });
      }
    }

    const result = { assets, total_count: assets.length, errors };
    if (assets.length === 0) {
      return NextResponse.json(
        { ...result, detail: errors[0]?.error || "No valid images were uploaded" },
        { status: hadServerFailure ? 500 : 400 }
      );
    }
    return NextResponse.json(result, { status: 202 });
  } catch {
    console.error("[Upload] Could not handle the upload request");
    return NextResponse.json({ detail: "Could not upload screenshots" }, { status: 500 });
  }
}
