import { createWorker, QUEUE_NAMES, query } from '@autotranslateweb/shared';
import axios from 'axios';

interface TranslateJobData {
    chapterId: string;
    novelId: string;
    sourceLanguage: string;
    targetLanguage: string;
}

const LLM_ADAPTER_URL = process.env.LLM_ADAPTER_URL || 'http://localhost:3004';

console.log('Translator worker starting...');

const worker = createWorker<TranslateJobData, void>(
    QUEUE_NAMES.TRANSLATE,
    async (job) => {
        const { chapterId, novelId, sourceLanguage, targetLanguage } = job.data;
        console.log(`Processing translation for chapter ${chapterId}`);

        try {
            // Get chapter content
            const chapters = await query<{ originalContent: string; title: string }>(`
        SELECT original_content as "originalContent", title
        FROM chapters WHERE id = $1
      `, [chapterId]);

            if (!chapters[0]?.originalContent) {
                throw new Error('No content to translate');
            }

            const { originalContent, title } = chapters[0];

            // Split content into chunks if too long (max ~4000 chars per chunk)
            const chunks = splitIntoChunks(originalContent, 4000);
            const translatedChunks: string[] = [];

            for (let i = 0; i < chunks.length; i++) {
                console.log(`Translating chunk ${i + 1}/${chunks.length} for chapter ${chapterId}`);

                const response = await axios.post(`${LLM_ADAPTER_URL}/api/translate`, {
                    text: chunks[i],
                    sourceLanguage,
                    targetLanguage,
                    context: `This is part of a novel chapter titled "${title}".`,
                });

                if (response.data.success && response.data.data?.translation) {
                    translatedChunks.push(response.data.data.translation);
                } else {
                    throw new Error(response.data.error || 'Translation failed');
                }

                // Small delay between chunks to avoid rate limiting
                if (i < chunks.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
            }

            const translatedContent = translatedChunks.join('\n\n');

            // Update chapter with translation
            await query(`
        UPDATE chapters SET 
          translated_content = $2,
          status = 'translated',
          updated_at = NOW()
        WHERE id = $1
      `, [chapterId, translatedContent]);

            console.log(`Chapter ${chapterId} translated successfully`);
        } catch (error) {
            console.error(`Translation failed for chapter ${chapterId}:`, error);

            await query(`UPDATE chapters SET status = 'error' WHERE id = $1`, [chapterId]);

            throw error;
        }
    },
    1 // Concurrency - keep low to avoid rate limits
);

function splitIntoChunks(text: string, maxLength: number): string[] {
    const chunks: string[] = [];
    const paragraphs = text.split(/\n\n+/);
    let currentChunk = '';

    for (const paragraph of paragraphs) {
        if (currentChunk.length + paragraph.length > maxLength && currentChunk.length > 0) {
            chunks.push(currentChunk.trim());
            currentChunk = '';
        }
        currentChunk += paragraph + '\n\n';
    }

    if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
    }

    return chunks.length > 0 ? chunks : [text];
}

worker.on('completed', (job) => {
    console.log(`Translation job ${job.id} completed`);
});

worker.on('failed', (job, err) => {
    console.error(`Translation job ${job?.id} failed:`, err.message);
});

console.log('Translator worker ready');
