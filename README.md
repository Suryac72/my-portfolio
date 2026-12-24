This is a [Next.js](https://nextjs.org/) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `pages/index.tsx`. The page auto-updates as you edit the file.

[API routes](https://nextjs.org/docs/api-routes/introduction) can be accessed on [http://localhost:3000/api/hello](http://localhost:3000/api/hello). This endpoint can be edited in `pages/api/hello.ts`.

The `pages/api` directory is mapped to `/api/*`. Files in this directory are treated as [API routes](https://nextjs.org/docs/api-routes/introduction) instead of React pages.

This project uses [`next/font`](https://nextjs.org/docs/basic-features/font-optimization) to automatically optimize and load Inter, a custom Google Font.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js/) - your feedback and contributions are welcome!

## Automatic Sanity resume ingestion

The `Ingest Sanity profile data` GitHub Actions workflow runs when it receives
the `sanity-resume-updated` repository-dispatch event. It also supports manual
runs from the Actions tab. The ingestion replaces existing `bio` and `resume`
chunks so old resume content is not left in Pinecone.

### GitHub configuration

Add these repository secrets under **Settings > Secrets and variables > Actions**.
The names must match the workflow:

| Name | Type |
| --- | --- |
| `NEXT_PUBLIC_SANITY_PROJECT_ID` | Secret |
| `NEXT_PUBLIC_SANITY_DATASET` | Secret |
| `PINECONE_API_KEY` | Secret |
| `PINECONE_INDEX` | Secret |

### Sanity webhook configuration

Create an enabled webhook in **sanity.io/manage > API > Webhooks** with:

- **URL:** `https://api.github.com/repos/OWNER/REPOSITORY/dispatches`
- **Method:** `POST`
- **Trigger on:** Update
- **Filter:** `_type == "profile" && delta::changedAny(resume.asset._ref)`
- **Projection:**

  ```groq
  {
    "event_type": "sanity-resume-updated",
    "client_payload": {
      "documentId": _id,
      "assetId": after().resume.asset._ref
    }
  }
  ```

- **HTTP headers:**
  - `Accept: application/vnd.github+json`
  - `Authorization: Bearer <TOKEN>`
  - `X-GitHub-Api-Version: 2022-11-28`

Use a fine-grained GitHub token restricted to this repository with **Contents:
write** permission. Keep the token only in the Sanity webhook header; do not put
it in the projection or repository files. A published change to the profile's
resume asset reference will dispatch the workflow.

## Deploy on Vercel

Before deploying, add `NEXT_PUBLIC_SANITY_PROJECT_ID` and
`NEXT_PUBLIC_SANITY_DATASET` under **Project Settings > Environment Variables**
in Vercel. Set them for each environment you deploy (Production, Preview, or
Development), then redeploy. Get these values from your Sanity project settings;
the local `.env` file is not uploaded to Vercel.

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.
