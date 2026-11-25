import {
    similaritySearchByDocument,
    similaritySearchByUser,
    similaritySearchByDocuments,
} from "../vector/qdrant.service";

import type { RetrievalScope } from "../types/retrieval";

export interface RetrievedCitationChunk {
    documentId: string;
    chunkIndex: number;
    relevantText: string;
    score: number;
}

export const documentRetrieverForDocument = async (
    scope: RetrievalScope,
    query: string,
    topK: number = 3
): Promise<{ score: number; content: string }[]> => {
    if (!query.trim()) {
        throw new Error("Query cannot be empty");
    }
    if (!scope.documentId) {
        throw new Error("documentId is required");
    }
    try {
        const similarity = await similaritySearchByDocument(
            query,
            scope,
            topK
        );

        return similarity.map((point) => ({
            score: point.score ?? 0,
            content: String(point.payload?.text ?? ""),
        }));
    } catch (error) {
        console.error("Error retrieving document:", error);
        throw error;
    }
};

export const documentRetrieverForUser = async (
    query: string,
    scope: RetrievalScope,
    topK: number = 5
): Promise<{ score: number; content: string }[]> => {
    if (!query.trim()) {
        throw new Error("Query cannot be empty");
    }

    try {
        const similarity = await similaritySearchByUser(
            query,
            scope,
            topK
        );

        return similarity.map((point) => ({
            score: point.score ?? 0,
            content: String(point.payload?.text ?? ""),
        }));
    } catch (error) {
        console.error("Error retrieving user documents:", error);
        throw error;
    }
};

export const documentRetrieverForDocuments = async (
    query: string,
    scope: { userId: string; tenantId?: string; documentIds?: string[] },
    topK: number = 5
): Promise<RetrievedCitationChunk[]> => {
    if (!query.trim()) {
        throw new Error("Query cannot be empty");
    }

    if (scope.documentIds && scope.documentIds.length === 0) {
        return [];
    }

    try {
        const points = await similaritySearchByDocuments(
            query,
            scope,
            topK
        );

        return points.map((point) => ({
            documentId: String(point.payload?.documentId ?? ""),
            chunkIndex: Number(point.payload?.chunkIndex ?? 0),
            relevantText: String(point.payload?.text ?? ""),
            score: Number((point.score ?? 0).toFixed(4)),
        }));
    } catch (error) {
        console.error("Error retrieving documents chunks:", error);
        throw error;
    }
};
