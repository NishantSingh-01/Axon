import path from "path";
import dotenv from "dotenv";
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") });

import { Worker } from "bullmq";
import { createBullMQConnection, type ProcessDocumentJobData } from "@axon/queue";
import { prisma } from "../../../api/src/config/db";
import {
    extractPdfText,
    splitDocument,
    upsertDocument,
} from "@axon/ai";

const connection = createBullMQConnection(true);


const worker = new Worker<ProcessDocumentJobData>(
    "process-document-queue",
    async (job) => {
        console.log(`Processing document job ${job.id} (Attempt ${job.attemptsMade + 1})`);
        const { documentId, userId } = job.data;

        try {
            await prisma.document.update({
                where: { id: documentId },
                data: { status: 'PROCESSING', errorMessage: null },
            });
            await job.updateProgress(10);

            const doc = await prisma.document.findUnique({
                where: {
                    id: documentId,
                    userId: userId,
                },
            })
            if (!doc) {
                throw new Error("Document not found or access denied");
            }
            const pdfUrl = doc?.sourceUrl;
            if (!pdfUrl) {
                throw new Error(`Document URL not found for document ID: ${documentId}`);
            }

            console.log(`Extracting text from: ${pdfUrl}`);
            const text = await extractPdfText(pdfUrl);
            await job.updateProgress(30);

            console.log(`Splitting document text into chunks...`);
            const chunks = await splitDocument(text)
            const cleanChunks = chunks
                .map((chunk) => chunk.trim())
                .filter((chunk) => chunk.length > 0 && !/^--\s*\d+\s+of\s+\d+\s*--$/i.test(chunk));

            if (cleanChunks.length === 0) {
                throw new Error("No readable text found in the document to index");
            }
            await job.updateProgress(50);

            console.log(`Generating embeddings & storing vectors for ${cleanChunks.length} chunks in Qdrant...`);
            await upsertDocument(
                cleanChunks,
                {
                    tenantId: "default",
                    userId,
                    documentId,
                }
            );
            await job.updateProgress(90);

            await prisma.document.update({
                where: { id: documentId },
                data: { status: 'COMPLETED' },
            });
            await job.updateProgress(100);

            console.log(`Document ${documentId} processed and indexed successfully.`);
            return {
                success: true,
                documentId,
                totalChunks: cleanChunks.length,
            };
        } catch (error: any) {
            const maxAttempts = job.opts.attempts ?? 3;
            const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

            console.error(
                `Failed attempt ${job.attemptsMade + 1}/${maxAttempts} for document ${documentId}:`,
                error?.message
            );

            if (isFinalAttempt) {
                await prisma.document.update({
                    where: { id: documentId },
                    data: {
                        status: 'FAILED',
                        errorMessage: error?.message || 'Unknown processing error',
                    },
                });
            }

            throw error;
        }
    },
    {
        connection,
        concurrency: 3,
    }
);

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
});


let isShuttingDown = false;

const handleShutdown = async (signal: string) => {
    if (isShuttingDown) return;

    isShuttingDown = true;

    console.log(`Received ${signal}. Starting graceful shutdown...`);

    try {
        // Stop accepting new jobs and wait for active jobs.
        await worker.close();

        console.log("BullMQ worker closed.");

        // Close the worker's Redis connection.
        await connection.quit();

        console.log("Redis connection closed.");

        // Disconnect Prisma.
        await prisma.$disconnect();

        console.log("Prisma disconnected.");

        process.exitCode = 0;
    } catch (error) {
        console.error("Error during graceful shutdown:", error);

        connection.disconnect();

        process.exitCode = 1;
    }
};

process.once("SIGINT", () => {
    void handleShutdown("SIGINT");
});

process.once("SIGTERM", () => {
    void handleShutdown("SIGTERM");
});

// {
//     SIGTERM received
//       ↓
// Stop accepting new jobs
//       ↓
// Finish currently active jobs
//       ↓
// Close BullMQ worker
//       ↓
// Close Redis connection
//       ↓
// Disconnect Prisma
//       ↓
// Exit process
// }