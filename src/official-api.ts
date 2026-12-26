import {
  detectDirection,
  translateMicrosoft,
  translateMyMemory,
  translateSelection,
  type FingertipAccent,
  type FingertipConfig,
  type FingertipTtsService,
} from "./fingertip";
import { FINGERTIP_TERM_MARKER_RE } from "./weave-bridge";

export interface FingertipDictionaryLookupResult {
  ok: boolean;
  term: string;
  translation: string;
  meanings?: Array<{ pos: string; def: string }>;
  phonetics?: { us?: string; uk?: string };
  categories?: string[];
  source?: "google" | "bing" | "mymemory" | "gemini";
  error?: string;
}

export interface FingertipOfficialAPIInfo {
  apiVersion: string;
  pluginVersion: string;
  capabilities: {
    lookup: boolean;
    speak: boolean;
  };
}

/** Tùy chọn phát âm/từ điển chỉ đọc cho các plugin khác như Weave */
export interface FingertipPlaybackPrefs {
  autoPlayTTS: boolean;
  accent: FingertipAccent;
  ttsService: FingertipTtsService;
  translationService: "mymemory" | "bing" | "youdao";
  showPhonetic: boolean;
  phoneticMode: "single" | "both";
  showCategory: boolean;
}

export interface FingertipOfficialAPI {
  getInfo(): FingertipOfficialAPIInfo;
  getPlaybackPrefs(): FingertipPlaybackPrefs;
  lookup(
    term: string,
    options?: {
      service?: "youdao" | "bing" | "mymemory";
      fromLang?: string;
      toLang?: string;
    },
  ): Promise<FingertipDictionaryLookupResult>;
  /** Bỏ trống accent thì dùng giọng đã chọn trong cài đặt */
  speak(term: string, options?: { accent?: FingertipAccent }): void;
  shouldAutoPlay(): boolean;
  parseMarker(content: string): { term: string } | null;
}

export function createFingertipOfficialAPI(input: {
  pluginVersion: string;
  getSettings: () => FingertipConfig;
  getGeminiApiKey: () => string;
  playTTS: (term: string, accent?: FingertipAccent) => void;
}): FingertipOfficialAPI {
  return {
    getInfo() {
      return {
        apiVersion: "1",
        pluginVersion: input.pluginVersion,
        capabilities: { lookup: true, speak: true },
      };
    },

    getPlaybackPrefs() {
      const settings = input.getSettings();
      return {
        autoPlayTTS: Boolean(settings.autoPlayTTS),
        accent: settings.accent === "uk" ? "uk" : "us",
        ttsService: settings.ttsService,
        // Giữ giá trị "youdao" để tương thích với Weave: lookup() coi đây là tuyến tra mặc định (Anh - Việt).
        translationService: "youdao",
        showPhonetic: settings.showPhonetic !== false,
        phoneticMode: settings.phoneticMode === "single" ? "single" : "both",
        showCategory: settings.showCategory !== false,
      };
    },

    speak(term, options) {
      const cleaned = String(term || "").trim();
      if (!cleaned) {
        return;
      }
      input.playTTS(cleaned, options?.accent);
    },

    shouldAutoPlay() {
      return Boolean(input.getSettings().autoPlayTTS);
    },

    async lookup(term, options): Promise<FingertipDictionaryLookupResult> {
      const cleaned = String(term || "").trim();
      if (!cleaned) {
        return {
          ok: false,
          term: "",
          translation: "",
          error: "Từ cần tra đang trống",
        };
      }

      const settings = input.getSettings();
      const service = options?.service;

      try {
        if (service === "bing") {
          const res = await translateMicrosoft(cleaned, detectDirection(cleaned));
          return {
            ok: true,
            term: cleaned,
            translation: res.translation,
            source: "bing",
          };
        }

        if (service === "mymemory") {
          const res = await translateMyMemory(cleaned, detectDirection(cleaned));
          return {
            ok: true,
            term: cleaned,
            translation: res.translation,
            source: "mymemory",
          };
        }

        const result = await translateSelection(cleaned, {
          sentenceEngine: settings.sentenceEngine,
          geminiApiKey: input.getGeminiApiKey(),
        });

        if (result.error) {
          return {
            ok: false,
            term: cleaned,
            translation: result.translation || "",
            meanings: result.meanings,
            phonetics: result.phonetics,
            categories: result.categories,
            source: result.engineId === "microsoft" ? "bing" : result.engineId,
            error: result.error,
          };
        }

        return {
          ok: true,
          term: cleaned,
          translation: result.translation || "",
          meanings: result.meanings,
          phonetics: result.phonetics,
          categories: result.categories,
          source: result.engineId === "microsoft" ? "bing" : result.engineId,
        };
      } catch (error) {
        return {
          ok: false,
          term: cleaned,
          translation: "",
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },

    parseMarker(content) {
      const match = String(content || "").match(FINGERTIP_TERM_MARKER_RE);
      const parsed = match?.[1]?.trim();
      return parsed ? { term: parsed } : null;
    },
  };
}
