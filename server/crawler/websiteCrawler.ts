import crypto from 'node:crypto';
import Bottleneck from 'bottleneck';
import robotsParser from 'robots-parser';
import type { ScoutConfig } from '../config';
import { assertSafeExternalUrl } from '../security/ssrf';
import { classifyCrawlLink, crawlLinkPriority, isAccessPage, sameCrawlHost } from '../core/branchDiscovery';
import {
  extractPageIntelligence,
  parseSitemapXml,
  type PageExtractionResult,
} from '../core/extractors';

export interface WebsiteCrawlReport {
  startUrl: string;
  reachable: boolean;
  httpStatus: number | null;
  engineUsed: 'cheerio' | 'playwright';
  pages: Array<{
    url: string;
    canonicalUrl: string | null;
    pageType: string;
    httpStatus: number;
    byteSize: number;
    durationMs: number;
    extraction: PageExtractionResult;
  }>;
  robotsBlocked: boolean;
  errors: string[];
}

const robotsCache = new Map<string, { parser: ReturnType<typeof robotsParser> | null; fetchedAt: number }>();

async function isAllowedByRobots(targetUrl: string, userAgent: string): Promise<{ allowed: boolean; sitemaps: string[] }> {
  try {
    const parsed = new URL(targetUrl);
    const origin = parsed.origin;
    const cached = robotsCache.get(origin);
    let parser = cached && Date.now() - cached.fetchedAt < 30 * 60 * 1000 ? cached.parser : undefined;

    if (parser === undefined) {
      const robotsUrl = `${origin}/robots.txt`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(robotsUrl, {
          headers: { 'User-Agent': userAgent },
          redirect: 'error',
          signal: controller.signal,
        });
        if (res.ok) {
          const text = await res.text();
          parser = robotsParser(robotsUrl, text);
        } else {
          parser = null;
        }
      } catch {
        parser = null;
      } finally {
        clearTimeout(timeout);
      }
      robotsCache.set(origin, { parser, fetchedAt: Date.now() });
    }

    if (!parser) return { allowed: true, sitemaps: [] };
    const allowed = parser.isAllowed(targetUrl, userAgent) !== false;
    const sitemaps = parser.getSitemaps() || [];
    return { allowed, sitemaps };
  } catch {
    return { allowed: true, sitemaps: [] };
  }
}

export async function crawlStoreWebsite(params: {
  url: string;
  countryHint?: string | null;
  maxPages?: number;
  maxDepth?: number;
  config: ScoutConfig;
}): Promise<WebsiteCrawlReport> {
  const safeStart = await assertSafeExternalUrl(params.url);
  const startUrl = safeStart.toString();
  const maxPages = Math.min(10, Math.max(1, params.maxPages ?? 10));
  const maxDepth = Math.min(3, Math.max(1, params.maxDepth ?? 3));
  const errors: string[] = [];

  // 1. Respect robots.txt strictly
  const robots = await isAllowedByRobots(startUrl, params.config.userAgent);
  if (!robots.allowed) {
    return {
      startUrl,
      reachable: false,
      httpStatus: null,
      engineUsed: 'cheerio',
      pages: [],
      robotsBlocked: true,
      errors: ['Blocked by site robots.txt policy'],
    };
  }

  // Optional sitemap discovery for About / Contact / Locations pages
  const sitemapSubpages: Array<{ url: string; pageType: string }> = [];
  if (robots.sitemaps.length > 0) {
    try {
      const smUrl = await assertSafeExternalUrl(robots.sitemaps[0]);
      if (!sameCrawlHost(smUrl.href, startUrl)) throw new Error('Sitemap ngoài website.');
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      try {
        const smRes = await fetch(smUrl.toString(), {
          headers: { 'User-Agent': params.config.userAgent },
          redirect: 'error',
          signal: controller.signal,
        });
        if (smRes.ok) {
          const xml = await smRes.text();
          for (const loc of parseSitemapXml(xml)) {
            const parsed = new URL(loc, startUrl);
            const pageType = classifyCrawlLink(parsed.pathname);
            if (sameCrawlHost(parsed.href, startUrl) && pageType && crawlLinkPriority(pageType) < 2)
              sitemapSubpages.push({ url: parsed.href, pageType });
          }
        }
      } finally {
        clearTimeout(t);
      }
    } catch {
      // Ignore sitemap fetch errors
    }
  }

  const limiter = new Bottleneck({
    minTime: Math.max(400, Math.floor(60_000 / Math.max(6, params.config.requestsPerMinute))),
    maxConcurrent: 1,
  });

  const pages: WebsiteCrawlReport['pages'] = [];
  let rootHttpStatus: number | null = null;
  let shouldTryPlaywright = false;

  const { CheerioCrawler, PlaywrightCrawler, Configuration, RequestQueue } = await import('crawlee');
  // Use isolated in-memory Crawlee Configuration per crawl job to avoid cross-job queue contamination
  const crawleeConfig = new Configuration({
    persistStorage: false,
    purgeOnStart: true,
  });

  const queueName = `scout-${crypto.randomUUID().slice(0, 10)}`;
  const requestQueue = await RequestQueue.open(queueName, { config: crawleeConfig });
  await requestQueue.addRequest({
    url: startUrl,
    userData: { depth: 0, pageType: 'homepage' },
  });

  const visited = new Set<string>([startUrl]);

  const crawler = new CheerioCrawler(
    {
      requestQueue,
      maxRequestsPerCrawl: maxPages,
      maxConcurrency: 1,
      maxRequestRetries: 1,
      requestHandlerTimeoutSecs: 18,
      navigationTimeoutSecs: 14,
      additionalMimeTypes: ['application/xhtml+xml'],
      preNavigationHooks: [
        async ({ request }, options) => {
          await assertSafeExternalUrl(request.url);
          await limiter.schedule(() => Promise.resolve());
          options.hooks ||= {};
          (options.hooks.beforeRedirect ||= []).push(async (next) => {
            const destination = next.url?.href;
            if (!destination || !sameCrawlHost(destination, startUrl))
              throw new Error('Bỏ qua chuyển hướng ra ngoài website.');
            await assertSafeExternalUrl(destination);
            if (!(await isAllowedByRobots(destination, params.config.userAgent)).allowed)
              throw new Error('Chuyển hướng bị robots.txt chặn.');
          });
          request.headers = {
            ...(request.headers || {}),
            'User-Agent': params.config.userAgent,
            'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.7',
          };
        },
      ],
      async requestHandler({ request, response, body }) {
        {
          const startedAt = Date.now();
          const status = response.statusCode || 200;
          if (request.userData.depth === 0) rootHttpStatus = status;

          const rawHtml = typeof body === 'string' ? body : body.toString('utf8');
          if (Buffer.byteLength(rawHtml) > params.config.maxPageBytes) {
            errors.push(`Page exceeded size limit: ${request.url}`);
            return;
          }

          // Never attempt to bypass CAPTCHA or auth walls
          const loadedUrl = request.loadedUrl || request.url;
          if (status >= 400 || !sameCrawlHost(loadedUrl, startUrl) || isAccessPage(rawHtml)) {
            errors.push(`Access restriction detected on ${request.url}; skipping respectfully.`);
            return;
          }

          const extraction = extractPageIntelligence(rawHtml, loadedUrl, params.countryHint);
          if (request.userData.depth === 0 && extraction.looksJsRendered) {
            shouldTryPlaywright = true;
          }

          pages.push({
            url: request.loadedUrl || request.url,
            canonicalUrl: extraction.canonicalUrl,
            pageType: String(request.userData.pageType || 'other'),
            httpStatus: status,
            byteSize: Buffer.byteLength(rawHtml, 'utf8'),
            durationMs: Date.now() - startedAt,
            extraction,
          });

          const currentDepth = Number(request.userData.depth || 0);
          if (currentDepth + 1 < maxDepth && pages.length < maxPages) {
            const nextTargets = [
              ...extraction.subpages,
              ...(currentDepth === 0 ? sitemapSubpages.slice(0, 8) : []),
            ].sort((a, b) => crawlLinkPriority(a.pageType) - crawlLinkPriority(b.pageType));
            const budget = currentDepth === 0 && maxDepth > 2 ? Math.max(4, maxPages - 2) : maxPages;
            for (const sub of nextTargets) {
              if (visited.size >= Math.min(maxPages, budget)) break;
              if (!sameCrawlHost(sub.url, startUrl)) continue;
              if (visited.has(sub.url)) continue;
              const subAllowed = await isAllowedByRobots(sub.url, params.config.userAgent);
              if (!subAllowed.allowed) continue;
              try {
                await assertSafeExternalUrl(sub.url);
                visited.add(sub.url);
                await requestQueue.addRequest({
                  url: sub.url,
                  userData: { depth: currentDepth + 1, pageType: sub.pageType },
                });
              } catch {
                // Skip unsafe subpage URLs
              }
            }
          }
        }
      },
      failedRequestHandler({ request, error }) {
        errors.push(`Crawl failed for ${request.url}: ${error instanceof Error ? error.message : String(error)}`);
      },
    },
    crawleeConfig
  );

  await crawler.run();

  // Selective PlaywrightCrawler fallback ONLY when static HTML appears JS-rendered and explicitly enabled
  let engineUsed: 'cheerio' | 'playwright' = 'cheerio';
  if (shouldTryPlaywright && params.config.enablePlaywrightFallback) {
    try {
      const pwQueue = await RequestQueue.open(`${queueName}-pw`, { config: crawleeConfig });
      await pwQueue.addRequest({ url: startUrl, userData: { pageType: 'homepage' } });

      const pwCrawler = new PlaywrightCrawler(
        {
          requestQueue: pwQueue,
          maxRequestsPerCrawl: 1,
          maxConcurrency: 1,
          maxRequestRetries: 0,
          headless: true,
          requestHandlerTimeoutSecs: 20,
          preNavigationHooks: [async ({ page }) => {
            await page.route('**/*', async (route) => {
              const request = route.request();
              if (request.isNavigationRequest() && request.frame() === page.mainFrame() &&
                (!sameCrawlHost(request.url(), startUrl) || !(await isAllowedByRobots(request.url(), params.config.userAgent)).allowed)) {
                await route.abort();
              } else {
                await route.continue();
              }
            });
          }],
          async requestHandler({ page, response }) {
            const startedAt = Date.now();
            await page.waitForLoadState('domcontentloaded', { timeout: 12000 });
            const html = await page.content();
            if (!sameCrawlHost(page.url(), startUrl) || isAccessPage(html) ||
              Buffer.byteLength(html) > params.config.maxPageBytes || (response?.status() || 200) >= 400) return;
            const extraction = extractPageIntelligence(html, page.url(), params.countryHint);
            engineUsed = 'playwright';
            rootHttpStatus = response?.status() || 200;
            const oldHome = pages.findIndex((entry) => entry.pageType === 'homepage');
            if (oldHome >= 0) pages.splice(oldHome, 1);
            pages.push({
              url: page.url(),
              canonicalUrl: extraction.canonicalUrl,
              pageType: 'homepage',
              httpStatus: rootHttpStatus,
              byteSize: Buffer.byteLength(html, 'utf8'),
              durationMs: Date.now() - startedAt,
              extraction,
            });
          },
        },
        crawleeConfig
      );
      await pwCrawler.run();
    } catch (err) {
      errors.push(`Playwright fallback skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    startUrl,
    reachable: pages.length > 0 && rootHttpStatus !== null && rootHttpStatus < 400,
    httpStatus: rootHttpStatus,
    engineUsed,
    pages,
    robotsBlocked: false,
    errors,
  };
}
