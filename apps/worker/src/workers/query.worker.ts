import path from "path";
import dotenv from "dotenv";
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });
import { Worker } from "bullmq"
import { createBullMQConnection, type ProcessDocumentJobData } from "@axon/queue";


const connection = createBullMQConnection

export const worker = new Worker(
    "queue",
    async (job) => {
        
    },
    {
        connection,
    }
)


worker.on('ready', () => {
    console.log('Document worker connected to Redis');
});

worker.on('active', (job) => {
    console.log(`Job ${job.id} started`);
});

worker.on('completed', (job) => {
    console.log(`Job ${job.id} completed`);
});

worker.on('error', (err) => {
    console.error('Worker error:', err);
});
worker.on('failed', (job, err) => {
    console.error(`Document job ${job?.id} failed (attempt ${job?.attemptsMade}):`, err.message);
})