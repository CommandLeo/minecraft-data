import "@fontsource-variable/ibm-plex-sans/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import sansUrl from "@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wght-normal.woff2?url";
import mono400Url from "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url";
import mono500Url from "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2?url";
import { RouterProvider } from "@tanstack/react-router";
import { ClientThemeProvider } from "@wrksz/themes/client";
import { StrictMode } from "react";
import { preload } from "react-dom";
import { createRoot } from "react-dom/client";

import { initializeLocale } from "#i18n/core.ts";
import { loadEmojis, loadManifest } from "#lib/dataset.ts";
import { router } from "#src/router.tsx";

import "#styles/index.css";

// Start the faces the first screen uses before React renders.
for (const url of [sansUrl, mono400Url, mono500Url]) {
  preload(url, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
}

// Warm the manifest and emoji maps while a lazy language chunk is loading.
void loadManifest().catch(() => {});
void loadEmojis();

// A saved non-default language is a lazy chunk; render once it is ready to avoid an English flash.
void initializeLocale().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ClientThemeProvider>
        <RouterProvider router={router} />
      </ClientThemeProvider>
    </StrictMode>,
  );
});
