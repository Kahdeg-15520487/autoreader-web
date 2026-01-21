import { createWorker, createQueue, QUEUE_NAMES, query } from '@autotranslateweb/shared';
import axios from 'axios';
import { fetchPageHtml, extractChapterLinks, truncateHtml, closeBrowser } from './browser';
import {
    BOOK_PAGE_SYSTEM_PROMPT,
    CHAPTER_PAGE_SYSTEM_PROMPT,
    BookPageBlueprint,
    ChapterPageBlueprint
} from './prompts';

interface ScoutJobData {
    novelId: string;
    url: string;
    sourceLanguage: string;
    targetLanguage: string;
}

const LLM_ADAPTER_URL = process.env.LLM_ADAPTER_URL || 'http://localhost:3004';

console.log('Scout worker starting...');

const crawlQueue = createQueue(QUEUE_NAMES.CRAWL);

const worker = createWorker<ScoutJobData, void>(
    QUEUE_NAMES.SCOUT,
    async (job) => {
        const { novelId, url, sourceLanguage, targetLanguage } = job.data;
        console.log(`Scouting novel ${novelId}: ${url}`);

        try {
            // Check if domain already has a blueprint
            const domain = new URL(url).hostname;
            const existingBlueprint = await query<any>(`
                SELECT chapter_css_selector, content_selector, next_button_selector, 
                       trigger_selector, list_type, wait_strategy
                FROM novels 
                WHERE url LIKE $1 AND blueprint_version > 0 
                LIMIT 1
            `, [`%${domain}%`]);

            let blueprint: BookPageBlueprint;
            let contentSelector: string;

            if (existingBlueprint[0]?.chapter_css_selector) {
                console.log(`Reusing blueprint from existing novel on ${domain}`);
                blueprint = {
                    listType: existingBlueprint[0].list_type || 'SIMPLE',
                    chapterCssSelector: existingBlueprint[0].chapter_css_selector,
                    nextButtonSelector: existingBlueprint[0].next_button_selector,
                    triggerSelector: existingBlueprint[0].trigger_selector,
                    waitStrategy: existingBlueprint[0].wait_strategy || 'NETWORK',
                };
                contentSelector = existingBlueprint[0].content_selector || '';
            } else {
                console.log(`Analyzing new domain: ${domain}`);

                // Step 1: Analyze book page
                console.log('Step 1: Fetching and analyzing book page...');
                const bookHtml = await fetchPageHtml(url);
                blueprint = await analyzeBookPage(bookHtml);
                console.log(`Detected listType: ${blueprint.listType}, selector: ${blueprint.chapterCssSelector}`);

                // Step 2: Get first chapter URL and analyze
                console.log('Step 2: Finding first chapter for content analysis...');
                const chapters = await extractChapterLinks(
                    url,
                    blueprint.chapterCssSelector,
                    blueprint.nextButtonSelector,
                    1 // Just first page for now
                );

                if (chapters.length > 0) {
                    const firstChapterUrl = chapters[0].url;
                    console.log(`Analyzing first chapter: ${firstChapterUrl}`);
                    const chapterHtml = await fetchPageHtml(firstChapterUrl);
                    const chapterBlueprint = await analyzeChapterPage(chapterHtml);
                    contentSelector = chapterBlueprint.contentSelector;
                    console.log(`Content selector: ${contentSelector}`);
                } else {
                    console.log('No chapters found, using default content selector');
                    contentSelector = '.chapter-content, .content, article';
                }
            }

            // Save blueprint to novel
            await query(`
                UPDATE novels SET
                    list_type = $2,
                    chapter_css_selector = $3,
                    content_selector = $4,
                    next_button_selector = $5,
                    trigger_selector = $6,
                    wait_strategy = $7,
                    blueprint_version = 1,
                    updated_at = NOW()
                WHERE id = $1
            `, [
                novelId,
                blueprint.listType,
                blueprint.chapterCssSelector,
                contentSelector,
                blueprint.nextButtonSelector,
                blueprint.triggerSelector,
                blueprint.waitStrategy,
            ]);

            console.log(`Blueprint saved for novel ${novelId}`);

            // Queue crawl job
            await crawlQueue.add('index', {
                novelId,
                url,
                type: 'index',
                sourceLanguage,
                targetLanguage,
            });

            console.log(`Crawl job queued for novel ${novelId}`);
        } catch (error) {
            console.error(`Scout failed for novel ${novelId}:`, error);
            throw error;
        }
    },
    1 // Single concurrency - one browser at a time
);

/**
 * Call LLM to analyze book page HTML and extract chapter list selectors.
 */
async function analyzeBookPage(html: string): Promise<BookPageBlueprint> {
    const truncatedHtml = truncateHtml(html, 15000);

    const response = await axios.post(`${LLM_ADAPTER_URL}/api/complete`, {
        systemPrompt: BOOK_PAGE_SYSTEM_PROMPT,
        userPrompt: `Analyze this HTML and return a JSON blueprint:\n\n${truncatedHtml}`,
        maxTokens: 500,
        temperature: 0.1,
        jsonMode: true,
    });

    if (!response.data.success) {
        throw new Error(response.data.error || 'LLM analysis failed');
    }

    const content = response.data.data.content;
    return parseBlueprint(content);
}

/**
 * Call LLM to analyze chapter page HTML and extract content selector.
 */
async function analyzeChapterPage(html: string): Promise<ChapterPageBlueprint> {
    const truncatedHtml = truncateHtml(html, 15000);

    const response = await axios.post(`${LLM_ADAPTER_URL}/api/complete`, {
        systemPrompt: CHAPTER_PAGE_SYSTEM_PROMPT,
        userPrompt: `Analyze this chapter page HTML and find the content selector:\n\n${truncatedHtml}`,
        maxTokens: 200,
        temperature: 0.1,
        jsonMode: true,
    });

    if (!response.data.success) {
        throw new Error(response.data.error || 'LLM content analysis failed');
    }

    const content = response.data.data.content;
    return JSON.parse(cleanJsonResponse(content));
}

/**
 * Parse and validate LLM blueprint response.
 */
function parseBlueprint(response: string): BookPageBlueprint {
    const jsonStr = cleanJsonResponse(response);
    const parsed = JSON.parse(jsonStr);

    return {
        listType: ['SIMPLE', 'PAGINATED', 'LOAD_MORE', 'EXPANDABLE_TOGGLE'].includes(parsed.listType?.toUpperCase())
            ? parsed.listType.toUpperCase()
            : 'SIMPLE',
        chapterCssSelector: parsed.chapterCssSelector || '.chapter-list a',
        nextButtonSelector: parsed.nextButtonSelector || null,
        triggerSelector: parsed.triggerSelector || null,
        waitStrategy: ['NETWORK', 'MUTATION', 'TIMEOUT'].includes(parsed.waitStrategy?.toUpperCase())
            ? parsed.waitStrategy.toUpperCase()
            : 'NETWORK',
    };
}

/**
 * Clean up JSON response from LLM (remove markdown, trim).
 */
function cleanJsonResponse(response: string): string {
    return response
        .trim()
        .replace(/^```json\n?/, '')
        .replace(/^```\n?/, '')
        .replace(/\n?```$/, '')
        .trim();
}

worker.on('completed', (job) => {
    console.log(`Scout job ${job.id} completed`);
});

worker.on('failed', (job, err) => {
    console.error(`Scout job ${job?.id} failed:`, err.message);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    console.log('Closing browser...');
    await closeBrowser();
    process.exit(0);
});

console.log('Scout worker ready');
