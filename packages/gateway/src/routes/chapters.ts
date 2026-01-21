import { Router } from 'express';
import { query, queryOne, createQueue, QUEUE_NAMES } from '@autotranslateweb/shared';
import type { Chapter, ApiResponse } from '@autotranslateweb/shared';

export const chapterRoutes = Router();
const translateQueue = createQueue(QUEUE_NAMES.TRANSLATE);

// Get chapters for a novel
chapterRoutes.get('/novel/:novelId', async (req, res) => {
    try {
        const chapters = await query<Chapter>(`
      SELECT id, novel_id as "novelId", chapter_number as "chapterNumber",
             title, source_url as "sourceUrl", status,
             created_at as "createdAt", updated_at as "updatedAt"
      FROM chapters 
      WHERE novel_id = $1 
      ORDER BY chapter_number ASC
    `, [req.params.novelId]);
        res.json({ success: true, data: chapters } as ApiResponse<Chapter[]>);
    } catch (error) {
        console.error('Error fetching chapters:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch chapters' });
    }
});

// Get single chapter with content
chapterRoutes.get('/:id', async (req, res) => {
    try {
        const chapter = await queryOne<Chapter>(`
      SELECT id, novel_id as "novelId", chapter_number as "chapterNumber",
             title, source_url as "sourceUrl", original_content as "originalContent",
             translated_content as "translatedContent", status,
             created_at as "createdAt", updated_at as "updatedAt"
      FROM chapters WHERE id = $1
    `, [req.params.id]);

        if (!chapter) {
            return res.status(404).json({ success: false, error: 'Chapter not found' });
        }
        res.json({ success: true, data: chapter } as ApiResponse<Chapter>);
    } catch (error) {
        console.error('Error fetching chapter:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch chapter' });
    }
});

// Trigger translation for a chapter
chapterRoutes.post('/:id/translate', async (req, res) => {
    try {
        const chapter = await queryOne<Chapter & { sourceLanguage: string; targetLanguage: string }>(`
      SELECT c.id, c.novel_id as "novelId", c.original_content as "originalContent",
             n.source_language as "sourceLanguage", n.target_language as "targetLanguage"
      FROM chapters c
      JOIN novels n ON c.novel_id = n.id
      WHERE c.id = $1
    `, [req.params.id]);

        if (!chapter) {
            return res.status(404).json({ success: false, error: 'Chapter not found' });
        }

        if (!chapter.originalContent) {
            return res.status(400).json({ success: false, error: 'Chapter has no content to translate' });
        }

        // Update status and queue translation
        await query(`UPDATE chapters SET status = 'translating' WHERE id = $1`, [req.params.id]);

        await translateQueue.add('translate-chapter', {
            chapterId: chapter.id,
            novelId: chapter.novelId,
            sourceLanguage: chapter.sourceLanguage,
            targetLanguage: chapter.targetLanguage,
        });

        res.json({ success: true, message: 'Translation queued' });
    } catch (error) {
        console.error('Error queueing translation:', error);
        res.status(500).json({ success: false, error: 'Failed to queue translation' });
    }
});

// Retranslate a chapter
chapterRoutes.post('/:id/retranslate', async (req, res) => {
    try {
        await query(`UPDATE chapters SET translated_content = NULL, status = 'crawled' WHERE id = $1`, [req.params.id]);

        // Then trigger translation
        const chapter = await queryOne<{ novelId: string; sourceLanguage: string; targetLanguage: string }>(`
      SELECT c.novel_id as "novelId", n.source_language as "sourceLanguage", n.target_language as "targetLanguage"
      FROM chapters c JOIN novels n ON c.novel_id = n.id WHERE c.id = $1
    `, [req.params.id]);

        if (chapter) {
            await query(`UPDATE chapters SET status = 'translating' WHERE id = $1`, [req.params.id]);
            await translateQueue.add('translate-chapter', {
                chapterId: req.params.id,
                novelId: chapter.novelId,
                sourceLanguage: chapter.sourceLanguage,
                targetLanguage: chapter.targetLanguage,
            });
        }

        res.json({ success: true, message: 'Retranslation queued' });
    } catch (error) {
        console.error('Error retranslating:', error);
        res.status(500).json({ success: false, error: 'Failed to retranslate' });
    }
});
