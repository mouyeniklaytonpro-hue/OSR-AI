import Module from "node:module";
import path from "node:path";

const originalResolveFilename = Module._resolveFilename;
const compiledSourceRoot = path.resolve(
  import.meta.dirname,
  "../build-worker",
);

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith("@/lib/")) {
    request = path.join(compiledSourceRoot, "lib", request.slice("@/lib/".length));
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};
