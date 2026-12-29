# Micro Handwriting (`micro-handwriting-tools`)

Free multilingual handwriting & tracing worksheet generator (v1.7).
Supports **English, Cursive, Cyrillic, Greek/Math, Numbers, Korean, Japanese, and Chinese** with 1-Up, 2-Col Split, Top/Bot, and Interleaved layouts.

## Folder Structure
```text
micro-handwriting-tools/
├── index.html          # Main layout, modals, promo bar & CDN imports
├── robots.txt          # Search engine crawler policy
├── sitemap.xml         # Sitemap for Google Search Console
├── README.md           # Project overview
├── css/
│   └── style.css       # Light/Dark UI tokens, blue mode strip, promo bar, responsive layout
└── js/
    ├── data.js         # UI I18N (EN/KO/JA/ZH), scripts, static font map, line color themes
    ├── engine.js       # Layout math, diagnostics, Title/Subtitle header, 2-pass outline colors
    ├── export.js       # PDF, JPG, Editable SVG (1-layer), Outline SVG (2-pass) & auto-ZIP exporter
    └── app.js          # App state, Basic/Detail mode, custom confirm modal, full-page Fit zoom
```

## Key Updates (v1.7)
- **Right workspace bottom promo bar:** Single slim fixed bar with description, Gumroad pack CTA, and PayPal support link (mobile-responsive).
- **Full-page `Fit` zoom (`Math.min(fitW, fitH)`)** enabled by default + clickable **`100%`** button with active highlight states.
- **Google Search Console slot** added in `<head>` of `index.html`, plus `robots.txt` and `sitemap.xml` ready for deployment.
