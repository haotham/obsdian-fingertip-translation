import { isRecord } from "../shared";
import { BING_EDGE_UA, getBingSession, parseBingAuth, resetBingSessionCache, type BingSession } from "./bing-session";
import type { TranslationDirection } from "./classifier";
import { SentenceEngineError, parseJsonResponse, requestWithTimeout, type EngineErrorCode } from "./engine-http";
import type { FingertipSentenceEngine } from "./types";

export { BING_EDGE_UA, SentenceEngineError, getBingSession, parseBingAuth, resetBingSessionCache };
export type { BingSession, EngineErrorCode };

const FREE_TIMEOUT_MS = 8000;
const EDGE_TRANSLATE_ENDPOINT = "https://edge.microsoft.com/translate/translatetext";
const MYMEMORY_ENDPOINT = "https://api.mymemory.translated.net/get";
const GOOGLE_ENDPOINT = "https://translate.googleapis.com/translate_a/single";
const GOOGLE_CLIENTS5_ENDPOINT = "https://clients5.google.com/translate_a/t";

const EDGE_UA = BING_EDGE_UA;
const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export interface SentenceTranslationResult {
  translation: string;
  direction: TranslationDirection;
  engineId: Exclude<FingertipSentenceEngine, "auto">;
  engineLabel: string;
}

function parseMicrosoftBody(json: unknown): string {
  if (isRecord(json) && typeof json.statusCode === "number" && json.statusCode !== 200) {
    const mappedStatus = json.statusCode === 205 ? 401 : json.statusCode;
    throw new SentenceEngineError("HTTP", `Microsoft Translator từ chối yêu cầu (${json.statusCode})`, {
      status: mappedStatus,
      bingStatus: json.statusCode,
      serviceName: "Microsoft Translator",
    });
  }

  if (!Array.isArray(json) || json.length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "Microsoft Translator trả về kết quả không hợp lệ", { serviceName: "Microsoft Translator" });
  }
  const first: unknown = json[0];
  if (!isRecord(first) || !Array.isArray(first.translations) || first.translations.length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "Microsoft Translator trả về kết quả không hợp lệ", { serviceName: "Microsoft Translator" });
  }
  const trans: unknown = first.translations[0];
  if (!isRecord(trans) || typeof trans.text !== "string" || !trans.text.trim()) {
    throw new SentenceEngineError("BAD_RESPONSE", "Microsoft Translator trả về bản dịch rỗng", { serviceName: "Microsoft Translator" });
  }
  return trans.text;
}

async function translateMicrosoftEdge(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<string> {
  const from = direction === "vi2en" ? "vi" : "";
  const to = direction === "vi2en" ? "en" : "vi";
  const url = `${EDGE_TRANSLATE_ENDPOINT}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const res = await requestWithTimeout(
    {
      url,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": EDGE_UA,
      },
      body: JSON.stringify([text]),
    },
    { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "Microsoft Translator" },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new SentenceEngineError("HTTP", `Microsoft Translator yêu cầu thất bại (HTTP ${res.status})`, {
      status: res.status,
      serviceName: "Microsoft Translator",
    });
  }

  return parseMicrosoftBody(parseJsonResponse(res, "Microsoft Translator"));
}

/**
 * Translates text using Microsoft Edge direct translate endpoint with Bing web translator fallback.
 */
export async function translateMicrosoft(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  try {
    const edgeTranslation = await translateMicrosoftEdge(text, direction, signal);
    return { translation: edgeTranslation, direction, engineId: "microsoft", engineLabel: "Microsoft Translator" };
  } catch (edgeErr) {
    if (signal?.aborted || (edgeErr instanceof SentenceEngineError && edgeErr.code === "CANCEL")) {
      throw edgeErr;
    }
  }

  const once = async (forceRefresh: boolean): Promise<string> => {
    const session = await getBingSession(forceRefresh, signal);
    const fromLang = direction === "vi2en" ? "vi" : "auto-detect";
    const toLang = direction === "vi2en" ? "en" : "vi";
    const form = new URLSearchParams({
      fromLang,
      text,
      to: toLang,
      token: session.token,
      key: session.key,
    });

    const url = `https://${session.host}/ttranslatev3?isVertical=1&IG=${encodeURIComponent(session.ig)}&IID=${encodeURIComponent(session.iid)}`;
    const res = await requestWithTimeout(
      {
        url,
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": EDGE_UA,
          Referer: `https://${session.host}/translator`,
        },
        body: form.toString(),
      },
      { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "Microsoft Translator" },
    );

    if (res.status < 200 || res.status >= 300) {
      throw new SentenceEngineError("HTTP", `Microsoft Translator yêu cầu thất bại (HTTP ${res.status})`, {
        status: res.status,
        serviceName: "Microsoft Translator",
      });
    }

    return parseMicrosoftBody(parseJsonResponse(res, "Microsoft Translator"));
  };

  try {
    const translation = await once(false);
    return { translation, direction, engineId: "microsoft", engineLabel: "Microsoft Translator" };
  } catch (err) {
    if (err instanceof SentenceEngineError && (err.bingStatus === 205 || err.status === 401)) {
      const translation = await once(true);
      return { translation, direction, engineId: "microsoft", engineLabel: "Microsoft Translator" };
    }
    throw err;
  }
}

/**
 * Translates short English/Vietnamese text using MyMemory free GET API as a final fallback.
 */
export async function translateMyMemory(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  const langpair = direction === "vi2en" ? "vi|en" : "en|vi";
  const query = new URLSearchParams({
    q: text,
    langpair,
  });
  const res = await requestWithTimeout(
    {
      url: `${MYMEMORY_ENDPOINT}?${query.toString()}`,
      method: "GET",
      headers: {
        "User-Agent": CHROME_UA,
        Accept: "application/json",
      },
    },
    { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "MyMemory" },
  );

  if (res.status < 200 || res.status >= 300) {
    throw new SentenceEngineError("HTTP", `MyMemory yêu cầu thất bại (HTTP ${res.status})`, {
      status: res.status,
      serviceName: "MyMemory",
    });
  }

  const json = parseJsonResponse(res, "MyMemory");
  if (
    !isRecord(json) ||
    json.quotaFinished === true ||
    Number(json.responseStatus) !== 200 ||
    !isRecord(json.responseData) ||
    typeof json.responseData.translatedText !== "string" ||
    !json.responseData.translatedText.trim()
  ) {
    throw new SentenceEngineError("BAD_RESPONSE", "MyMemory trả về kết quả không hợp lệ", { serviceName: "MyMemory" });
  }

  return {
    translation: json.responseData.translatedText.trim(),
    direction,
    engineId: "mymemory",
    engineLabel: "MyMemory",
  };
}

function parseGoogleClients5(json: unknown): string {
  if (!Array.isArray(json) || json.length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google Dịch trả về kết quả không hợp lệ", { serviceName: "Google Dịch" });
  }
  let output = "";
  for (const item of json) {
    if (typeof item === "string") {
      output += item;
    } else if (Array.isArray(item) && typeof item[0] === "string") {
      output += item[0];
    }
  }
  if (!output.trim()) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google Dịch trả về bản dịch rỗng", { serviceName: "Google Dịch" });
  }
  return output;
}

/**
 * Calls the unofficial gtx endpoint, falling back to clients5 on 429/403. The two return different JSON shapes.
 */
export async function requestGoogle(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
  withDictionary = false,
): Promise<{ json: unknown; isFallback: boolean }> {
  const sl = direction === "vi2en" ? "vi" : withDictionary ? "en" : "auto";
  const tl = direction === "vi2en" ? "en" : "vi";
  const send = (url: string) =>
    requestWithTimeout(
      { url, method: "GET", headers: { "User-Agent": CHROME_UA } },
      { timeoutMs: FREE_TIMEOUT_MS, signal, serviceName: "Google Dịch" },
    );

  const query = new URLSearchParams({ client: "gtx", sl, tl, dt: "t", q: text });
  if (withDictionary) {
    query.append("dt", "bd");
    query.set("hl", "vi");
  }
  let res = await send(`${GOOGLE_ENDPOINT}?${query.toString()}`);
  const isFallback = res.status === 429 || res.status === 403;
  if (isFallback) {
    const fallbackQuery = new URLSearchParams({ client: "dict-chrome-ex", sl, tl, q: text });
    res = await send(`${GOOGLE_CLIENTS5_ENDPOINT}?${fallbackQuery.toString()}`);
  }

  if (res.status < 200 || res.status >= 300) {
    throw new SentenceEngineError("HTTP", `Google Dịch yêu cầu thất bại (HTTP ${res.status})`, {
      status: res.status,
      serviceName: "Google Dịch",
    });
  }
  return { json: parseJsonResponse(res, "Google Dịch"), isFallback };
}

export function readGoogleTranslation(json: unknown, isFallback: boolean): string {
  if (isFallback) return parseGoogleClients5(json);
  if (!Array.isArray(json) || !Array.isArray(json[0]) || json[0].length === 0) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google Dịch trả về kết quả không hợp lệ", { serviceName: "Google Dịch" });
  }
  let output = "";
  for (const seg of json[0]) {
    if (Array.isArray(seg) && typeof seg[0] === "string") {
      output += seg[0];
    }
  }
  if (!output.trim()) {
    throw new SentenceEngineError("BAD_RESPONSE", "Google Dịch trả về bản dịch rỗng", { serviceName: "Google Dịch" });
  }
  return output;
}

/**
 * Translates text using Google Translate.
 */
export async function translateGoogle(
  text: string,
  direction: TranslationDirection,
  signal?: AbortSignal,
): Promise<SentenceTranslationResult> {
  const { json, isFallback } = await requestGoogle(text, direction, signal);
  return {
    translation: readGoogleTranslation(json, isFallback),
    direction,
    engineId: "google",
    engineLabel: "Google Dịch",
  };
}
