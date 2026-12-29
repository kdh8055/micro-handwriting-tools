# Multilingual Handwriting & Tracing Sheet Generator — Micro Studio (`micro-handwriting-tools`)

Free precision multilingual handwriting & tracing worksheet generator (UI v2.1).
Supports **8 writing systems & study needs**: English & European (Latin), Cursive, Cyrillic, Greek & Math, Numbers, Korean (Hangul), Japanese (Hiragana / Katakana / Kanji), and Chinese (Hanzi).

## Key Features
- **UI v2.1 Unified Shell:** Eye-friendly Neutral Gray Light & Pure Dark Gray Dark modes, 4-language UI (`EN / KO / JA / ZH`), folder-tab Basic/Detail switcher, 3-zone toolbar with Fit zero-scrollbar preview, and mobile envelope-flap preview sheet.
- **Centered Precision Square Grids & 4-Line Guides:** Mathematically centered 田/米/□ grids across all paper sizes & orientations, 4-line + slant guides, 3 print line themes (`Gray / School / B&W`), and one-click `Blank Grid`.
- **Home-Printer Safe Calibration:** Built-in `30mm / 1" Scale Check` ruler with safe print margins (`≥10mm`).
- **4-Format Unified Export:** Print-Ready PDF (vector lines + 300dpi text), 300dpi JPG, transparent-artboard Editable Text SVG, and `opentype.js` Outline Path SVG (auto-ZIP for multi-page sheets).

## Live Links
- **Web Tool:** https://micro-handwriting-tools.kdh8055.workers.dev/
- **Master Vector Template Pack (Gumroad):** https://kdhorizon20.gumroad.com/l/ioddqx
- **Support (PayPal):** https://paypal.me/kdh8055

## Folder Structure
```text
micro-handwriting-tools/
├── index.html          # Main UI v2.1 layout, 4-format download & fonts modals
├── robots.txt          # Search engine crawler policy
├── sitemap.xml         # Sitemap for Google Search Console
├── wrangler.toml       # Cloudflare Workers Direct Git Connection (directory = "./")
├── .assetsignore       # Excludes repo-only files from deployment
├── README.md           # Project overview
├── css/
│   ├── micro-core.css  # Shared Micro Studio UI v2.1 core stylesheet
│   └── tool.css        # Handwriting tool-specific controls & editor styles
└── js/
    ├── micro-shell.js  # Shared Micro Studio UI v2.1 shell controller
    ├── data.js         # Complete 4-language I18N, scripts, static font map, line themes
    ├── engine.js       # Centered square/4-line geometry, calibration bar, diagnostics
    ├── export.js       # 300dpi PDF/JPG, Editable SVG, Outline Path SVG & auto-ZIP
    └── app.js          # App state, MicroShell integration, bidirectional steppers
```
