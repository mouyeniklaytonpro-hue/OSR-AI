import { readFile } from "node:fs/promises";
import { join } from "node:path";

const portraits = new Set(["alex.jpg", "elena.jpg", "marcus.jpg", "lina.jpg", "yanis.jpg", "Jarvis.jpg", "darius.jpg", "nisha.jpg", "kaito.jpg", "naomi.jpg"]);

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!portraits.has(file)) return new Response("Portrait introuvable.", { status: 404 });
  const image = await readFile(join(process.cwd(), "..", "public", "agents", file));
  return new Response(image, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
}
