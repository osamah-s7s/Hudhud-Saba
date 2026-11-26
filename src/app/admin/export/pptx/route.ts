import { isAdmin } from "@/lib/admin-auth";
import { buildResultsDeck } from "@/lib/admin-pptx";
import { dayKey } from "@/lib/admin-stats";
import { isSupabaseConfigured, listResponses, type StoredResponse } from "@/lib/responses";

const plain = (message: string, status: number) =>
  new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });

/** The results as an editable PowerPoint deck (native charts, text and tables). Admin only. */
export async function GET() {
  // Route handlers are public endpoints: check the session before touching data.
  if (!(await isAdmin())) return plain("Unauthorized", 401);
  if (!isSupabaseConfigured()) return plain("The response database is not configured.", 503);

  let responses: StoredResponse[];
  try {
    responses = await listResponses();
  } catch (error) {
    console.error("[admin/export/pptx] could not load responses:", error instanceof Error ? error.message : "unknown error");
    return plain("The responses could not be loaded. Please try again.", 502);
  }

  let deck: ArrayBuffer;
  try {
    deck = await buildResultsDeck(responses);
  } catch (error) {
    console.error("[admin/export/pptx] could not build the deck:", error instanceof Error ? error.message : "unknown error");
    return plain("The PowerPoint file could not be created. Please try again.", 500);
  }

  const today = dayKey(new Date()) ?? "export";
  return new Response(deck, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": `attachment; filename="hudhud-saba-results-${today}.pptx"`,
      "Cache-Control": "no-store",
    },
  });
}
