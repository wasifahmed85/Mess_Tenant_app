import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  target: "node22",
  outDir: "dist",
  clean: true,
  // Workspace packages ship TypeScript source, so they are bundled into the server.
  noExternal: [/^@messmate\//],
});
