// Novel types
export interface Novel {
    id: string;
    url: string;
    title: string;
    author?: string;
    sourceLanguage: string;
    targetLanguage: string;
    coverUrl?: string;
    createdAt: Date;
    updatedAt: Date;
}

export interface Chapter {
    id: string;
    novelId: string;
    chapterNumber: number;
    title: string;
    sourceUrl: string;
    originalContent?: string;
    translatedContent?: string;
    status: ChapterStatus;
    createdAt: Date;
    updatedAt: Date;
}

export type ChapterStatus = 'pending' | 'crawling' | 'crawled' | 'translating' | 'translated' | 'error';

// Job types
export interface CrawlJob {
    id: string;
    novelId: string;
    chapterId?: string;
    url: string;
    status: JobStatus;
    error?: string;
    createdAt: Date;
    updatedAt: Date;
}

export interface TranslateJob {
    id: string;
    novelId: string;
    chapterId: string;
    sourceLanguage: string;
    targetLanguage: string;
    status: JobStatus;
    error?: string;
    createdAt: Date;
    updatedAt: Date;
}

export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed';

// LLM Provider types
export interface LLMProvider {
    id: string;
    name: string;
    type: LLMProviderType;
    apiUrl: string;
    apiKey?: string;
    model: string;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

export type LLMProviderType = 'openai' | 'deepseek' | 'anthropic' | 'local';

export interface LLMRequest {
    providerId: string;
    systemPrompt: string;
    userPrompt: string;
    temperature?: number;
    maxTokens?: number;
}

export interface LLMResponse {
    content: string;
    usage?: {
        promptTokens: number;
        completionTokens: number;
        totalTokens: number;
    };
}

// Settings
export interface Settings {
    key: string;
    value: string;
    updatedAt: Date;
}

// API Response types
export interface ApiResponse<T> {
    success: boolean;
    data?: T;
    error?: string;
}

export interface PaginatedResponse<T> {
    items: T[];
    total: number;
    page: number;
    pageSize: number;
}
