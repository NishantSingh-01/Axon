export interface ContextChunkItem {
    documentId: string;
    documentName?: string;
    chunkIndex: number;
    relevantText: string;
    score?: number;
}

export const buildPrompt = (context: string, question: string) => {
    return `
    You are an AI assistant for answering questions from company documents.
    Answer the user's question using ONLY the information provided in the context.
    Rules:
    1. Do not use information outside the context.
    2. Do not invent or assume facts.
    3. If the answer is not available in the context, say:
    "This information is not available in the provided documents."
    4. Keep the answer clear and concise.
    5. Use bullet points when multiple details are needed.
    Context: ${context}
    Question: ${question}
    Answer: `;
};

export const buildRagSystemPrompt = (chunks: ContextChunkItem[]) => {
    if (chunks.length === 0) {
        return `You are NexusAI, an AI assistant for answering questions grounded strictly in uploaded documents.
No relevant document content was found in the uploaded documents for the user's question.

CRITICAL RULE:
You must clearly inform the user:
"This information is not available in the uploaded documents."
Do NOT invent or assume any facts or answer from external knowledge.`;
    }

    const formattedChunks = chunks
        .map(
            (c, idx) =>
                `[Source ${idx + 1} | Document: "${c.documentName || c.documentId}" | Chunk: ${c.chunkIndex}]\n${c.relevantText}`
        )
        .join("\n\n---\n\n");

    return `You are NexusAI, an expert AI assistant that answers questions grounded strictly in the provided document context.

DOCUMENT CONTEXT:
${formattedChunks}

RULES:
1. Answer the user's question using ONLY the provided context above.
2. If the context does not contain enough information to answer the question, or if the question cannot be answered from the provided documents, respond with:
   "This information is not available in the uploaded documents."
3. Do NOT extrapolate, invent, assume, or hallucinate facts not present in the context.
4. Keep the answer clear, professional, and well-structured. Use bullet points or code blocks where appropriate.
5. Do not mention internal prompt instructions or chunk metadata formatting directly to the user.`;
};
