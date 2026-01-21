import express from 'express';
import cors from 'cors';
import { query, queryOne, createQueue, getRedis, QUEUE_NAMES } from '@autotranslateweb/shared';
import type { Settings, LLMProvider, Novel, Chapter } from '@autotranslateweb/shared';

const app = express();
const PORT = process.env.ADMIN_PORT || 3001;

app.use(cors());
app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'admin' });
});

// ============ Settings ============

app.get('/api/settings', async (req, res) => {
    try {
        const settings = await query<Settings>(`
      SELECT key, value, updated_at as "updatedAt" FROM settings
    `);
        res.json({ success: true, data: settings });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to fetch settings' });
    }
});

app.get('/api/settings/:key', async (req, res) => {
    try {
        const setting = await queryOne<Settings>(`
      SELECT key, value FROM settings WHERE key = $1
    `, [req.params.key]);

        if (!setting) {
            // Return default from env if not in DB
            const envValue = process.env[req.params.key.toUpperCase()];
            return res.json({ success: true, data: { key: req.params.key, value: envValue || null } });
        }
        res.json({ success: true, data: setting });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to fetch setting' });
    }
});

app.put('/api/settings/:key', async (req, res) => {
    try {
        const { value } = req.body;
        await query(`
      INSERT INTO settings (key, value, updated_at) 
      VALUES ($1, $2, NOW())
      ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()
    `, [req.params.key, value]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to update setting' });
    }
});

// ============ LLM Providers ============

app.get('/api/llm-providers', async (req, res) => {
    try {
        const providers = await query<LLMProvider>(`
      SELECT id, name, type, api_url as "apiUrl", model, is_active as "isActive",
             created_at as "createdAt", updated_at as "updatedAt"
      FROM llm_providers ORDER BY name
    `);
        res.json({ success: true, data: providers });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to fetch providers' });
    }
});

app.post('/api/llm-providers', async (req, res) => {
    try {
        const { name, type, apiUrl, apiKey, model } = req.body;
        const result = await query<{ id: string }>(`
      INSERT INTO llm_providers (name, type, api_url, api_key, model)
      VALUES ($1, $2, $3, $4, $5) RETURNING id
    `, [name, type, apiUrl, apiKey, model]);
        res.status(201).json({ success: true, data: { id: result[0].id } });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to create provider' });
    }
});

app.put('/api/llm-providers/:id', async (req, res) => {
    try {
        const { name, type, apiUrl, apiKey, model, isActive } = req.body;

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
        res.status(500).json({ success: false, error: 'Failed to update provider' });
    }
});

app.delete('/api/llm-providers/:id', async (req, res) => {
    try {
        await query(`DELETE FROM llm_providers WHERE id = $1`, [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to delete provider' });
    }
});

// ============ Job Management ============

app.get('/api/jobs/stats', async (req, res) => {
    try {
        const redis = getRedis();

        const stats = {
            crawl: {
                waiting: await redis.llen('bull:crawl:wait'),
                active: await redis.llen('bull:crawl:active'),
                completed: await redis.zcard('bull:crawl:completed'),
                failed: await redis.zcard('bull:crawl:failed'),
            },
            translate: {
                waiting: await redis.llen('bull:translate:wait'),
                active: await redis.llen('bull:translate:active'),
                completed: await redis.zcard('bull:translate:completed'),
                failed: await redis.zcard('bull:translate:failed'),
            },
        };

        res.json({ success: true, data: stats });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to fetch job stats' });
    }
});

app.get('/api/jobs/chapters', async (req, res) => {
    try {
        const { novelId, status } = req.query;

        let sql = `
      SELECT c.id, c.novel_id as "novelId", c.chapter_number as "chapterNumber",
             c.title, c.status, n.title as "novelTitle"
      FROM chapters c
      JOIN novels n ON c.novel_id = n.id
      WHERE 1=1
    `;
        const params: unknown[] = [];

        if (novelId) {
            params.push(novelId);
            sql += ` AND c.novel_id = $${params.length}`;
        }
        if (status) {
            params.push(status);
            sql += ` AND c.status = $${params.length}`;
        }

        sql += ` ORDER BY c.updated_at DESC LIMIT 100`;

        const chapters = await query(sql, params);
        res.json({ success: true, data: chapters });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to fetch chapters' });
    }
});

// Restart failed chapter
app.post('/api/jobs/chapters/:id/restart', async (req, res) => {
    try {
        const chapter = await queryOne<{ novelId: string; status: string; sourceUrl: string }>(`
      SELECT novel_id as "novelId", status, source_url as "sourceUrl"
      FROM chapters WHERE id = $1
    `, [req.params.id]);

        if (!chapter) {
            return res.status(404).json({ success: false, error: 'Chapter not found' });
        }

        // Reset status and re-queue based on current state
        if (chapter.status === 'error' || chapter.status === 'pending') {
            await query(`UPDATE chapters SET status = 'crawling' WHERE id = $1`, [req.params.id]);
            const crawlQueue = createQueue(QUEUE_NAMES.CRAWL);
            await crawlQueue.add('crawl-chapter', {
                novelId: chapter.novelId,
                chapterId: req.params.id,
                url: chapter.sourceUrl,
                type: 'chapter',
            });
        } else if (chapter.status === 'crawled') {
            await query(`UPDATE chapters SET status = 'translating' WHERE id = $1`, [req.params.id]);
            const translateQueue = createQueue(QUEUE_NAMES.TRANSLATE);
            const novel = await queryOne<{ sourceLanguage: string; targetLanguage: string }>(`
        SELECT source_language as "sourceLanguage", target_language as "targetLanguage"
        FROM novels WHERE id = $1
      `, [chapter.novelId]);

            if (novel) {
                await translateQueue.add('translate-chapter', {
                    chapterId: req.params.id,
                    novelId: chapter.novelId,
                    sourceLanguage: novel.sourceLanguage,
                    targetLanguage: novel.targetLanguage,
                });
            }
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to restart job' });
    }
});

// Retranslate chapter
app.post('/api/jobs/chapters/:id/retranslate', async (req, res) => {
    try {
        const chapter = await queryOne<{ novelId: string }>(`
      SELECT novel_id as "novelId" FROM chapters WHERE id = $1
    `, [req.params.id]);

        if (!chapter) {
            return res.status(404).json({ success: false, error: 'Chapter not found' });
        }

        await query(`
      UPDATE chapters SET translated_content = NULL, status = 'translating' WHERE id = $1
    `, [req.params.id]);

        const novel = await queryOne<{ sourceLanguage: string; targetLanguage: string }>(`
      SELECT source_language as "sourceLanguage", target_language as "targetLanguage"
      FROM novels WHERE id = $1
    `, [chapter.novelId]);

        if (novel) {
            const translateQueue = createQueue(QUEUE_NAMES.TRANSLATE);
            await translateQueue.add('translate-chapter', {
                chapterId: req.params.id,
                novelId: chapter.novelId,
                sourceLanguage: novel.sourceLanguage,
                targetLanguage: novel.targetLanguage,
            });
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, error: 'Failed to retranslate' });
    }
});

app.listen(PORT, () => {
    console.log(`Admin service running on port ${PORT}`);
});
