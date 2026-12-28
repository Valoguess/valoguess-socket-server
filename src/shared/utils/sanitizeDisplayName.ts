const INVISIBLE_CHARS_RE =
  /[\p{Cc}\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0]/gu;
const ZALGO_MARKS_RE = /(?!\uFE0F)[\p{Mn}\p{Me}]/gu;

export function sanitizeDisplayName(raw: string): string {
  const cleaned = raw
    .replace(INVISIBLE_CHARS_RE, "")
    .replace(ZALGO_MARKS_RE, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s\u200D\uFE0F]+|[\s\u200D]+$/g, "")
    .trim();

  if (!cleaned.replace(/[\u200D\uFE0F\s]/g, "")) {
    return "";
  }

  return cleaned;
}
