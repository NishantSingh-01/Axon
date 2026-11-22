import { documentQueue } from "@axon/queue";

async function testRetry() {
    try {
        const job = await documentQueue.add("retry-test", {
            documentId: "retry-test",
            userId: "retry-test",
        }, {
            jobId: `retry-test-${Date.now()}`,
        });

        console.log("Retry test job added:", job.id);
    } catch (error) {
        console.error("Error adding job:", error);
    } finally {
        await documentQueue.close();
        console.log("Queue connection closed.");
    }
}

testRetry();