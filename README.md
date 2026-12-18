# Chat to Markdown

Save a **public ChatGPT share link** as editable Markdown in Chrome or Brave. Code blocks stay editable, and images and diagrams are saved as PNGs. The export runs in your browser without an API key.

## Install

1. [Download the extension](https://github.com/zhengwei0409/chatgpt-markdown-exporter/archive/refs/heads/main.zip) and unzip it somewhere you can keep it.
2. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
3. Turn on **Developer mode**, click **Load unpacked**, and select the folder containing `manifest.json`.

## Export a conversation

1. Open a link like `https://chatgpt.com/share/...` and wait for the conversation to load.
2. Open **Chat to Markdown** from the Extensions menu. By default, it saves ChatGPT’s replies. You can also include your questions or save interactive widgets as images.
3. Click **Export current conversation**. Keep the popup open and stay on the tab until the download finishes.
4. Unzip the file in Downloads and open the `.md` file in Typora or another Markdown editor. **Keep the `assets/` folder next to the `.md` file** so images display correctly.

## Quick fixes

- **Missing a diagram?** Check `export-warnings.txt` in the ZIP, enlarge the browser window, and try again.
- **Updated the extension files?** Click **Reload** on the extensions page, then refresh the ChatGPT tab.
