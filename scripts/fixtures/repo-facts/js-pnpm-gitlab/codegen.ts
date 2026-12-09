import type { CodegenConfig } from "@graphql-codegen/cli";

const config: CodegenConfig = {
  schema: "schema.graphql",
  documents: ["apps/web/src/**/*.tsx"],
  generates: {
    "apps/web/src/gql/": { preset: "client" },
  },
};

export default config;
