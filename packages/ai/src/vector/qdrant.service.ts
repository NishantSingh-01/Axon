import { v5 as uuidv5 } from "uuid";
import { qdrantClient } from "./qdrant.client";
import dotenv from "dotenv";
import { getEmbeddings } from "../embeddings/embedding.service";
import { RetrievalScope } from "../types/retrieval";

dotenv.config();

const NEXUSAI_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const collectionName = process.env.QDRANT_COLLECTION || "nexusai_documents";

export const upsertDocument = async (chunks: string[], scope: RetrievalScope) => {
    if (!scope.userId || !scope.documentId) {
        throw new Error("Invalid retrieval scope: userId and documentId are required");
    }

    const vectors = await getEmbeddings(chunks);
    const points = vectors.map((vector, index) => ({
        id: uuidv5(
            `${scope.documentId}:${index}`,
            NEXUSAI_NAMESPACE
        ),
        vector: {
            text: vector,
        },
        payload: {
            tenantId: scope.tenantId || "default",
            userId: scope.userId,
            documentId: scope.documentId,
            chunkIndex: index,
            text: chunks[index],
        },
    }));

    const response = await qdrantClient.upsert(collectionName, {
        wait: true,
        points,
    });
    console.log("Points upserted", response);
    return response;
};

export const similaritySearchByUser = async (
    query: string,
    scope: RetrievalScope,
    topK: number = 5
) => {
    const tenantId = scope.tenantId || "default";
    const queryVector = (await getEmbeddings([query]))[0];

    if (!queryVector || queryVector.length === 0) {
        throw new Error("Failed to get query embeddings");
    }

    const response = await qdrantClient.query(collectionName, {
        query: queryVector,
        using: "text",
        limit: topK,
        with_payload: true,
        filter: {
            must: [
                {
                    key: "tenantId",
                    match: {
                        value: tenantId,
                    },
                },
                {
                    key: "userId",
                    match: {
                        value: scope.userId,
                    },
                },
            ],
        },
    });

    return response.points;
};

export const similaritySearchByDocument = async (
    query: string,
    scope: RetrievalScope,
    topK: number = 3
) => {
    const tenantId = scope.tenantId || "default";
    const queryVector = (await getEmbeddings([query]))[0];

    if (!queryVector || queryVector.length === 0) {
        throw new Error("Failed to get query embeddings");
    }

    if (!scope.documentId) {
        throw new Error("documentId is required");
    }

    const response = await qdrantClient.query(collectionName, {
        query: queryVector,
        using: "text",
        limit: topK,
        with_payload: true,
        filter: {
            must: [
                {
                    key: "tenantId",
                    match: {
                        value: tenantId,
                    },
                },
                {
                    key: "userId",
                    match: {
                        value: scope.userId,
                    },
                },
                {
                    key: "documentId",
                    match: {
                        value: scope.documentId,
                    },
                },
            ],
        },
    });

    return response.points;
};

export const similaritySearchByDocuments = async (
    query: string,
    scope: { userId: string; tenantId?: string; documentIds?: string[] },
    topK: number = 5
) => {
    const tenantId = scope.tenantId || "default";
    const queryVector = (await getEmbeddings([query]))[0];

    if (!queryVector || queryVector.length === 0) {
        throw new Error("Failed to get query embeddings");
    }

    const mustConditions: any[] = [
        {
            key: "userId",
            match: {
                value: scope.userId,
            },
        },
    ];

    if (tenantId) {
        mustConditions.push({
            key: "tenantId",
            match: {
                value: tenantId,
            },
        });
    }

    if (scope.documentIds && scope.documentIds.length > 0) {
        if (scope.documentIds.length === 1) {
            mustConditions.push({
                key: "documentId",
                match: {
                    value: scope.documentIds[0],
                },
            });
        } else {
            mustConditions.push({
                key: "documentId",
                match: {
                    any: scope.documentIds,
                },
            });
        }
    }

    const response = await qdrantClient.query(collectionName, {
        query: queryVector,
        using: "text",
        limit: topK,
        with_payload: true,
        filter: {
            must: mustConditions,
        },
    });

    return response.points;
};