import axios from 'axios';
import type { LLMProvider } from '@autotranslateweb/shared';

export async function translateWithProvider(
    provider: LLMProvider,
    text: string,
    sourceLanguage: string,
    targetLanguage: string,
    context?: string
): Promise<string> {
    // Editor mode: if source and target language are the same, fix grammar instead of translating
    const isEditorMode = sourceLanguage.toLowerCase() === targetLanguage.toLowerCase();

    let systemPrompt: string;

    if (isEditorMode) {
        // Editor/Grammar fix mode
        systemPrompt = `You are a professional fiction editor. Your task is to clean up and improve the readability of the provided text.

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
        systemPrompt = `You are a professional fiction translator and editor. Your task is to translate the provided text from ${sourceLanguage} to ${targetLanguage}.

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

    return completeWithProvider(provider, systemPrompt, text);
}

export async function completeWithProvider(
    provider: LLMProvider,
    systemPrompt: string,
    userPrompt: string
): Promise<string> {
    switch (provider.type) {
        case 'openai':
        case 'deepseek':
            return callOpenAICompatible(provider, systemPrompt, userPrompt);
        case 'anthropic':
            return callAnthropic(provider, systemPrompt, userPrompt);
        case 'local':
            return callOpenAICompatible(provider, systemPrompt, userPrompt);
        default:
            throw new Error(`Unsupported provider type: ${provider.type}`);
    }
}

async function callOpenAICompatible(
    provider: LLMProvider,
    systemPrompt: string,
    userPrompt: string
): Promise<string> {
    const response = await axios.post(
        `${provider.apiUrl}/v1/chat/completions`,
        {
            model: provider.model,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt },
            ],
            temperature: 0.3,
            max_tokens: 8000,
        },
        {
            headers: {
                'Content-Type': 'application/json',
                ...(provider.apiKey && { Authorization: `Bearer ${provider.apiKey}` }),
            },
            timeout: 120000, // 2 minute timeout for long translations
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
    userPrompt: string
): Promise<string> {
    const response = await axios.post(
        `${provider.apiUrl}/v1/messages`,
        {
            model: provider.model,
            max_tokens: 8000,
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
            timeout: 120000,
        }
    );

    const content = response.data.content?.[0];
    if (!content?.text) {
        throw new Error('No content in Anthropic response');
    }

    return content.text;
}
