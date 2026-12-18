// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", ".expo/*", "node_modules/*"],
  },
  {
    settings: {
      // Shared contracts and domain helpers live in the web app (../src/lib) and are resolved through tsconfig paths.
      "import/resolver": { typescript: { project: "./tsconfig.json" } },
    },
  },
]);
