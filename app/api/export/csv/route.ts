import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, csvCell, fail, transactionsToCsv } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { toTransactionDTO } from "@/lib/dto";
import { getTransactionsForExport } from "@/services/transactions";
import { slugify } from "@/services/stalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/export/csv?includeVoided=true — streams a clean CSV of all transactions. */
export async function GET(req: NextRequest) {
  try {
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { allowSecret: true });
    const includeVoidedParam = req.nextUrl.searchParams.get("includeVoided");
    const includeVoided = includeVoidedParam === "true" || includeVoidedParam === "1";
    const rows = await getTransactionsForExport(appDb, auth.stall.id, includeVoided);
    const csv = transactionsToCsv(rows.map(toTransactionDTO), auth.stall.currency);
    const day = new Date().toISOString().slice(0, 10);
    const filename = `stallsync-${slugify(auth.stall.name)}-transactions-${day}.csv`;

    // Emit as a byte stream in small chunks; file size stays tiny even at 100k rows.
    const bytes = new TextEncoder().encode(csv);
    const chunkSize = 16 * 1024;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < bytes.length; offset += chunkSize) {
          controller.enqueue(bytes.subarray(offset, offset + chunkSize));
        }
        controller.close();
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${csvCell(filename, false)}"`,
        "Cache-Control": "no-store",
        "X-Stallsync-Rows": String(rows.length),
      },
    });
  } catch (error) {
    return fail(error);
  }
}
