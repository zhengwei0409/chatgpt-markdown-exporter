# Chat to Markdown — Brave / Chrome Extension

A local, no-API-key exporter for **public ChatGPT Share Links**. It reads the rendered conversation in the current browser tab and writes an ordinary Markdown file plus PNG assets into one ZIP. No AI model is called during export.

## Install once (macOS / Windows / Linux)

1. Unzip `ChatGPT-Markdown-Exporter.zip` into a permanent folder, e.g. Documents.
2. In Brave, open `brave://extensions`. In Chrome, open `chrome://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the extracted `chatgpt-markdown-exporter` folder (the folder containing `manifest.json`).
5. Pin **Chat to Markdown** from the Extensions menu if desired.

This is a locally installed, unpacked extension, not a published store extension. Review the source first if you wish. The extension requests active-tab, script injection and download permissions only; it has no persistent host permission or backend.

## Updating to v1.0.2

This version recognizes multiple Share Link response layouts, including the rich-content structure inspected on a real shared conversation. It saves embedded SVG diagrams as PNG directly where possible, captures composite visual blocks with screenshots, skips interactive cards by default, and reports frame diagnostics if response detection fails. It retains the v1.0.1 message bridge for long answers.

1. Extract the updated ZIP to a separate folder.
2. Open the browser extension management page (`brave://extensions` or `chrome://extensions`).
3. Remove the old unpacked **Chat to Markdown** extension, then click **Load unpacked** and select the updated folder containing `manifest.json`. Alternatively, replace the old folder's contents and click **Reload** on its extension card.
4. Refresh the Share Link before retrying the export.

## Export whenever you want

1. Open a ChatGPT `https://chatgpt.com/share/...` link in Brave or Chrome.
2. Wait until both the text and diagrams have loaded.
3. Click **Chat to Markdown → Export current conversation**.
4. Keep the page active and the popup open until completion. The page scrolls temporarily to capture visuals, then restores the original scroll position.
5. Locate the ZIP in Downloads, unzip it, and open its Markdown file in Typora. Keep the Markdown and `assets/` directory together.

The default includes all visible assistant responses and skips interactive widgets. Check **Include your questions** if you also want your prompts, or **Save snapshots of interactive widgets** to save their current appearance as static PNGs.

Example layout:

```
Video Editing Tools Comparison/
├── Video Editing Tools Comparison.md
├── assets/
│   ├── visual-001.png
│   ├── visual-002.png
│   └── visual-003.png
└── export-warnings.txt  (only if a visual failed)
```

Images and diagrams are captured at their displayed resolution; they do not require an internet connection after export. Mermaid fenced code, tables, lists, headings, links, code blocks and common inline formatting are converted to Markdown. Visual cards/charts are detected using visible browser elements; static images and diagrams are saved as local PNGs.

## Limitations

- Only accessible, loaded Share Links are supported; this is not a bulk export of private chat history.
- Widget classification is heuristic. ChatGPT can change its page markup, and some unusual custom widgets, citations, math and deeply nested formatting may require improvements.
- Interactive controls are skipped by default; when you choose snapshots, they are not interactive in Typora.
- Image capture can fail if the browser window is too small, a diagram is too tall, or a visual is obscured. Enlarge the window and retry. Failures produce a warning file and replace broken image references with a note.
- Keep the popup open, avoid switching tabs while an export runs, and avoid exporting sensitive content in a shared browser window.
- External citation buttons may be retained as text if the browser does not expose a direct link.
- The ZIP is not password protected. Keep it private if the chat is personal.
- This initial version was designed using the rendered example Share Link and includes validation tests for packaging. A full extension installation and end-to-end browser export still need to be verified on your browser. You can also open `tests/browser-fixture.html` directly in your installed browser to check Markdown conversion on a small test conversation; the page should show ALL PASS. The additional tests/share-layout-fixture.html reproduces the newer Share Link layout; each listed check should say PASS.

## No recurring AI token usage

The extension uses JavaScript, the browser's rendered DOM, and browser screenshot APIs. It does not use OpenAI API calls, remote AI services, browser automation agents, paid services, or external JS libraries.

## Developer checks

```sh
node --check page.js
node --check popup.js
node --test tests/*.test.cjs
```
