# Micro Handwriting (`micro-handwriting-tools`)

Free multilingual handwriting & tracing worksheet generator (v1.7).
Supports **8 writing systems & study needs**: English & European (Latin), Cursive, Cyrillic, Greek & Math, Numbers, Korean (Hangul), Japanese (Hiragana / Katakana / Kanji), and Chinese (Hanzi).

## Live Links
- **Web Tool:** https://micro-handwriting-tools.kdh8055.workers.dev/
- **Blank Vector Template Pack (Gumroad):** https://kdhorizon20.gumroad.com/l/ioddqx
- **Support (PayPal):** https://paypal.me/kdh8055

## Folder Structure
```text
micro-handwriting-tools/
├── index.html          # Main layout, modals, promo bar & CDN imports
├── robots.txt          # Search engine crawler policy
├── sitemap.xml         # Sitemap for Google Search Console
├── wrangler.toml       # Cloudflare Workers static assets config
├── .assetsignore       # Excludes repo-only files from deployment
├── README.md           # Project overview
├── css/
│   └── style.css       # Light/Dark UI tokens, blue mode strip, promo bar, responsive layout
└── js/
    ├── data.js         # UI I18N (EN/KO/JA/ZH), scripts, static font map, line color themes
    ├── engine.js       # Layout math, diagnostics, Title/Subtitle header, 2-pass outline colors
    ├── export.js       # PDF, JPG, Editable SVG (1-layer), Outline SVG (2-pass) & auto-ZIP exporter
    └── app.js          # App state, Basic/Detail mode, custom confirm modal, full-page Fit zoom
