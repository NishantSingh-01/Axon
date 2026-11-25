import { Request, Response } from "express";
import { asyncHandler } from "../../utils/asyncHandler.util";
import { ApiError } from "../../utils/error.util";
import { ApiResponse } from "../../utils/response.util";
import logger from "../../config/logger";
import {
    createConversation,
    getUserConversations,
    getConversationById,
    renameConversation,
    deleteConversation,
    attachDocument,
    detachDocument,
    getConversationMessages,
    sendMessage,
    streamMessage,
} from "./chat.service";

/**
 * POST /api/conversations
 */
export const createConversationHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const conversation = await createConversation(userId, req.body);
    return res
        .status(201)
        .json(new ApiResponse(201, conversation, "Conversation created successfully"));
});

/**
 * GET /api/conversations
 */
export const listConversationsHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const result = await getUserConversations(userId, req.query as any);
    return res
        .status(200)
        .json(new ApiResponse(200, result, "Conversations retrieved successfully"));
});

/**
 * GET /api/conversations/:id
 */
export const getConversationHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const id = req.params.id as string;
    const conversation = await getConversationById(id, userId);
    return res
        .status(200)
        .json(new ApiResponse(200, conversation, "Conversation details retrieved successfully"));
});

/**
 * PATCH /api/conversations/:id
 */
export const renameConversationHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const id = req.params.id as string;
    const updated = await renameConversation(id, userId, req.body.title);
    return res
        .status(200)
        .json(new ApiResponse(200, updated, "Conversation renamed successfully"));
});

/**
 * DELETE /api/conversations/:id
 */
export const deleteConversationHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const id = req.params.id as string;
    const result = await deleteConversation(id, userId);
    return res
        .status(200)
        .json(new ApiResponse(200, result, "Conversation deleted successfully"));
});

/**
 * POST /api/conversations/:id/documents
 */
export const attachDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const id = req.params.id as string;
    const result = await attachDocument(id, req.body.documentId, userId);
    return res
        .status(200)
        .json(new ApiResponse(200, result, "Document attached successfully"));
});

/**
 * DELETE /api/conversations/:id/documents/:documentId
 */
export const detachDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const id = req.params.id as string;
    const documentId = req.params.documentId as string;
    const result = await detachDocument(id, documentId, userId);
    return res
        .status(200)
        .json(new ApiResponse(200, result, "Document detached successfully"));
});

/**
 * GET /api/conversations/:id/messages
 */
export const getMessagesHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const id = req.params.id as string;
    const result = await getConversationMessages(id, userId, req.query as any);
    return res
        .status(200)
        .json(new ApiResponse(200, result, "Message history retrieved successfully"));
});

/**
 * POST /api/conversations/:id/messages
 * Supports standard JSON response and Server-Sent Events (SSE) streaming
 */
export const sendMessageHandler = asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) {
        throw new ApiError(401, "Unauthorized");
    }

    const id = req.params.id as string;
    const shouldStream =
        req.body.stream === true ||
        req.query.stream === "true" ||
        req.headers.accept?.includes("text/event-stream");

    if (shouldStream) {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders?.();

        try {
            for await (const chunk of streamMessage(
                id,
                userId,
                req.body.content
            )) {
                res.write(`event: ${chunk.event}\ndata: ${JSON.stringify(chunk.data)}\n\n`);
            }
        } catch (streamErr: any) {
            logger.error({ err: streamErr }, "Error during SSE streaming");
            res.write(
                `event: error\ndata: ${JSON.stringify({
                    error: streamErr?.message || "Internal server error during streaming",
                })}\n\n`
            );
        } finally {
            res.end();
        }
        return;
    }

    const result = await sendMessage(id, userId, req.body.content);
    return res
        .status(200)
        .json(new ApiResponse(200, result, "Message processed successfully"));
});
