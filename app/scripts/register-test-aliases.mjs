import Module from "node:module";
import path from "node:path";

const originalResolveFilename = Module._resolveFilename;
const originalLoad = Module._load;
const compiledSourceRoot = path.resolve(
  import.meta.dirname,
  "../build-tests/lib",
);

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request.startsWith("@/lib/")) {
    request = path.join(compiledSourceRoot, request.slice("@/lib/".length));
  }
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

Module._load = function (request, parent, isMain) {
  if (request.endsWith(".module.css")) {
    return new Proxy({}, { get: (_, property) => property === "__esModule" ? false : property });
  }
  if (request.endsWith(".css")) return {};
  return originalLoad.call(this, request, parent, isMain);
};
