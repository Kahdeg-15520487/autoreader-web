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

/**
 * Build system prompt based on whether it's translation or editor mode.
 */
function buildSystemPrompt(
    sourceLanguage: string,
    targetLanguage: string,
    context?: string
): string {
    const isEditorMode = sourceLanguage.toLowerCase() === targetLanguage.toLowerCase();

    if (isEditorMode) {
        // Editor/Grammar fix mode
        return `You are a professional fiction editor. Your task is to clean up and improve the readability of the provided text.

Instructions:
1. Fix grammar, spelling, and punctuation errors
2. Fix gender consistency issues (he/she confusion common in machine translations)
3. Fix name consistency (use consistent romanization/spelling of character names)
4. Preserve all paragraph breaks
5. Do NOT change the meaning or plot
6. Do NOT summarize or shorten the text
7. Keep all narrative details and dialogue
8. Output ONLY the cleaned text, no explanations

${context ? `Context: ${context}` : ''}

Output the improved text:`;
    } else {
        // Translation mode
        return `You are a professional fiction translator and editor. Your task is to translate the provided text from ${sourceLanguage} to ${targetLanguage}.

IMPORTANT: You MUST output the translation in ${targetLanguage}. Do NOT output in English or any other language.

Source Language: ${sourceLanguage}
Target Language: ${targetLanguage}

Instructions:
1. Translate the text accurately while maintaining the author's style and tone
2. Preserve the flow and readability - it should read naturally in ${targetLanguage}
3. Fix gender consistency issues (he/she errors common in MTL)
4. Keep character names consistent (you may provide romanization in parentheses on first mention)
5. Preserve all paragraph breaks
6. Do NOT summarize or shorten the text
7. Keep all narrative details, descriptions, and dialogue
8. Output ONLY the translated text in ${targetLanguage}, no explanations or notes

${context ? `Context: ${context}` : ''}

Translate the following text to ${targetLanguage}:`;
    }
}

const worker = createWorker<TranslateJobData, void>(
    QUEUE_NAMES.TRANSLATE,
    async (job) => {
        const { chapterId, sourceLanguage, targetLanguage } = job.data;
        console.log(`Processing translation for chapter ${chapterId}`);

        try {
            // Update status to translating
            await query(`UPDATE chapters SET status = 'translating', updated_at = NOW() WHERE id = $1`, [chapterId]);

            // Get chapter content
            const chapters = await query<{ originalContent: string; title: string }>(`
                SELECT original_content as "originalContent", title
                FROM chapters WHERE id = $1
            `, [chapterId]);

            if (!chapters[0]?.originalContent) {
                throw new Error('No content to translate');
            }

            const { originalContent, title } = chapters[0];
            const context = `This is part of a novel chapter titled "${title}".`;

            // Load chunk size from settings (fallback to 4000)
            const chunkSizeSetting = await query<{ value: string }>(`
                SELECT value FROM settings WHERE key = 'translation_chunk_size'
            `);
            const chunkSize = parseInt(chunkSizeSetting[0]?.value || '4000', 10);

            // Split content into chunks
            const chunks = splitIntoChunks(originalContent, chunkSize);
            const translatedChunks: string[] = [];

            for (let i = 0; i < chunks.length; i++) {
                console.log(`Translating chunk ${i + 1}/${chunks.length} for chapter ${chapterId}`);

                const systemPrompt = buildSystemPrompt(sourceLanguage, targetLanguage, context);

                const response = await axios.post(`${LLM_ADAPTER_URL}/api/complete`, {
                    systemPrompt,
                    userPrompt: chunks[i],
                });

                if (response.data.success && response.data.data?.content) {
                    translatedChunks.push(response.data.data.content);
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

            await query(`UPDATE chapters SET status = 'error', updated_at = NOW() WHERE id = $1`, [chapterId]);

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
