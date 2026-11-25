import { prisma } from "../../config/db";
import { ApiError } from "../../utils/error.util";
import logger from "../../config/logger";
import {
    documentRetrieverForDocuments,
    buildRagSystemPrompt,
    generateRagCompletion,
    streamRagCompletion,
    type ChatHistoryMessage,
} from "@axon/ai";

export interface Citation {
    documentId: string;
    documentName: string;
    chunkIndex: number;
    relevantText: string;
    score: number;
}

export interface StreamEvent {
    event: "citations" | "token" | "done" | "error";
    data: any;
}

/**
 * 1. Create a new conversation
 */
export const createConversation = async (
    userId: string,
    data: { title?: string; documentIds?: string[] }
) => {
    // If documentIds are provided, verify ownership and COMPLETED status
    if (data.documentIds && data.documentIds.length > 0) {
        const uniqueDocIds = Array.from(new Set(data.documentIds));
        const userDocs = await prisma.document.findMany({
            where: {
                id: { in: uniqueDocIds },
                userId,
            },
            select: { id: true, status: true, title: true },
        });

        if (userDocs.length !== uniqueDocIds.length) {
            throw new ApiError(400, "One or more document IDs are invalid or not owned by you");
        }

        const incompleteDoc = userDocs.find((doc) => doc.status !== "COMPLETED");
        if (incompleteDoc) {
            throw new ApiError(
                400,
                `Document "${incompleteDoc.title || incompleteDoc.id}" is not ready (status: ${incompleteDoc.status}). Only COMPLETED documents can be attached.`
            );
        }
    }

    const title = data.title?.trim() || "New Conversation";

    const conversation = await prisma.conversation.create({
        data: {
            userId,
            title,
            conversationDocuments: data.documentIds && data.documentIds.length > 0
                ? {
                      create: Array.from(new Set(data.documentIds)).map((docId) => ({
                          documentId: docId,
                      })),
                  }
                : undefined,
        },
        include: {
            conversationDocuments: {
                include: {
                    document: {
                        select: {
                            id: true,
                            title: true,
                            originalName: true,
                            mimeType: true,
                            size: true,
                            status: true,
                            createdAt: true,
                        },
                    },
                },
            },
        },
    });

    logger.info({ conversationId: conversation.id, userId, title }, "Conversation created");

    return {
        id: conversation.id,
        userId: conversation.userId,
        title: conversation.title,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        documents: conversation.conversationDocuments.map((cd) => cd.document),
    };
};

/**
 * 2. List user conversations with pagination
 */
export const getUserConversations = async (
    userId: string,
    query: { page?: number; limit?: number }
) => {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const skip = (page - 1) * limit;

    const [total, conversations] = await Promise.all([
        prisma.conversation.count({ where: { userId } }),
        prisma.conversation.findMany({
            where: { userId },
            skip,
            take: limit,
            orderBy: { updatedAt: "desc" },
            include: {
                conversationDocuments: {
                    include: {
                        document: {
                            select: {
                                id: true,
                                title: true,
                                originalName: true,
                                status: true,
                            },
                        },
                    },
                },
                messages: {
                    orderBy: { createdAt: "desc" },
                    take: 1,
                    select: {
                        id: true,
                        role: true,
                        content: true,
                        createdAt: true,
                    },
                },
                _count: {
                    select: {
                        messages: true,
                        conversationDocuments: true,
                    },
                },
            },
        }),
    ]);

    const items = conversations.map((c) => ({
        id: c.id,
        userId: c.userId,
        title: c.title,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        documents: c.conversationDocuments.map((cd) => cd.document),
        lastMessage: c.messages[0] || null,
        messageCount: c._count.messages,
        documentCount: c._count.conversationDocuments,
    }));

    return {
        items,
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        },
    };
};

/**
 * 3. Get single conversation details
 */
export const getConversationById = async (conversationId: string, userId: string) => {
    const conversation = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
        include: {
            conversationDocuments: {
                include: {
                    document: {
                        select: {
                            id: true,
                            title: true,
                            originalName: true,
                            mimeType: true,
                            size: true,
                            status: true,
                            createdAt: true,
                        },
                    },
                },
            },
            _count: {
                select: {
                    messages: true,
                },
            },
        },
    });

    if (!conversation) {
        throw new ApiError(404, "Conversation not found");
    }

    return {
        id: conversation.id,
        userId: conversation.userId,
        title: conversation.title,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        messageCount: conversation._count.messages,
        documents: conversation.conversationDocuments.map((cd) => cd.document),
    };
};

/**
 * 4. Rename conversation
 */
export const renameConversation = async (
    conversationId: string,
    userId: string,
    title: string
) => {
    const existing = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
    });

    if (!existing) {
        throw new ApiError(404, "Conversation not found");
    }

    const updated = await prisma.conversation.update({
        where: { id: conversationId },
        data: { title: title.trim() },
    });

    logger.info({ conversationId, userId, newTitle: title }, "Conversation renamed");

    return updated;
};

/**
 * 5. Delete conversation
 */
export const deleteConversation = async (conversationId: string, userId: string) => {
    const existing = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
    });

    if (!existing) {
        throw new ApiError(404, "Conversation not found");
    }

    await prisma.conversation.delete({
        where: { id: conversationId },
    });

    logger.info({ conversationId, userId }, "Conversation deleted");

    return { message: "Conversation deleted successfully" };
};

/**
 * 6. Attach a document to conversation
 */
export const attachDocument = async (
    conversationId: string,
    documentId: string,
    userId: string
) => {
    const conversation = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
    });

    if (!conversation) {
        throw new ApiError(404, "Conversation not found");
    }

    const document = await prisma.document.findFirst({
        where: { id: documentId, userId },
    });

    if (!document) {
        throw new ApiError(404, "Document not found or access denied");
    }

    if (document.status !== "COMPLETED") {
        throw new ApiError(
            400,
            `Cannot attach document in '${document.status}' status. Only COMPLETED documents can be attached.`
        );
    }

    const existing = await prisma.conversationDocument.findUnique({
        where: {
            conversationId_documentId: {
                conversationId,
                documentId,
            },
        },
        include: {
            document: {
                select: {
                    id: true,
                    title: true,
                    originalName: true,
                    status: true,
                },
            },
        },
    });

    if (existing) {
        return {
            ...existing,
            message: "Document already attached to conversation",
        };
    }

    const attached = await prisma.conversationDocument.create({
        data: {
            conversationId,
            documentId,
        },
        include: {
            document: {
                select: {
                    id: true,
                    title: true,
                    originalName: true,
                    mimeType: true,
                    size: true,
                    status: true,
                    createdAt: true,
                },
            },
        },
    });

    // Update conversation updatedAt
    await prisma.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
    });

    logger.info({ conversationId, documentId, userId }, "Document attached to conversation");

    return attached;
};

/**
 * 7. Detach a document from conversation
 */
export const detachDocument = async (
    conversationId: string,
    documentId: string,
    userId: string
) => {
    const conversation = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
    });

    if (!conversation) {
        throw new ApiError(404, "Conversation not found");
    }

    const existing = await prisma.conversationDocument.findUnique({
        where: {
            conversationId_documentId: {
                conversationId,
                documentId,
            },
        },
    });

    if (!existing) {
        throw new ApiError(404, "Document is not attached to this conversation");
    }

    await prisma.conversationDocument.delete({
        where: {
            conversationId_documentId: {
                conversationId,
                documentId,
            },
        },
    });

    // Update conversation updatedAt
    await prisma.conversation.update({
        where: { id: conversationId },
        data: { updatedAt: new Date() },
    });

    logger.info({ conversationId, documentId, userId }, "Document detached from conversation");

    return { message: "Document detached successfully" };
};

/**
 * 8. Get conversation message history
 */
export const getConversationMessages = async (
    conversationId: string,
    userId: string,
    query: { page?: number; limit?: number }
) => {
    const conversation = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
    });

    if (!conversation) {
        throw new ApiError(404, "Conversation not found");
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const skip = (page - 1) * limit;

    const [total, messages] = await Promise.all([
        prisma.message.count({ where: { conversationId } }),
        prisma.message.findMany({
            where: { conversationId },
            orderBy: { createdAt: "asc" },
            skip,
            take: limit,
        }),
    ]);

    return {
        items: messages,
        pagination: {
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        },
    };
};

/**
 * Helper to prepare RAG context, citations, and conversation history
 */
const prepareRagContext = async (
    conversationId: string,
    userId: string,
    question: string,
    userMessageId: string
) => {
    // Fetch attached documents
    const attachedDocs = await prisma.conversationDocument.findMany({
        where: { conversationId },
        include: {
            document: {
                select: {
                    id: true,
                    title: true,
                    originalName: true,
                    status: true,
                },
            },
        },
    });

    const docMap = new Map<string, string>();
    const attachedDocIds: string[] = [];

    for (const item of attachedDocs) {
        attachedDocIds.push(item.documentId);
        docMap.set(
            item.documentId,
            item.document.title || item.document.originalName || "Document"
        );
    }

    let citations: Citation[] = [];
    let systemPrompt = "";

    if (attachedDocIds.length === 0) {
        systemPrompt = `You are NexusAI, an AI assistant for answering questions grounded strictly in uploaded documents.
The user has not attached any documents to this conversation yet.
Rule: Politely inform the user:
"No documents are currently attached to this conversation. Please attach at least one uploaded document to ask questions."`;
    } else {
        // Retrieve relevant chunks from Qdrant
        const retrievedChunks = await documentRetrieverForDocuments(
            question,
            {
                userId,
                tenantId: "default",
                documentIds: attachedDocIds,
            },
            5
        );

        citations = retrievedChunks.map((chunk) => ({
            documentId: chunk.documentId,
            documentName: docMap.get(chunk.documentId) || "Document",
            chunkIndex: chunk.chunkIndex,
            relevantText: chunk.relevantText,
            score: chunk.score,
        }));

        systemPrompt = buildRagSystemPrompt(
            citations.map((c) => ({
                documentId: c.documentId,
                documentName: c.documentName,
                chunkIndex: c.chunkIndex,
                relevantText: c.relevantText,
                score: c.score,
            }))
        );
    }

    // Fetch prior conversation history (excluding the current user message)
    const rawHistory = await prisma.message.findMany({
        where: {
            conversationId,
            id: { not: userMessageId },
        },
        orderBy: { createdAt: "asc" },
        take: 12, // keep last 12 messages for context
    });

    const history: ChatHistoryMessage[] = rawHistory.map((m) => ({
        role: m.role.toLowerCase() as "user" | "assistant",
        content: m.content,
    }));

    return {
        citations,
        systemPrompt,
        history,
    };
};

/**
 * 9. Send a message (Standard Request-Response)
 */
export const sendMessage = async (
    conversationId: string,
    userId: string,
    content: string
) => {
    // 1. Verify authenticated user owns conversation
    const conversation = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
        include: {
            _count: {
                select: { messages: true },
            },
        },
    });

    if (!conversation) {
        throw new ApiError(404, "Conversation not found");
    }

    // 2. Save user message in PostgreSQL
    const userMessage = await prisma.message.create({
        data: {
            conversationId,
            role: "USER",
            content: content.trim(),
        },
    });

    // Auto-update conversation title if it is default "New Conversation" on first message
    if (conversation.title === "New Conversation" && conversation._count.messages === 0) {
        const generatedTitle =
            content.trim().length > 40
                ? content.trim().substring(0, 40) + "..."
                : content.trim();
        await prisma.conversation.update({
            where: { id: conversationId },
            data: { title: generatedTitle },
        }).catch((err) => {
            logger.warn({ err }, "Failed to auto-update conversation title");
        });
    }

    try {
        // 3-7. Prepare RAG context, retrieval & prompt
        const { citations, systemPrompt, history } = await prepareRagContext(
            conversationId,
            userId,
            content.trim(),
            userMessage.id
        );

        // 8-9. Send prompt to LLM and generate answer
        const answer = await generateRagCompletion({
            systemPrompt,
            history,
            question: content.trim(),
        });

        // 10. Save assistant answer and citations in PostgreSQL
        const assistantMessage = await prisma.message.create({
            data: {
                conversationId,
                role: "ASSISTANT",
                content: answer,
                citations: citations.length > 0 ? (citations as any) : undefined,
            },
        });

        // Update conversation timestamp
        await prisma.conversation.update({
            where: { id: conversationId },
            data: { updatedAt: new Date() },
        });

        // 11. Return answer and citations
        return {
            answer,
            citations,
            userMessage,
            assistantMessage,
        };
    } catch (error: any) {
        logger.error(
            { err: error, conversationId, userMessageId: userMessage.id },
            "LLM generation failed after user message was saved"
        );
        throw error;
    }
};

/**
 * 10. Stream message with Server-Sent Events (SSE)
 */
export async function* streamMessage(
    conversationId: string,
    userId: string,
    content: string
): AsyncGenerator<StreamEvent, void, unknown> {
    // 1. Verify authenticated user owns conversation
    const conversation = await prisma.conversation.findFirst({
        where: { id: conversationId, userId },
        include: {
            _count: {
                select: { messages: true },
            },
        },
    });

    if (!conversation) {
        throw new ApiError(404, "Conversation not found");
    }

    // 2. Save user message in PostgreSQL
    const userMessage = await prisma.message.create({
        data: {
            conversationId,
            role: "USER",
            content: content.trim(),
        },
    });

    // Auto-update conversation title if it is default
    if (conversation.title === "New Conversation" && conversation._count.messages === 0) {
        const generatedTitle =
            content.trim().length > 40
                ? content.trim().substring(0, 40) + "..."
                : content.trim();
        await prisma.conversation.update({
            where: { id: conversationId },
            data: { title: generatedTitle },
        }).catch((err) => {
            logger.warn({ err }, "Failed to auto-update conversation title");
        });
    }

    try {
        // 3-7. Prepare RAG context & citations
        const { citations, systemPrompt, history } = await prepareRagContext(
            conversationId,
            userId,
            content.trim(),
            userMessage.id
        );

        // Yield citation metadata event upfront
        yield {
            event: "citations",
            data: {
                citations,
                userMessageId: userMessage.id,
            },
        };

        // Stream answer tokens from LLM
        let fullAnswer = "";
        for await (const token of streamRagCompletion({
            systemPrompt,
            history,
            question: content.trim(),
        })) {
            fullAnswer += token;
            yield {
                event: "token",
                data: { token },
            };
        }

        // Persist final assistant response and citations in PostgreSQL
        const assistantMessage = await prisma.message.create({
            data: {
                conversationId,
                role: "ASSISTANT",
                content: fullAnswer,
                citations: citations.length > 0 ? (citations as any) : undefined,
            },
        });

        // Update conversation timestamp
        await prisma.conversation.update({
            where: { id: conversationId },
            data: { updatedAt: new Date() },
        });

        // Yield completion event
        yield {
            event: "done",
            data: {
                messageId: assistantMessage.id,
                answer: fullAnswer,
                citations,
            },
        };
    } catch (error: any) {
        logger.error(
            { err: error, conversationId, userMessageId: userMessage.id },
            "Streaming LLM generation failed after user message was saved"
        );
        yield {
            event: "error",
            data: {
                error: error?.message || "Failed to generate answer",
            },
        };
    }
}
