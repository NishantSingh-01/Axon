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
            // 1. Update status to PROCESSING
            await prisma.document.update({
                where: { id: documentId },
                data: { status: 'PROCESSING', errorMessage: null },
            });
            await job.updateProgress(10);

            // 2. Fetch document record to retrieve Cloudinary source URL
            const doc = await prisma.document.findUnique({
                where: {
                    id: documentId,
                },
            });
            const pdfUrl = doc?.sourceUrl;
            if (!pdfUrl) {
                throw new Error(`Document URL not found for document ID: ${documentId}`);
            }

            // 3. Extract text from PDF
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

            // 5 & 6. Generate embeddings and store vectors in Qdrant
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

            // 7. Update document status to COMPLETED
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

            // Only mark status as FAILED in DB when all retry attempts are exhausted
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

worker.on('completed', (job, result) => {
    console.log(`Document job ${job.id} completed:`, result);
});

worker.on('failed', (job, err) => {
    console.error(`Document job ${job?.id} failed (attempt ${job?.attemptsMade}):`, err.message);
});

worker.on('error', (err) => {
    console.error('Worker error:', err);
});

// Graceful shutdown handling
const handleShutdown = async (signal: string) => {
    console.log(`Received ${signal}. Gracefully closing BullMQ worker...`);
    try {
        await worker.close();
        await prisma.$disconnect();
    } finally {
        process.exit(0);
    }
};

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));
