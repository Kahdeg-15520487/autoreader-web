import { Router } from 'express';
import { query, queryOne, getRedis } from '@autotranslateweb/shared';
import type { Settings, LLMProvider } from '@autotranslateweb/shared';

export const adminRoutes = Router();

// JWT auth is handled at server.ts level via checkJwt middleware

// Get all settings
adminRoutes.get('/settings', async (req, res) => {
    try {
        const settings = await query<Settings>(`
      SELECT key, value, updated_at as "updatedAt" FROM settings
    `);
        res.json({ success: true, data: settings });
    } catch (error) {
        console.error('Error fetching settings:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch settings' });
    }
});

// Update setting
adminRoutes.put('/settings/:key', async (req, res) => {
    try {
        const { value } = req.body;
        await query(`
      INSERT INTO settings (key, value, updated_at) 
      VALUES ($1, $2, NOW())
      ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()
    `, [req.params.key, value]);
        res.json({ success: true });
    } catch (error) {
        console.error('Error updating setting:', error);
        res.status(500).json({ success: false, error: 'Failed to update setting' });
    }
});

// Get LLM providers
adminRoutes.get('/llm-providers', async (req, res) => {
    try {
        const providers = await query<LLMProvider>(`
      SELECT id, name, type, api_url as "apiUrl", model, is_active as "isActive",
             created_at as "createdAt", updated_at as "updatedAt"
      FROM llm_providers ORDER BY name
    `);
        res.json({ success: true, data: providers });
    } catch (error) {
        console.error('Error fetching LLM providers:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch LLM providers' });
    }
});

// Create LLM provider
adminRoutes.post('/llm-providers', async (req, res) => {
    try {
        const { name, type, apiUrl, apiKey, model } = req.body;
        const result = await query<{ id: string }>(`
      INSERT INTO llm_providers (name, type, api_url, api_key, model)
      VALUES ($1, $2, $3, $4, $5) RETURNING id
    `, [name, type, apiUrl, apiKey, model]);
        res.status(201).json({ success: true, data: { id: result[0].id } });
    } catch (error) {
        console.error('Error creating LLM provider:', error);
        res.status(500).json({ success: false, error: 'Failed to create LLM provider' });
    }
});

// Update LLM provider
adminRoutes.put('/llm-providers/:id', async (req, res) => {
    try {
        const { name, type, apiUrl, apiKey, model, isActive } = req.body;

        // If setting as active, deactivate others first
        if (isActive) {
            await query(`UPDATE llm_providers SET is_active = false`);
        }

        await query(`
      UPDATE llm_providers SET 
        name = COALESCE($2, name),
        type = COALESCE($3, type),
        api_url = COALESCE($4, api_url),
        api_key = COALESCE($5, api_key),
        model = COALESCE($6, model),
        is_active = COALESCE($7, is_active),
        updated_at = NOW()
      WHERE id = $1
    `, [req.params.id, name, type, apiUrl, apiKey, model, isActive]);
        res.json({ success: true });
    } catch (error) {
        console.error('Error updating LLM provider:', error);
        res.status(500).json({ success: false, error: 'Failed to update LLM provider' });
    }
});

// Delete LLM provider
adminRoutes.delete('/llm-providers/:id', async (req, res) => {
    try {
        await query(`DELETE FROM llm_providers WHERE id = $1`, [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        console.error('Error deleting LLM provider:', error);
        res.status(500).json({ success: false, error: 'Failed to delete LLM provider' });
    }
});

// Get job queue stats
adminRoutes.get('/jobs/stats', async (req, res) => {
    try {
        const redis = getRedis();
        const crawlWaiting = await redis.llen('bull:crawl:wait');
        const crawlActive = await redis.llen('bull:crawl:active');
        const translateWaiting = await redis.llen('bull:translate:wait');
        const translateActive = await redis.llen('bull:translate:active');

        res.json({
            success: true,
            data: {
                crawl: { waiting: crawlWaiting, active: crawlActive },
                translate: { waiting: translateWaiting, active: translateActive },
            },
        });
    } catch (error) {
        console.error('Error fetching job stats:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch job stats' });
    }
});

// Get chapter jobs list
adminRoutes.get('/jobs/chapters', async (req, res) => {
    try {
        const { status } = req.query;

        let sql = `
            SELECT c.id, c.title, c.chapter_number as "chapterNumber", c.status,
                   n.title as "novelTitle"
            FROM chapters c
            JOIN novels n ON c.novel_id = n.id
        `;
        const params: any[] = [];

        if (status) {
            sql += ` WHERE c.status = $1`;
            params.push(status);
        }

        sql += ` ORDER BY c.updated_at DESC LIMIT 100`;

        const chapters = await query(sql, params);
        res.json({ success: true, data: chapters });
    } catch (error) {
        console.error('Error fetching chapter jobs:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch chapter jobs' });
    }
});

// Restart a chapter job
adminRoutes.post('/jobs/chapters/:id/restart', async (req, res) => {
    try {
        const { id } = req.params;
        const chapter = await queryOne<any>(`
            SELECT id, status, novel_id FROM chapters WHERE id = $1
        `, [id]);

        if (!chapter) {
            return res.status(404).json({ success: false, error: 'Chapter not found' });
        }

        // Reset status and re-queue
        await query(`UPDATE chapters SET status = 'pending', updated_at = NOW() WHERE id = $1`, [id]);

        // Add to crawl queue
        const { createQueue, QUEUE_NAMES } = await import('@autotranslateweb/shared');
        const crawlQueue = createQueue(QUEUE_NAMES.CRAWL);
        await crawlQueue.add('chapter', {
            novelId: chapter.novel_id,
            chapterId: id,
            type: 'chapter',
        });

        res.json({ success: true });
    } catch (error) {
        console.error('Error restarting chapter job:', error);
        res.status(500).json({ success: false, error: 'Failed to restart job' });
    }
});

// Retranslate a chapter
adminRoutes.post('/jobs/chapters/:id/retranslate', async (req, res) => {
    try {
        const { id } = req.params;

        // Clear translated content and re-queue
        await query(`
            UPDATE chapters 
            SET translated_content = NULL, status = 'crawled', updated_at = NOW() 
            WHERE id = $1
        `, [id]);

        // Add to translate queue
        const { createQueue, QUEUE_NAMES } = await import('@autotranslateweb/shared');
        const translateQueue = createQueue(QUEUE_NAMES.TRANSLATE);
        await translateQueue.add('translate', { chapterId: id });

        res.json({ success: true });
    } catch (error) {
        console.error('Error retranslating chapter:', error);
        res.status(500).json({ success: false, error: 'Failed to retranslate' });
    }
});
