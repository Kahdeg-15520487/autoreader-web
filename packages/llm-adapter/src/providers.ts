import axios from 'axios';
import type { LLMProvider } from '@autotranslateweb/shared';

/**
 * Generic LLM completion - no business logic, just API calls.
 */
export async function completeWithProvider(
    provider: LLMProvider,
    systemPrompt: string,
    userPrompt: string,
    options?: { maxTokens?: number; temperature?: number; jsonMode?: boolean }
): Promise<string> {
    const { maxTokens = 8000, temperature = 0.3, jsonMode = false } = options || {};

    switch (provider.type) {
        case 'openai':
        case 'deepseek':
        case 'local':
            return callOpenAICompatible(provider, systemPrompt, userPrompt, { maxTokens, temperature, jsonMode });
        case 'anthropic':
            return callAnthropic(provider, systemPrompt, userPrompt, { maxTokens, temperature });
        default:
            throw new Error(`Unsupported provider type: ${provider.type}`);
    }
}

async function callOpenAICompatible(
    provider: LLMProvider,
    systemPrompt: string,
    userPrompt: string,
    options: { maxTokens: number; temperature: number; jsonMode: boolean }
): Promise<string> {
    const response = await axios.post(
        `${provider.apiUrl}/v1/chat/completions`,
        {
            model: provider.model,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
            ],
            temperature: options.temperature,
            max_tokens: options.maxTokens,
            ...(options.jsonMode && { response_format: { type: 'json_object' } }),
        },
        {
            headers: {
                'Content-Type': 'application/json',
                ...(provider.apiKey && { Authorization: `Bearer ${provider.apiKey}` }),
            },
            timeout: 180000, // 3 minute timeout for long responses
        }
    );

    const choice = response.data.choices?.[0];
    if (!choice?.message?.content) {
        throw new Error('No content in LLM response');
    }

    return choice.message.content;
}

async function callAnthropic(
    provider: LLMProvider,
    systemPrompt: string,
    userPrompt: string,
    options: { maxTokens: number; temperature: number }
): Promise<string> {
    const response = await axios.post(
        `${provider.apiUrl}/v1/messages`,
        {
            model: provider.model,
            max_tokens: options.maxTokens,
            system: systemPrompt,
            messages: [
                { role: 'user', content: userPrompt },
            ],
        },
        {
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': provider.apiKey,
                'anthropic-version': '2023-06-01',
            },
            timeout: 180000,
        }
    );

    const content = response.data.content?.[0];
    if (!content?.text) {
        throw new Error('No content in Anthropic response');
    }

    return content.text;
}
