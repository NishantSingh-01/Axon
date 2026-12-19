import dotenv from "dotenv";
dotenv.config({ path: "../../.env" });
import Groq from "groq-sdk";



const client = new Groq({
    apiKey: process.env.GROQ_API_KEY,
})

async function multiQuery(query: string): Promise<string[]> {
    const response = await client.chat.completions.create({
        model: "openai/gpt-oss-20b",
        messages: [
            {
                role: "system",
                content: `
          Generate 4 alternative search queries
          for the same information need.

          Return a JSON array.
        `
            },
            {
                role: "user",
                content: query
            }
        ]
    });

    const res = await response.choices[0].message.content ?? "[]"
    const parsed = JSON.parse(res)
    return parsed;
}


