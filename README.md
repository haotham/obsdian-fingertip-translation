# Fingertip Translation (Anh - Việt)

Plugin cho Obsidian Desktop (`1.12.7+`): bôi đen văn bản để dịch sang tiếng Việt, có phiên âm và giọng đọc AI. Văn bản tiếng Việt có dấu được dịch ngược sang tiếng Anh.

Bản này được chỉnh sửa từ [huangchen-byte/obsdian-fingertip-translation](https://github.com/huangchen-byte/obsdian-fingertip-translation), vốn dịch Anh - Trung.

## Tính năng

- **Tra từ và cụm từ tiếng Anh**: nghĩa tiếng Việt theo từ loại, phiên âm Mỹ/Anh, nhãn kỳ thi (IELTS, TOEFL...).
- **Dịch câu và đoạn văn** tối đa 2.000 ký tự, không cần API key. Ngôn ngữ khác tiếng Anh cũng được dịch sang tiếng Việt.
- **Phát âm**: giọng AI Microsoft cho tiếng Anh (Mỹ/Anh) và tiếng Việt (Hoài My, Nam Minh), tô sáng từng từ khi đọc câu.
- **Kích hoạt** bằng `Ctrl + bôi đen` (mặc định) hoặc chỉ cần bôi đen. Có thể bật/tắt bằng lệnh **Bật/tắt dịch khi bôi đen**.
- **Tích hợp [Weave](https://github.com/zhuzhige123)** (tùy chọn): lưu từ hoặc câu vào bộ thẻ ôn tập.
- **API cho plugin khác**: `getOfficialAPI()` với `lookup`, `speak`, `getPlaybackPrefs`, `shouldAutoPlay`, `parseMarker`, `getInfo`.

Tiếng Việt không dấu không phân biệt được với tiếng Anh nên sẽ không được dịch ngược.

## Cài đặt

### Tải bản phát hành

1. Tải `fingertip-translation.zip` từ [Releases](https://github.com/haotham/obsdian-fingertip-translation/releases/latest).
2. Giải nén vào `<vault>/.obsidian/plugins/`, sao cho có file `.obsidian/plugins/fingertip-translation/main.js`.
3. Tải lại Obsidian rồi bật plugin trong **Settings → Community plugins**.

### Tự build

```bash
git clone https://github.com/haotham/obsdian-fingertip-translation.git
cd obsdian-fingertip-translation
npm install
npm run build
```

Chép `main.js`, `manifest.json` và `styles.css` vào `<vault>/.obsidian/plugins/fingertip-translation/`, tải lại Obsidian rồi bật plugin trong **Settings → Community plugins**.

Plugin dùng cùng ID `fingertip-translation` với bản gốc, nên không cài song song hai bản được, và bản cập nhật của bản gốc có thể ghi đè bản này.

## Nguồn dữ liệu

| Nguồn | Dùng để |
|-------|---------|
| Google Dịch | Nghĩa của từ, dịch câu (ưu tiên trong chế độ Tự động) |
| Microsoft Translator | Dịch câu, dự phòng thứ nhất |
| MyMemory | Dịch câu tối đa 450 ký tự, dự phòng thứ hai |
| Gemini 3.5 / 3.1 Flash-Lite | Dịch câu, tùy chọn, cần API key riêng |
| Youdao | Chỉ lấy phiên âm, nhãn kỳ thi và âm thanh phát âm từ tiếng Anh |
| Microsoft Edge Read Aloud | Giọng đọc AI |

Trừ Gemini, đây là các endpoint miễn phí không chính thức, có thể bị giới hạn hoặc thay đổi bất kỳ lúc nào. Văn bản bạn bôi đen được gửi tới các dịch vụ này.

### Dùng Gemini để dịch câu

1. Tạo API key tại [Google AI Studio](https://aistudio.google.com/apikey).
2. Trong cài đặt plugin, chọn **Nguồn dịch câu → Gemini Flash-Lite**, dán key rồi bấm **Kiểm tra**.

Tra từ đơn vẫn dùng Google Dịch. Khi 3.5 Flash-Lite hết lượt hoặc quá tải, plugin thử 3.1 Flash-Lite. Nếu vẫn lỗi, plugin chuyển sang Google Dịch và ghi rõ lý do ở góc dưới cửa sổ dịch. Key được lưu trong kho bí mật của Obsidian, không nằm trong file cài đặt của plugin. Với gói miễn phí, Google có thể dùng nội dung bạn gửi để cải thiện sản phẩm.

## Phát triển

```bash
npm run dev        # build và theo dõi thay đổi
npm run lint
npm run build
npm test
```

| File | Vai trò |
|------|---------|
| `src/fingertip/classifier.ts` | Phân biệt từ/câu, nhận diện tiếng Việt |
| `src/fingertip/dictionary.ts` | Tra nghĩa (Google) và phiên âm (Youdao) |
| `src/fingertip/router.ts` | Chọn tuyến dịch và nguồn dự phòng |
| `src/fingertip/sentence-engines.ts` | Các nguồn dịch câu |
| `src/fingertip/gemini.ts`, `src/gemini-key.ts` | Dịch bằng Gemini và lưu API key |
| `src/fingertip/tts*.ts`, `edge-tts.ts` | Phát âm |
| `src/settings.ts` | Trang cài đặt |

## Giấy phép

BSD-0
