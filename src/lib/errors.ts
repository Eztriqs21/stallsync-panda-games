export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = "AppError";
  }
}

export function errorResponseBody(error: unknown): { status: number; body: Record<string, unknown> } {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        ok: false,
        error: error.code,
        message: error.message,
        ...(error.code === "BUSY" ? { retryable: true } : {}),
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }
  console.error("[stallsync] unhandled error", error);
  return {
    status: 500,
    body: { ok: false, error: "INTERNAL_ERROR", message: "Something went wrong. Please try again." },
  };
}

export function jsonError(error: unknown, headers: Record<string, string> = {}): Response {
  const { status, body } = errorResponseBody(error);
  return Response.json(body, { status, headers });
}
