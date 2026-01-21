import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import type { Browser, Page } from 'puppeteer';

// Add stealth plugin for anti-detection
puppeteer.use(StealthPlugin());

let browser: Browser | null = null;

const CRAWL_DELAY_MS = parseInt(process.env.CRAWL_DELAY_MS || '3000');

/**
 * Get or create a shared browser instance with stealth mode.
 */
export async function getBrowser(): Promise<Browser> {
    if (!browser || !browser.connected) {
        browser = await puppeteer.launch({
            headless: true,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-gpu',
                '--disable-blink-features=AutomationControlled',
            ],
        }) as Browser;
    }
    return browser;
}

/**
 * Delay function for rate limiting.
 */
function delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Scrape novel index page using blueprint selectors.
 * Returns chapters in correct order.
 */
export async function scrapeNovelWithBlueprint(
    url: string,
    chapterSelector: string,
    nextButtonSelector: string | null,
    listType: string,
    maxPages = 50
): Promise<{ title: string; author: string | null; coverUrl: string | null; chapters: Array<{ title: string; url: string }> }> {
    const browser = await getBrowser();
    const page = await browser.newPage();
    const allChapters: Array<{ title: string; url: string }> = [];

    try {
        await page.setUserAgent(
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        );

        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
        await delay(1000);

        // Extract novel metadata
        const metadata = await page.evaluate(() => {
            const title = document.querySelector('h1, .novel-title, .book-title')?.textContent?.trim() || 'Unknown';
            const author = document.querySelector('.author, .novel-author, [itemprop="author"]')?.textContent?.trim() || null;
            const coverImg = document.querySelector('.novel-cover img, .book-cover img, .cover img') as HTMLImageElement;
            const coverUrl = coverImg?.src || null;
            return { title, author, coverUrl };
        });

        console.log(`Novel: ${metadata.title}`);

        // Handle pagination based on list type
        if (listType === 'PAGINATED' && nextButtonSelector) {
            let currentPage = 1;
            let hasNextPage = true;

            while (hasNextPage && currentPage <= maxPages) {
                console.log(`Extracting chapters from page ${currentPage}...`);

                // Extract chapters on current page
                const chapters = await extractChaptersFromPage(page, chapterSelector);
                allChapters.push(...chapters);

                // Check for next page
                const nextButton = await page.$(nextButtonSelector);
                if (nextButton) {
                    const isDisabled = await page.evaluate((el: Element) => {
                        return el.classList.contains('disabled') ||
                            el.getAttribute('disabled') !== null ||
                            el.getAttribute('aria-disabled') === 'true';
                    }, nextButton);

                    if (isDisabled) {
                        hasNextPage = false;
                    } else {
                        await nextButton.click();
                        await delay(CRAWL_DELAY_MS);
                        currentPage++;
                    }
                } else {
                    hasNextPage = false;
                }
            }
        } else {
            // Simple - all chapters on one page
            const chapters = await extractChaptersFromPage(page, chapterSelector);
            allChapters.push(...chapters);
        }

        console.log(`Found ${allChapters.length} chapters`);

        return {
            ...metadata,
            chapters: allChapters,
        };
    } finally {
        await page.close();
    }
}

/**
 * Extract chapter links from current page.
 */
async function extractChaptersFromPage(
    page: Page,
    chapterSelector: string
): Promise<Array<{ title: string; url: string }>> {
    // Debug: Log what we find
    const debugInfo = await page.evaluate((selector: string) => {
        const links = document.querySelectorAll(selector);
        const allLinks = document.querySelectorAll('a');
        return {
            selectorCount: links.length,
            allLinksCount: allLinks.length,
            sampleLinks: Array.from(allLinks).slice(0, 10).map(a => ({
                text: a.textContent?.trim().substring(0, 50),
                href: a.href,
                classes: a.className,
            })),
        };
    }, chapterSelector);

    console.log(`Debug: Selector "${chapterSelector}" found ${debugInfo.selectorCount} elements`);
    if (debugInfo.selectorCount === 0) {
        console.log(`Debug: Total links on page: ${debugInfo.allLinksCount}`);
        console.log(`Debug: Sample links:`, JSON.stringify(debugInfo.sampleLinks.slice(0, 5), null, 2));
    }

    return page.evaluate((selector: string) => {
        const links = document.querySelectorAll(selector);
        return Array.from(links).map((a) => ({
            title: (a as HTMLAnchorElement).textContent?.trim() || 'Untitled',
            url: (a as HTMLAnchorElement).href,
        }));
    }, chapterSelector);
}

/**
 * Scrape chapter content using blueprint selector.
 */
export async function scrapeChapterWithBlueprint(
    url: string,
    contentSelector: string
): Promise<string> {
    const browser = await getBrowser();
    const page = await browser.newPage();

    try {
        await page.setUserAgent(
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        );

        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
        await delay(1000);

        // Try provided selector first, then fallback selectors
        const selectors = [
            contentSelector,
            '.chapter-content',
            '.content',
            '#chapter-content',
            'article',
            '.entry-content',
        ].filter(Boolean);

        for (const selector of selectors) {
            const content = await page.evaluate((sel: string) => {
                const element = document.querySelector(sel);
                if (!element) return null;

                // Get text content, preserving paragraph breaks
                const paragraphs = element.querySelectorAll('p');
                if (paragraphs.length > 0) {
                    return Array.from(paragraphs)
                        .map(p => p.textContent?.trim())
                        .filter(Boolean)
                        .join('\n\n');
                }

                return element.textContent?.trim() || null;
            }, selector);

            if (content && content.length > 100) {
                return content;
            }
        }

        throw new Error('Could not extract chapter content');
    } finally {
        await page.close();
    }
}

/**
 * Close the browser instance.
 */
export async function closeBrowser(): Promise<void> {
    if (browser) {
        await browser.close();
        browser = null;
    }
}
