import { Pinecone } from "@pinecone-database/pinecone";

export async function connectToPineconeDocuments() {
  const apiKey = process.env.PINECONE_API_KEY;
  const indexName = process.env.PINECONE_INDEX;

  if (!apiKey || !indexName) {
    throw new Error("PINECONE_API_KEY and PINECONE_INDEX must be configured");
  }

  const pinecone = new Pinecone({ apiKey });
  const description = await pinecone.describeIndex(indexName);
  const schemaFields = Object.entries(description.schema.fields);
  const embeddedField = schemaFields.find(
    ([, field]) =>
      "type" in field &&
      field.type === "string" &&
      field.embed !== undefined
  )?.[0];
  const denseVectorField = schemaFields.find(
    ([, field]) => "type" in field && field.type === "dense_vector"
  )?.[0];
  const textFields = schemaFields
    .filter(([, field]) => {
      if (!("type" in field) || field.type !== "string") return false;
      return (
        field.embed !== undefined ||
        field.sparseEmbed !== undefined ||
        field.fullTextSearch !== undefined
      );
    })
    .map(([name]) => name);

  if (!embeddedField && !denseVectorField) {
    throw new Error(
      `Pinecone index "${indexName}" must have an embedded text or dense vector field`
    );
  }

  return {
    index: pinecone.index({ name: indexName }),
    embeddedField,
    denseVectorField,
    textFields,
  };
}
