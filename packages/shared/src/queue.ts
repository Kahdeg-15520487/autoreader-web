import Redis from 'ioredis';
import { Queue, Worker, Job, ConnectionOptions } from 'bullmq';

let redis: Redis | null = null;

export function getRedis(): Redis {
    if (!redis) {
        redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
    }
    return redis;
}

function getConnection(): ConnectionOptions {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    const url = new URL(redisUrl);
    return {
        host: url.hostname,
        port: parseInt(url.port || '6379'),
    };
}

export function createQueue(name: string): Queue {
    return new Queue(name, {
        connection: getConnection(),
        defaultJobOptions: {
            attempts: 3,
            backoff: {
                type: 'exponential',
                delay: 1000,
            },
        },
    });
}

export function createWorker<T, R>(
    name: string,
    processor: (job: Job<T>) => Promise<R>,
    concurrency = 1
): Worker<T, R> {
    return new Worker<T, R>(name, processor, {
        connection: getConnection(),
        concurrency,
    });
}

// Queue names
export const QUEUE_NAMES = {
    SCOUT: 'scout',
    CRAWL: 'crawl',
    TRANSLATE: 'translate',
} as const;

export async function closeRedis(): Promise<void> {
    if (redis) {
        await redis.quit();
        redis = null;
    }
}
