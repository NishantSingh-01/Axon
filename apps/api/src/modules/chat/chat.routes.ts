import { Router } from "express";
import { authenticate } from "../../middlewares/auth.middleware";
import { validate } from "../../middlewares/validate.middleware";
import {
    createConversationSchema,
    updateConversationSchema,
    attachDocumentSchema,
    sendMessageSchema,
} from "./chat.schema";
import {
    createConversationHandler,
    listConversationsHandler,
    getConversationHandler,
    renameConversationHandler,
    deleteConversationHandler,
    attachDocumentHandler,
    detachDocumentHandler,
    getMessagesHandler,
    sendMessageHandler,
} from "./chat.controller";

const router = Router();

// Conversation management
router.post("/", authenticate, validate(createConversationSchema), createConversationHandler);
router.get("/", authenticate, listConversationsHandler);
router.get("/:id", authenticate, getConversationHandler);
router.patch("/:id", authenticate, validate(updateConversationSchema), renameConversationHandler);
router.delete("/:id", authenticate, deleteConversationHandler);

// Document attachments
router.post("/:id/documents", authenticate, validate(attachDocumentSchema), attachDocumentHandler);
router.delete("/:id/documents/:documentId", authenticate, detachDocumentHandler);

// Messages
router.get("/:id/messages", authenticate, getMessagesHandler);
router.post("/:id/messages", authenticate, validate(sendMessageSchema), sendMessageHandler);

export default router;
