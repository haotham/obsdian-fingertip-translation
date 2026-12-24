/**
 * Tra từ Anh - Việt
 *
 * 1. Nghĩa tiếng Việt theo từ loại: Google Dịch (`dt=bd`)
 * 2. Phiên âm Mỹ/Anh và nhãn kỳ thi: Youdao `/jsonapi_s`. Nguồn này chỉ có nghĩa tiếng Trung
 *    nên phần nghĩa bị bỏ qua hoàn toàn.
 */

import { isRecord } from "../shared";
import { hasCjk } from "./classifier";
import { requestWithTimeout } from "./engine-http";
import { requestGoogle, readGoogleTranslation } from "./sentence-engines";

const PHONETICS_ENDPOINT = "https://dict.youdao.com/jsonapi_s";
const PHONETICS_TIMEOUT_MS = 3000;
const MAX_TERMS_PER_POS = 6;

export interface DictionaryMeaning {
  pos: string;
  def: string;
}

export interface DictionaryPhonetics {
  us?: string;
  uk?: string;
}

export interface GoogleWordResult {
  translation: string;
  meanings: DictionaryMeaning[];
}

export interface PhoneticsResult {
  phonetics?: DictionaryPhonetics;
  categories?: string[];
}

const POS_LABELS: ReadonlyMap<string, string> = new Map([
  ["noun", "danh từ"],
  ["verb", "động từ"],
  ["adjective", "tính từ"],
  ["adverb", "trạng từ"],
  ["preposition", "giới từ"],
  ["conjunction", "liên từ"],
  ["pronoun", "đại từ"],
  ["interjection", "thán từ"],
  ["article", "mạo từ"],
  ["auxiliary verb", "trợ động từ"],
  ["abbreviation", "viết tắt"],
  ["phrase", "cụm từ"],
  ["prefix", "tiền tố"],
  ["suffix", "hậu tố"],
]);

function parseGoogleMeanings(json: unknown): DictionaryMeaning[] {
  if (!Array.isArray(json) || !Array.isArray(json[1])) return [];
  const meanings: DictionaryMeaning[] = [];
  for (const entry of json[1] as unknown[]) {
    if (!Array.isArray(entry) || !Array.isArray(entry[1])) continue;
    const rawPos = typeof entry[0] === "string" ? entry[0].trim() : "";
    const terms = (entry[1] as unknown[])
      .filter((term): term is string => typeof term === "string" && term.trim().length > 0)
      .slice(0, MAX_TERMS_PER_POS);
    if (terms.length === 0) continue;
    meanings.push({ pos: POS_LABELS.get(rawPos.toLowerCase()) ?? rawPos, def: terms.join(", ") });
  }
  return meanings;
}

/**
 * Looks up Vietnamese meanings grouped by part of speech. `meanings` is empty when Google only has a plain translation.
 */
export async function lookupGoogleWord(word: string, signal?: AbortSignal): Promise<GoogleWordResult> {
  const { json, isFallback } = await requestGoogle(word, "en2vi", signal, true);
  return {
    translation: readGoogleTranslation(json, isFallback).trim(),
    meanings: isFallback ? [] : parseGoogleMeanings(json),
  };
}

function firstRecord(value: unknown): Record<string, unknown> | undefined {
  const candidate: unknown = Array.isArray(value) ? value[0] : value;
  return isRecord(candidate) ? candidate : undefined;
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Fetches US/UK phonetics and exam tags. Best effort: any failure yields an empty result so meanings still show.
 */
export async function lookupPhonetics(word: string, signal?: AbortSignal): Promise<PhoneticsResult> {
  try {
    const res = await requestWithTimeout(
      {
        url: `${PHONETICS_ENDPOINT}?doctype=json&jsonversion=4&q=${encodeURIComponent(word)}`,
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          Accept: "application/json",
          Referer: "https://dict.youdao.com",
        },
      },
      { timeoutMs: PHONETICS_TIMEOUT_MS, signal, serviceName: "Youdao" },
    );
    const data: unknown = res.status === 200 ? res.json : undefined;
    if (!isRecord(data)) return {};

    const ec = isRecord(data.ec) ? data.ec : undefined;
    const simpleWord = isRecord(data.simple) ? firstRecord(data.simple.word) : undefined;
    const ecWord = firstRecord(ec?.word);
    const us = nonEmpty(simpleWord?.usphone) ?? nonEmpty(ecWord?.usphone);
    const uk = nonEmpty(simpleWord?.ukphone) ?? nonEmpty(ecWord?.ukphone);

    // Nhãn tiếng Trung là kỳ thi nội địa Trung Quốc, không hữu ích với người Việt.
    const rawTags: unknown[] = Array.isArray(ec?.exam_type) ? [...(ec.exam_type as unknown[])] : [];
    if (isRecord(data.individual)) rawTags.push(data.individual.level);
    const categories = [
      ...new Set(rawTags.map(nonEmpty).filter((tag): tag is string => tag !== undefined && !hasCjk(tag))),
    ];

    return {
      phonetics: us || uk ? { ...(us ? { us } : {}), ...(uk ? { uk } : {}) } : undefined,
      categories: categories.length > 0 ? categories : undefined,
    };
  } catch {
    return {};
  }
}
