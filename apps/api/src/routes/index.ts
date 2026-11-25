import { Router } from "express";
import authRoutes from "../modules/auth/auth.routes";
import documentRoutes from "../modules/document/document.routes";
import chatRoutes from "../modules/chat/chat.routes";

const router = Router();

router.use("/auth", authRoutes);
router.use("/document", documentRoutes);
router.use("/conversations", chatRoutes);

export default router;
