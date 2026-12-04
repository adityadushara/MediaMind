"use client";

import { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { updateLibraryItem } from "@/lib/api";
import type { LibraryItem } from "@/types";

type Organization = Pick<LibraryItem, "favorite" | "archived" | "tags" | "collections">;
const field = "w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[var(--primary)]";

export function ItemOrganization({ item, onSaved }: { item: LibraryItem; onSaved: (values: Organization) => void }) {
  const id = useId();
  const [favorite, setFavorite] = useState(item.favorite === true);
  const [archived, setArchived] = useState(item.archived === true);
  const [tags, setTags] = useState((item.tags ?? []).join("\n"));
  const [collections, setCollections] = useState((item.collections ?? []).join("\n"));
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ text: string; error?: true } | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const tagValues = tags.split("\n").map((value) => value.trim()).filter(Boolean);
    const collectionValues = collections.split("\n").map((value) => value.trim()).filter(Boolean);
    if ([tagValues, collectionValues].some((values) => values.length > 24 || values.some((value) => value.length > 48))) {
      setResult({ text: "Use at most 24 tags and 24 collections, with up to 48 characters per name.", error: true });
      return;
    }
    setPending(true);
    setResult(null);
    try {
      const updated = await updateLibraryItem(item.id, { favorite, archived, tags: tagValues, collections: collectionValues });
      const saved = { favorite: updated.favorite, archived: updated.archived, tags: updated.tags, collections: updated.collections };
      onSaved(saved);
      setTags((saved.tags ?? []).join("\n"));
      setCollections((saved.collections ?? []).join("\n"));
      setResult({ text: "Organization saved." });
    } catch {
      setResult({ text: "Couldn’t save the organization changes. Try again.", error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
      <h2 id={`${id}-title`} className="font-semibold">Organize this item</h2>
      <form onSubmit={save} className="space-y-3">
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} className="size-4 accent-[var(--primary)]" /> Favorite</label>
          <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} className="size-4 accent-[var(--primary)]" /> Archive</label>
        </div>
        <p className="text-xs text-stone-600">Archived items are hidden from the main library view. Their originals stay saved.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1">
            <label htmlFor={`${id}-tags`} className="text-sm font-medium">Tags</label>
            <textarea id={`${id}-tags`} rows={2} value={tags} onChange={(event) => setTags(event.target.value)} className={field} aria-describedby={`${id}-hint`} />
          </div>
          <div className="grid gap-1">
            <label htmlFor={`${id}-collections`} className="text-sm font-medium">Collections</label>
            <textarea id={`${id}-collections`} rows={2} value={collections} onChange={(event) => setCollections(event.target.value)} className={field} aria-describedby={`${id}-hint`} />
          </div>
        </div>
        <p id={`${id}-hint`} className="text-xs text-stone-600">Enter one name per line. You can use the same collection on several items.</p>
        <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-lg border border-[#cdd1ff] bg-[var(--primary-soft)] px-3 text-sm font-semibold text-[var(--primary-hover)] hover:bg-[var(--primary-soft)] focus-visible:outline-2 focus-visible:outline-[var(--primary)] disabled:opacity-60">
          {pending ? "Saving…" : "Save organization"}
        </button>
        {result && <p role={result.error ? "alert" : "status"} className={result.error ? "text-sm text-rose-700" : "text-sm text-emerald-700"}>{result.text}</p>}
      </form>
      {(["tag", "collection"] as const).map((kind) => {
        const values = kind === "tag" ? item.tags : item.collections;
        return values?.length > 0 && (
          <ul key={kind} aria-label={kind === "tag" ? "Saved tags" : "Saved collections"} className="flex flex-wrap gap-2">
            {values.map((name) => {
              const query = new URLSearchParams({ [kind]: name });
              if (item.archived) query.set("archived", "true");
              return <li key={name}><Link href={`/library?${query}`} className="inline-flex min-h-9 items-center rounded-lg bg-stone-100 px-2.5 text-sm text-[var(--primary-hover)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--primary)]">{name}</Link></li>;
            })}
          </ul>
        );
      })}
    </section>
  );
}
