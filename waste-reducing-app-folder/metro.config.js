const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

config.resolver.unstable_enablePackageExports = true;


if (!config.resolver.assetExts.includes("wasm")) {
  config.resolver.assetExts.push("wasm");
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.endsWith(".wasm?module")) {
    return context.resolveRequest(
      context,
      moduleName.replace("?module", ""),
      platform
    );
  }
  return context.resolveRequest(context, moduleName, platform);
};


module.exports = config;
