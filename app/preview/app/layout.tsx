import "../../src/app/globals.css";
import "../../src/app/design-tokens.css";
import "../styles/tokens.css";
import "../styles/glass.css";
import "./overview.css";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import Scene from "./Scene";

const geist = localFont({
  src: [
    { path: "../../node_modules/next/dist/next-devtools/server/font/geist-latin-ext.woff2", weight: "100 900", style: "normal" },
    { path: "../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2", weight: "100 900", style: "normal" },
  ],
  variable: "--font-geist-sans",
});

export default function PreviewLayout({ children }: { children: ReactNode }) {
  return <html lang="fr" className={geist.variable}><body><Scene />{children}</body></html>;
}
