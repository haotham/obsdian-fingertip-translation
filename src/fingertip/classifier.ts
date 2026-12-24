export type TranslationDirection = "en2vi" | "vi2en";
export type LookupKind = "word" | "sentence";

const CJK_TEST_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const NON_LATIN_SCRIPT_RE =
  /[\u3040-\u30ff\uac00-\ud7af\u1100-\u11ff\u0400-\u04ff\u0600-\u06ff\u0370-\u03ff\u0e00-\u0e7f]/;
const LATIN_WORD_RE = /[\p{Script=Latin}\p{M}]+/gu;
const VIETNAMESE_LETTER_RE = /[àáâãèéêìíòóôõùúýăđĩũơư\u1ea0-\u1ef9]/;
const VIETNAMESE_VOWELS = "aàáảãạăằắẳẵặâầấẩẫậeèéẻẽẹêềếểễệiìíỉĩịoòóỏõọôồốổỗộơờớởỡợuùúủũụưừứửữựyỳýỷỹỵ";
/** One Vietnamese syllable: onset + 1-3 vowels + coda. Rejects words such as "café", "résumé" or "más". */
const VIETNAMESE_SYLLABLE_RE = new RegExp(
  `^(?:ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdđghklmnprstvx])?[${VIETNAMESE_VOWELS}]{1,3}(?:ch|ng|nh|[cmnpt])?$`,
);
/** Share of accented Vietnamese syllables above which text counts as Vietnamese (mixed "Mai tôi có design review" = 0.4). */
const VIETNAMESE_WORD_RATIO = 0.3;
const ENGLISH_WORD_OR_PHRASE_RE =
  /^[A-Za-z]+(?:[-'][A-Za-z]+)*(?:\s+[A-Za-z]+(?:[-'][A-Za-z]+)*){0,2}$/;
const COMPOUND_IDENTIFIER_RE = /^[A-Za-z0-9]+(?:[_‐‑-][A-Za-z0-9]+)*$/;
const IDENTIFIER_SEPARATOR_RE = /[_‐‑-]/;
const IDENTIFIER_CAMEL_RE = /[a-z0-9][A-Z]|[A-Z]{2,}[a-z]/;
const PROTECTED_TRANSLATION_WORDS = new Set<string>([
  "iPhone",
  "iPad",
  "iPod",
  "iOS",
  "iCloud",
  "iTunes",
  "eBay",
  "YouTube",
  "LaTeX",
  "KaTeX",
]);
const UNAMBIGUOUS_ACRONYMS_LOWER = new Set<string>([
  "api",
  "http",
  "https",
  "xml",
  "html",
  "css",
  "sql",
  "url",
  "uri",
  "json",
  "yaml",
  "cli",
  "sdk",
  "tts",
  "gpu",
  "cpu",
  "dom",
  "ssh",
  "tls",
  "ssl",
  "jwt",
  "uuid",
  "mcp",
  "llm",
]);
const PRESERVE_UPPERCASE_ACRONYMS = new Set<string>([
  ...UNAMBIGUOUS_ACRONYMS_LOWER,
  "id",
  "io",
  "os",
  "db",
  "ai",
  "ui",
  "ux",
]);

/**
 * Checks whether the text contains CJK ideographs.
 */
export function hasCjk(text: string): boolean {
  return CJK_TEST_RE.test(text);
}

/**
 * Checks whether text is Vietnamese, based on the share of words that are accented Vietnamese syllables.
 * Unaccented Vietnamese cannot be told apart from English and is not detected.
 */
export function isVietnamese(text: string): boolean {
  const words = text.normalize("NFC").toLowerCase().match(LATIN_WORD_RE) ?? [];
  if (words.length === 0) return false;
  const vietnamese = words.filter(
    (word) => VIETNAMESE_LETTER_RE.test(word) && VIETNAMESE_SYLLABLE_RE.test(word),
  ).length;
  return vietnamese / words.length >= VIETNAMESE_WORD_RATIO;
}

/**
 * Detects translation direction: Vietnamese goes to English, everything else goes to Vietnamese.
 */
export function detectDirection(text: string): TranslationDirection {
  return isVietnamese(text) ? "vi2en" : "en2vi";
}

/**
 * Classifies whether selected text should try dictionary word/phrase lookup or route straight to sentence translation.
 */
export function classifyLookupText(text: string): LookupKind {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 48) {
    return "sentence";
  }
  return ENGLISH_WORD_OR_PHRASE_RE.test(trimmed) ? "word" : "sentence";
}

/**
 * Checks whether text is English/Vietnamese, for engines that cannot auto-detect the source language.
 */
export function isEnglishOrVietnamese(text: string): boolean {
  return !NON_LATIN_SCRIPT_RE.test(text) && !hasCjk(text) && /[A-Za-z]/.test(text);
}

/**
 * Expands standalone hyphenated, snake_case, or camelCase technical identifiers into space-separated
 * words for sentence translation fallback, returning null when the input does not need expansion.
 */
export function expandCompoundIdentifierForTranslation(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 64 || /\s/.test(trimmed) || /^\d+$/.test(trimmed)) {
    return null;
  }
  if (!COMPOUND_IDENTIFIER_RE.test(trimmed) || PROTECTED_TRANSLATION_WORDS.has(trimmed)) {
    return null;
  }
  if (!IDENTIFIER_SEPARATOR_RE.test(trimmed) && !IDENTIFIER_CAMEL_RE.test(trimmed)) {
    return null;
  }

  const rawParts = trimmed
    .split(/[_‐‑-]+/)
    .flatMap((seg) =>
      seg
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
        .split(/\s+/),
    )
    .filter(Boolean);

  if (rawParts.length === 0) {
    return null;
  }

  const outParts = rawParts.map((part, idx) => {
    const lower = part.toLowerCase();
    if (UNAMBIGUOUS_ACRONYMS_LOWER.has(lower)) {
      return part.toUpperCase();
    }
    if (/^[A-Z]{2,}$/.test(part)) {
      return PRESERVE_UPPERCASE_ACRONYMS.has(lower) ? part : lower;
    }
    if (/^[A-Z][a-z]+$/.test(part) && (rawParts.length > 1 || idx > 0)) {
      return lower;
    }
    return part;
  });

  const expanded = outParts.join(" ");
  return expanded !== trimmed ? expanded : null;
}
