/**
 * The engine behind the MCP tools: the built Studio, served on 127.0.0.1 only and driven in a
 * headless Chrome or Edge through its automation API (apps/studio/src/automation.ts). Using the
 * real Studio means previews and videos come from the same renderer and encoder as the web app.
 */
import { createReadStream, existsSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { type Browser, chromium, type Page } from 'playwright-core';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json',
};

/** Serves a folder on 127.0.0.1 (a random free port). Paths can't escape the folder. */
export function serveFolder(dir: string): Promise<{ server: Server; url: string }> {
  const root = resolve(dir);
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path = normalize(join(root, decodeURIComponent(url.pathname)));
    if (path !== root && !path.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    if (!existsSync(path) || statSync(path).isDirectory()) path = join(root, 'index.html');
    res.writeHead(200, {
      'Content-Type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    createReadStream(path).pipe(res);
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      ok({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

export interface StudioOptions {
  /** The built Studio (apps/studio/dist). */
  studioDir: string;
  /** A Chrome, Edge or Chromium executable; otherwise installed Chrome, then Edge, then Playwright's Chromium. */
  browserPath?: string;
  /** Show the browser window (debugging). */
  headed?: boolean;
  log: (message: string) => void;
}

export class BrowserNotFoundError extends Error {}

export class StudioSession {
  private server: Server | null = null;
  private browser: Browser | null = null;
  private current: Page | null = null;
  private starting: Promise<Page> | null = null;

  constructor(private readonly opts: StudioOptions) {}

  /** The Studio page, started on first use. A crashed page restarts empty. */
  page(): Promise<Page> {
    if (this.current && !this.current.isClosed()) return Promise.resolve(this.current);
    this.starting ??= this.start().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async launch(): Promise<Browser> {
    const args = [
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ];
    if (this.opts.headed) args.push('--window-size=1440,960');
    const headless = !this.opts.headed;
    const tries: Array<{ label: string; run: () => Promise<Browser> }> = [];
    if (this.opts.browserPath)
      tries.push({
        label: this.opts.browserPath,
        run: () =>
          chromium.launch({ executablePath: this.opts.browserPath as string, headless, args }),
      });
    for (const channel of ['chrome', 'msedge'])
      tries.push({ label: channel, run: () => chromium.launch({ channel, headless, args }) });
    tries.push({ label: 'Playwright Chromium', run: () => chromium.launch({ headless, args }) });
    const failures: string[] = [];
    for (const t of tries) {
      try {
        const b = await t.run();
        this.opts.log(`Using ${t.label} (${b.version()}).`);
        return b;
      } catch (e) {
        failures.push(`${t.label}: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    throw new BrowserNotFoundError(
      `Hindsight needs Chrome, Edge or Chromium to render, and none could be started. Install Chrome or Edge, or set HINDSIGHT_BROWSER to a browser executable.\n${failures.join('\n')}`,
    );
  }

  private async start(): Promise<Page> {
    if (!existsSync(join(this.opts.studioDir, 'index.html')))
      throw new Error(
        `The built Studio wasn't found in ${this.opts.studioDir}. Run \`pnpm build\` in the Hindsight repo.`,
      );
    if (!this.server) {
      const s = await serveFolder(this.opts.studioDir);
      this.server = s.server;
      this.serverUrl = s.url;
    }
    if (!this.browser || !this.browser.isConnected()) this.browser = await this.launch();
    // A visible Studio uses the window's own size, like a normal browser tab.
    const context = await this.browser.newContext({
      acceptDownloads: true,
      viewport: this.opts.headed ? null : { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => this.opts.log(`Studio error: ${e.message}`));
    await page.goto(`${this.serverUrl}?automation=1`);
    await page.waitForFunction(
      () => !!(window as unknown as Record<string, unknown>).__hindsightApi,
    );
    this.current = page;
    return page;
  }

  private serverUrl = '';

  /** Calls a method of the Studio's automation API. */
  async call<T>(method: string, ...args: unknown[]): Promise<T> {
    const page = await this.page();
    return page.evaluate(
      ([m, a]) => {
        const api = (
          window as unknown as { __hindsightApi: Record<string, (...x: unknown[]) => unknown> }
        ).__hindsightApi;
        const fn = api[m as string];
        if (typeof fn !== 'function') throw new Error(`Unknown Studio method ${String(m)}`);
        return fn(...(a as unknown[])) as T;
      },
      [method, args] as const,
    );
  }

  /** Hands files to the Studio through its hidden input, then runs `useFiles(kind)`. */
  async useFiles<T>(kind: string, paths: string[], opts: Record<string, unknown> = {}): Promise<T> {
    const page = await this.page();
    await page.setInputFiles('#automation-files', paths);
    return this.call<T>('useFiles', kind, opts);
  }

  /** Runs an action that makes the Studio download a file, and saves that file to `saveTo`. */
  async download<T>(saveTo: string, action: () => Promise<T>): Promise<T> {
    const page = await this.page();
    const dl = page.waitForEvent('download', { timeout: 0 });
    const result = await action();
    const file = await dl;
    await file.saveAs(saveTo);
    await file.delete().catch(() => undefined);
    return result;
  }

  /** The built Studio folder (it also holds the image-style previews, styles/<id>.webp). */
  get studioDir(): string {
    return this.opts.studioDir;
  }

  /** Before the first page: show the window from the start. */
  setHeadedOnStart(headed: boolean): void {
    this.opts.headed = headed;
  }

  /** Whether the Studio window is shown. */
  get visible(): boolean {
    return !!this.opts.headed;
  }

  /**
   * Shows the Studio in a window you can watch and use (or hides it again), keeping the project:
   * it's saved to `handoffDir`, the browser restarts, and the project is opened again.
   */
  async setVisible(visible: boolean, handoffDir: string): Promise<'changed' | 'unchanged'> {
    const alive = !!this.current && !this.current.isClosed();
    if (visible === this.visible && alive) return 'unchanged';
    let saved: string | null = null;
    if (alive) {
      saved = join(handoffDir, `hindsight-handoff-${process.pid}-${Date.now()}.hindsight`);
      await this.download(saved, () => this.call('saveProject'));
    }
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
    this.current = null;
    this.opts.headed = visible;
    try {
      if (saved) await this.useFiles('project', [saved]);
      else await this.page();
    } finally {
      if (saved) rmSync(saved, { force: true });
    }
    return 'changed';
  }

  async close(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
    this.current = null;
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
    this.server = null;
  }
}
