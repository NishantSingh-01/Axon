import Redis from "ioredis";

export const createBullMQConnection = (isWorker = false) => {
    const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
    return new Redis(redisUrl, {
        maxRetriesPerRequest: isWorker ? null : 1,
    })
}

