import dotenv from "dotenv"
dotenv.config({ path: "../../.././..env" })
import Groq from "groq-sdk"

const client = new Groq({
    apiKey: process.env.GROQ_API_KEY,
})

async function generateHyDE(query: string): Promise<string> {
    const response = await client.chat.completions.create({
        model: "openai/gpt-oss-20b",
        messages: [
            {
                role: "system",
                content: `
              Write a hypothetical technical passage
              that could answer the user's question.

              It is only for semantic search.
              Do not claim that it comes from a real document.
        `,
            },
            {
                role: "user",
                content: query,
            },
        ],
        temperature: 0.3,
    })

    return response.choices[0].message.content ?? ""
}