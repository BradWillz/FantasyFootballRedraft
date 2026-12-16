import { getLadbrokesContext } from "@/lib/ladbrokes";
import { getPostseasonData } from "@/lib/ladbrokes-postseason";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const season = url.searchParams.get("season") ?? undefined;
  const rosterId = Number(url.searchParams.get("rosterId"));
  if (!Number.isInteger(rosterId) || rosterId < 1) return new Response("Invalid roster", { status: 400 });
  const context = await getLadbrokesContext(season);
  const data = await getPostseasonData(context.leagueId, context.season);
  const avatar = data?.structure.teams.find((team) => team.rosterId === rosterId)?.avatar;
  if (!avatar) return new Response("Avatar unavailable", { status: 404 });
  let target: URL;
  try {
    target = new URL(avatar);
  } catch {
    return new Response("Unsupported avatar", { status: 400 });
  }
  if (target.protocol !== "https:" || target.hostname !== "sleepercdn.com" || target.port) return new Response("Unsupported avatar", { status: 400 });
  const response = await fetch(target, { redirect: "error", signal: AbortSignal.timeout(10000) });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !/^(?:image\/(?:png|jpeg|webp|gif|avif)|application\/octet-stream)(?:;|$)/i.test(type)) return new Response("Avatar unavailable", { status: 502 });
  const length = Number(response.headers.get("content-length"));
  if (length > 2_000_000) return new Response("Avatar too large", { status: 413 });
  if (!response.body) return new Response("Avatar unavailable", { status: 502 });
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2_000_000) {
      await reader.cancel();
      return new Response("Avatar too large", { status: 413 });
    }
    chunks.push(value);
  }
  const image = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { image.set(chunk, offset); offset += chunk.byteLength; }
  const signature = Buffer.from(image.subarray(0, 16));
  const imageType = signature.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? "image/png"
    : signature[0] === 255 && signature[1] === 216 && signature[2] === 255 ? "image/jpeg"
    : signature.subarray(0, 4).toString() === "RIFF" && signature.subarray(8, 12).toString() === "WEBP" ? "image/webp"
    : ["GIF87a", "GIF89a"].includes(signature.subarray(0, 6).toString()) ? "image/gif"
    : signature.subarray(4, 12).toString() === "ftypavif" ? "image/avif" : null;
  if (!imageType) return new Response("Unsupported avatar format", { status: 502 });
  return new Response(image, { headers: { "Content-Type": imageType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
