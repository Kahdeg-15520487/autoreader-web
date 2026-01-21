import { Router } from 'express';
import { query, queryOne, createQueue, QUEUE_NAMES } from '@autotranslateweb/shared';
import type { Novel, ApiResponse } from '@autotranslateweb/shared';
import { v4 as uuidv4 } from 'uuid';

export const novelRoutes = Router();
const crawlQueue = createQueue(QUEUE_NAMES.CRAWL);

// Get all novels
novelRoutes.get('/', async (req, res) => {
    try {
        const novels = await query<Novel>(`
      SELECT id, url, title, author, source_language as "sourceLanguage", 
             target_language as "targetLanguage", cover_url as "coverUrl",
             created_at as "createdAt", updated_at as "updatedAt"
      FROM novels ORDER BY created_at DESC
    `);
        res.json({ success: true, data: novels } as ApiResponse<Novel[]>);
    } catch (error) {
        console.error('Error fetching novels:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch novels' });
    }
});

// Get single novel
novelRoutes.get('/:id', async (req, res) => {
    try {
        const novel = await queryOne<Novel>(`
      SELECT id, url, title, author, source_language as "sourceLanguage", 
             target_language as "targetLanguage", cover_url as "coverUrl",
             created_at as "createdAt", updated_at as "updatedAt"
      FROM novels WHERE id = $1
    `, [req.params.id]);

        if (!novel) {
            return res.status(404).json({ success: false, error: 'Novel not found' });
        }
        res.json({ success: true, data: novel } as ApiResponse<Novel>);
    } catch (error) {
        console.error('Error fetching novel:', error);
        res.status(500).json({ success: false, error: 'Failed to fetch novel' });
    }
});

// Create novel and start crawling
novelRoutes.post('/', async (req, res) => {
    try {
        const { url, sourceLanguage, targetLanguage } = req.body;

        if (!url || !sourceLanguage) {
            return res.status(400).json({ success: false, error: 'URL and source language required' });
        }

        const target = targetLanguage || process.env.DEFAULT_TARGET_LANG || 'en';

        // Check if novel already exists
        const existing = await queryOne<Novel>(`SELECT id FROM novels WHERE url = $1`, [url]);
        if (existing) {
            return res.json({ success: true, data: existing });
        }

        // Create novel with placeholder title (will be updated by crawler)
        const id = uuidv4();
        await query(`
      INSERT INTO novels (id, url, title, source_language, target_language)
      VALUES ($1, $2, $3, $4, $5)
    `, [id, url, 'Loading...', sourceLanguage, target]);

        // Queue crawl job
        await crawlQueue.add('crawl-novel', {
            novelId: id,
            url,
            type: 'index',
        });

        const novel = await queryOne<Novel>(`
      SELECT id, url, title, source_language as "sourceLanguage", 
             target_language as "targetLanguage"
      FROM novels WHERE id = $1
    `, [id]);

        res.status(201).json({ success: true, data: novel });
    } catch (error) {
        console.error('Error creating novel:', error);
        res.status(500).json({ success: false, error: 'Failed to create novel' });
    }
});

// Delete novel
novelRoutes.delete('/:id', async (req, res) => {
    try {
        await query(`DELETE FROM novels WHERE id = $1`, [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        console.error('Error deleting novel:', error);
        res.status(500).json({ success: false, error: 'Failed to delete novel' });
    }
});
