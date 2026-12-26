import {
  classifyLookupText,
  detectDirection,
  expandCompoundIdentifierForTranslation,
  isEnglishOrVietnamese,
  type LookupKind,
  type TranslationDirection,
} from "./classifier";
import {
  lookupGoogleWord,
  lookupPhonetics,
  type DictionaryMeaning,
  type DictionaryPhonetics,
} from "./dictionary";
import { translateGemini } from "./gemini";
import {
  SentenceEngineError,
  translateGoogle,
  translateMicrosoft,
  translateMyMemory,
  type SentenceTranslationResult,
} from "./sentence-engines";
import { FINGERTIP_MAX_SENTENCE_LENGTH, type FingertipSentenceEngine } from "./types";

const MYMEMORY_MAX_LENGTH = 450;

export interface FingertipLookupResult {
  mode: LookupKind;
  translation: string;
  direction?: TranslationDirection;
  engineId?: SentenceTranslationResult["engineId"];
  engineLabel?: string;
  /** Lý do Gemini không dùng được, khi bản dịch đến từ nguồn dự phòng. */
  fallbackReason?: string;
  meanings?: DictionaryMeaning[];
  phonetics?: DictionaryPhonetics;
  categories?: string[];
  error?: string;
  cancelled?: boolean;
}

export interface TranslateSelectionOptions {
  sentenceEngine: FingertipSentenceEngine;
  /** Chỉ cần khi sentenceEngine là "gemini". */
  geminiApiKey?: string;
  signal?: AbortSignal;
}

function isCancelled(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof SentenceEngineError && err.code === "CANCEL";
}

function formatEngineError(err: unknown): string {
  if (err instanceof SentenceEngineError) {
    if (err.userFacing) {
      return err.message;
    }
    const name = err.serviceName || "Dịch vụ dịch";
    if (err.code === "TIMEOUT") {
      return `${name} hết thời gian chờ, bạn có thể đổi nguồn dịch câu trong cài đặt`;
    }
    if (err.code === "NETWORK") {
      return `Không kết nối được tới ${name}, hãy kiểm tra mạng hoặc đổi nguồn dịch câu`;
    }
    if (err.code === "BAD_RESPONSE") {
      return `${name} trả về kết quả không hợp lệ, bạn có thể đổi nguồn dịch câu trong cài đặt`;
    }
    if (err.code === "HTTP") {
      if (err.status === 429) return `${name} đang giới hạn số yêu cầu, hãy thử lại sau hoặc đổi nguồn dịch`;
      if (err.status === 401 || err.status === 403) return `${name} từ chối yêu cầu, hãy đổi nguồn dịch`;
      return `Yêu cầu tới ${name} thất bại (HTTP ${err.status ?? "không rõ"})`;
    }
  }
  return "Dịch câu thất bại, hãy thử lại sau hoặc đổi nguồn dịch câu";
}

async function runFreeChain(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
  skipGoogle = false,
): Promise<SentenceTranslationResult> {
  if (!skipGoogle) {
    try {
      return await translateGoogle(text, direction, signal);
    } catch (googleErr) {
      if (isCancelled(googleErr, signal)) throw googleErr;
    }
  }
  try {
    return await translateMicrosoft(text, direction, signal);
  } catch (msErr) {
    if (isCancelled(msErr, signal)) throw msErr;
    if (isEnglishOrVietnamese(text) && text.length <= MYMEMORY_MAX_LENGTH) {
      try {
        return await translateMyMemory(text, direction, signal);
      } catch (mmErr) {
        if (isCancelled(mmErr, signal)) throw mmErr;
      }
    }
    throw msErr;
  }
}

async function runSentenceRoute(
  text: string,
  options: TranslateSelectionOptions,
  skipGoogle = false,
): Promise<FingertipLookupResult> {
  const direction = detectDirection(text);
  const { sentenceEngine, signal } = options;
  let fallbackReason: string | undefined;

  try {
    let res: SentenceTranslationResult;
    if (sentenceEngine === "google") {
      res = await translateGoogle(text, direction, signal);
    } else if (sentenceEngine === "microsoft") {
      res = await translateMicrosoft(text, direction, signal);
    } else if (sentenceEngine === "mymemory") {
      res = await translateMyMemory(text, direction, signal);
    } else if (sentenceEngine === "gemini") {
      try {
        res = await translateGemini(text, direction, options.geminiApiKey ?? "", signal);
      } catch (geminiErr) {
        if (isCancelled(geminiErr, signal)) throw geminiErr;
        fallbackReason = geminiErr instanceof Error ? geminiErr.message : "Gemini: lỗi không rõ";
        res = await runFreeChain(text, direction, signal, skipGoogle);
      }
    } else {
      res = await runFreeChain(text, direction, signal, skipGoogle);
    }

    return {
      mode: "sentence",
      translation: res.translation,
      direction: res.direction,
      engineId: res.engineId,
      engineLabel: res.engineLabel,
      fallbackReason,
    };
  } catch (err) {
    if (isCancelled(err, signal)) {
      return { mode: "sentence", translation: "", cancelled: true };
    }
    return {
      mode: "sentence",
      translation: "",
      direction,
      error: fallbackReason ? `${fallbackReason}. ${formatEngineError(err)}` : formatEngineError(err),
    };
  }
}

/**
 * Routes selected text between dictionary lookup and full-sentence translation with fallbacks.
 */
export async function translateSelection(
  text: string,
  options: TranslateSelectionOptions,
): Promise<FingertipLookupResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { mode: "word", translation: "", error: "Nội dung cần dịch đang trống" };
  }
  if (trimmed.length > FINGERTIP_MAX_SENTENCE_LENGTH) {
    return {
      mode: "sentence",
      translation: "",
      error: `Văn bản đã chọn quá dài (tối đa ${FINGERTIP_MAX_SENTENCE_LENGTH} ký tự)`,
    };
  }

  const sentenceText = expandCompoundIdentifierForTranslation(trimmed) ?? trimmed;
  if (classifyLookupText(trimmed) !== "word") {
    return await runSentenceRoute(sentenceText, options);
  }

  const [dictionary, { phonetics, categories }] = await Promise.all([
    lookupGoogleWord(trimmed, options.signal).catch(() => null),
    lookupPhonetics(trimmed, options.signal),
  ]);
  if (options.signal?.aborted) {
    return { mode: "word", translation: "", cancelled: true };
  }
  if (dictionary && dictionary.meanings.length > 0) {
    return {
      mode: "word",
      translation: dictionary.meanings.map((m) => `${m.pos} ${m.def}`.trim()).join("  "),
      direction: "en2vi",
      engineId: "google",
      engineLabel: "Google Dịch",
      meanings: dictionary.meanings,
      phonetics,
      categories,
    };
  }

  // Không có mục từ điển: dịch như câu, nhưng vẫn giữ giao diện tra từ nếu có phiên âm.
  // Google vừa lỗi ở bước tra từ thì chế độ tự động đi thẳng sang nguồn dự phòng, tránh chờ thêm một lượt.
  const plain = await runSentenceRoute(sentenceText, options, dictionary === null);
  if (plain.error || plain.cancelled || !phonetics) {
    return plain;
  }
  return { ...plain, mode: "word", phonetics, categories };
}
