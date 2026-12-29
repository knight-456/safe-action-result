import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    zod: "src/zod.ts",
    prisma: "src/prisma.ts",
    postgres: "src/postgres.ts",
    next: "src/next.ts",
    "react-hook-form": "src/react-hook-form.ts",
  },
  format: ["cjs", "esm"],
  dts: true,
  clean: true,
  splitting: false,
  sourcemap: true,
  treeshake: true,
});
