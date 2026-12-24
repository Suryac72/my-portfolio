import dotenv from "dotenv";
import fs from "fs";
import { pipeline } from "stream/promises";
import { Readable } from "stream";
import { createClient } from "@sanity/client";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { Document } from "@langchain/core/documents";
import type { DocumentRecord } from "@pinecone-database/pinecone";
import { getEmbeddings } from "../utils/embeddings";
import { connectToPineconeDocuments } from "../utils/pinecone-documents";

dotenv.config();

const sanity = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID!,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET!,
  apiVersion: "2023-05-03",
  useCdn: false,
});

async function downloadPdf(url: string, outputPath: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Failed to fetch PDF");
  await pipeline(
    Readable.fromWeb(response.body as any),
    fs.createWriteStream(outputPath)
  );
}

async function run() {
  console.log("🚀 Starting ingestion");

  const data = await sanity.fetch(`
    *[_type == "profile"][0] {
      bio,
      "resumeAssetId": resume.asset._ref,
      "resumeUrl": resume.asset->url
    }
  `);

  if (!data) throw new Error("No data found");

  const docs: Document[] = [];

  if (data.bio) {
    docs.push(new Document({
      pageContent: data.bio,
      metadata: { source: "bio" },
    }));
  }

  if (data.resumeUrl) {
    const path = "./resume.pdf";
    await downloadPdf(data.resumeUrl, path);
    const loader = new PDFLoader(path);
    const pdfDocs = await loader.load();
    pdfDocs.forEach(d => d.metadata.source = "resume");
    docs.push(...pdfDocs);
    fs.unlinkSync(path);
  }

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: 500,
    chunkOverlap: 50,
  });

  const chunks = await splitter.splitDocuments(docs);

  const { index, embeddedField, denseVectorField, textFields } =
    await connectToPineconeDocuments();
  const embeddings = denseVectorField ? getEmbeddings() : undefined;
  const batchSize = 32;
  const sourceChunkCounts = new Map<string, number>();
  const documentsToUpsert: DocumentRecord[] = [];

  for (let offset = 0; offset < chunks.length; offset += batchSize) {
    const batch = chunks.slice(offset, offset + batchSize);
    const vectors = embeddings
      ? await embeddings.embedDocuments(batch.map((chunk) => chunk.pageContent))
      : undefined;
    const documents = batch.map((chunk, batchIndex) => {
      const source = String(chunk.metadata.source ?? "document");
      const chunkNumber = sourceChunkCounts.get(source) ?? 0;
      sourceChunkCounts.set(source, chunkNumber + 1);
      const document: DocumentRecord = {
        _id: `${source}#${chunkNumber}`,
        pageContent: chunk.pageContent,
        source,
      };

      for (const field of textFields) {
        document[field] = chunk.pageContent;
      }

      if (source === "resume" && data.resumeAssetId) {
        document.resumeAssetId = data.resumeAssetId;
      }

      if (denseVectorField && vectors) {
        document[denseVectorField] = vectors[batchIndex];
      }

      return document;
    });

    documentsToUpsert.push(...documents);
  }

  for (const source of ["bio", "resume"]) {
    await index.documents.delete({
      filter: { source: { $eq: source } },
    });
  }

  for (let offset = 0; offset < documentsToUpsert.length; offset += batchSize) {
    await index.documents.upsert({
      documents: documentsToUpsert.slice(offset, offset + batchSize),
    });
  }

  console.log("✅ Ingestion complete");
}

run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
