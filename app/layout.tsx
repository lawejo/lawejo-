import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { OfflineStatus } from "@/components/OfflineStatus";
import { ThemeToggle } from "@/components/ThemeToggle";
import "./globals.css";

export const metadata: Metadata = {
  title: "lawejo",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0b1129",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Temaet læses fra cookien i et inline-script, så siderne forbliver statiske og ikke blinker.
  return (
    <html lang="da" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `if(document.cookie.includes("theme=violet")){document.documentElement.dataset.theme="violet";document.querySelector('meta[name="theme-color"]')?.setAttribute("content","#6d28d9")}`,
          }}
        />
      </head>
      <body>
        <header className="site-header">
          <Link href="/">lawejo</Link>
          <ThemeToggle />
        </header>
        <main>
          <OfflineStatus />
          {children}
        </main>
      </body>
    </html>
  );
}
