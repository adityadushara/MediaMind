const previewImageTypes = new Set([
  "image/png", "image/jpeg", "image/jpg", "image/webp", "image/avif",
  "image/gif", "image/bmp", "image/heic", "image/heif", "image/tiff",
]);

export function canPreviewSource(mimeType: string | null | undefined): boolean {
  return previewImageTypes.has(mimeType ?? "");
}
