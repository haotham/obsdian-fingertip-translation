import { isRecord } from "../shared";

export type FingertipTriggerMode = "ctrl" | "auto";
export type FingertipTtsService = "youdao" | "bing" | "browser";
export type FingertipAccent = "us" | "uk";
export type FingertipPhoneticMode = "single" | "both";
export type FingertipSentenceEngine = "auto" | "google" | "microsoft" | "mymemory" | "gemini";
export type FingertipBingVoiceEnUs = "en-US-AriaNeural" | "en-US-JennyNeural" | "en-US-GuyNeural";
export type FingertipBingVoiceEnGb = "en-GB-SoniaNeural" | "en-GB-RyanNeural";
export type FingertipBingVoiceVi = "vi-VN-HoaiMyNeural" | "vi-VN-NamMinhNeural";
export type FingertipTtsRate = "-20%" | "-10%" | "+0%" | "+10%" | "+20%";

export const FINGERTIP_MAX_SENTENCE_LENGTH = 2000;

const SENTENCE_ENGINES = new Set<FingertipSentenceEngine>([
  "auto",
  "google",
  "microsoft",
  "mymemory",
  "gemini",
]);
const TTS_SERVICES = new Set<FingertipTtsService>(["youdao", "bing", "browser"]);
const EN_US_VOICES = new Set<FingertipBingVoiceEnUs>([
  "en-US-AriaNeural",
  "en-US-JennyNeural",
  "en-US-GuyNeural",
]);
const EN_GB_VOICES = new Set<FingertipBingVoiceEnGb>(["en-GB-SoniaNeural", "en-GB-RyanNeural"]);
const VI_VOICES = new Set<FingertipBingVoiceVi>(["vi-VN-HoaiMyNeural", "vi-VN-NamMinhNeural"]);
const TTS_RATES = new Set<FingertipTtsRate>(["-20%", "-10%", "+0%", "+10%", "+20%"]);

export interface FingertipConfig {
  enabled: boolean;
  triggerMode: FingertipTriggerMode;
  sentenceEngine: FingertipSentenceEngine;
  ttsService: FingertipTtsService;
  bingVoiceEnUs: FingertipBingVoiceEnUs;
  bingVoiceEnGb: FingertipBingVoiceEnGb;
  bingVoiceVi: FingertipBingVoiceVi;
  ttsRate: FingertipTtsRate;
  autoPlayTTS: boolean;
  accent: FingertipAccent;
  showPhonetic: boolean;
  phoneticMode: FingertipPhoneticMode;
  showCategory: boolean;
}

export const FINGERTIP_DEFAULTS: FingertipConfig = {
  enabled: true,
  triggerMode: "ctrl",
  sentenceEngine: "auto",
  ttsService: "youdao",
  bingVoiceEnUs: "en-US-AriaNeural",
  bingVoiceEnGb: "en-GB-SoniaNeural",
  bingVoiceVi: "vi-VN-HoaiMyNeural",
  ttsRate: "+0%",
  autoPlayTTS: false,
  accent: "us",
  showPhonetic: true,
  phoneticMode: "both",
  showCategory: true,
};

/**
 * Sanitizes raw persisted config into a valid FingertipConfig using strict allowlists.
 * Seamlessly preserves compatible legacy fingertip-translation settings and defaults new fields.
 */
export function fingertipData(raw: unknown): FingertipConfig {
  if (!isRecord(raw)) return { ...FINGERTIP_DEFAULTS };
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : FINGERTIP_DEFAULTS.enabled,
    triggerMode: raw.triggerMode === "ctrl" || raw.triggerMode === "auto" ? raw.triggerMode : FINGERTIP_DEFAULTS.triggerMode,
    sentenceEngine:
      typeof raw.sentenceEngine === "string" && SENTENCE_ENGINES.has(raw.sentenceEngine as FingertipSentenceEngine)
        ? (raw.sentenceEngine as FingertipSentenceEngine)
        : FINGERTIP_DEFAULTS.sentenceEngine,
    ttsService:
      typeof raw.ttsService === "string" && TTS_SERVICES.has(raw.ttsService as FingertipTtsService)
        ? (raw.ttsService as FingertipTtsService)
        : FINGERTIP_DEFAULTS.ttsService,
    bingVoiceEnUs:
      typeof raw.bingVoiceEnUs === "string" && EN_US_VOICES.has(raw.bingVoiceEnUs as FingertipBingVoiceEnUs)
        ? (raw.bingVoiceEnUs as FingertipBingVoiceEnUs)
        : FINGERTIP_DEFAULTS.bingVoiceEnUs,
    bingVoiceEnGb:
      typeof raw.bingVoiceEnGb === "string" && EN_GB_VOICES.has(raw.bingVoiceEnGb as FingertipBingVoiceEnGb)
        ? (raw.bingVoiceEnGb as FingertipBingVoiceEnGb)
        : FINGERTIP_DEFAULTS.bingVoiceEnGb,
    bingVoiceVi:
      typeof raw.bingVoiceVi === "string" && VI_VOICES.has(raw.bingVoiceVi as FingertipBingVoiceVi)
        ? (raw.bingVoiceVi as FingertipBingVoiceVi)
        : FINGERTIP_DEFAULTS.bingVoiceVi,
    ttsRate:
      typeof raw.ttsRate === "string" && TTS_RATES.has(raw.ttsRate as FingertipTtsRate)
        ? (raw.ttsRate as FingertipTtsRate)
        : FINGERTIP_DEFAULTS.ttsRate,
    autoPlayTTS: typeof raw.autoPlayTTS === "boolean" ? raw.autoPlayTTS : FINGERTIP_DEFAULTS.autoPlayTTS,
    accent: raw.accent === "us" || raw.accent === "uk" ? raw.accent : FINGERTIP_DEFAULTS.accent,
    showPhonetic: typeof raw.showPhonetic === "boolean" ? raw.showPhonetic : FINGERTIP_DEFAULTS.showPhonetic,
    phoneticMode:
      raw.phoneticMode === "single" || raw.phoneticMode === "both" ? raw.phoneticMode : FINGERTIP_DEFAULTS.phoneticMode,
    showCategory: typeof raw.showCategory === "boolean" ? raw.showCategory : FINGERTIP_DEFAULTS.showCategory,
  };
}
