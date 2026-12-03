import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { HttpStatus, Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { chromium, type Browser } from 'playwright-core';
import { ApiError } from '../../common/errors.js';
import { CONFIG, type AppConfig } from '../../config.js';

/** Renders at once; more wait in line, and past the line the caller is told to try again. */
const MAX_PARALLEL = 2;
const MAX_WAITING = 20;
const RENDER_TIMEOUT_MS = 20_000;

/**
 * HTML → A4 PDF with Chromium (CLAUDE.md §2). One browser for the process, a fresh context per
 * document with JavaScript off and no network at all: the page is our own template with every
 * value escaped, and even so nothing in it may run or fetch (no SSRF, no script).
 */
@Injectable()
export class PdfRenderer implements OnModuleDestroy {
  private readonly log = new Logger(PdfRenderer.name);
  private browser: Promise<Browser> | null = null;
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private fontCss: string | null = null;

  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  /** @font-face rules for IBM Plex Sans Arabic with the woff2 files inlined (read once). */
  fonts(): string {
    if (this.fontCss) return this.fontCss;
    const require = createRequire(import.meta.url);
    const dir = dirname(require.resolve('@fontsource/ibm-plex-sans-arabic/package.json'));
    this.fontCss = [400, 500, 600, 700]
      .map((weight) =>
        readFileSync(join(dir, `${weight}.css`), 'utf8')
          // Keep only the woff2 source, inlined as a data: URI.
          .replace(/url\(\.\/files\/([\w.-]+\.woff2)\) format\('woff2'\), url\(\.\/files\/[\w.-]+\.woff\) format\('woff'\)/g, (_m, file: string) => {
            const data = readFileSync(join(dir, 'files', file)).toString('base64');
            return `url(data:font/woff2;base64,${data}) format('woff2')`;
          }),
      )
      .join('\n');
    return this.fontCss;
  }

  async render(html: string): Promise<Buffer> {
    await this.acquire();
    try {
      const browser = await this.launch();
      const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
      try {
        const page = await context.newPage();
        // Belt and braces with `offline`: any request at all is refused.
        await page.route('**/*', (route) => route.abort());
        page.setDefaultTimeout(RENDER_TIMEOUT_MS);
        await page.setContent(html, { waitUntil: 'load' });
        return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
      } finally {
        await context.close().catch(() => undefined);
      }
    } finally {
      this.release();
    }
  }

  private launch(): Promise<Browser> {
    if (!this.browser) {
      const started = chromium
        .launch({ headless: true, ...(this.config.PDF_CHROMIUM_PATH ? { executablePath: this.config.PDF_CHROMIUM_PATH } : {}) })
        .then((browser) => {
          // A crashed browser is started again on the next document.
          browser.on('disconnected', () => {
            if (this.browser === started) this.browser = null;
          });
          return browser;
        })
        .catch((err: unknown) => {
          this.browser = null;
          this.log.error(`Chromium did not start: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
          throw new ApiError(HttpStatus.SERVICE_UNAVAILABLE, 'pdf.unavailable');
        });
      this.browser = started;
    }
    return this.browser;
  }

  private async acquire(): Promise<void> {
    if (this.running < MAX_PARALLEL) {
      this.running += 1;
      return;
    }
    if (this.waiting.length >= MAX_WAITING) throw new ApiError(HttpStatus.SERVICE_UNAVAILABLE, 'pdf.busy');
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next(); // the slot passes straight to the next in line
    else this.running -= 1;
  }

  async onModuleDestroy(): Promise<void> {
    const browser = this.browser;
    this.browser = null;
    if (browser) await (await browser.catch(() => null))?.close().catch(() => undefined);
  }
}
