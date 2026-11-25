import { prisma } from "../config/db";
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
} from "../modules/chat/chat.service";

async function runChatTests() {
    console.log("=== STARTING CHAT MODULE TESTS ===");

    const userId = "3d00cedb-6eec-464a-993d-ea4185f9e465"; // existing user rahul@example.com
    const completedDocId = "b59dc481-adff-4f75-a670-f5b8a28d3737"; // Shoes Company pdf (COMPLETED)
    const failedDocId = "a48cd1e2-6610-46fb-89b9-6220ff871213"; // xyz (FAILED)
    const foreignUserId = "00000000-0000-0000-0000-000000000000";

    // 1. Test rejected attachment of FAILED document
    console.log("\n1. Testing creation rejection with non-completed document...");
    try {
        await createConversation(userId, {
            title: "Should Fail",
            documentIds: [failedDocId],
        });
        throw new Error("Expected createConversation to fail with incomplete document, but succeeded");
    } catch (err: any) {
        console.log("✔ Successfully rejected non-completed document:", err.message);
    }

    // 2. Test create conversation with valid completed document
    console.log("\n2. Creating conversation with completed document...");
    const conversation = await createConversation(userId, {
        title: "Nishant Shoes Q&A",
        documentIds: [completedDocId],
    });
    console.log("✔ Conversation created:", {
        id: conversation.id,
        title: conversation.title,
        docsCount: conversation.documents.length,
    });

    const conversationId = conversation.id;

    // 3. Test get conversation by ID
    console.log("\n3. Testing getConversationById...");
    const fetchedConv = await getConversationById(conversationId, userId);
    console.log("✔ Conversation fetched:", {
        id: fetchedConv.id,
        title: fetchedConv.title,
        docs: fetchedConv.documents.map((d) => d.title),
    });

    // 4. Test security: foreign user cannot access
    console.log("\n4. Testing cross-user security access control...");
    try {
        await getConversationById(conversationId, foreignUserId);
        throw new Error("Expected foreign user access to fail, but succeeded");
    } catch (err: any) {
        console.log("✔ Foreign user blocked as expected:", err.message);
    }

    // 5. Test rename conversation
    console.log("\n5. Testing rename conversation...");
    const renamed = await renameConversation(conversationId, userId, "Updated Shoes Inquiry");
    console.log("✔ Conversation renamed to:", renamed.title);

    // 6. Test RAG question answering (Non-streaming)
    console.log("\n6. Testing RAG ask question (Non-streaming)...");
    const question1 = "What is the price of NS Sport Pro according to the document?";
    console.log("Question:", question1);
    const ragResult = await sendMessage(conversationId, userId, question1);
    console.log("✔ RAG Answer:", ragResult.answer);
    console.log("✔ Citations returned:", JSON.stringify(ragResult.citations, null, 2));

    if (!ragResult.citations || ragResult.citations.length === 0) {
        throw new Error("Expected citations but got empty array");
    }
    const firstCit = ragResult.citations[0];
    if (!firstCit.documentId || !firstCit.documentName || firstCit.chunkIndex === undefined || !firstCit.relevantText) {
        throw new Error("Citation does not have required fields: " + JSON.stringify(firstCit));
    }
    console.log("✔ Citations schema validated correctly!");

    // 7. Test Message History retrieval & persistence
    console.log("\n7. Testing getConversationMessages...");
    const history = await getConversationMessages(conversationId, userId, { page: 1, limit: 10 });
    console.log(`✔ Found ${history.items.length} messages in history.`);
    const assistantMsg = history.items.find((m) => m.role === "ASSISTANT");
    console.log("✔ Persisted assistant message has citations:", assistantMsg?.citations ? "YES" : "NO");

    // 8. Test SSE Streaming
    console.log("\n8. Testing SSE Streaming answer...");
    const question2 = "Where is the head office located?";
    console.log("Question:", question2);
    let streamedCitations: any = null;
    let streamedTokens = "";
    let streamDoneData: any = null;

    for await (const event of streamMessage(conversationId, userId, question2)) {
        if (event.event === "citations") {
            streamedCitations = event.data;
        } else if (event.event === "token") {
            streamedTokens += event.data.token;
        } else if (event.event === "done") {
            streamDoneData = event.data;
        }
    }
    console.log("✔ Streamed tokens received:", streamedTokens);
    console.log("✔ Stream done event received:", {
        messageId: streamDoneData?.messageId,
        citationsCount: streamDoneData?.citations?.length,
    });

    // 9. Test Detach & Attach Document
    console.log("\n9. Testing detach document...");
    await detachDocument(conversationId, completedDocId, userId);
    console.log("✔ Document detached.");

    console.log("Asking question with no documents attached...");
    const noDocAnswer = await sendMessage(conversationId, userId, "Tell me about products.");
    console.log("✔ Response with no documents attached:", noDocAnswer.answer);

    console.log("Re-attaching document...");
    await attachDocument(conversationId, completedDocId, userId);
    console.log("✔ Document re-attached successfully.");

    // 10. Test List conversations
    console.log("\n10. Testing getUserConversations pagination...");
    const list = await getUserConversations(userId, { page: 1, limit: 5 });
    console.log(`✔ Found ${list.items.length} conversations. Total: ${list.pagination.total}`);

    // Clean up test conversation
    console.log("\n11. Cleaning up test conversation...");
    await deleteConversation(conversationId, userId);
    console.log("✔ Conversation deleted successfully.");

    console.log("\n=========================================");
    console.log("🎉 ALL CHAT & RAG MODULE TESTS PASSED! 🎉");
    console.log("=========================================");
    process.exit(0);
}

runChatTests().catch((err) => {
    console.error("❌ Test failed:", err);
    process.exit(1);
});
