import type { NextApiRequest, NextApiResponse } from "next";
import { PromptTemplate } from "@langchain/core/prompts";
import { RunnableSequence } from "@langchain/core/runnables";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { ChatGroq } from "@langchain/groq";
import { createClient } from "@sanity/client";
import { CHATBOT_PROMPT } from "@/utils/constants";
import { getEmbeddings } from "@/utils/embeddings";
import { connectToPineconeDocuments } from "@/utils/pinecone-documents";
import dotenv from "dotenv";

dotenv.config();

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { message } = req.body;
    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Message required" });
    }

    const asksAboutEmployment =
      /\b(current(?:ly)?|present|company|employer|employment|job|role|position|work)\b/i.test(
        message
      );
    let resumeAssetId: string | null = null;
    if (asksAboutEmployment) {
      const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
      const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET;
      if (!projectId || !dataset) {
        throw new Error("Sanity project ID and dataset must be configured");
      }

      const sanity = createClient({
        projectId,
        dataset,
        apiVersion: "2023-05-03",
        useCdn: false,
      });
      resumeAssetId = await sanity.fetch(
        `*[_type == "profile"][0].resume.asset._ref`
      );

      if (!resumeAssetId) {
        return res.status(200).json({
          text: "I can't confirm Surya's current company because there is no resume attached to his Sanity profile.",
          sources: [],
        });
      }
    }
    const employmentFilter = resumeAssetId
      ? {
          source: { $eq: "resume" },
          resumeAssetId: { $eq: resumeAssetId },
        }
      : undefined;

    const {
      index,
      embeddedField,
      denseVectorField,
    } = await connectToPineconeDocuments();
    let scoreBy;
    if (embeddedField) {
      scoreBy = [{ type: "embed" as const, fields: [embeddedField], query: message }];
    } else if (denseVectorField) {
      scoreBy = [
        {
          type: "dense_vector" as const,
          fields: [denseVectorField],
          values: await getEmbeddings().embedQuery(message),
        },
      ];
    } else {
      throw new Error("Pinecone index has no supported semantic search field");
    }
    const results = await index.documents.search({
      topK: 5,
      scoreBy,
      ...(employmentFilter ? { filter: employmentFilter } : {}),
      includeFields: ["pageContent", "source"],
    });
    const docs = results.matches.map((match) => {
      const pageContent = match.pageContent;
      if (typeof pageContent !== "string") {
        throw new Error("Pinecone result is missing pageContent text");
      }

      return {
        pageContent,
        source: typeof match.source === "string" ? match.source : "profile",
      };
    });
    if (asksAboutEmployment && docs.length === 0) {
      return res.status(200).json({
        text: "I couldn't verify Surya's current company from the latest uploaded resume yet. Please try again after the Sanity ingestion workflow completes.",
        sources: [],
      });
    }

    const context = docs
      .map((doc) => {
        const source = doc.source === "resume" ? "Latest resume" : "Sanity bio";
        return `[Source: ${source}]\n${doc.pageContent}`;
      })
      .join("\n\n---\n\n");

    const model = new ChatGroq({
      apiKey: process.env.GROQ_API_KEY!,
      model: process.env.GROQ_MODEL_NAME || "llama-3-8b-instant",
    });

    const chain = RunnableSequence.from([
      PromptTemplate.fromTemplate(CHATBOT_PROMPT),
      model,
      new StringOutputParser(),
    ]);

    const response = await chain.invoke({
      context,
      question: message,
    });

    res.status(200).json({
      text: response,
      sources: Array.from(new Set(docs.map((doc) => doc.source))),
    });

  } catch (err) {
    console.error("❌ RAG Error:", err);
    res.status(500).json({ error: "Internal Server Error" });
  }
}
