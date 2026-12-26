export { parseBingAuth, resetBingSessionCache, type BingSession } from "./bing-session";
export {
  classifyLookupText,
  detectDirection,
  expandCompoundIdentifierForTranslation,
  hasCjk,
  isEnglishOrVietnamese,
  isVietnamese,
  type LookupKind,
  type TranslationDirection,
} from "./classifier";
export {
  FingertipController,
  type FingertipHost,
  type FingertipPopoverWeavePayload,
} from "./controller";
export {
  adjustEdgeClockSkewFromDateHeader,
  buildEdgeSsml,
  fetchEdgeTtsAudio,
  generateSecMsGecV2,
  resetEdgeClockSkew,
  setEdgeTtsFetcherForTest,
  type EdgeTtsFetcher,
} from "./edge-tts";
export { GEMINI_MODELS, translateGemini } from "./gemini";
export { SentenceEngineError, type EngineErrorCode } from "./engine-http";
export { FingertipPopover, calculateBestPosition, type FingertipPopoverOptions } from "./popover";
export {
  translateSelection,
  type FingertipLookupResult,
  type TranslateSelectionOptions,
} from "./router";
export {
  translateGoogle,
  translateMicrosoft,
  translateMyMemory,
  type SentenceTranslationResult,
} from "./sentence-engines";
export {
  fetchBingTtsAudio,
  getYoudaoAudioUrl,
  isPlaying,
  speakSmart,
  speakWithBingNeural,
  speakWithBrowser,
  stopAll,
  stopAudio,
  stopSpeech,
} from "./tts";
export {
  BING_TTS_MAX_CHARS,
  detectSpeechLang,
  escapeSsml,
  estimateCharIndexInChunk,
  rateToMultiplier,
  resolveBingVoice,
  splitTextForBingTts,
  splitTextForBingTtsWithOffsets,
  type BingTtsOptions,
  type TtsProgressEvent,
  type TtsTextChunk,
} from "./tts-chunker";
export {
  PRONUNCIATION_OVERRIDES,
  normalizeForTts,
  shouldBypassYoudaoWord,
  type NormalizedTtsResult,
  type TtsTextSpan,
} from "./tts-normalizer";
export {
  FINGERTIP_DEFAULTS,
  FINGERTIP_MAX_SENTENCE_LENGTH,
  fingertipData,
  type FingertipAccent,
  type FingertipBingVoiceEnGb,
  type FingertipBingVoiceEnUs,
  type FingertipBingVoiceVi,
  type FingertipConfig,
  type FingertipPhoneticMode,
  type FingertipSentenceEngine,
  type FingertipTriggerMode,
  type FingertipTtsRate,
  type FingertipTtsService,
} from "./types";
export {
  lookupGoogleWord,
  lookupPhonetics,
  type DictionaryMeaning,
  type DictionaryPhonetics,
  type GoogleWordResult,
  type PhoneticsResult,
} from "./dictionary";
