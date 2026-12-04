"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Loader2,
  Star,
  Undo2,
} from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { ModalShell } from "@/components/ui/ConfirmModal";
import { getLibraryItems, getItemReview, saveItemReview, updateLibraryItem } from "@/lib/api";
import { coverSrc } from "@/lib/cover";
import type { LibraryItem } from "@/types";

const REVIEW_PROMPT =
  "What did you think of it? What worked, what didn't — and would you recommend it to a friend?";

function Stars({
  value,
  onChange,
  size = "size-4",
}: {
  value: number | null;
  onChange?: (next: number) => void;
  size?: string;
}) {
  const filled = value ?? 0;
  return (
    <div className="flex items-center gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label="Rating">
      {[1, 2, 3, 4, 5].map((starValue) => {
        const isFilled = starValue <= filled;
        const star = (
          <Star
            aria-hidden="true"
            className={`${size} ${isFilled ? "fill-amber-400 text-amber-400" : "text-stone-300"}`}
          />
        );
        if (!onChange) return <span key={starValue}>{star}</span>;
        return (
          <button
            key={starValue}
            type="button"
            onClick={() => onChange(starValue === value ? 0 : starValue)}
            className="p-0.5 transition-transform hover:scale-110"
            title={`Rate ${starValue} of 5`}
            aria-label={`Rate ${starValue} of 5`}
          >
            {star}
          </button>
        );
      })}
    </div>
  );
}

function monogram(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return (words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[1][0]}`).toUpperCase();
}

function CompletedScreen() {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<LibraryItem | null>(null);
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(() => {
    setLoadFailed(false);
    void getLibraryItems(
      { consumption_status: "completed", limit: 60, sort_by: "updated_at", sort_order: "desc" },
      { fresh: true }
    )
      .then((result) => setItems(result.items))
      .catch(() => setLoadFailed(true));
  }, []);

  useEffect(() => {
    // Queue the first fetch so the effect never sets state synchronously.
    queueMicrotask(load);
  }, [load]);

  return (
    <div className="flex min-h-screen bg-[var(--background)] text-stone-900">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />

        {toast && (
          <div
            role={toast.error ? "alert" : "status"}
            className={`fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium shadow-[var(--shadow-md)] ${
              toast.error ? "bg-rose-600 text-white" : "bg-stone-900 text-white"
            }`}
          >
            {toast.text}
          </div>
        )}

        <main className="mm-workspace">
          <section className="mm-surface" aria-labelledby="completed-heading">
            <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
              <div className="min-w-0">
                <h1 id="completed-heading" className="text-[1.35rem] font-semibold tracking-[-0.025em] sm:text-[1.5rem]">
                  Completed
                </h1>
                <p className="mm-caption mt-0.5">
                  {items && items.length > 0
                    ? `${items.length} finished ${items.length === 1 ? "entry" : "entries"} — add a review while it's fresh.`
                    : "Everything you finish lands here, with room for a few words about it."}
                </p>
              </div>
              <Link href="/library" className="mm-secondary min-h-9 px-3 text-xs">
                <ArrowLeft className="size-3.5" />
                Back to library
              </Link>
            </div>
          </section>

          {items === null && !loadFailed ? (
            <div role="status" aria-label="Loading completed items" className="mm-empty">
              <Loader2 className="size-5 animate-spin text-[var(--primary)]" />
              <p className="text-sm text-stone-600">Opening your finished entries…</p>
            </div>
          ) : loadFailed ? (
            <div role="alert" className="mm-empty">
              <h2 className="text-lg font-semibold">Couldn’t load completed items</h2>
              <p className="text-sm text-stone-600">Your finished entries are untouched. Try again.</p>
              <button type="button" className="mm-secondary" onClick={load}>Try again</button>
            </div>
          ) : (items?.length ?? 0) === 0 ? (
            <div className="mm-empty">
              <span className="grid size-12 place-items-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]">
                <BookOpen className="size-5" />
              </span>
              <h2 className="text-lg font-semibold">Nothing finished yet</h2>
              <p className="max-w-sm text-sm text-stone-600">
                When you mark something completed in your library, it moves here and asks you for a quick review.
              </p>
              <Link href="/library" className="mm-primary">
                Browse your library
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4">
              {(items ?? []).map((item) => (
                <div
                  key={item.id}
                  className="group flex min-w-0 flex-col rounded-[1.1rem] border border-stone-200 bg-white p-2.5 shadow-[var(--shadow-xs)] transition-all duration-200 hover:-translate-y-0.5 hover:border-stone-300 hover:shadow-[var(--shadow-md)]"
                >
                  <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-gradient-to-br from-stone-50 to-stone-100">
                    {coverSrc(item.cover_image_url) ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={coverSrc(item.cover_image_url)}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="grid size-12 place-items-center rounded-xl bg-white/80 text-base font-semibold text-stone-400">
                        {monogram(item.title)}
                      </span>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col px-1 pb-1 pt-2.5">
                    <h3 className="min-h-[2.4rem] text-[14.5px] font-semibold leading-snug tracking-[-0.015em]">
                      <Link
                        href={`/library/${encodeURIComponent(item.id)}`}
                        className="rounded-sm hover:text-[var(--primary-hover)]"
                      >
                        {item.title}
                      </Link>
                    </h3>
                    <p className="mt-0.5 line-clamp-1 text-[12px] text-stone-500">
                      {item.creator || "Unknown creator"}
                      {item.release_year ? ` · ${item.release_year}` : ""}
                    </p>
                    <div className="mt-1.5">
                      <Stars value={item.user_rating ? Math.round(item.user_rating / 2) : null} size="size-3.5" />
                    </div>
                  </div>

                  <div className="mt-1.5 border-t border-stone-100 px-1 pt-2">
                    <button
                      type="button"
                      onClick={() => setReviewTarget(item)}
                      className="mm-primary min-h-8 w-full px-2.5 text-xs"
                    >
                      {item.overview ? "Review again" : "Write a review"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

      {reviewTarget && (
        <ReviewDrawer
          item={reviewTarget}
          onClose={() => setReviewTarget(null)}
          onSaved={(message) => {
            setReviewTarget(null);
            setToast({ text: message, error: false });
            window.setTimeout(() => setToast(null), 2600);
            load();
          }}
          onMovedBack={() => {
            setReviewTarget(null);
            setToast({ text: "Moved back to your library.", error: false });
            window.setTimeout(() => setToast(null), 2600);
            load();
          }}
        />
      )}
    </div>
  );
}

function ReviewDrawer({
  item,
  onClose,
  onSaved,
  onMovedBack,
}: {
  item: LibraryItem;
  onClose: () => void;
  onSaved: (message: string) => void;
  onMovedBack: () => void;
}) {
  const router = useRouter();
  const [rating, setRating] = useState<number | null>(item.user_rating ? Math.round(item.user_rating / 2) : null);
  const [review, setReview] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getItemReview(item.id)
      .then((data) => {
        if (!alive) return;
        setReview(data.review || "");
        if (data.rating !== null && data.rating !== undefined) setRating(data.rating);
      })
      .catch(() => {
        if (alive) setError("Couldn’t load your earlier review. Saving here will start a new one.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [item.id]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await saveItemReview(item.id, { rating, review: review.trim() });
      onSaved("Review saved.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save the review. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const moveBack = async () => {
    setSaving(true);
    try {
      await updateLibraryItem(item.id, { consumption_status: "want_to_consume" });
      onMovedBack();
    } catch {
      setError("Could not move it back to the library. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell onClose={onClose} labelledBy="review-title" className="mm-panel mm-drawer p-5 sm:p-6">
      <div className="flex min-h-full flex-col">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <div className="w-20 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100">
              <div className="aspect-[2/3]">
                {coverSrc(item.cover_image_url) ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={coverSrc(item.cover_image_url)} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                ) : (
                  <span className="grid h-full w-full place-items-center text-sm font-semibold text-stone-400">
                    {monogram(item.title)}
                  </span>
                )}
              </div>
            </div>
            <div className="min-w-0">
              <h2 id="review-title" className="text-lg font-semibold tracking-[-0.02em]">
                {item.title}
              </h2>
              <p className="mt-0.5 text-[12.5px] text-stone-500">
                {item.creator || "Unknown creator"}
                {item.release_year ? ` · ${item.release_year}` : ""}
              </p>
              <div className="mt-2">
                <Stars value={rating} onChange={setRating} size="size-5" />
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} className="mm-icon-button" aria-label="Close review">
            ✕
          </button>
        </div>

        <form onSubmit={save} className="mt-5 flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex min-h-0 flex-1 flex-col">
            <label htmlFor="review-text" className="mm-label">
              Your review
            </label>
            <textarea
              id="review-text"
              value={review}
              onChange={(event) => setReview(event.target.value)}
              maxLength={4000}
              rows={9}
              disabled={loading}
              placeholder={REVIEW_PROMPT}
              className="mm-field flex-1 resize-none"
            />
            <p className="mt-1.5 text-[11.5px] text-stone-400">
              Saved with this item. Nothing is sent anywhere else.
            </p>
          </div>

          {error && <p role="alert" className="text-[12.5px] font-medium text-rose-600">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
            <button
              type="button"
              onClick={() => void moveBack()}
              disabled={saving}
              className="mm-ghost min-h-9 px-2.5 text-xs"
              title="Move this item back to your library"
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              Move back to library
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => router.push(`/library/${encodeURIComponent(item.id)}`)}
                className="mm-secondary min-h-9 px-3 text-xs"
              >
                Open full item
              </button>
              <button type="submit" className="mm-primary min-h-9 px-3.5 text-xs" disabled={saving || loading}>
                {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                Save review
              </button>
            </div>
          </div>
        </form>
      </div>
    </ModalShell>
  );
}

export default function CompletedPage() {
  return (
    <AuthGuard featureName="your completed items">
      <CompletedScreen />
    </AuthGuard>
  );
}
