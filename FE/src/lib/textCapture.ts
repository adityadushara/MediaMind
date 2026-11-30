export const textCaptureSubcategory = "Text note";
export const textCaptureMaxTitle = 160;
export const textCaptureMaxBody = 12000;

export function isTextCapture(contentType: unknown, subcategory: unknown): boolean {
  return contentType === "other" && typeof subcategory === "string" &&
    subcategory.trim().toLowerCase() === textCaptureSubcategory.toLowerCase();
}

export function skipsGeneratedLink(contentType: unknown, subcategory: unknown): boolean {
  if (isTextCapture(contentType, subcategory)) return true;
  return contentType === "other" && typeof subcategory === "string" &&
    ["pdf document", "text document"].includes(subcategory.trim().toLowerCase());
}
