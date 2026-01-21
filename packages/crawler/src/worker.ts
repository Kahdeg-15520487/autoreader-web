import { createWorker, QUEUE_NAMES, createQueue, query } from '@autotranslateweb/shared';
import { scrapeNovelWithBlueprint, scrapeChapterWithBlueprint, closeBrowser } from './scraper';

interface CrawlJobData {
    novelId: string;
    chapterId?: string;
    url: string;
    type: 'index' | 'chapter';
    sourceLanguage?: string;
    targetLanguage?: string;
}

interface NovelBlueprint {
    chapterCssSelector: string;
    contentSelector: string;
    nextButtonSelector: string | null;
    listType: string;
    sourceLanguage: string;
    targetLanguage: string;
}

const translateQueue = createQueue(QUEUE_NAMES.TRANSLATE);
const CRAWL_DELAY_MS = parseInt(process.env.CRAWL_DELAY_MS || '3000');

console.log('Crawler worker starting...');

const worker = createWorker<CrawlJobData, void>(
    QUEUE_NAMES.CRAWL,
    async (job) => {
        const { novelId, chapterId, url, type } = job.data;
        console.log(`Processing crawl job: ${type} for ${url}`);

        try {
            // Get novel's blueprint from database
            const novels = await query<NovelBlueprint>(`
                SELECT 
                    chapter_css_selector as "chapterCssSelector",
                    content_selector as "contentSelector",
                    next_button_selector as "nextButtonSelector",
                    list_type as "listType",
                    source_language as "sourceLanguage",
                    target_language as "targetLanguage"
                FROM novels WHERE id = $1
            `, [novelId]);

            const blueprint = novels[0];
            if (!blueprint?.chapterCssSelector) {
                throw new Error('Novel blueprint not found - run scout first');
            }

            if (type === 'index') {
                // Scrape novel index page using blueprint selectors
                const novelData = await scrapeNovelWithBlueprint(
                    url,
                    blueprint.chapterCssSelector,
                    blueprint.nextButtonSelector,
                    blueprint.listType
                );

                // Update novel with scraped metadata
                await query(`
                    UPDATE novels SET 
                        title = $2, 
                        author = $3, 
                        cover_url = $4,
                        updated_at = NOW()
                    WHERE id = $1
                `, [novelId, novelData.title, novelData.author, novelData.coverUrl]);

                // Create chapter records and queue chapter crawls
                const crawlQueue = createQueue(QUEUE_NAMES.CRAWL);

                for (let i = 0; i < novelData.chapters.length; i++) {
                    const chapter = novelData.chapters[i];
                    const result = await query<{ id: string }>(`
                        INSERT INTO chapters (novel_id, chapter_number, title, source_url, status)
                        VALUES ($1, $2, $3, $4, 'pending')
                        ON CONFLICT (novel_id, chapter_number) DO UPDATE SET title = $3
                        RETURNING id
                    `, [novelId, i + 1, chapter.title, chapter.url]);

                    // Queue chapter content crawl with delay for rate limiting
                    await crawlQueue.add('crawl-chapter', {
                        novelId,
                        chapterId: result[0].id,
                        url: chapter.url,
                        type: 'chapter',
                    }, {
                        delay: i * CRAWL_DELAY_MS, // Stagger requests
                    });
                }

                console.log(`Queued ${novelData.chapters.length} chapters for crawling`);

            } else if (type === 'chapter' && chapterId) {
                // Update status
                await query(`UPDATE chapters SET status = 'crawling', updated_at = NOW() WHERE id = $1`, [chapterId]);

                // Scrape chapter content using blueprint selector
                const content = await scrapeChapterWithBlueprint(
                    url,
                    blueprint.contentSelector || '.chapter-content'
                );

                // Update chapter with content
                await query(`
                    UPDATE chapters SET 
                        original_content = $2,
                        status = 'crawled',
                        updated_at = NOW()
                    WHERE id = $1
                `, [chapterId, content]);

                // Queue for translation
                await translateQueue.add('translate-chapter', {
                    chapterId,
                    novelId,
                    sourceLanguage: blueprint.sourceLanguage,
                    targetLanguage: blueprint.targetLanguage,
                });

                console.log(`Chapter ${chapterId} crawled and queued for translation`);
            }
        } catch (error) {
            console.error(`Crawl job failed:`, error);

            // Update status to error
            if (chapterId) {
                await query(`UPDATE chapters SET status = 'error', updated_at = NOW() WHERE id = $1`, [chapterId]);
            }

            throw error;
        }
    },
    1 // Single concurrency to respect rate limits
);

worker.on('completed', (job) => {
    console.log(`Job ${job.id} completed`);
});

worker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed:`, err.message);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    console.log('Closing browser...');
    await closeBrowser();
    process.exit(0);
});

console.log('Crawler worker ready');
