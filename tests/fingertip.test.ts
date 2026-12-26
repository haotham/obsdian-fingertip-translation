// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  FINGERTIP_DEFAULTS,
  FINGERTIP_MAX_SENTENCE_LENGTH,
  FingertipController,
  FingertipPopover,
  PRONUNCIATION_OVERRIDES,
  adjustEdgeClockSkewFromDateHeader,
  buildEdgeSsml,
  calculateBestPosition,
  classifyLookupText,
  detectDirection,
  escapeSsml,
  estimateCharIndexInChunk,
  expandCompoundIdentifierForTranslation,
  fetchBingTtsAudio,
  fingertipData,
  generateSecMsGecV2,
  getYoudaoAudioUrl,
  isEnglishOrVietnamese,
  isVietnamese,
  lookupGoogleWord,
  lookupPhonetics,
  normalizeForTts,
  parseBingAuth,
  rateToMultiplier,
  resetBingSessionCache,
  resetEdgeClockSkew,
  resolveBingVoice,
  setEdgeTtsFetcherForTest,
  shouldBypassYoudaoWord,
  speakSmart,
  speakWithBingNeural,
  speakWithBrowser,
  splitTextForBingTts,
  splitTextForBingTtsWithOffsets,
  stopAll,
  translateGemini,
  translateGoogle,
  translateMicrosoft,
  translateMyMemory,
  translateSelection,
  type FingertipConfig,
  type TtsProgressEvent,
} from "../src/fingertip";
import { setRequestHandler } from "./obsidian-runtime";

beforeEach(() => {
  resetBingSessionCache();
  resetEdgeClockSkew();
  setEdgeTtsFetcherForTest(async () => {
    throw new Error("mock-edge-disabled");
  });
  setRequestHandler(async () => {
    throw new Error("测试未配置 mock 响应");
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  setEdgeTtsFetcherForTest(null);
  resetEdgeClockSkew();
  stopAll();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Google gtx response: translated segments, plus optional dictionary entries grouped by part of speech. */
function googleJson(translation: string, dictionary: Array<[string, string[]]> | null = null): unknown {
  return [[[translation, "source"]], dictionary, "en"];
}

function mockSelection(doc: Document, text: string, rect = { left: 100, top: 200, width: 40, height: 18 }): void {
  const win = doc.defaultView!;
  const fakeRange = {
    getBoundingClientRect: () => ({
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  };
  vi.spyOn(win, "getSelection").mockReturnValue({
    toString: () => text,
    rangeCount: text ? 1 : 0,
    getRangeAt: () => fakeRange as unknown as Range,
  } as unknown as Selection);
}

describe("配置清洗与白名单校验", () => {
  test("fingertipData 对非法字段回退默认值，合法字段保留", () => {
    const sanitized = fingertipData({
      enabled: false,
      triggerMode: "invalid",
      sentenceEngine: "unknown",
      ttsService: "browser",
      bingVoiceEnUs: "invalid-voice",
      bingVoiceEnGb: "en-GB-RyanNeural",
      bingVoiceVi: "vi-VN-NamMinhNeural",
      ttsRate: "+10%",
      autoPlayTTS: "yes",
      accent: "jp",
      showPhonetic: false,
      phoneticMode: "single",
      showCategory: 123,
    });
    expect(sanitized).toEqual({
      enabled: false,
      triggerMode: "ctrl",
      sentenceEngine: "auto",
      ttsService: "browser",
      bingVoiceEnUs: "en-US-AriaNeural",
      bingVoiceEnGb: "en-GB-RyanNeural",
      bingVoiceVi: "vi-VN-NamMinhNeural",
      ttsRate: "+10%",
      autoPlayTTS: false,
      accent: "us",
      showPhonetic: false,
      phoneticMode: "single",
      showCategory: true,
    });

    expect(fingertipData({ ttsService: "bing", ttsRate: "bad" }).ttsService).toBe("bing");
    expect(fingertipData({ ttsRate: "bad" }).ttsRate).toBe("+0%");
    expect(fingertipData({ sentenceEngine: "google" }).sentenceEngine).toBe("google");
    expect(fingertipData({ sentenceEngine: "mymemory" }).sentenceEngine).toBe("mymemory");
    // Nguồn dịch cũ chỉ hỗ trợ tiếng Trung được chuyển về tự động
    expect(fingertipData({ sentenceEngine: "youdao" }).sentenceEngine).toBe("auto");
    expect(fingertipData({ sentenceEngine: "tencent" }).sentenceEngine).toBe("auto");
    expect(fingertipData(null)).toEqual(FINGERTIP_DEFAULTS);
  });
});

describe("Tra từ Anh - Việt", () => {
  test("lookupGoogleWord nhóm nghĩa tiếng Việt theo từ loại", async () => {
    setRequestHandler(async (opts) => {
      const url = new URL((opts as { url: string }).url);
      expect(url.hostname).toBe("translate.googleapis.com");
      expect(url.searchParams.get("tl")).toBe("vi");
      expect(url.searchParams.getAll("dt")).toEqual(["t", "bd"]);
      return {
        status: 200,
        json: googleJson("chạy", [
          ["verb", ["chạy", "điều hành"]],
          ["danh từ", ["sự chạy", "a", "b", "c", "d", "e", "f"]],
        ]),
      };
    });
    expect(await lookupGoogleWord("run")).toEqual({
      translation: "chạy",
      meanings: [
        { pos: "động từ", def: "chạy, điều hành" },
        { pos: "danh từ", def: "sự chạy, a, b, c, d, e" },
      ],
    });
  });

  test("lookupPhonetics lấy phiên âm, bỏ nhãn tiếng Trung và không ném lỗi", async () => {
    setRequestHandler(async () => ({
      status: 200,
      json: {
        simple: { word: [{ usphone: "ˈæpl", ukphone: "ˈæpl" }] },
        ec: { exam_type: ["中考", "IELTS"], word: { trs: [{ pos: "n.", tran: "苹果" }] } },
        individual: { level: "CET4" },
      },
    }));
    expect(await lookupPhonetics("apple")).toEqual({
      phonetics: { us: "ˈæpl", uk: "ˈæpl" },
      categories: ["IELTS", "CET4"],
    });

    setRequestHandler(async () => ({ status: 500, json: {} }));
    expect(await lookupPhonetics("apple")).toEqual({});
    setRequestHandler(async () => {
      throw new Error("offline");
    });
    expect(await lookupPhonetics("apple")).toEqual({});
  });

  test("Google lỗi khi tra từ thì chuyển thẳng sang Microsoft, không gọi lại Google", async () => {
    const hosts: string[] = [];
    setRequestHandler(async (opts) => {
      const host = new URL((opts as { url: string }).url).hostname;
      hosts.push(host);
      return host === "edge.microsoft.com"
        ? { status: 200, json: [{ translations: [{ text: "quả táo" }] }] }
        : { status: 429, json: {} };
    });
    expect((await translateSelection("apple", { sentenceEngine: "auto" })).translation).toBe("quả táo");
    expect(hosts.filter((h) => h === "translate.googleapis.com")).toHaveLength(1);
    expect(hosts.at(-1)).toBe("edge.microsoft.com");
  });

  test("translateSelection vẫn trả nghĩa khi thiếu phiên âm, và giữ phiên âm khi Google lỗi", async () => {
    setRequestHandler(async (opts) => {
      const { url } = opts as { url: string };
      if (url.includes("translate.googleapis.com")) {
        return { status: 200, json: googleJson("quả táo", [["noun", ["quả táo", "táo"]]]) };
      }
      throw new Error("offline");
    });
    const noPhonetics = await translateSelection("apple", { sentenceEngine: "auto" });
    expect(noPhonetics.mode).toBe("word");
    expect(noPhonetics.translation).toBe("danh từ quả táo, táo");
    expect(noPhonetics.phonetics).toBeUndefined();

    setRequestHandler(async (opts) => {
      const { url } = opts as { url: string };
      if (url.includes("dict.youdao.com")) {
        return { status: 200, json: { simple: { word: [{ usphone: "ˈæpl" }] } } };
      }
      if (url.includes("edge.microsoft.com")) {
        return { status: 200, json: [{ translations: [{ text: "quả táo" }] }] };
      }
      return { status: 500, json: {} };
    });
    const viaMicrosoft = await translateSelection("apple", { sentenceEngine: "auto" });
    expect(viaMicrosoft).toMatchObject({
      mode: "word",
      translation: "quả táo",
      engineId: "microsoft",
      phonetics: { us: "ˈæpl" },
    });
  });
});

describe("Gemini Flash-Lite", () => {
  const geminiJson = (text: string, finishReason = "STOP") => ({
    candidates: [{ content: { parts: [{ text: "nháp", thought: true }, { text }] }, finishReason }],
  });

  test("gửi key trong header, không để lộ trong URL, và nêu đúng ngôn ngữ đích", async () => {
    const requests: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    setRequestHandler(async (opts) => {
      requests.push(opts as (typeof requests)[number]);
      return { status: 200, json: geminiJson(" Xin chào. ") };
    });
    expect(await translateGemini("Hello.", "en2vi", "KEY-1")).toMatchObject({
      translation: "Xin chào.",
      engineId: "gemini",
    });
    await translateGemini("Xin chào.", "vi2en", "KEY-1");
    expect(requests[0]!.headers["x-goog-api-key"]).toBe("KEY-1");
    expect(requests[0]!.url).not.toContain("KEY-1");
    const bodies = requests.map(
      (r) => JSON.parse(r.body) as { systemInstruction: { parts: [{ text: string }] }; contents: [{ parts: [{ text: string }] }] },
    );
    expect(bodies[0]!.contents[0].parts[0].text).toBe("Hello.");
    expect(bodies[0]!.systemInstruction.parts[0].text).toContain("Vietnamese");
    expect(bodies[1]!.systemInstruction.parts[0].text).toContain("English");
  });

  test("mọi lỗi của Gemini đều chuyển sang Google và nêu lý do", async () => {
    const invalidKey = { error: { code: 400, details: [{ reason: "API_KEY_INVALID" }] } };
    // Số cuối: số lần gọi Gemini. Chỉ lỗi riêng của model (429/404/5xx) mới đáng thử model tiếp theo.
    const cases: Array<[string, unknown, string, number]> = [
      ["", null, "chưa nhập API key", 0],
      ["K", { status: 400, json: invalidKey }, "API key không hợp lệ", 1],
      ["K", { status: 429, json: {} }, "hết lượt", 2],
      ["K", { status: 503, json: {} }, "quá tải", 2],
      ["K", { status: 200, json: geminiJson("dở dang", "MAX_TOKENS") }, "bị ngắt", 1],
      ["K", { status: 200, json: { promptFeedback: { blockReason: "SAFETY" } } }, "không trả về bản dịch", 1],
    ];
    for (const [geminiApiKey, response, reason, expectedCalls] of cases) {
      let geminiCalls = 0;
      setRequestHandler(async (opts) => {
        if ((opts as { url: string }).url.includes("generativelanguage")) {
          geminiCalls++;
          return response;
        }
        return { status: 200, json: googleJson("bản Google") };
      });
      const res = await translateSelection("Hello, world.", { sentenceEngine: "gemini", geminiApiKey });
      expect(res).toMatchObject({ translation: "bản Google", engineId: "google" });
      expect(res.fallbackReason).toContain(reason);
      expect(geminiCalls).toBe(expectedCalls);
    }

    setRequestHandler(async () => ({ status: 429, json: {} }));
    const allFailed = await translateSelection("これはテストです", { sentenceEngine: "gemini", geminiApiKey: "K" });
    expect(allFailed.error).toContain("Gemini: hết lượt");
  });

  test("3.5 Flash-Lite hết lượt thì dùng 3.1 Flash-Lite, không báo là dự phòng Google", async () => {
    const models: string[] = [];
    setRequestHandler(async (opts) => {
      const model = /models\/([^:]+):/.exec((opts as { url: string }).url)![1]!;
      models.push(model);
      return model === "gemini-3.5-flash-lite" ? { status: 429, json: {} } : { status: 200, json: geminiJson("Xin chào.") };
    });
    const res = await translateSelection("Hello, world.", { sentenceEngine: "gemini", geminiApiKey: "K" });
    expect(models).toEqual(["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);
    expect(res).toMatchObject({ translation: "Xin chào.", engineId: "gemini", engineLabel: "Gemini 3.1 Flash-Lite" });
    expect(res.fallbackReason).toBeUndefined();
  });

  test("tra từ đơn vẫn dùng Google, không tốn lượt Gemini", async () => {
    setRequestHandler(async (opts) => {
      const { url } = opts as { url: string };
      expect(url).not.toContain("generativelanguage");
      if (url.includes("dict.youdao.com")) return { status: 500, json: {} };
      return { status: 200, json: googleJson("táo", [["noun", ["quả táo"]]]) };
    });
    const res = await translateSelection("apple", { sentenceEngine: "gemini", geminiApiKey: "K" });
    expect(res).toMatchObject({ mode: "word", engineId: "google" });
    expect(res.fallbackReason).toBeUndefined();
  });

  test("cửa sổ dịch hiện lý do khi phải dùng nguồn dự phòng", () => {
    const popover = new FingertipPopover();
    popover.show(document, {
      mode: "sentence", text: "Xin chào", originalText: "Hello.", accent: "us", showPhonetic: false,
      phoneticMode: "both", showCategory: false, engineLabel: "Google Dịch",
      fallbackReason: "Gemini: chưa nhập API key", x: 0, y: 0, onPlayTTS: () => {},
    });
    const tag = popover.getElement()!.querySelector(".popover-engine-tag")!;
    expect(tag.textContent).toBe("Google Dịch (Gemini: chưa nhập API key)");
    expect(tag.classList.contains("is-fallback")).toBe(true);
    popover.hide();
  });
});

describe("TTS 发音与智能定位", () => {
  test("getYoudaoAudioUrl 区分美式与英式，speakSmart 失败回退浏览器 TTS，stopAll 不误触发回退", async () => {
    expect(getYoudaoAudioUrl("hello world", "us")).toBe(
      "https://dict.youdao.com/dictvoice?type=0&audio=hello%20world",
    );
    expect(getYoudaoAudioUrl("hello", "uk")).toBe(
      "https://dict.youdao.com/dictvoice?type=1&audio=hello",
    );

    const spoken: Array<{ text: string; lang: string }> = [];
    const cancelled: number[] = [];
    const fakeWin = {
      speechSynthesis: {
        speak: (u: { text: string; lang: string }) => spoken.push(u),
        cancel: () => cancelled.push(1),
      },
      SpeechSynthesisUtterance: class {
        lang = "";
        rate = 1;
        pitch = 1;
        constructor(public text: string) {}
      },
      Audio: class {
        src = "";
        paused = false;
        currentTime = 0;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          return Promise.reject(new Error("autoplay blocked"));
        }
      },
    } as unknown as Window;

    speakSmart("apple", "uk", fakeWin);
    await vi.waitFor(() => {
      expect(spoken).toHaveLength(1);
    });
    expect(spoken[0]!.text).toBe("apple");
    expect(spoken[0]!.lang).toBe("en-GB");

    const playingWin = {
      speechSynthesis: fakeWin.speechSynthesis,
      SpeechSynthesisUtterance: (fakeWin as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance,
      Audio: class {
        src = "";
        paused = false;
        currentTime = 0;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
          this.onerror?.();
        }
        play() {
          return Promise.resolve();
        }
      },
    } as unknown as Window;

    speakSmart("banana", "us", playingWin);
    stopAll(playingWin);
    expect(spoken).toHaveLength(1);
    expect(cancelled.length).toBeGreaterThanOrEqual(2);
  });

  test("calculateBestPosition 在左右与顶部越界时自动夹紧或翻折到下方", () => {
    expect(calculateBestPosition({ w: 800, h: 600 }, { w: 200, h: 100 }, { x: 20, y: 50 })).toEqual({
      x: 10,
      y: 74,
    });
    expect(calculateBestPosition({ w: 800, h: 600 }, { w: 200, h: 100 }, { x: 780, y: 300 })).toEqual({
      x: 590,
      y: 190,
    });
  });
});

const BING_SAMPLE_HTML = `
<html>
  <head>
    <link rel="canonical" href="https://www.bing.com/translator" />
  </head>
  <body>
    <div id="rich_tta" data-iid="translator.5028"></div>
    <script>
      var params_AbusePreventionHelper = [1733200000000, "token-abc", 3600000];
      _G={IG:"ABCDEF1234567890"};
    </script>
  </body>
</html>
`;

describe("词句分类、中英方向识别与句子引擎", () => {
  test("classifyLookupText 与 detectDirection 正确区分词/短语与句子、中英及混写", () => {
    expect(classifyLookupText("implementation")).toBe("word");
    expect(classifyLookupText("well-known")).toBe("word");
    expect(classifyLookupText("machine learning")).toBe("word");
    expect(classifyLookupText("take off now")).toBe("word");

    expect(classifyLookupText("Hello, world.")).toBe("sentence");
    expect(classifyLookupText("one two three four")).toBe("sentence");
    expect(classifyLookupText("first line\nsecond line")).toBe("sentence");
    expect(classifyLookupText("中文句子")).toBe("sentence");
    expect(classifyLookupText("これはテストです")).toBe("sentence");

    expect(classifyLookupText("xin chào")).toBe("sentence");

    for (const vi of ["Xin chào thế giới", "cà phê", "Mai tôi có design review", "Đường", "được", "TIẾNG VIỆT", "nghiêng", "Nam đi xem phim", "Anh em ta đi ra", "Cho tôi xin file PDF"]) {
      expect(isVietnamese(vi), vi).toBe(true);
      expect(isVietnamese(vi.normalize("NFD")), `${vi} (NFD)`).toBe(true);
      expect(detectDirection(vi), vi).toBe("vi2en");
    }
    for (const other of [
      "Hello world",
      "café",
      "a résumé",
      "naïve",
      "I met Nguyễn at school",
      "I love phở",
      "Hà Nội is the capital of Vietnam",
      "déjà vu, très bien",
      "你好世界",
      "12345!",
    ]) {
      expect(detectDirection(other), other).toBe("en2vi");
    }

    expect(isEnglishOrVietnamese("Ngày mai tôi có design review")).toBe(true);
    expect(isEnglishOrVietnamese("Hello world.")).toBe(true);
    expect(isEnglishOrVietnamese("これはテストです")).toBe(false);
    expect(isEnglishOrVietnamese("你好 world")).toBe(false);
  });

  test("微软 Bing 会话提取、缓存复用、并发去重及 205 强制刷新重试", async () => {
    const parsed = parseBingAuth(BING_SAMPLE_HTML, 1000);
    expect(parsed.host).toBe("www.bing.com");
    expect(parsed.key).toBe("1733200000000");
    expect(parsed.token).toBe("token-abc");
    expect(parsed.ig).toBe("ABCDEF1234567890");
    expect(parsed.iid).toBe("translator.5028");

    let pageFetchCount = 0;
    let translateCount = 0;
    setRequestHandler(async (opts) => {
      const req = opts as { url: string; method?: string; body?: string };
      if (req.url.includes("www.bing.com/translator")) {
        pageFetchCount++;
        const token = pageFetchCount === 1 ? "token-1" : "token-2";
        return {
          status: 200,
          text: BING_SAMPLE_HTML.replace("token-abc", token),
        };
      }
      if (req.url.includes("/ttranslatev3")) {
        translateCount++;
        if (translateCount === 1) {
          return { status: 200, json: { statusCode: 205 } };
        }
        return {
          status: 200,
          json: [{ translations: [{ text: "Chào thế giới." }] }],
        };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    const first = await translateMicrosoft("Hello, world.", "en2vi");
    expect(first.translation).toBe("Chào thế giới.");
    expect(first.engineLabel).toBe("Microsoft Translator");
    expect(pageFetchCount).toBe(2);

    const [r2, r3] = await Promise.all([
      translateMicrosoft("Second sentence.", "en2vi"),
      translateMicrosoft("Chào thế giới", "vi2en"),
    ]);
    expect(r2.translation).toBe("Chào thế giới.");
    expect(r3.translation).toBe("Chào thế giới.");
    expect(pageFetchCount).toBe(2);
  });

  test("Google: sl/tl đúng hai chiều, ghép các đoạn và chuyển sang clients5 khi bị 429", async () => {
    const urls: URL[] = [];
    setRequestHandler(async (opts) => {
      const url = new URL((opts as { url: string }).url);
      urls.push(url);
      return { status: 200, json: [[["Xin ", "Hel"], ["chào", "lo"]]] };
    });
    const joined = await translateGoogle("Hello", "en2vi");
    expect(joined.translation).toBe("Xin chào");
    expect(joined.engineLabel).toBe("Google Dịch");
    await translateGoogle("Xin chào", "vi2en");
    expect(urls.map((u) => [u.searchParams.get("sl"), u.searchParams.get("tl")])).toEqual([
      ["auto", "vi"],
      ["vi", "en"],
    ]);

    setRequestHandler(async (opts) => {
      const { url } = opts as { url: string };
      if (url.includes("translate.googleapis.com")) return { status: 429, json: {} };
      if (url.includes("sl=vi")) return { status: 200, json: ["Hello."] };
      return { status: 200, json: [["Xin chào.", "en"]] };
    });
    expect((await translateGoogle("Xin chào.", "vi2en")).translation).toBe("Hello.");
    expect((await translateGoogle("Hello.", "en2vi")).translation).toBe("Xin chào.");
  });

  test("auto: Google trước, rồi Microsoft, rồi MyMemory; bỏ qua MyMemory với ngôn ngữ khác", async () => {
    let calls: string[] = [];
    let working = "google";
    setRequestHandler(async (opts) => {
      const { url } = opts as { url: string };
      const host = new URL(url).hostname;
      calls.push(host);
      if (host === "translate.googleapis.com" && working === "google") return { status: 200, json: googleJson("G") };
      if (host === "edge.microsoft.com" && working === "microsoft") {
        return { status: 200, json: [{ translations: [{ text: "M" }] }] };
      }
      if (host === "api.mymemory.translated.net" && working === "mymemory") {
        expect(new URL(url).searchParams.get("langpair")).toBe("en|vi");
        return { status: 200, json: { responseStatus: 200, responseData: { translatedText: "Y" } } };
      }
      return { status: 500, text: "" };
    });
    const run = async (engine: string, text = "Hello, world.") => {
      working = engine;
      calls = [];
      resetBingSessionCache();
      return await translateSelection(text, { sentenceEngine: "auto" });
    };

    expect(await run("google")).toMatchObject({ translation: "G", engineId: "google", direction: "en2vi" });
    expect(calls).toEqual(["translate.googleapis.com"]);
    expect(await run("microsoft")).toMatchObject({ translation: "M", engineId: "microsoft" });
    expect(await run("mymemory")).toMatchObject({ translation: "Y", engineId: "mymemory" });

    const japanese = await run("mymemory", "これは日本語のテストです。");
    expect(japanese.error).toContain("Microsoft Translator");
    expect(calls).not.toContain("api.mymemory.translated.net");
  });


  test("Chặn văn bản quá dài và không đổi nguồn khi người dùng chọn cố định", async () => {
    const tooLong = await translateSelection("a ".repeat(FINGERTIP_MAX_SENTENCE_LENGTH), {
      sentenceEngine: "auto",
    });
    expect(tooLong.error).toContain("tối đa 2000 ký tự");

    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      expect(req.url).toContain("translate.googleapis.com");
      throw new Error("network unreachable");
    });
    const lockedErr = await translateSelection("Hello, world.", { sentenceEngine: "google" });
    expect(lockedErr.error).toContain("Không kết nối được tới Google Dịch");
  });
});

describe("句子弹窗 UI、复制按钮、加载态、中文 TTS 与自动发音隔离", () => {
  test("长句立即弹出加载态、译文保留换行、来源标签与复制交互、不自动朗读且译文区不误触发拖拽", async () => {
    let cfg: FingertipConfig = { ...FINGERTIP_DEFAULTS, sentenceEngine: "google", autoPlayTTS: true };
    const ctrl = new FingertipController({
      isStopped: () => false,
      getFingertipConfig: () => cfg,
    });

    let resolveSentence!: (value: unknown) => void;
    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("translate.googleapis.com")) {
        return await new Promise((resolve) => {
          resolveSentence = resolve;
        });
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    ctrl.watchDocument(document);
    const speakSpy = vi.spyOn(ctrl, "playTTS");

    mockSelection(document, "First sentence.\nSecond sentence.");
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: true }));

    const loadingPopover = document.querySelector<HTMLElement>(".fingertip-translation-popover");
    expect(loadingPopover).not.toBeNull();
    expect(loadingPopover?.classList.contains("fingertip-translation-loading")).toBe(true);
    expect(loadingPopover?.querySelector(".popover-loading")?.textContent).toContain("Đang dịch");

    resolveSentence({ status: 200, json: googleJson("Câu một.\nCâu hai.") });
    await vi.waitFor(() => {
      const el = document.querySelector(".fingertip-translation-popover");
      expect(el?.classList.contains("fingertip-translation-loading")).toBe(false);
    });

    const popover = document.querySelector<HTMLElement>(".fingertip-translation-popover")!;
    expect(popover.classList.contains("fingertip-mode-sentence")).toBe(true);
    expect(popover.querySelector(".popover-original-clamped")?.textContent).toBe("First sentence.\nSecond sentence.");
    const lines = [...popover.querySelectorAll(".popover-translation")].map((el) => el.textContent);
    expect(lines).toEqual(["Câu một.", "Câu hai."]);
    expect(popover.querySelector(".popover-engine-tag")?.textContent).toBe("Google Dịch");
    expect(popover.querySelector("button.popover-translation-tts")).toBeNull();

    expect(speakSpy).not.toHaveBeenCalled();
    popover.querySelector<HTMLButtonElement>("button.fingertip-translation-tts")!.click();
    expect(speakSpy).toHaveBeenCalledTimes(1);

    const contentEl = popover.querySelector<HTMLElement>(".popover-content")!;
    contentEl.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(popover.classList.contains("popover-dragging")).toBe(false);

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const copyBtn = popover.querySelector<HTMLButtonElement>("button.popover-copy-btn")!;
    copyBtn.click();
    await vi.waitFor(() => {
      expect(copyBtn.textContent).toContain("Đã chép");
    });
    expect(writeText).toHaveBeenCalledWith("Câu một.\nCâu hai.");

    ctrl.dispose();
  });

  test("中译英整句弹窗底栏展示英文译文朗读小喇叭，点击按当前口音朗读英文译文", async () => {
    const cfg: FingertipConfig = { ...FINGERTIP_DEFAULTS, sentenceEngine: "auto", accent: "uk" };
    const ctrl = new FingertipController({
      isStopped: () => false,
      getFingertipConfig: () => cfg,
    });

    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("translate.googleapis.com")) {
        return {
          status: 200,
          json: googleJson("I have a design review tomorrow and need to explain the new translation routing scheme clearly."),
        };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    ctrl.watchDocument(document);
    const speakSpy = vi.spyOn(ctrl, "playTTS").mockImplementation(() => {});

    mockSelection(document, "Ngày mai tôi có buổi design review, cần giải thích rõ phương án mới.");
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: true }));

    await vi.waitFor(() => {
      const el = document.querySelector(".fingertip-translation-popover");
      expect(el).not.toBeNull();
      expect(el?.classList.contains("fingertip-translation-loading")).toBe(false);
    });

    const popover = document.querySelector<HTMLElement>(".fingertip-translation-popover")!;
    const transTtsBtn = popover.querySelector<HTMLButtonElement>("button.popover-translation-tts");
    expect(transTtsBtn).not.toBeNull();
    expect(transTtsBtn?.title).toBe("Đọc bản dịch tiếng Anh");

    transTtsBtn!.click();
    expect(speakSpy).toHaveBeenCalledWith(
      "I have a design review tomorrow and need to explain the new translation routing scheme clearly.",
      "uk",
      window,
      expect.any(Function),
      expect.any(Function),
    );

    ctrl.dispose();
  });

  test("中文句子优先使用微软在线神经语音，请求失败时无缝回退浏览器 zh-CN TTS", async () => {
    const audioUrls: string[] = [];
    const revokedUrls: string[] = [];
    const spoken: Array<{ text: string; lang: string; rate?: number }> = [];
    let fetchCount = 0;

    setRequestHandler(async (opts) => {
      const req = opts as { url: string; body?: string };
      if (req.url.includes("www.bing.com/translator")) {
        return { status: 200, text: BING_SAMPLE_HTML };
      }
      if (req.url.includes("/tfettts")) {
        fetchCount++;
        expect(req.body).toContain("vi-VN-NamMinhNeural");
        expect(req.body).toContain(encodeURIComponent("+10%"));
        return { status: 200, arrayBuffer: new Uint8Array([1, 2, 3, 4]).buffer };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    const fakeWin = {
      speechSynthesis: {
        speak: (u: { text: string; lang: string; rate?: number }) => spoken.push(u),
        cancel: () => {},
      },
      SpeechSynthesisUtterance: class {
        lang = "";
        rate = 1;
        pitch = 1;
        constructor(public text: string) {}
      },
      Blob: class {
        constructor(public parts: unknown[], public opts?: { type?: string }) {}
      },
      URL: {
        createObjectURL: () => "blob:mock-1",
        revokeObjectURL: (u: string) => revokedUrls.push(u),
      },
      Audio: class {
        src = "";
        paused = false;
        currentTime = 0;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          audioUrls.push(this.src);
          queueMicrotask(() => this.onended?.());
          return Promise.resolve();
        }
      },
    } as unknown as Window;

    speakSmart("Ngày mai tôi có buổi design review, cần giải thích rõ phương án mới.", "us", fakeWin, {
      ttsService: "youdao",
      bingVoiceVi: "vi-VN-NamMinhNeural",
      ttsRate: "+10%",
    });

    await vi.waitFor(() => {
      expect(revokedUrls).toContain("blob:mock-1");
    });
    expect(fetchCount).toBe(1);
    expect(audioUrls).toEqual(["blob:mock-1"]);
    expect(spoken).toHaveLength(0);

    setRequestHandler(async () => ({ status: 500, text: "" }));
    const ok = await speakWithBingNeural("Ngày mai tôi có design review", "us", fakeWin, { ttsRate: "+10%" });
    expect(ok).toBe(false);
    expect(spoken).toHaveLength(1);
    expect(spoken[0]!.lang).toBe("vi-VN");
    expect(spoken[0]!.rate).toBe(1.1);
  });

  test("Bing 神经语音辅助函数：SSML 转义、长句拆段、音色解析与 401 刷新重试", async () => {
    expect(escapeSsml(`<a & "b">`)).toBe("&lt;a &amp; &quot;b&quot;&gt;");
    expect(rateToMultiplier("-20%")).toBe(0.8);
    expect(rateToMultiplier("+20%")).toBe(1.2);
    expect(resolveBingVoice("Hello", "uk", { bingVoiceEnGb: "en-GB-RyanNeural" })).toEqual({
      lang: "en-GB",
      voice: "en-GB-RyanNeural",
    });

    const longSentence =
      "First, validate the active service configuration cleanly. Second, fall back to the free web engine chain when credentials are missing. Third, verify multiline layout alignment.";
    const chunks = splitTextForBingTts(longSentence, 90);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(90);
    }

    resetBingSessionCache();
    let pageCalls = 0;
    let ttsCalls = 0;
    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("www.bing.com/translator")) {
        pageCalls++;
        return { status: 200, text: BING_SAMPLE_HTML };
      }
      if (req.url.includes("/tfettts")) {
        ttsCalls++;
        if (ttsCalls === 1) return { status: 401, text: "" };
        return { status: 200, arrayBuffer: new Uint8Array([9, 8, 7]).buffer };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    const buf = await fetchBingTtsAudio("Hello world.", {
      lang: "en-US",
      voice: "en-US-AriaNeural",
      rate: "+0%",
    });
    expect(buf.byteLength).toBe(3);
    expect(pageCalls).toBe(2);
  });

  test("点击小喇叭在请求加载期间切换为转圈动效，开始播放或中途打断时恢复小喇叭", async () => {
    resetBingSessionCache();
    let releaseTts: (() => void) | null = null;
    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("www.bing.com/translator")) {
        return { status: 200, text: BING_SAMPLE_HTML };
      }
      if (req.url.includes("/tfettts")) {
        await new Promise<void>((resolve) => {
          releaseTts = resolve;
        });
        return { status: 200, arrayBuffer: new Uint8Array([1, 2, 3, 4]).buffer };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    const origAudio = window.Audio;
    const origCreateObjectURL = window.URL.createObjectURL;
    const origRevokeObjectURL = window.URL.revokeObjectURL;
    Object.defineProperty(window, "Audio", {
      configurable: true,
      writable: true,
      value: class {
        src = "";
        paused = false;
        currentTime = 0;
        onplaying: (() => void) | null = null;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          queueMicrotask(() => {
            this.onplaying?.();
            this.onended?.();
          });
          return Promise.resolve();
        }
      },
    });
    window.URL.createObjectURL = () => "blob:mock-tts-spin";
    window.URL.revokeObjectURL = () => {};

    const popover = new FingertipPopover();
    try {
      popover.show(document, {
        mode: "sentence",
        direction: "vi2en",
        text: "Hello world.",
        originalText: "Chào thế giới.",
        speakLang: "vi-VN",
        accent: "us",
        showPhonetic: false,
        phoneticMode: "both",
        showCategory: false,
        x: 200,
        y: 200,
        onPlayTTS: (word, accent, onLoadingChange) => {
          speakSmart(word, accent, window, { ttsService: "bing", onLoadingChange });
        },
      });

      const el = popover.getElement()!;
      const headerTtsBtn = el.querySelector<HTMLButtonElement>(".popover-header button.fingertip-translation-tts")!;
      const transTtsBtn = el.querySelector<HTMLButtonElement>("button.popover-translation-tts")!;
      expect(headerTtsBtn.querySelector(".tts-icon-speaker")).not.toBeNull();
      expect(headerTtsBtn.querySelector(".tts-icon-spinner")).not.toBeNull();
      expect(headerTtsBtn.classList.contains("is-loading")).toBe(false);

      headerTtsBtn.click();
      expect(headerTtsBtn.classList.contains("is-loading")).toBe(true);
      expect(headerTtsBtn.getAttribute("aria-busy")).toBe("true");
      expect(headerTtsBtn.title).toBe("Đang tải phát âm…");

      await vi.waitFor(() => {
        expect(releaseTts).not.toBeNull();
      });
      releaseTts!();
      releaseTts = null;
      await vi.waitFor(() => {
        expect(headerTtsBtn.classList.contains("is-loading")).toBe(false);
      });
      expect(headerTtsBtn.getAttribute("aria-busy")).toBe("false");
      expect(headerTtsBtn.title).toBe("Nghe phát âm");

      headerTtsBtn.click();
      expect(headerTtsBtn.classList.contains("is-loading")).toBe(true);
      transTtsBtn.click();
      expect(headerTtsBtn.classList.contains("is-loading")).toBe(false);
      expect(transTtsBtn.classList.contains("is-loading")).toBe(true);

      stopAll(window);
      expect(transTtsBtn.classList.contains("is-loading")).toBe(false);
    } finally {
      popover.hide();
      stopAll(window);
      Object.defineProperty(window, "Audio", { configurable: true, writable: true, value: origAudio });
      window.URL.createObjectURL = origCreateObjectURL;
      window.URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  test("splitTextForBingTtsWithOffsets 保留原文偏移量，estimateCharIndexInChunk 单词对齐且单调递增", () => {
    const sample = "  First sentence, hello world.\n  Second line with 2026 release!  ";
    const chunks = splitTextForBingTtsWithOffsets(sample, 32);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of chunks) {
      expect(sample.slice(chunk.start, chunk.end)).toBe(chunk.text);
    }

    const line = "Hello world, 2026!";
    expect(estimateCharIndexInChunk(line, 0)).toBe(0);
    expect(estimateCharIndexInChunk(line, 1)).toBe(line.length);

    let prev = 0;
    for (const ratio of [0.05, 0.2, 0.4, 0.6, 0.85, 0.99]) {
      const idx = estimateCharIndexInChunk(line, ratio);
      expect(idx).toBeGreaterThanOrEqual(prev);
      expect(idx).toBeLessThanOrEqual(line.length);
      if (idx > 0 && idx < line.length) {
        expect(/[A-Za-z0-9]/.test(line[idx - 1]!) && /[A-Za-z0-9]/.test(line[idx]!)).toBe(false);
      }
      prev = idx;
    }
  });

  test("speakWithBingNeural 播放进度回调驱动长句逐词累计高亮，播完后恢复原色并收起展开态", async () => {
    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("/translator")) {
        return { status: 200, text: BING_SAMPLE_HTML };
      }
      return { status: 200, arrayBuffer: new Uint8Array([1, 2, 3]).buffer };
    });

    const origAudio = window.Audio;
    const origCreateObjectURL = window.URL.createObjectURL;
    const origRevokeObjectURL = window.URL.revokeObjectURL;
    const origRaf = window.requestAnimationFrame;
    const origCancelRaf = window.cancelAnimationFrame;

    let activeAudio: {
      currentTime: number;
      duration: number;
      onplaying: (() => void) | null;
      onended: (() => void) | null;
      onerror: (() => void) | null;
    } | null = null;
    let rafCallback: FrameRequestCallback | null = null;
    const triggerRaf = (t: number) => {
      rafCallback?.(t);
    };

    Object.defineProperty(window, "Audio", {
      configurable: true,
      writable: true,
      value: class {
        src = "";
        paused = false;
        currentTime = 0;
        duration = 4;
        onplaying: (() => void) | null = null;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          activeAudio = this;
          this.onplaying?.();
          return Promise.resolve();
        }
      },
    });
    window.URL.createObjectURL = () => "blob:mock-tts-hl";
    window.URL.revokeObjectURL = () => {};
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafCallback = cb;
      return 1;
    }) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = () => {
      rafCallback = null;
    };

    const popover = new FingertipPopover();
    try {
      const originalSentence = "Alpha beta gamma delta.";
      const translatedSentence = "One two three.";
      popover.show(document, {
        mode: "sentence",
        direction: "vi2en",
        text: translatedSentence,
        originalText: originalSentence,
        speakLang: "en",
        accent: "us",
        showPhonetic: false,
        phoneticMode: "both",
        showCategory: false,
        x: 200,
        y: 200,
        onPlayTTS: (word, accent, onLoadingChange, onProgress) => {
          speakSmart(word, accent, window, { ttsService: "bing", onLoadingChange, onProgress });
        },
      });

      const el = popover.getElement()!;
      const originalDiv = el.querySelector<HTMLElement>(".popover-original-clamped")!;
      const headerTtsBtn = el.querySelector<HTMLButtonElement>(".popover-header button.fingertip-translation-tts")!;
      const transTtsBtn = el.querySelector<HTMLButtonElement>("button.popover-translation-tts")!;

      expect(originalDiv.textContent).toBe(originalSentence);
      expect(originalDiv.classList.contains("is-tts-playing")).toBe(false);
      expect(originalDiv.querySelectorAll(".tts-token").length).toBeGreaterThanOrEqual(4);
      expect(originalDiv.querySelectorAll(".tts-token.is-tts-spoken")).toHaveLength(0);

      headerTtsBtn.click();
      await vi.waitFor(() => {
        expect(activeAudio).not.toBeNull();
      });
      expect(originalDiv.classList.contains("is-tts-playing")).toBe(true);

      activeAudio!.currentTime = 2;
      triggerRaf(16);
      const spokenAtMid = [...originalDiv.querySelectorAll(".tts-token.is-tts-spoken")].map((n) => n.textContent);
      expect(spokenAtMid.length).toBeGreaterThanOrEqual(2);
      expect(spokenAtMid[0]).toBe("Alpha");
      expect(spokenAtMid).not.toContain("delta");

      activeAudio!.onended?.();
      await vi.waitFor(() => {
        expect(originalDiv.classList.contains("is-tts-playing")).toBe(false);
      });
      expect(originalDiv.querySelectorAll(".tts-token.is-tts-spoken")).toHaveLength(0);
      expect(originalDiv.scrollTop).toBe(0);

      activeAudio = null;
      transTtsBtn.click();
      await vi.waitFor(() => {
        expect(activeAudio).not.toBeNull();
      });
      activeAudio!.currentTime = 2;
      triggerRaf(32);
      const transSpoken = [...el.querySelectorAll(".popover-content .tts-token.is-tts-spoken")];
      expect(transSpoken.length).toBeGreaterThanOrEqual(1);
      stopAll(window);
      expect(el.querySelectorAll(".popover-content .tts-token.is-tts-spoken")).toHaveLength(0);
    } finally {
      popover.hide();
      stopAll(window);
      Object.defineProperty(window, "Audio", { configurable: true, writable: true, value: origAudio });
      window.URL.createObjectURL = origCreateObjectURL;
      window.URL.revokeObjectURL = origRevokeObjectURL;
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancelRaf;
    }
  });

  test("speakWithBrowser 通过 onboundary 与 onend 驱动累计高亮进度并在结束时复位", () => {
    const events: TtsProgressEvent[] = [];
    let lastUtterance: {
      onstart?: (() => void) | null;
      onboundary?: ((ev: SpeechSynthesisEvent) => void) | null;
      onend?: (() => void) | null;
    } | null = null;
    const fakeWin = {
      speechSynthesis: {
        speak: (u: typeof lastUtterance) => {
          lastUtterance = u;
        },
        cancel: () => {},
      },
      SpeechSynthesisUtterance: class {
        lang = "";
        rate = 1;
        pitch = 1;
        onstart: (() => void) | null = null;
        onboundary: ((ev: SpeechSynthesisEvent) => void) | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(public text: string) {}
      },
    } as unknown as Window;

    speakWithBrowser("Hello world", "us", fakeWin, "+0%", (ev) => events.push(ev));
    expect(lastUtterance).not.toBeNull();
    lastUtterance!.onstart?.();
    lastUtterance!.onboundary?.({ charIndex: 0, charLength: 5 } as SpeechSynthesisEvent);
    lastUtterance!.onboundary?.({ charIndex: 6, charLength: 5 } as SpeechSynthesisEvent);
    lastUtterance!.onend?.();

    expect(events).toEqual([
      { phase: "start", charIndex: 0 },
      { phase: "progress", charIndex: 5 },
      { phase: "progress", charIndex: 11 },
      { phase: "end", charIndex: 0 },
    ]);
  });

  test("parseBingAuth 提取 canonical host 时剥离端口（如 :9943）", () => {
    const html = `
      <link rel="canonical" href="https://cn.bing.com:9943/translator" />
      <div data-iid="translator.5023"></div>
      <script>
        window._G = { IG: "ABCDEF1234567890ABCDEF1234567890" };
        var params_AbusePreventionHelper = [1797517451320, "tok_abc", 3600000];
      </script>
    `;
    const session = parseBingAuth(html, 1000);
    expect(session.host).toBe("cn.bing.com");
  });

  test("Edge v2 Sec-MS-GEC 令牌格式、窗口稳定性及时钟偏差校准正确", () => {
    const t0 = 1797517500;
    const tokenA = generateSecMsGecV2(t0);
    const tokenSameWindow = generateSecMsGecV2(t0 + 120);
    const tokenNextWindow = generateSecMsGecV2(t0 + 300);

    expect(tokenA).toMatch(/^[0-9A-F]{16}-[0-9A-F]{64}$/);
    expect(tokenSameWindow).toBe(tokenA);
    expect(tokenNextWindow).not.toBe(tokenA);

    resetEdgeClockSkew();
    const fixedNow = t0 * 1000;
    const adjusted = adjustEdgeClockSkewFromDateHeader(new Date(fixedNow + 600_000).toUTCString(), fixedNow);
    expect(adjusted).toBe(true);
    expect(adjustEdgeClockSkewFromDateHeader("not-a-date", fixedNow)).toBe(false);
    resetEdgeClockSkew();
  });

  test("buildEdgeSsml 正确转义 XML 字符并保留 lang、voice 与 rate", () => {
    const ssml = buildEdgeSsml(`A & B < "C">`, {
      lang: "en-US",
      voice: "en-US-GuyNeural",
      rate: "+10%",
    });
    expect(ssml).toBe(
      `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='en-US-GuyNeural'><prosody pitch='+0Hz' rate='+10%' volume='+0%'>A &amp; B &lt; &quot;C&quot;&gt;</prosody></voice></speak>`,
    );
  });

  test("speakWithBingNeural 优先使用 Edge TTS 传递各男女声音色，失败时回退 /tfettts 或浏览器 TTS", async () => {
    const edgeCalls: Array<{ lang: string; voice: string; rate: string }> = [];
    const spoken: Array<{ text: string; lang: string }> = [];
    let bingCalls = 0;

    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("www.bing.com/translator")) {
        return { status: 200, text: BING_SAMPLE_HTML };
      }
      if (req.url.includes("/tfettts")) {
        bingCalls++;
        return { status: 200, arrayBuffer: new Uint8Array([9, 8, 7]).buffer };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });

    setEdgeTtsFetcherForTest(async (_chunk, params) => {
      edgeCalls.push(params);
      return new Uint8Array([1, 2, 3, 4]).buffer;
    });

    const fakeWin = {
      speechSynthesis: {
        speak: (u: { text: string; lang: string }) => spoken.push(u),
        cancel: () => {},
      },
      SpeechSynthesisUtterance: class {
        lang = "";
        rate = 1;
        pitch = 1;
        constructor(public text: string) {}
      },
      Blob: class {
        constructor(public parts: unknown[]) {}
      },
      URL: {
        createObjectURL: () => "blob:mock-edge",
        revokeObjectURL: () => {},
      },
      Audio: class {
        src = "";
        paused = false;
        currentTime = 0;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          queueMicrotask(() => this.onended?.());
          return Promise.resolve();
        }
      },
    } as unknown as Window;

    await speakWithBingNeural("Hello", "us", fakeWin, { bingVoiceEnUs: "en-US-AriaNeural" });
    await speakWithBingNeural("Hello", "us", fakeWin, { bingVoiceEnUs: "en-US-GuyNeural" });
    await speakWithBingNeural("Hello", "uk", fakeWin, { bingVoiceEnGb: "en-GB-SoniaNeural" });
    await speakWithBingNeural("Hello", "uk", fakeWin, { bingVoiceEnGb: "en-GB-RyanNeural" });
    await speakWithBingNeural("Chào thế giới", "us", fakeWin, { bingVoiceVi: "vi-VN-HoaiMyNeural" });
    await speakWithBingNeural("Chào thế giới", "uk", fakeWin, { bingVoiceVi: "vi-VN-NamMinhNeural" });
    await speakWithBingNeural("你好世界", "us", fakeWin);

    expect(edgeCalls.map((c) => c.voice)).toEqual([
      "en-US-AriaNeural",
      "en-US-GuyNeural",
      "en-GB-SoniaNeural",
      "en-GB-RyanNeural",
      "vi-VN-HoaiMyNeural",
      "vi-VN-NamMinhNeural",
      "zh-CN-XiaoxiaoNeural",
    ]);
    expect(bingCalls).toBe(0);
    expect(spoken).toHaveLength(0);

    setEdgeTtsFetcherForTest(async () => {
      throw new Error("edge down");
    });
    const okFallbackBing = await speakWithBingNeural("Hello", "us", fakeWin, { bingVoiceEnUs: "en-US-GuyNeural" });
    expect(okFallbackBing).toBe(true);
    expect(bingCalls).toBe(1);
    expect(spoken).toHaveLength(0);

    setRequestHandler(async () => ({ status: 403, text: "" }));
    const okFallbackBrowser = await speakWithBingNeural("Hello", "us", fakeWin, { bingVoiceEnUs: "en-US-GuyNeural" });
    expect(okFallbackBrowser).toBe(false);
    expect(spoken).toHaveLength(1);
  });

  test("Chữ có dấu tiếng Việt được đọc và tô sáng nguyên từ", () => {
    const text = "Tiếng Việt: sửa user_message_delta";
    expect(normalizeForTts(text).spokenText).toBe("Tiếng Việt: sửa user message delta");
    expect(estimateCharIndexInChunk("Tiếng Việt", 0.2)).toBe("Tiếng".length);

    const popover = new FingertipPopover();
    popover.show(document, {
      mode: "sentence",
      direction: "vi2en",
      text: "Hello",
      originalText: "Tiếng Việt!",
      accent: "us",
      showPhonetic: false,
      phoneticMode: "both",
      showCategory: false,
      x: 0,
      y: 0,
      onPlayTTS: () => {},
    });
    const tokens = [...popover.getElement()!.querySelectorAll(".popover-original .tts-token")];
    expect(tokens.map((el) => el.textContent)).toEqual(["Tiếng", "Việt", "!"]);
    popover.hide();
  });
});

describe("TTS 符号清洗、技术标识符拆分与路由保护", () => {
  test("斜杠与代码/Markdown 噪声替换为空格不粘连，保留自然标点与语言特例，纯符号静默跳过", async () => {
    expect(normalizeForTts("src/fingertip/tts.ts").spokenText).toBe("src fingertip TTS.ts");
    expect(normalizeForTts("and/or").spokenText).toBe("and or");
    expect(normalizeForTts("HTTP/HTTPS").spokenText).toBe("HTTP HTTPS");
    expect(
      normalizeForTts("https://github.com/huangchen-byte/obsdian-fingertip-translation/issues/4").spokenText,
    ).toBe("HTTPS git hub.com huangchen byte obsdian fingertip translation issues 4");
    expect(normalizeForTts("Check `user_message_delta` | C++ & C#").spokenText).toBe(
      "Check user message delta C plus plus & C sharp",
    );
    expect(normalizeForTts("///").spokenText).toBe("");
    expect(normalizeForTts("---").spokenText).toBe("");

    const spoken: string[] = [];
    const edgeCalls: string[] = [];
    setEdgeTtsFetcherForTest(async (chunk) => {
      edgeCalls.push(chunk);
      return new Uint8Array([1, 2, 3]).buffer;
    });

    const fakeWin = {
      speechSynthesis: {
        speak: (u: { text: string }) => spoken.push(u.text),
        cancel: () => {},
      },
      SpeechSynthesisUtterance: class {
        lang = "";
        rate = 1;
        pitch = 1;
        constructor(public text: string) {}
      },
      Blob: class {
        constructor(public parts: unknown[]) {}
      },
      URL: {
        createObjectURL: () => "blob:mock-empty",
        revokeObjectURL: () => {},
      },
      Audio: class {
        src = "";
        paused = false;
        currentTime = 0;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          queueMicrotask(() => this.onended?.());
          return Promise.resolve();
        }
      },
    } as unknown as Window;

    speakWithBrowser("///", "us", fakeWin);
    const bingSkipped = await speakWithBingNeural("///", "us", fakeWin);
    expect(bingSkipped).toBe(false);
    expect(spoken).toHaveLength(0);
    expect(edgeCalls).toHaveLength(0);
  });

  test("复合标识符拆分与大小写规范化正确处理连字符、下划线、驼峰与全大写常量，并保护特例词", () => {
    expect(normalizeForTts("deepseek-api").spokenText).toBe("deepseek API");
    expect(normalizeForTts("reply-timeout").spokenText).toBe("reply timeout");
    expect(normalizeForTts("user_message_delta").spokenText).toBe("user message delta");
    expect(normalizeForTts("userMessageDelta").spokenText).toBe("user message delta");
    expect(normalizeForTts("XMLHttpRequest").spokenText).toBe("XML HTTP request");
    expect(normalizeForTts("STILL_GENERATING").spokenText).toBe("still generating");
    expect(normalizeForTts("USER_ID").spokenText).toBe("user ID");
    expect(normalizeForTts("iPhone and iOS don't cost 3.14 or -20%").spokenText).toBe(
      "iPhone and iOS don't cost 3.14 or -20%",
    );
    expect(normalizeForTts("请查看 src/fingertip/tts.ts 中的 user_message_delta！").spokenText).toBe(
      "请查看 src fingertip TTS.ts 中的 user message delta！",
    );
  });

  test("内置技术词读法覆盖表单独出现与嵌入复合标识符时均生效", () => {
    expect(PRONUNCIATION_OVERRIDES.get("pytest")).toBe("pie test");
    expect(normalizeForTts("pytest").spokenText).toBe("pie test");
    expect(normalizeForTts("pypi").spokenText).toBe("pie pie");
    expect(normalizeForTts("numpy").spokenText).toBe("num pie");
    expect(normalizeForTts("scipy").spokenText).toBe("sigh pie");
    expect(normalizeForTts("pytorch").spokenText).toBe("pie torch");
    expect(normalizeForTts("vite").spokenText).toBe("veet");
    expect(normalizeForTts("vitest").spokenText).toBe("vee test");
    expect(normalizeForTts("npm").spokenText).toBe("N P M");
    expect(normalizeForTts("npx").spokenText).toBe("N P X");
    expect(normalizeForTts("pnpm").spokenText).toBe("P N P M");
    expect(normalizeForTts("nodejs").spokenText).toBe("node J S");
    expect(normalizeForTts("webgpu").spokenText).toBe("web G P U");
    expect(normalizeForTts("my_pytest_runner").spokenText).toBe("my pie test runner");
  });

  test("智能模式将技术标识符与覆盖词直出微软神经语音，普通词与有道音标连字符词仍走有道音频", async () => {
    expect(shouldBypassYoudaoWord("deepseek-api")).toBe(true);
    expect(shouldBypassYoudaoWord("XMLHttpRequest")).toBe(true);
    expect(shouldBypassYoudaoWord("pytest")).toBe(true);
    expect(shouldBypassYoudaoWord("well-known")).toBe(true);
    expect(shouldBypassYoudaoWord("well-known", { preferYoudaoHyphenWord: true })).toBe(false);
    expect(shouldBypassYoudaoWord("deepseek-vite", { preferYoudaoHyphenWord: true })).toBe(true);
    expect(shouldBypassYoudaoWord("apple")).toBe(false);

    const edgeChunks: string[] = [];
    const youdaoUrls: string[] = [];

    setEdgeTtsFetcherForTest(async (chunk) => {
      edgeChunks.push(chunk);
      return new Uint8Array([1, 2, 3, 4]).buffer;
    });

    const fakeWin = {
      Blob: class {
        constructor(public parts: unknown[]) {}
      },
      URL: {
        createObjectURL: () => "blob:mock-route",
        revokeObjectURL: () => {},
      },
      Audio: class {
        src = "";
        paused = false;
        currentTime = 0;
        onplaying: (() => void) | null = null;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          if (this.src.startsWith("https://dict.youdao.com/dictvoice")) {
            youdaoUrls.push(this.src);
          }
          queueMicrotask(() => {
            this.onplaying?.();
            this.onended?.();
          });
          return Promise.resolve();
        }
      },
    } as unknown as Window;

    speakSmart("deepseek-api", "us", fakeWin);
    speakSmart("XMLHttpRequest", "us", fakeWin);
    speakSmart("pytest", "us", fakeWin);
    speakSmart("user_message_delta", "us", fakeWin);
    speakSmart("src/fingertip/tts.ts", "us", fakeWin);

    await vi.waitFor(() => {
      expect(edgeChunks).toHaveLength(5);
    });
    expect(edgeChunks).toEqual([
      "deepseek API",
      "XML HTTP request",
      "pie test",
      "user message delta",
      "src fingertip TTS.ts",
    ]);
    expect(youdaoUrls).toHaveLength(0);

    speakSmart("apple", "uk", fakeWin);
    speakSmart("well-known", "us", fakeWin, { preferYoudaoHyphenWord: true });
    await vi.waitFor(() => {
      expect(youdaoUrls).toHaveLength(2);
    });
    expect(youdaoUrls[0]).toBe("https://dict.youdao.com/dictvoice?type=1&audio=apple");
    expect(youdaoUrls[1]).toBe("https://dict.youdao.com/dictvoice?type=0&audio=well-known");

    const ctrl = new FingertipController({
      isStopped: () => false,
      getFingertipConfig: () => ({ ...FINGERTIP_DEFAULTS }),
    });
    setRequestHandler(async (opts) =>
      (opts as { url: string }).url.includes("dict.youdao.com")
        ? { status: 200, json: { simple: { word: [{ usphone: "ˌwel ˈnoʊn", ukphone: "ˌwel ˈnəʊn" }] } } }
        : { status: 200, json: googleJson("nổi tiếng", [["adjective", ["nổi tiếng"]]]) },
    );


    const origAudio = window.Audio;
    Object.defineProperty(window, "Audio", {
      configurable: true,
      writable: true,
      value: (fakeWin as unknown as { Audio: typeof Audio }).Audio,
    });
    try {
      ctrl.watchDocument(document);
      mockSelection(document, "well-known");
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, ctrlKey: true }));
      await vi.waitFor(() => {
        const el = document.querySelector(".fingertip-translation-popover");
        expect(el).not.toBeNull();
        expect(el?.classList.contains("fingertip-translation-loading")).toBe(false);
      });
      const usBtn = document.querySelector<HTMLButtonElement>("button.phonetic-tts")!;
      usBtn.click();
      await vi.waitFor(() => {
        expect(youdaoUrls).toHaveLength(3);
      });
      expect(youdaoUrls[2]).toBe("https://dict.youdao.com/dictvoice?type=0&audio=well-known");
    } finally {
      ctrl.dispose();
      Object.defineProperty(window, "Audio", { configurable: true, writable: true, value: origAudio });
    }
  });

  test("normalizeForTts 偏移映射单调递增并在浏览器与神经语音高亮进度中准确回映原文索引", async () => {
    const sample = "Check src/fingertip/tts.ts for user_message_delta and pytest.";
    const norm = normalizeForTts(sample);
    expect(norm.spokenText).toBe("Check src fingertip TTS.ts for user message delta and pie test.");
    expect(norm.mapSpokenIndexToRaw(0)).toBe(0);
    expect(norm.mapSpokenIndexToRaw(norm.spokenText.length)).toBe(sample.length);

    let prevRaw = 0;
    for (let idx = 0; idx <= norm.spokenText.length; idx++) {
      const rawIdx = norm.mapSpokenIndexToRaw(idx);
      expect(rawIdx).toBeGreaterThanOrEqual(prevRaw);
      expect(rawIdx).toBeLessThanOrEqual(sample.length);
      prevRaw = rawIdx;
    }

    const browserEvents: TtsProgressEvent[] = [];
    let lastUtterance: {
      text: string;
      onstart?: (() => void) | null;
      onboundary?: ((ev: SpeechSynthesisEvent) => void) | null;
      onend?: (() => void) | null;
    } | null = null;

    const fakeWin = {
      speechSynthesis: {
        speak: (u: typeof lastUtterance) => {
          lastUtterance = u;
        },
        cancel: () => {},
      },
      SpeechSynthesisUtterance: class {
        lang = "";
        rate = 1;
        pitch = 1;
        onstart: (() => void) | null = null;
        onboundary: ((ev: SpeechSynthesisEvent) => void) | null = null;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(public text: string) {}
      },
    } as unknown as Window;

    speakWithBrowser(sample, "us", fakeWin, "+0%", (ev) => browserEvents.push(ev));
    expect(lastUtterance!.text).toBe(norm.spokenText);
    const deltaStart = norm.spokenText.indexOf("user message delta");
    lastUtterance!.onstart?.();
    lastUtterance!.onboundary?.({ charIndex: deltaStart, charLength: "user message delta".length } as SpeechSynthesisEvent);
    lastUtterance!.onend?.();

    const progressEv = browserEvents.find((e) => e.phase === "progress");
    expect(progressEv?.charIndex).toBe(sample.indexOf("user_message_delta") + "user_message_delta".length);

    const edgeChunks: string[] = [];
    setEdgeTtsFetcherForTest(async (chunk) => {
      edgeChunks.push(chunk);
      return new Uint8Array([1, 2, 3]).buffer;
    });

    const neuralEvents: TtsProgressEvent[] = [];
    let activeNeuralAudio: { onended: (() => void) | null } | null = null;
    let rafFired = false;
    const neuralWin = {
      requestAnimationFrame: (cb: FrameRequestCallback) => {
        if (!rafFired) {
          rafFired = true;
          queueMicrotask(() => {
            cb(16);
            activeNeuralAudio?.onended?.();
          });
        }
        return 1;
      },
      cancelAnimationFrame: () => {},
      setInterval: window.setInterval.bind(window),
      clearInterval: window.clearInterval.bind(window),
      Blob: class {
        constructor(public parts: unknown[]) {}
      },
      URL: {
        createObjectURL: () => "blob:mock-norm-progress",
        revokeObjectURL: () => {},
      },
      Audio: class {
        src = "";
        paused = false;
        currentTime = 2;
        duration = 4;
        onplaying: (() => void) | null = null;
        onended: (() => void) | null = null;
        onerror: (() => void) | null = null;
        pause() {
          this.paused = true;
        }
        play() {
          activeNeuralAudio = this;
          queueMicrotask(() => {
            this.onplaying?.();
          });
          return Promise.resolve();
        }
      },
    } as unknown as Window;

    const ok = await speakWithBingNeural(sample, "us", neuralWin, {
      onProgress: (ev) => neuralEvents.push(ev),
    });
    expect(ok).toBe(true);
    expect(edgeChunks).toEqual([norm.spokenText]);
    expect(neuralEvents[0]).toEqual({ phase: "start", charIndex: 0 });
    expect(neuralEvents.some((e) => e.phase === "progress" && e.charIndex > 0 && e.charIndex < sample.length)).toBe(
      true,
    );
    expect(neuralEvents).toContainEqual({ phase: "progress", charIndex: sample.length });
    expect(neuralEvents[neuralEvents.length - 1]).toEqual({ phase: "end", charIndex: 0 });
  });
});

describe("复合标识符展开翻译、微软 Edge 直连与免费兜底链", () => {
  test("expandCompoundIdentifierForTranslation 仅展开独立复合标识符，保护品牌词与普通句子", () => {
    expect(expandCompoundIdentifierForTranslation("reply-timeout")).toBe("reply timeout");
    expect(expandCompoundIdentifierForTranslation("max-retry-count")).toBe("max retry count");
    expect(expandCompoundIdentifierForTranslation("deepseek-api")).toBe("deepseek API");
    expect(expandCompoundIdentifierForTranslation("userMessageDelta")).toBe("user message delta");
    expect(expandCompoundIdentifierForTranslation("STILL_GENERATING")).toBe("still generating");
    expect(expandCompoundIdentifierForTranslation("user_message_delta")).toBe("user message delta");
    expect(expandCompoundIdentifierForTranslation("foo bar")).toBeNull();
    expect(expandCompoundIdentifierForTranslation("apple")).toBeNull();
    expect(expandCompoundIdentifierForTranslation("iPhone")).toBeNull();
    expect(expandCompoundIdentifierForTranslation("iOS")).toBeNull();
    expect(expandCompoundIdentifierForTranslation("Hello, world.")).toBeNull();
    expect(expandCompoundIdentifierForTranslation("2026")).toBeNull();
  });

  test("parseBingAuth 存在 SERP.* 与 translator.* 多个 data-iid 时优先选择 translator.*", () => {
    const html = `
      <link rel="canonical" href="https://cn.bing.com/translator" />
      <div data-iid="SERP.5023"></div>
      <div data-iid="translator.5028"></div>
      <script>
        window._G = { IG: "ABCDEF1234567890" };
        var params_AbusePreventionHelper = [1733200000000, "token-abc", 3600000];
      </script>
    `;
    const session = parseBingAuth(html, 1000);
    expect(session.iid).toBe("translator.5028");
  });

  test("translateMicrosoft 优先直连微软 Edge 免鉴权翻译，失败时回退 Bing 网页接口", async () => {
    const edgeCalls: Array<{ url: string; body: string }> = [];
    setRequestHandler(async (opts) => {
      const req = opts as { url: string; body?: string };
      if (req.url.includes("edge.microsoft.com/translate/translatetext")) {
        edgeCalls.push({ url: req.url, body: req.body || "" });
        if (req.url.includes("from=vi")) {
          return { status: 200, json: [{ translations: [{ text: "Reply timeout." }] }] };
        }
        return { status: 200, json: [{ translations: [{ text: "回复超时" }] }] };
      }
      throw new Error(`should not hit Bing web when Edge succeeds: ${req.url}`);
    });

    const enRes = await translateMicrosoft("reply-timeout", "en2vi");
    expect(enRes.translation).toBe("回复超时");
    expect(enRes.engineLabel).toBe("Microsoft Translator");
    expect(edgeCalls[0]!.url).toContain("from=&to=vi");
    expect(edgeCalls[0]!.body).toBe(JSON.stringify(["reply-timeout"]));

    const zhRes = await translateMicrosoft("应答超时。", "vi2en");
    expect(zhRes.translation).toBe("Reply timeout.");
    expect(edgeCalls[1]!.url).toContain("from=vi&to=en");

    resetBingSessionCache();
    setRequestHandler(async (opts) => {
      const req = opts as { url: string };
      if (req.url.includes("edge.microsoft.com/translate/translatetext")) {
        return { status: 500, text: "" };
      }
      if (req.url.includes("www.bing.com/translator")) {
        return { status: 200, text: BING_SAMPLE_HTML };
      }
      if (req.url.includes("/ttranslatev3")) {
        return { status: 200, json: [{ translations: [{ text: "网页回退译文" }] }] };
      }
      throw new Error(`unexpected url: ${req.url}`);
    });
    const fallbackRes = await translateMicrosoft("Hello world", "en2vi");
    expect(fallbackRes.translation).toBe("网页回退译文");
  });

  test("translateSelection tách định danh ghép trước khi dịch, nhưng tra từ điển bằng từ gốc", async () => {
    const googleQueries: string[] = [];
    setRequestHandler(async (opts) => {
      const url = new URL((opts as { url: string }).url);
      if (url.hostname === "translate.googleapis.com") {
        googleQueries.push(url.searchParams.get("q")!);
        return { status: 200, json: googleJson("số lần thử lại tối đa") };
      }
      return { status: 200, json: {} };
    });
    const hit = await translateSelection("max-retry-count", { sentenceEngine: "auto" });
    expect(hit).toMatchObject({ mode: "sentence", translation: "số lần thử lại tối đa", engineLabel: "Google Dịch" });
    expect(googleQueries).toEqual(["max-retry-count", "max retry count"]);
  });

  test("translateMyMemory gửi đúng cặp ngôn ngữ theo chiều dịch", async () => {
    const pairs: Array<string | null> = [];
    setRequestHandler(async (opts) => {
      pairs.push(new URL((opts as { url: string }).url).searchParams.get("langpair"));
      return { status: 200, json: { responseStatus: 200, responseData: { translatedText: "ok" } } };
    });
    await translateMyMemory("reply timeout", "en2vi");
    await translateMyMemory("hết giờ", "vi2en");
    expect(pairs).toEqual(["en|vi", "vi|en"]);
  });

});
