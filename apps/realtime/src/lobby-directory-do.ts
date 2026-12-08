import { DurableObject } from "cloudflare:workers";
import {
  DifficultySchema,
  MAX_PLAYERS,
  PublicRoomSummarySchema,
  PublicRoomsResponseSchema,
  QuickMatchRequestSchema,
  QuickMatchResponseSchema,
  RoomCodeSchema,
  RoomStatusSchema,
  generateRoomCode,
  normalizeRoomCode,
  type Difficulty,
  type PublicRoomSummary,
  type QuickMatchResponse,
  type RoomStatus,
} from "@typing-game/shared";
import { z } from "zod";
import type { RealtimeEnv } from "./env";

export const MAX_PUBLIC_ROOMS = 500;
export const LOBBY_DIRECTORY_ID = "global";
const MAX_ROOM_CODE_ATTEMPTS = 5;

const UpsertPublicRoomSchema = z.object({
  roomCode: RoomCodeSchema,
  difficulty: DifficultySchema,
  playerCount: z.number().int().min(0).max(MAX_PLAYERS),
  maxPlayers: z.number().int().min(1).max(MAX_PLAYERS).default(MAX_PLAYERS),
  status: RoomStatusSchema,
  createdAt: z.number().int().nonnegative().optional(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type UpsertPublicRoomInput = z.infer<typeof UpsertPublicRoomSchema>;

interface PublicRoomSqlRow {
  room_code: string;
  difficulty: string;
  player_count: number;
  max_players: number;
  status: string;
  created_at: number;
  updated_at: number;
  [key: string]: SqlStorageValue;
}

/**
 * Resolves the singleton LobbyDirectoryDO stub used for public matchmaking and room browsing.
 */
export function getLobbyDirectoryStub(
  env: RealtimeEnv,
): DurableObjectStub<LobbyDirectoryDO> {
  return env.LOBBY_DIRECTORY.get(
    env.LOBBY_DIRECTORY.idFromName(LOBBY_DIRECTORY_ID),
  );
}

/**
 * SQLite-backed Durable Object maintaining up to MAX_PUBLIC_ROOMS (500) active public rooms.
 */
export class LobbyDirectoryDO extends DurableObject<RealtimeEnv> {
  private queue: Promise<void> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: RealtimeEnv) {
    super(ctx, env);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS public_rooms (
        room_code TEXT PRIMARY KEY,
        difficulty TEXT NOT NULL,
        player_count INTEGER NOT NULL,
        max_players INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_public_rooms_matchmaking
        ON public_rooms (status, difficulty, player_count, created_at);
    `);
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private countRows(): number {
    const row = this.ctx.storage.sql
      .exec<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM public_rooms")
      .one();
    return Number(row.cnt ?? 0);
  }

  private upsertRoomInternal(input: UpsertPublicRoomInput): number {
    const now = input.updatedAt ?? Date.now();
    const createdAt = input.createdAt ?? now;

    const existing = this.ctx.storage.sql
      .exec<{ room_code: string }>(
        "SELECT room_code FROM public_rooms WHERE room_code = ? LIMIT 1",
        input.roomCode,
      )
      .toArray();

    if (existing.length > 0) {
      this.ctx.storage.sql.exec(
        `UPDATE public_rooms
         SET difficulty = ?, player_count = ?, max_players = ?, status = ?, updated_at = ?
         WHERE room_code = ?`,
        input.difficulty,
        input.playerCount,
        input.maxPlayers,
        input.status,
        now,
        input.roomCode,
      );
      return this.countRows();
    }

    let currentCount = this.countRows();
    while (currentCount >= MAX_PUBLIC_ROOMS) {
      const victimRows = this.ctx.storage.sql
        .exec<{ room_code: string }>(
          `SELECT room_code
           FROM public_rooms
           ORDER BY
             CASE WHEN status NOT IN ('waiting', 'countdown') THEN 0 ELSE 1 END ASC,
             CASE WHEN player_count = 0 THEN 0 ELSE 1 END ASC,
             updated_at ASC,
             created_at ASC,
             rowid ASC
           LIMIT 1`,
        )
        .toArray();

      if (victimRows.length === 0) {
        break;
      }

      this.ctx.storage.sql.exec(
        "DELETE FROM public_rooms WHERE room_code = ?",
        victimRows[0]!.room_code,
      );
      currentCount -= 1;
    }

    this.ctx.storage.sql.exec(
      `INSERT INTO public_rooms (
         room_code, difficulty, player_count, max_players, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      input.roomCode,
      input.difficulty,
      input.playerCount,
      input.maxPlayers,
      input.status,
      createdAt,
      now,
    );

    return this.countRows();
  }

  private removeRoomInternal(roomCode: string): boolean {
    const normalized = normalizeRoomCode(roomCode);
    const existing = this.ctx.storage.sql
      .exec<{ room_code: string }>(
        "SELECT room_code FROM public_rooms WHERE room_code = ? LIMIT 1",
        normalized,
      )
      .toArray();
    if (existing.length === 0) {
      return false;
    }
    this.ctx.storage.sql.exec(
      "DELETE FROM public_rooms WHERE room_code = ?",
      normalized,
    );
    return true;
  }

  private listOpenRoomsInternal(): PublicRoomSummary[] {
    const rows = this.ctx.storage.sql
      .exec<PublicRoomSqlRow>(
        `SELECT room_code, difficulty, player_count, max_players, status, created_at, updated_at
         FROM public_rooms
         WHERE status IN ('waiting', 'countdown')
           AND player_count < max_players
         ORDER BY created_at ASC, rowid ASC`,
      )
      .toArray();

    return rows.map((row) =>
      PublicRoomSummarySchema.parse({
        roomCode: row.room_code,
        difficulty: row.difficulty as Difficulty,
        playerCount: Number(row.player_count),
        maxPlayers: Number(row.max_players),
        status: row.status as RoomStatus,
        createdAt: Number(row.created_at),
      }),
    );
  }

  async upsertRoom(input: UpsertPublicRoomInput): Promise<number> {
    return this.enqueue(async () => {
      const parsed = UpsertPublicRoomSchema.parse(input);
      return this.upsertRoomInternal(parsed);
    });
  }

  async removeRoom(roomCode: string): Promise<boolean> {
    return this.enqueue(async () => this.removeRoomInternal(roomCode));
  }

  async listOpenRooms(): Promise<PublicRoomSummary[]> {
    return this.enqueue(async () => this.listOpenRoomsInternal());
  }

  async getTotalRoomCount(): Promise<number> {
    return this.enqueue(async () => this.countRows());
  }

  async quickMatch(
    difficulty: Difficulty,
  ): Promise<{ status: 200 | 201; payload: QuickMatchResponse }> {
    return this.enqueue(async () => {
      const candidates = this.ctx.storage.sql
        .exec<PublicRoomSqlRow>(
          `SELECT room_code, difficulty, player_count, max_players, status, created_at, updated_at
           FROM public_rooms
           WHERE difficulty = ?
             AND status IN ('waiting', 'countdown')
             AND player_count < max_players
           ORDER BY created_at ASC, rowid ASC
           LIMIT 1`,
          difficulty,
        )
        .toArray();

      if (candidates.length > 0) {
        const roomCode = candidates[0]!.room_code;
        return {
          status: 200,
          payload: QuickMatchResponseSchema.parse({
            roomCode,
            inviteUrl: `/room/${roomCode}`,
            visibility: "public",
            difficulty,
            created: false,
          }),
        };
      }

      const now = Date.now();
      for (let attempt = 0; attempt < MAX_ROOM_CODE_ATTEMPTS; attempt += 1) {
        const roomCode = generateRoomCode();
        const clash = this.ctx.storage.sql
          .exec<{ room_code: string }>(
            "SELECT room_code FROM public_rooms WHERE room_code = ? LIMIT 1",
            roomCode,
          )
          .toArray();
        if (clash.length > 0) {
          continue;
        }

        const stub = this.env.ROOMS.get(this.env.ROOMS.idFromName(roomCode));
        const initRes = await stub.fetch("https://room.internal/internal/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomCode,
            visibility: "public",
            difficulty,
            createdAt: now,
          }),
        });
        await initRes.body?.cancel().catch(() => undefined);

        if (initRes.status === 409) {
          continue;
        }

        if (!initRes.ok) {
          throw new Error(`Failed to initialize public room (${initRes.status})`);
        }

        this.upsertRoomInternal({
          roomCode,
          difficulty,
          playerCount: 0,
          maxPlayers: MAX_PLAYERS,
          status: "waiting",
          createdAt: now,
          updatedAt: now,
        });

        return {
          status: 201,
          payload: QuickMatchResponseSchema.parse({
            roomCode,
            inviteUrl: `/room/${roomCode}`,
            visibility: "public",
            difficulty,
            created: true,
          }),
        };
      }

      throw new Error("ROOM_ALLOCATION_FAILED");
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/internal/quick-match") {
      let body: unknown = {};
      const text = await request.text();
      if (text.trim().length > 0) {
        try {
          body = JSON.parse(text);
        } catch {
          return Response.json(
            { code: "INVALID_REQUEST", message: "Malformed JSON request body" },
            { status: 400 },
          );
        }
      }
      const parsed = QuickMatchRequestSchema.safeParse(body);
      if (!parsed.success) {
        return Response.json(
          { code: "INVALID_REQUEST", message: "Invalid quick-match parameters" },
          { status: 400 },
        );
      }

      try {
        const result = await this.quickMatch(parsed.data.difficulty);
        return Response.json(result.payload, { status: result.status });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "ROOM_ALLOCATION_FAILED"
        ) {
          return Response.json(
            {
              code: "ROOM_ALLOCATION_FAILED",
              message: "Unable to allocate unique room code",
            },
            { status: 503 },
          );
        }
        return Response.json(
          { code: "INTERNAL_ERROR", message: "Failed to allocate public room" },
          { status: 500 },
        );
      }
    }

    if (request.method === "GET" && url.pathname === "/internal/rooms") {
      const rooms = await this.listOpenRooms();
      return Response.json(PublicRoomsResponseSchema.parse({ rooms }), {
        status: 200,
      });
    }

    if (request.method === "POST" && url.pathname === "/internal/rooms") {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "INVALID_JSON" }, { status: 400 });
      }

      const parsed = UpsertPublicRoomSchema.safeParse(body);
      if (!parsed.success) {
        return Response.json({ error: "INVALID_ROOM_ENTRY" }, { status: 400 });
      }

      const totalCount = await this.upsertRoom(parsed.data);
      return Response.json({ ok: true, totalCount }, { status: 200 });
    }

    const deleteMatch = /^\/internal\/rooms\/([^/]+)$/.exec(url.pathname);
    if (request.method === "DELETE" && deleteMatch) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(deleteMatch[1]!);
      } catch {
        return Response.json({ error: "INVALID_ROOM_CODE" }, { status: 400 });
      }
      const deleted = await this.removeRoom(decoded);
      return Response.json({ ok: true, deleted }, { status: 200 });
    }

    if (request.method === "GET" && url.pathname === "/internal/stats") {
      const totalCount = await this.getTotalRoomCount();
      return Response.json({ totalCount }, { status: 200 });
    }

    return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  }
}
