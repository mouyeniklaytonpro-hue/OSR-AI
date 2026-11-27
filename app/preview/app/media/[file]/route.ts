import { readFile } from "node:fs/promises";
import { join } from "node:path";

const publicImages = new Set(["osr-ai-headquarters.webp"]);

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!publicImages.has(file)) {
    return new Response("Image introuvable.", { status: 404 });
  }
  const image = await readFile(join(process.cwd(), "..", "public", file));
  return new Response(image, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
