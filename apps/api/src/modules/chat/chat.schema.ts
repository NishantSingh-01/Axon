import { z } from "zod";

export const createConversationSchema = z.object({
    title: z
        .string()
        .trim()
        .min(1, "Title cannot be empty")
        .max(120, "Title is too long")
        .optional(),
    documentIds: z
        .array(z.string().min(1, "Document ID cannot be empty"))
        .optional(),
});

export const updateConversationSchema = z.object({
    title: z
        .string()
        .trim()
        .min(1, "Title cannot be empty")
        .max(120, "Title is too long"),
});

export const attachDocumentSchema = z.object({
    documentId: z.string().min(1, "Document ID is required"),
});

export const sendMessageSchema = z.object({
    content: z
        .string()
        .trim()
        .min(1, "Message content cannot be empty"),
    stream: z.boolean().optional(),
});

export type CreateConversationInput = z.infer<typeof createConversationSchema>;
export type UpdateConversationInput = z.infer<typeof updateConversationSchema>;
export type AttachDocumentInput = z.infer<typeof attachDocumentSchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
