import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import type { Browser, Page } from 'puppeteer';

// Add stealth plugin for anti-detection
puppeteer.use(StealthPlugin());

let browser: Browser | null = null;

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
 * Fetch a page's HTML with Puppeteer.
 * Handles JavaScript rendering and waits for content to load.
 */
export async function fetchPageHtml(url: string, waitForSelector?: string): Promise<string> {
    const browser = await getBrowser();
    const page = await browser.newPage();

    try {
        // Set user agent to avoid bot detection
        await page.setUserAgent(
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        );

        // Navigate to page
        await page.goto(url, {
            waitUntil: 'networkidle2',
            timeout: 30000,
        });

        // Wait for specific selector if provided
        if (waitForSelector) {
            await page.waitForSelector(waitForSelector, { timeout: 10000 }).catch(() => {
                console.log(`Selector ${waitForSelector} not found, continuing anyway`);
            });
        }

        // Extra delay for dynamic content
        await delay(1000);

        // Get HTML
        const html = await page.content();
        return html;
    } finally {
        await page.close();
    }
}

/**
 * Extract chapter links using the provided CSS selector.
 * Returns array of { title, url } objects.
 */
export async function extractChapterLinks(
    url: string,
    chapterSelector: string,
    nextButtonSelector?: string | null,
    maxPages = 20
): Promise<Array<{ title: string; url: string }>> {
    const browser = await getBrowser();
    const page = await browser.newPage();
    const allChapters: Array<{ title: string; url: string }> = [];

    try {
        await page.setUserAgent(
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        );

        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
        await delay(1000);

        let currentPage = 1;
        let hasNextPage = true;

        while (hasNextPage && currentPage <= maxPages) {
            console.log(`Extracting chapters from page ${currentPage}...`);

            // Debug: Log available selectors
            const debugInfo = await page.evaluate((selector) => {
                const links = document.querySelectorAll(selector);
                const allLinks = document.querySelectorAll('a');
                const body = document.body.innerHTML.substring(0, 500);
                return {
                    selectorCount: links.length,
                    allLinksCount: allLinks.length,
                    bodySnippet: body,
                    sampleLinks: Array.from(allLinks).slice(0, 5).map(a => ({
                        text: a.textContent?.trim().substring(0, 50),
                        href: a.href,
                    })),
                };
            }, chapterSelector);

            console.log(`Debug: Found ${debugInfo.selectorCount} elements with selector "${chapterSelector}"`);
            console.log(`Debug: Total links on page: ${debugInfo.allLinksCount}`);
            if (debugInfo.selectorCount === 0) {
                console.log(`Debug: Sample links:`, JSON.stringify(debugInfo.sampleLinks, null, 2));
            }

            // Extract chapter links on current page
            const chapters = await page.evaluate((selector) => {
                const links = document.querySelectorAll(selector);
                return Array.from(links).map((a) => ({
                    title: (a as HTMLAnchorElement).textContent?.trim() || '',
                    url: (a as HTMLAnchorElement).href,
                }));
            }, chapterSelector);

            allChapters.push(...chapters);

            // Check for next page
            if (nextButtonSelector) {
                const nextButton = await page.$(nextButtonSelector);
                if (nextButton) {
                    // Check if it's disabled or at the end
                    const isDisabled = await page.evaluate((el) => {
                        return el.classList.contains('disabled') ||
                            el.getAttribute('disabled') !== null ||
                            el.getAttribute('aria-disabled') === 'true';
                    }, nextButton);

                    if (isDisabled) {
                        hasNextPage = false;
                    } else {
                        await nextButton.click();
                        await delay(2000); // Wait for page to load
                        currentPage++;
                    }
                } else {
                    hasNextPage = false;
                }
            } else {
                hasNextPage = false;
            }
        }

        console.log(`Extracted ${allChapters.length} chapters`);
        return allChapters;
    } finally {
        await page.close();
    }
}

/**
 * Truncate HTML to reduce tokens for LLM analysis.
 * Keeps head and main content area.
 */
export function truncateHtml(html: string, maxLength = 15000): string {
    if (html.length <= maxLength) return html;

    const headEnd = html.indexOf('</head>');
    const bodyStart = html.indexOf('<body');

    if (headEnd > 0 && bodyStart > 0) {
        const head = html.substring(0, Math.min(headEnd + 7, 3000));
        const body = html.substring(bodyStart, Math.min(bodyStart + maxLength - head.length, html.length));
        return head + '\n...\n' + body;
    }

    return html.substring(0, maxLength);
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

function delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}
