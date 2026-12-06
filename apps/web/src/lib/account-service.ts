import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db";
import { users } from "../db/schema";
import type { AuthenticatedUser } from "./session";

export type AccountSessionIdentity = Pick<AuthenticatedUser, "id">;

export interface DeleteAccountParams {
  db: AppDatabase | null;
  session: AccountSessionIdentity | null;
  confirmation: unknown;
}

export type DeleteAccountResult =
  | { status: 200; body: { deleted: true } }
  | {
      status: 400 | 401 | 404 | 503;
      body: {
        error:
          | "UNAUTHORIZED"
          | "DATABASE_NOT_CONFIGURED"
          | "CONFIRMATION_REQUIRED"
          | "USER_NOT_FOUND";
      };
    };

export async function handleDeleteAccount({
  db,
  session,
  confirmation,
}: DeleteAccountParams): Promise<DeleteAccountResult> {
  if (!session) {
    return { status: 401, body: { error: "UNAUTHORIZED" } };
  }

  if (!db) {
    return { status: 503, body: { error: "DATABASE_NOT_CONFIGURED" } };
  }

  if (confirmation !== "DELETE") {
    return { status: 400, body: { error: "CONFIRMATION_REQUIRED" } };
  }

  const deletedRows = await db.transaction(async (tx) => {
    return tx
      .delete(users)
      .where(eq(users.id, session.id))
      .returning({ id: users.id });
  });

  if (deletedRows.length === 0) {
    return { status: 404, body: { error: "USER_NOT_FOUND" } };
  }

  return { status: 200, body: { deleted: true } };
}
