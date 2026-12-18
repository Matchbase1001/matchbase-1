// The app shares pure TypeScript (API contracts, domain labels and time helpers) with the
// web app through ../src/lib. Metro only watches that folder, so nothing from the Next.js
// server tree (../src/server) can be bundled, and packages resolve from this project first.
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const sharedRoot = path.resolve(projectRoot, "../src/lib");

const config = getDefaultConfig(projectRoot);
config.watchFolders = [...(config.watchFolders ?? []), sharedRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules")];

module.exports = config;
