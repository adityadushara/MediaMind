"use client";

import React, { useId, useRef, useState } from "react";
import {
  Sparkles,
  X,
  Send,
  Loader2,
  ExternalLink,
  BookOpen,
  Film,
  Tv,
  Video,
  Podcast as PodcastIcon,
  GraduationCap,
  Newspaper,
  Mail,
  Folder,
  Plus,
} from "lucide-react";
import { askLibrary, createLibraryItem } from "@/lib/api";
import { RAGQueryResponse, LibraryItem, CatalogSuggestion } from "@/types";
import { ModalShell } from "@/components/ui/ConfirmModal";

interface AskLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function getWebUrl(value?: string | null): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  } catch {
    return;
  }
}

export function AskLibraryModal({ isOpen, onClose }: AskLibraryModalProps) {
  const titleId = useId();
  const queryRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [response, setResponse] = useState<RAGQueryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingTitle, setSavingTitle] = useState<string | null>(null);
  const [savedTitles, setSavedTitles] = useState<string[]>([]);

  if (!isOpen) return null;

  const handleAsk = async (textToAsk?: string) => {
    const q = (textToAsk || query).trim();
    if (!q || isLoading) return;

    if (textToAsk) setQuery(textToAsk);
    queryRef.current?.focus();
    setIsLoading(true);
    setError(null);

    try {
      const res = await askLibrary({ query: q, top_k: 5 });
      setResponse(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to query library";
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveSuggestion = async (suggestion: CatalogSuggestion) => {
    if (savingTitle) return;
    setSavingTitle(suggestion.title);
    try {
      await createLibraryItem({
        title: suggestion.title,
        creator: suggestion.creator || undefined,
        content_type: suggestion.content_type as LibraryItem["content_type"],
        release_year: suggestion.release_year || undefined,
        direct_url: suggestion.direct_url,
        overview: suggestion.rationale || undefined,
        consumption_status: "want_to_consume",
      });
      setSavedTitles((prev) => [...prev, suggestion.title]);
    } catch (err) {
      setError(
        "Could not add that to your library: " +
          (err instanceof Error ? err.message : String(err))
      );
    } finally {
      setSavingTitle(null);
    }
  };

  const suggestions = [
    "What books on habits or psychology did I save?",
    "Show me podcasts about health or sleep",
    "Did I save any Substack articles or newsletters?",
    "Which YouTube tutorials should I watch?",
  ];

  const getTypeIcon = (type?: string | null) => {
    switch (type) {
      case "book":
        return <BookOpen className="h-4 w-4 text-amber-800" />;
      case "movie":
        return <Film className="h-4 w-4 text-purple-700" />;
      case "tv_show":
        return <Tv className="h-4 w-4 text-blue-700" />;
      case "youtube_video":
        return <Video className="h-4 w-4 text-red-700" />;
      case "podcast":
        return <PodcastIcon className="h-4 w-4 text-orange-800" />;
      case "course":
        return <GraduationCap className="h-4 w-4 text-emerald-800" />;
      case "article":
        return <Newspaper className="h-4 w-4 text-orange-700" />;
      case "newsletter":
        return <Mail className="h-4 w-4 text-sky-700" />;
      default:
        return <Folder className="h-4 w-4 text-stone-700" />;
    }
  };

  return (
    <ModalShell labelledBy={titleId} className="max-w-2xl" onClose={onClose}>
      <div>
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-stone-100 px-5 py-5 sm:px-7">
          <div className="flex items-start gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 id={titleId} className="text-xl font-semibold leading-tight tracking-tight text-stone-900">Ask Your Library</h2>
              <p className="mt-1 text-sm text-stone-600">
                Search your saved screenshots and notes in your own words.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close library search"
            onClick={onClose}
            className="grid size-10 shrink-0 place-items-center rounded-xl text-stone-600 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-amber-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Query Input */}
        <div className="space-y-4 px-5 py-5 sm:px-7">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
            className="relative flex items-center"
          >
            <input
              ref={queryRef}
              type="text"
              aria-label="Ask a question"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. 'What was that podcast on habit building I saved?'"
              className="w-full rounded-xl border border-stone-200 bg-stone-50 py-3 pl-3.5 pr-16 text-base text-stone-900 placeholder-stone-500 focus:border-amber-600 focus:bg-white focus:outline-none focus:shadow-[0_0_0_3px_rgba(83,68,220,0.14)] sm:pl-4 sm:text-sm"
              data-initial-focus
            />
            <button
              type="submit"
              aria-label="Search library"
              disabled={isLoading || !query.trim()}
              className="absolute right-1.5 grid size-9 place-items-center rounded-lg bg-amber-600 text-white transition-colors hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:opacity-40"
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>

          {/* Quick Suggestions */}
          {!response && !isLoading && (
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-600">Try asking</span>
              <div className="grid gap-2 sm:grid-cols-2">
                {suggestions.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleAsk(s)}
                    className="min-h-10 rounded-lg border border-stone-200 px-3 py-2 text-left text-sm font-medium text-stone-700 transition-colors hover:border-amber-200 hover:bg-amber-50 hover:text-amber-800 focus-visible:outline-2 focus-visible:outline-amber-600"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Results Area */}
        <p role="status" className="sr-only">
          {isLoading ? "Searching your library" : response && !error ? "Library answer ready" : ""}
        </p>
        {(isLoading || error || response) && (
          <section aria-label="Library search results" className="space-y-5 border-t border-stone-100 bg-stone-50 px-5 py-5 sm:px-7">
            {isLoading && (
              <div className="flex flex-col items-center justify-center gap-3 py-8 text-center text-stone-600">
                <Loader2 className="h-8 w-8 animate-spin text-amber-700" />
                <p className="text-sm font-semibold">Searching your library…</p>
              </div>
            )}

            {error && (
              <div role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
                {error}
              </div>
            )}

            {response && !isLoading && (
              <div className="space-y-6">
                {/* Answer Banner */}
                <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
                  <div className="flex items-center justify-between pb-2 border-b border-stone-100">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" />
                      Answer
                    </span>
                  </div>
                  <p className="text-sm text-stone-800 leading-relaxed whitespace-pre-line wrap-anywhere font-medium">
                    {response.answer}
                  </p>
                </div>

                {/* Not-in-library suggestions: answer + save + open */}
                {response.suggestions && response.suggestions.length > 0 && (
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                      Not in your library yet
                    </span>
                    {response.suggestions.map((suggestion) => {
                      const directUrl = getWebUrl(suggestion.direct_url);
                      const saved =
                        savedTitles.includes(suggestion.title) || savingTitle === suggestion.title;
                      return (
                        <div
                          key={suggestion.title}
                          className="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs space-y-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-amber-800">
                              {getTypeIcon(suggestion.content_type)}
                              <span>{suggestion.content_type.replace(/_/g, " ")}</span>
                              {suggestion.release_year && (
                                <span className="text-stone-500 font-semibold normal-case">
                                  · {suggestion.release_year}
                                </span>
                              )}
                            </div>
                            <h4 className="font-bold text-stone-900 text-sm">{suggestion.title}</h4>
                            {suggestion.creator && (
                              <p className="text-xs text-stone-600">by {suggestion.creator}</p>
                            )}
                            {suggestion.rationale && (
                              <p className="text-xs text-stone-500 leading-snug">
                                {suggestion.rationale}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveSuggestion(suggestion)}
                              disabled={saved || savingTitle !== null}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                            >
                              {savingTitle === suggestion.title ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Plus className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {savedTitles.includes(suggestion.title)
                                  ? "Added to library"
                                  : savingTitle === suggestion.title
                                    ? "Adding..."
                                    : "Add to library"}
                              </span>
                            </button>
                            {directUrl && (
                              <a
                                href={directUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-stone-300 hover:bg-stone-50 text-stone-800 text-xs font-bold transition-colors"
                              >
                                <span>{suggestion.link_is_search ? "Search the web" : "Open link"}</span>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Matched Media Cards */}
                {response.matched_items && response.matched_items.length > 0 && (
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-stone-500">
                      Matched Library Items ({response.matched_items.length})
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {response.matched_items.map((item: LibraryItem) => {
                        const directUrl = getWebUrl(item.direct_url);
                        return (
                          <div
                            key={item.id}
                            className="bg-white rounded-2xl border border-stone-200 p-4 shadow-xs space-y-3 flex flex-col justify-between"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-1">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100 text-[10px] font-bold text-stone-700 uppercase">
                                  {getTypeIcon(item.content_type)}
                                  <span>{item.content_type.replace("_", " ")}</span>
                                </span>
                                {item.subcategory && (
                                  <span className="text-[10px] font-semibold text-stone-500">
                                    {item.subcategory}
                                  </span>
                                )}
                              </div>
                              <h4 className="font-bold text-stone-900 text-sm line-clamp-1">{item.title}</h4>
                              {item.creator && (
                                <p className="text-xs text-stone-600 line-clamp-1">by {item.creator}</p>
                              )}
                            </div>

                            {directUrl && (
                              <a
                                href={directUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold transition-colors cursor-pointer"
                              >
                                <span>Open Direct Link</span>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </ModalShell>
  );
}
