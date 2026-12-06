import { defineCollection } from "astro:content";
import { docsCollection, withNimbusMarkdown } from "@cloudflare/nimbus-docs/content";
import { eckoDocsLoader } from "./lib/docs-loader";

export const collections = {
  // The repo's public Markdown (src/docs.ts), served at /docs/ by src/pages/docs/[...slug].astro.
  ecko: defineCollection({
    loader: withNimbusMarkdown(eckoDocsLoader()),
    schema: docsCollection().schema,
  }),
};
