// scripts/patch-prisma-wasm.js
const fs = require("fs");
const path = require("path");

const wasmSrc = path.join(
  __dirname,
  "../src/generated/prisma/internal/query_compiler_fast_bg.wasm"
);
const serverFuncDir = path.join(
  __dirname,
  "../dist/server/_expo/functions/api/auth"
);
const wasmDest = path.join(serverFuncDir, "query_compiler_fast_bg.wasm");

fs.copyFileSync(wasmSrc, wasmDest);

const bundlePath = path.join(serverFuncDir, "[...auth]+api.js");
let code = fs.readFileSync(bundlePath, "utf8");

// 1. Prepend a static top-level ESM import so workerd precompiles the .wasm into a WebAssembly.Module
const wasmImport = 'import __prismaWasm from "./query_compiler_fast_bg.wasm";\n';
if (!code.startsWith(wasmImport)) {
  code = wasmImport + code;
}

// 2. Replace getQueryCompilerWasmModule to return __prismaWasm directly
const key = "getQueryCompilerWasmModule:";
const keyIdx = code.indexOf(key);
if (keyIdx === -1) {
  throw new Error("Could not find getQueryCompilerWasmModule in bundle");
}

const bodyStart = code.indexOf("{", keyIdx);
let depth = 0;
let bodyEnd = -1;

for (let i = bodyStart; i < code.length; i++) {
  if (code[i] === "{") depth++;
  else if (code[i] === "}") {
    depth--;
    if (depth === 0) {
      bodyEnd = i;
      break;
    }
  }
}

const replacement =
  "getQueryCompilerWasmModule:async function(){return __prismaWasm}";

code = code.slice(0, keyIdx) + replacement + code.slice(bodyEnd + 1);
fs.writeFileSync(bundlePath, code);
console.log("Patched top-level static WASM import successfully");
