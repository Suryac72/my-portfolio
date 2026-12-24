// import { HuggingFaceTransformersEmbeddings } from "@langchain/community/embeddings/huggingface_transformers";
// import { PineconeEmbeddings } from "@langchain/pinecone";
// import dotenv from "dotenv";

// dotenv.config();

// console.log("NODE_ENV:", process.env.NODE_ENV);
// export function getEmbeddings() {
//   // 🔴 PRODUCTION (Vercel / Netlify / Firebase)
//   if (process.env.NODE_ENV === "production") {
//     console.log("🔗 Using Pinecone hosted embeddings");

//     return new PineconeEmbeddings({
//       apiKey: process.env.PINECONE_API_KEY!,
//       model: "multilingual-e5-large", // or text-embedding-3-small equivalent
//     });
//   }

//   // 🟢 LOCAL DEVELOPMENT
//   console.log("🧠 Using local HuggingFace embeddings");

//   return new HuggingFaceTransformersEmbeddings({
//     model: "Xenova/bge-large-en-v1.5",
//   });
// }

import { Embeddings } from "@langchain/core/embeddings";
import { Pinecone } from "@pinecone-database/pinecone";
import dotenv from "dotenv";

dotenv.config();

class PineconeHostedEmbeddings extends Embeddings {
  private readonly pinecone: Pinecone;

  constructor() {
    super({});
    const apiKey = process.env.PINECONE_API_KEY;
    if (!apiKey) throw new Error("PINECONE_API_KEY must be configured");
    this.pinecone = new Pinecone({ apiKey });
  }

  private async embed(texts: string[], inputType: "passage" | "query") {
    if (texts.length === 0) return [];

    const result = await this.caller.call(() =>
      this.pinecone.inference.embed({
        model: "multilingual-e5-large",
        inputs: texts,
        parameters: { inputType },
      })
    );

    if (result.data.length !== texts.length) {
      throw new Error(
        `Pinecone returned ${result.data.length} embeddings for ${texts.length} inputs`
      );
    }

    return result.data.map((embedding) => {
      if (embedding.vectorType !== "dense") {
        throw new Error("Pinecone returned a non-dense embedding");
      }
      if (embedding.values.length === 0) {
        throw new Error("Pinecone returned an empty dense embedding");
      }
      return embedding.values;
    });
  }

  async embedDocuments(texts: string[]) {
    return this.embed(texts, "passage");
  }

  async embedQuery(text: string) {
    const [embedding] = await this.embed([text], "query");
    if (!embedding) throw new Error("Pinecone returned no query embedding");
    return embedding;
  }
}

export function getEmbeddings() {
  console.log("🔗 Using Pinecone hosted embeddings (multilingual-e5-large)");

  return new PineconeHostedEmbeddings();
}
