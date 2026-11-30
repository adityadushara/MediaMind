const maxLabelLength = 48;
const maxLabels = 24;

export class LibraryOrganizationError extends Error {}

function normalizeLabel(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new LibraryOrganizationError(`${field} must contain only strings`);
  }
  const label = value.trim().replace(/\s+/g, " ").toLowerCase();
  if (!label || Array.from(label).length > maxLabelLength) {
    throw new LibraryOrganizationError(`${field} labels must contain 1–${maxLabelLength} characters`);
  }
  return label;
}

export function parseLibraryOrganizationFilters(params: URLSearchParams) {
  const booleanParam = (field: string) => {
    const value = params.get(field);
    if (value === null) return undefined;
    if (value === "true" || value === "false") return value === "true";
    throw new LibraryOrganizationError(`${field} must be true or false`);
  };
  const tag = params.get("tag");
  const collection = params.get("collection");
  return {
    archived: booleanParam("archived") ?? false,
    favorite: booleanParam("favorite"),
    tag: tag === null ? undefined : normalizeLabel(tag, "tag"),
    collection: collection === null ? undefined : normalizeLabel(collection, "collection"),
  };
}

export function parseLibraryOrganizationPatch(body: Record<string, unknown>) {
  const updates: Partial<{ favorite: boolean; archived: boolean; tags: string[]; collections: string[] }> = {};
  for (const field of ["favorite", "archived"] as const) {
    if (!(field in body)) continue;
    const value = body[field];
    if (typeof value !== "boolean") {
      throw new LibraryOrganizationError(`${field} must be true or false`);
    }
    updates[field] = value;
  }
  for (const field of ["tags", "collections"] as const) {
    if (!(field in body)) continue;
    const value = body[field];
    if (!Array.isArray(value)) {
      throw new LibraryOrganizationError(`${field} must be an array of strings`);
    }
    const labels = new Set<string>();
    for (const entry of value) {
      labels.add(normalizeLabel(entry, field));
      if (labels.size > maxLabels) {
        throw new LibraryOrganizationError(`${field} may contain at most ${maxLabels} unique labels`);
      }
    }
    updates[field] = [...labels];
  }
  return updates;
}
