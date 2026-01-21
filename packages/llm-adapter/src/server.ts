import express from 'express';
import cors from 'cors';
import { queryOne } from '@autotranslateweb/shared';
import type { LLMProvider } from '@autotranslateweb/shared';
import { completeWithProvider } from './providers';

const app = express();
const PORT = process.env.LLM_ADAPTER_PORT || 3004;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'llm-adapter' });
});

/**
 * Generic LLM completion endpoint.
 * All business logic (prompts, modes) should be in calling services.
 */
app.post('/api/complete', async (req, res) => {
    try {
        const {
            systemPrompt,
            userPrompt,
            providerId,
            maxTokens,
            temperature,
            jsonMode
        } = req.body;

        if (!userPrompt) {
            return res.status(400).json({
                success: false,
                error: 'Missing required field: userPrompt',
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

        console.log(`Completing with provider: ${provider.name} (${provider.type})`);

        const result = await completeWithProvider(
            provider,
            systemPrompt || '',
            userPrompt,
            { maxTokens, temperature, jsonMode }
        );

        res.json({
            success: true,
            data: {
                content: result,
                provider: provider.name,
            },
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
