import { createWorker, QUEUE_NAMES, createQueue, query } from '@autotranslateweb/shared';
import { scrapeNovelIndex, scrapeChapterContent } from './scraper';

interface CrawlJobData {
    novelId: string;
    chapterId?: string;
    url: string;
    type: 'index' | 'chapter';
}

const translateQueue = createQueue(QUEUE_NAMES.TRANSLATE);

console.log('Crawler worker starting...');

const worker = createWorker<CrawlJobData, void>(
    QUEUE_NAMES.CRAWL,
    async (job) => {
        const { novelId, chapterId, url, type } = job.data;
        console.log(`Processing crawl job: ${type} for ${url}`);

        try {
            if (type === 'index') {
                // Scrape novel index page to get title and chapter list
                const novelData = await scrapeNovelIndex(url);

                // Update novel with scraped data
                await query(`
          UPDATE novels SET 
            title = $2, 
            author = $3, 
            cover_url = $4,
            updated_at = NOW()
          WHERE id = $1
        `, [novelId, novelData.title, novelData.author, novelData.coverUrl]);

                // Get novel's target language for auto-translation
                const novel = await query<{ targetLanguage: string }>(`
          SELECT target_language as "targetLanguage" FROM novels WHERE id = $1
        `, [novelId]);
                const targetLanguage = novel[0]?.targetLanguage || 'en';

                // Create chapter records and queue chapter crawls
                for (let i = 0; i < novelData.chapters.length; i++) {
                    const chapter = novelData.chapters[i];
                    const result = await query<{ id: string }>(`
            INSERT INTO chapters (novel_id, chapter_number, title, source_url, status)
            VALUES ($1, $2, $3, $4, 'crawling')
            ON CONFLICT (novel_id, chapter_number) DO UPDATE SET title = $3
            RETURNING id
          `, [novelId, i + 1, chapter.title, chapter.url]);

                    // Queue chapter content crawl
                    const crawlQueue = createQueue(QUEUE_NAMES.CRAWL);
                    await crawlQueue.add('crawl-chapter', {
                        novelId,
                        chapterId: result[0].id,
                        url: chapter.url,
                        type: 'chapter',
                    }, {
                        delay: i * 1000, // Stagger requests to avoid rate limiting
                    });
                }

                console.log(`Queued ${novelData.chapters.length} chapters for crawling`);
            } else if (type === 'chapter' && chapterId) {
                // Scrape chapter content
                const content = await scrapeChapterContent(url);

                // Update chapter with content
                await query(`
          UPDATE chapters SET 
            original_content = $2,
            status = 'crawled',
            updated_at = NOW()
          WHERE id = $1
        `, [chapterId, content]);

                // Get novel info for translation
                const chapter = await query<{ novelId: string; sourceLanguage: string; targetLanguage: string }>(`
          SELECT c.novel_id as "novelId", n.source_language as "sourceLanguage", n.target_language as "targetLanguage"
          FROM chapters c JOIN novels n ON c.novel_id = n.id WHERE c.id = $1
        `, [chapterId]);

                if (chapter[0]) {
                    // Queue for translation
                    await query(`UPDATE chapters SET status = 'translating' WHERE id = $1`, [chapterId]);
                    await translateQueue.add('translate-chapter', {
                        chapterId,
                        novelId: chapter[0].novelId,
                        sourceLanguage: chapter[0].sourceLanguage,
                        targetLanguage: chapter[0].targetLanguage,
                    });
                }

                console.log(`Chapter ${chapterId} crawled and queued for translation`);
            }
        } catch (error) {
            console.error(`Crawl job failed:`, error);

            // Update status to error
            if (chapterId) {
                await query(`UPDATE chapters SET status = 'error' WHERE id = $1`, [chapterId]);
            }

            throw error;
        }
    },
    2 // Concurrency
);

worker.on('completed', (job) => {
    console.log(`Job ${job.id} completed`);
});

worker.on('failed', (job, err) => {
    console.error(`Job ${job?.id} failed:`, err.message);
});

console.log('Crawler worker ready');
