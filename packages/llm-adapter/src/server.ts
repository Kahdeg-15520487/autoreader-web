import express from 'express';
import cors from 'cors';
import { queryOne } from '@autotranslateweb/shared';
import type { LLMProvider } from '@autotranslateweb/shared';
import { translateWithProvider, completeWithProvider } from './providers';

const app = express();
const PORT = process.env.LLM_ADAPTER_PORT || 3004;

app.use(cors());
app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'llm-adapter' });
});

// Translation endpoint
app.post('/api/translate', async (req, res) => {
    try {
        const { text, sourceLanguage, targetLanguage, context, providerId } = req.body;

        if (!text || !sourceLanguage || !targetLanguage) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: text, sourceLanguage, targetLanguage',
            });
        }

        // Get active provider or specified provider
        let provider: LLMProvider | null;

        if (providerId) {
            provider = await queryOne<LLMProvider>(`
        SELECT id, name, type, api_url as "apiUrl", api_key as "apiKey", model
        FROM llm_providers WHERE id = $1
      `, [providerId]);
        } else {
            provider = await queryOne<LLMProvider>(`
        SELECT id, name, type, api_url as "apiUrl", api_key as "apiKey", model
        FROM llm_providers WHERE is_active = true LIMIT 1
      `);
        }

        if (!provider) {
            return res.status(400).json({
                success: false,
                error: 'No LLM provider configured. Please add a provider in admin settings.',
            });
        }

        console.log(`Translating with provider: ${provider.name} (${provider.type})`);

        const translation = await translateWithProvider(
            provider,
            text,
            sourceLanguage,
            targetLanguage,
            context
        );

        res.json({
            success: true,
            data: {
                translation,
                provider: provider.name,
            },
        });
    } catch (error) {
        console.error('Translation error:', error);
        res.status(500).json({
            success: false,
            error: error instanceof Error ? error.message : 'Translation failed',
        });
    }
});

// Generic completion endpoint
app.post('/api/complete', async (req, res) => {
    try {
        const { systemPrompt, userPrompt, providerId } = req.body;

        if (!userPrompt) {
            return res.status(400).json({
                success: false,
                error: 'Missing required field: userPrompt',
            });
        }

        let provider: LLMProvider | null;

        if (providerId) {
            provider = await queryOne<LLMProvider>(`
        SELECT id, name, type, api_url as "apiUrl", api_key as "apiKey", model
        FROM llm_providers WHERE id = $1
      `, [providerId]);
        } else {
            provider = await queryOne<LLMProvider>(`
        SELECT id, name, type, api_url as "apiUrl", api_key as "apiKey", model
        FROM llm_providers WHERE is_active = true LIMIT 1
      `);
        }

        if (!provider) {
            return res.status(400).json({
                success: false,
                error: 'No LLM provider configured',
            });
        }

        const result = await completeWithProvider(provider, systemPrompt || '', userPrompt);

        res.json({
            success: true,
            data: { content: result },
        });
    } catch (error) {
        console.error('Completion error:', error);
        res.status(500).json({
            success: false,
            error: error instanceof Error ? error.message : 'Completion failed',
        });
    }
});

app.listen(PORT, () => {
    console.log(`LLM Adapter running on port ${PORT}`);
});
