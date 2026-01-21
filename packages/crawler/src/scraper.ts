import axios from 'axios';
import * as cheerio from 'cheerio';

interface NovelIndexData {
    title: string;
    author?: string;
    coverUrl?: string;
    chapters: { title: string; url: string }[];
}

// Generic scraper with common patterns
export async function scrapeNovelIndex(url: string): Promise<NovelIndexData> {
    const response = await axios.get(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
    });

    const $ = cheerio.load(response.data);

    // Try common selectors for novel info
    const title =
        $('h1.novel-title').text().trim() ||
        $('h1.story-title').text().trim() ||
        $('h1.title').text().trim() ||
        $('h1').first().text().trim() ||
        'Unknown Title';

    const author =
        $('a.author-name').text().trim() ||
        $('span.author').text().trim() ||
        $('.author a').text().trim() ||
        undefined;

    const coverUrl =
        $('img.novel-cover').attr('src') ||
        $('img.cover').attr('src') ||
        $('.cover img').attr('src') ||
        undefined;

    // Try common chapter list selectors
    const chapters: { title: string; url: string }[] = [];

    const chapterSelectors = [
        'ul.chapter-list li a',
        '.chapter-list a',
        '.list-chapter a',
        'ul.list-chapter li a',
        '.chapters a',
        '#chapters a',
    ];

    for (const selector of chapterSelectors) {
        const elements = $(selector);
        if (elements.length > 0) {
            elements.each((_, el) => {
                const $el = $(el);
                const href = $el.attr('href');
                const chapterTitle = $el.text().trim();

                if (href && chapterTitle) {
                    // Resolve relative URLs
                    const absoluteUrl = new URL(href, url).toString();
                    chapters.push({ title: chapterTitle, url: absoluteUrl });
                }
            });
            break;
        }
    }

    // If no chapters found, try to find any links that look like chapters
    if (chapters.length === 0) {
        $('a').each((_, el) => {
            const $el = $(el);
            const href = $el.attr('href') || '';
            const text = $el.text().trim();

            // Look for links containing chapter-related patterns
            if ((href.includes('chapter') || href.includes('chuong') || /ch[-_]?\d+/i.test(href)) && text) {
                const absoluteUrl = new URL(href, url).toString();
                if (!chapters.some(c => c.url === absoluteUrl)) {
                    chapters.push({ title: text, url: absoluteUrl });
                }
            }
        });
    }

    return { title, author, coverUrl, chapters };
}

export async function scrapeChapterContent(url: string): Promise<string> {
    const response = await axios.get(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
    });

    const $ = cheerio.load(response.data);

    // Remove unwanted elements
    $('script, style, nav, header, footer, .ads, .advertisement, .comments').remove();

    // Try common content selectors
    const contentSelectors = [
        '.chapter-content',
        '.content-chapter',
        '#chapter-content',
        '.novel-content',
        '.story-content',
        '#content',
        '.content',
        'article',
    ];

    for (const selector of contentSelectors) {
        const content = $(selector);
        if (content.length > 0 && content.text().trim().length > 500) {
            // Get text with preserved paragraphs
            let text = '';
            content.find('p, div, br').each((_, el) => {
                const $el = $(el);
                if (el.type === 'tag' && el.name === 'br') {
                    text += '\n';
                } else {
                    const paraText = $el.text().trim();
                    if (paraText) {
                        text += paraText + '\n\n';
                    }
                }
            });

            if (text.trim().length > 100) {
                return text.trim();
            }

            // Fallback to all text content
            return content.text().trim();
        }
    }

    // Last resort: get body text
    return $('body').text().trim().substring(0, 50000);
}
