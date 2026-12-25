import React from "react";
import Link from "next/link";
import { siteConfig } from "@/config/site";
import { Container } from "./Container";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { HeaderSearch } from "./HeaderSearch";
import { MobileNav } from "./MobileNav";
import { Rss, Send } from "lucide-react";
import { getDisplaySettings } from "@/services/settings/display";

export async function Header(): Promise<React.JSX.Element> {
  const displaySettings = await getDisplaySettings().catch(() => ({
    showTelegramJoin: true,
    telegramChannelUrl: "https://t.me/freshangle_blog",
  }));

  const telegramUrl =
    displaySettings.telegramChannelUrl?.trim() || "https://t.me/freshangle_blog";

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-background/95 backdrop-blur-sm transition-colors">
      <Container>
        <div className="flex h-16 items-center justify-between gap-4">
          {/* Masthead Wordmark */}
          <Link
            href="/"
            className="flex items-center gap-3 text-foreground hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm pr-2"
          >
            <div className="w-8 h-8 rounded-lg border border-foreground bg-foreground text-background flex items-center justify-center font-serif font-bold text-sm tracking-tighter shrink-0">
              FA
            </div>
            <div className="flex flex-col">
              <span className="font-serif text-xl font-semibold leading-none tracking-tight">
                {siteConfig.name}
              </span>
              <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-foreground-muted mt-0.5">
                AI &amp; Systems Journal
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav
            aria-label="Main Navigation"
            className="hidden md:flex items-center gap-7 text-[13px] font-medium text-foreground-muted"
          >
            {siteConfig.navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="hover:text-foreground transition-colors py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
              >
                {link.title}
              </Link>
            ))}
          </nav>

          {/* Action Tools */}
          <div className="flex items-center gap-2">
            <HeaderSearch />

            {displaySettings.showTelegramJoin && (
              <>
                <a
                  href={telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Join Telegram Channel"
                  title="Join Telegram Channel"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-primary/40 bg-transparent hover:bg-primary hover:text-primary-foreground text-primary font-mono text-[10px] font-medium uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Send className="w-3 h-3" aria-hidden="true" />
                  <span>Telegram</span>
                </a>
                <a
                  href={telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Join Telegram Channel"
                  title="Join Telegram Channel"
                  className="sm:hidden w-9 h-9 rounded-full border border-primary/40 text-primary hover:bg-primary hover:text-primary-foreground flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                </a>
              </>
            )}

            <Link
              href="/feed.xml"
              target="_blank"
              rel="alternate"
              type="application/rss+xml"
              aria-label="RSS Feed"
              className="w-9 h-9 rounded-full border border-border bg-surface hover:border-foreground text-foreground flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Rss className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>

            <ThemeToggle />

            <MobileNav
              navLinks={siteConfig.navLinks}
              telegramUrl={displaySettings.showTelegramJoin ? telegramUrl : undefined}
            />
          </div>
        </div>
      </Container>
    </header>
  );
}
