import { Notice, PluginSettingTab, Setting, type App } from "obsidian";
import {
  FINGERTIP_DEFAULTS,
  translateGemini,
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
} from "./fingertip";
import { getGeminiApiKey, setGeminiApiKey } from "./gemini-key";
import type FingertipTranslationPlugin from "./main";
import { element } from "./shared";

export type TranslationPluginSettings = FingertipConfig;
export const DEFAULT_SETTINGS: TranslationPluginSettings = FINGERTIP_DEFAULTS;

interface CardHandle {
  card: HTMLElement;
  body: HTMLElement;
}

function createCard(parent: HTMLElement, title: string, description: string): CardHandle {
  const doc = parent.ownerDocument;
  const card = element(doc, "section", "ft-card");
  const head = element(doc, "div", "ft-card-head");
  const titleEl = element(doc, "div", "ft-card-title", title);
  const descEl = element(doc, "p", "ft-card-desc", description);
  descEl.hidden = !description;
  head.append(titleEl, descEl);
  const body = element(doc, "div", "ft-card-body");
  card.append(head, body);
  parent.appendChild(card);
  return { card, body };
}

const SENTENCE_ENGINE_DESCRIPTIONS: Record<FingertipSentenceEngine, string> = {
  auto: "Tự động: ưu tiên Google Dịch, nếu lỗi sẽ chuyển sang Microsoft rồi MyMemory.",
  google: "Luôn dùng Google Dịch (miễn phí); không tự chuyển nguồn khi lỗi.",
  microsoft: "Luôn dùng Microsoft Translator (miễn phí); không tự chuyển nguồn khi lỗi.",
  mymemory: "Luôn dùng MyMemory (miễn phí, chỉ hợp với câu ngắn và có giới hạn lượt dùng mỗi ngày); không tự chuyển nguồn khi lỗi.",
  gemini: "Dùng Gemini 3.5 Flash-Lite với API key của bạn; hết lượt thì chuyển sang 3.1 Flash-Lite, rồi Google Dịch. Tra từ đơn vẫn dùng Google Dịch.",
};

export class TranslationSettingTab extends PluginSettingTab {
  plugin: FingertipTranslationPlugin;

  constructor(app: App, plugin: FingertipTranslationPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    const doc = containerEl.ownerDocument;
    const root = element(doc, "div", "ft-settings");
    containerEl.appendChild(root);

    const statusHost = element(doc, "div", "ft-status-card");
    root.appendChild(statusHost);

    const lookupCard = createCard(root, "Kích hoạt và tra cứu", "Chọn cách kích hoạt, nguồn dịch câu và nội dung hiển thị trong cửa sổ tra từ.");
    const ttsCard = createCard(root, "Phát âm và đọc", "Chọn nguồn phát âm, giọng, tốc độ đọc và giọng đọc AI.");

    const updateConfig = async (patch: Partial<FingertipConfig>) => {
      try {
        await this.plugin.saveSettings(patch);
      } catch (error) {
        new Notice(error instanceof Error ? error.message : String(error));
      } finally {
        render();
      }
    };

    const render = () => {
      const cfg = this.plugin.settings;
      const controlsDisabled = !cfg.enabled;

      statusHost.replaceChildren();
      new Setting(statusHost)
        .setName("Bật dịch khi bôi đen")
        .setDesc("Bôi đen từ/cụm từ tiếng Anh để tra nghĩa tiếng Việt, bôi đen câu hoặc đoạn văn để dịch cả câu.")
        .addToggle((t) =>
          t.setValue(cfg.enabled).onChange((value) => {
            void updateConfig({ enabled: value });
          }),
        );

      lookupCard.card.dataset.disabled = String(controlsDisabled);
      lookupCard.body.replaceChildren();

      new Setting(lookupCard.body)
        .setName("Cách kích hoạt")
        .setDesc("Chọn cách mở cửa sổ dịch")
        .addDropdown((d) =>
          d
            .addOption("ctrl", "Ctrl + bôi đen (khuyên dùng)")
            .addOption("auto", "Chỉ cần bôi đen")
            .setValue(cfg.triggerMode)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ triggerMode: value as FingertipTriggerMode });
            }),
        );

      new Setting(lookupCard.body)
        .setName("Nguồn dịch câu")
        .setDesc(SENTENCE_ENGINE_DESCRIPTIONS[cfg.sentenceEngine])
        .addDropdown((d) =>
          d
            .addOption("auto", "Tự động (ưu tiên Google)")
            .addOption("google", "Google Dịch")
            .addOption("microsoft", "Microsoft Translator")
            .addOption("mymemory", "MyMemory")
            .addOption("gemini", "Gemini Flash-Lite (cần API key)")
            .setValue(cfg.sentenceEngine)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ sentenceEngine: value as FingertipSentenceEngine });
            }),
        );

      if (cfg.sentenceEngine === "gemini") {
        const keyRow = new Setting(lookupCard.body)
          .setName("Gemini API key")
          .setDesc(
            "Lấy key tại aistudio.google.com/apikey. Key được lưu trong kho bí mật của Obsidian trên máy này. Với gói miễn phí, Google có thể dùng nội dung bạn gửi để cải thiện sản phẩm, nên tránh dịch ghi chú nhạy cảm.",
          )
          .addText((t) => {
            t.inputEl.type = "password";
            t.inputEl.autocomplete = "off";
            t.setPlaceholder("Dán API key")
              .setValue(getGeminiApiKey(this.app))
              .setDisabled(controlsDisabled)
              .onChange((value) => {
                try {
                  setGeminiApiKey(this.app, value);
                } catch (error) {
                  new Notice(error instanceof Error ? error.message : String(error));
                }
              });
          })
          .addButton((b) =>
            b
              .setButtonText("Kiểm tra")
              .setDisabled(controlsDisabled)
              .onClick(async () => {
                b.setDisabled(true);
                try {
                  const res = await translateGemini("Good morning!", "en2vi", getGeminiApiKey(this.app));
                  new Notice(`${res.engineLabel} hoạt động: "Good morning!" → "${res.translation}"`);
                } catch (error) {
                  new Notice(error instanceof Error ? error.message : String(error));
                } finally {
                  b.setDisabled(false);
                }
              }),
          );
        keyRow.settingEl.classList.add("ft-control-combo");
      }

      new Setting(lookupCard.body)
        .setName("Hiện phiên âm")
        .setDesc("Hiện phiên âm trong kết quả tra từ")
        .addToggle((t) =>
          t
            .setValue(cfg.showPhonetic)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ showPhonetic: value });
            }),
        );

      new Setting(lookupCard.body)
        .setName("Kiểu hiện phiên âm")
        .setDesc("Hiện một giọng hoặc cả hai giọng Mỹ và Anh")
        .addDropdown((d) =>
          d
            .addOption("both", "Cả giọng Mỹ và Anh")
            .addOption("single", "Theo giọng phát âm đã chọn")
            .setValue(cfg.phoneticMode)
            .setDisabled(controlsDisabled || !cfg.showPhonetic)
            .onChange((value) => {
              void updateConfig({ phoneticMode: value as FingertipPhoneticMode });
            }),
        );

      new Setting(lookupCard.body)
        .setName("Hiện nhãn kỳ thi")
        .setDesc("Hiện các nhãn như IELTS, TOEFL, GRE nếu có")
        .addToggle((t) =>
          t
            .setValue(cfg.showCategory)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ showCategory: value });
            }),
        );

      ttsCard.card.dataset.disabled = String(controlsDisabled);
      ttsCard.body.replaceChildren();

      new Setting(ttsCard.body)
        .setName("Nguồn phát âm")
        .setDesc("Thông minh: từ và cụm từ tiếng Anh dùng âm thanh Youdao, câu dài và tiếng Việt dùng giọng AI của Microsoft, khi mất mạng dùng TTS của máy.")
        .addDropdown((d) =>
          d
            .addOption("youdao", "Thông minh (từ: Youdao, câu: Microsoft)")
            .addOption("bing", "Giọng AI Microsoft (cả từ và câu)")
            .addOption("browser", "TTS của máy (ngoại tuyến)")
            .setValue(cfg.ttsService)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ ttsService: value as FingertipTtsService });
            }),
        );

      new Setting(ttsCard.body)
        .setName("Tự động phát âm")
        .setDesc("Tự phát âm sau khi tra từ hoặc cụm từ; với câu dài cần bấm nút loa")
        .addToggle((t) =>
          t
            .setValue(cfg.autoPlayTTS)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ autoPlayTTS: value });
            }),
        );

      new Setting(ttsCard.body)
        .setName("Giọng tiếng Anh")
        .setDesc("Giọng mặc định khi phát âm tiếng Anh")
        .addDropdown((d) =>
          d
            .addOption("us", "Anh - Mỹ (US)")
            .addOption("uk", "Anh - Anh (UK)")
            .setValue(cfg.accent)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ accent: value as FingertipAccent });
            }),
        );

      new Setting(ttsCard.body)
        .setName("Tốc độ đọc")
        .setDesc("Áp dụng cho giọng AI Microsoft và TTS của máy (âm thanh từ của Youdao có tốc độ cố định)")
        .addDropdown((d) =>
          d
            .addOption("-20%", "0.8x (chậm)")
            .addOption("-10%", "0.9x (hơi chậm)")
            .addOption("+0%", "1.0x (bình thường)")
            .addOption("+10%", "1.1x (hơi nhanh)")
            .addOption("+20%", "1.2x (nhanh)")
            .setValue(cfg.ttsRate)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ ttsRate: value as FingertipTtsRate });
            }),
        );

      const previewWin = doc.defaultView ?? undefined;
      const voiceGroup = element(doc, "div", "ft-sub-group");
      voiceGroup.hidden = cfg.ttsService === "browser";
      voiceGroup.append(element(doc, "div", "ft-sub-group-title", "Giọng đọc AI của Microsoft"));

      const usRow = new Setting(voiceGroup)
        .setName("Giọng Anh - Mỹ")
        .setDesc("Dùng khi đọc tiếng Anh giọng Mỹ")
        .addDropdown((d) =>
          d
            .addOption("en-US-AriaNeural", "Aria (nữ · khuyên dùng)")
            .addOption("en-US-JennyNeural", "Jenny (nữ · nhẹ nhàng)")
            .addOption("en-US-GuyNeural", "Guy (nam · trầm ấm)")
            .setValue(cfg.bingVoiceEnUs)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ bingVoiceEnUs: value as FingertipBingVoiceEnUs });
            }),
        )
        .addButton((b) =>
          b
            .setButtonText("Nghe thử")
            .setDisabled(controlsDisabled)
            .onClick(() => {
              this.plugin.fingertip.playTTS(
                "Modular routing separates word lookups from sentence translation.",
                "us",
                previewWin,
              );
            }),
        );
      usRow.settingEl.classList.add("ft-control-combo");

      const ukRow = new Setting(voiceGroup)
        .setName("Giọng Anh - Anh")
        .setDesc("Dùng khi đọc tiếng Anh giọng Anh")
        .addDropdown((d) =>
          d
            .addOption("en-GB-SoniaNeural", "Sonia (nữ · khuyên dùng)")
            .addOption("en-GB-RyanNeural", "Ryan (nam · trầm ấm)")
            .setValue(cfg.bingVoiceEnGb)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ bingVoiceEnGb: value as FingertipBingVoiceEnGb });
            }),
        )
        .addButton((b) =>
          b
            .setButtonText("Nghe thử")
            .setDisabled(controlsDisabled)
            .onClick(() => {
              this.plugin.fingertip.playTTS(
                "Modular routing separates word lookups from sentence translation.",
                "uk",
                previewWin,
              );
            }),
        );
      ukRow.settingEl.classList.add("ft-control-combo");

      const viRow = new Setting(voiceGroup)
        .setName("Giọng tiếng Việt")
        .setDesc("Dùng khi đọc văn bản tiếng Việt, kể cả câu có lẫn tiếng Anh")
        .addDropdown((d) =>
          d
            .addOption("vi-VN-HoaiMyNeural", "Hoài My (nữ · khuyên dùng)")
            .addOption("vi-VN-NamMinhNeural", "Nam Minh (nam)")
            .setValue(cfg.bingVoiceVi)
            .setDisabled(controlsDisabled)
            .onChange((value) => {
              void updateConfig({ bingVoiceVi: value as FingertipBingVoiceVi });
            }),
        )
        .addButton((b) =>
          b
            .setButtonText("Nghe thử")
            .setDisabled(controlsDisabled)
            .onClick(() => {
              this.plugin.fingertip.playTTS(
                "Ngày mai tôi có buổi design review, cần giải thích rõ phương án dịch mới.",
                "us",
                previewWin,
              );
            }),
        );
      viRow.settingEl.classList.add("ft-control-combo");

      ttsCard.body.append(voiceGroup);
    };

    render();
  }
}
