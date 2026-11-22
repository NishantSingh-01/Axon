import { Queue } from 'bullmq'
import { createBullMQConnection } from '../connection'

export interface ProcessDocumentJobData {
    documentId: string;
    userId: string;
}

const connection = createBullMQConnection()

export const documentQueue = new Queue<ProcessDocumentJobData>("process-document-queue", {
    connection,
    defaultJobOptions: {
        attempts: 3,
        backoff: {
            type: 'exponential',
            delay: 2000
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 },
    }
})

export const processDocumentQueue = documentQueue

