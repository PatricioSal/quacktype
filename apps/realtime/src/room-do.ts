import { DurableObject } from "cloudflare:workers";
import {
  ClientWsHelloMessageSchema,
  ClientWsMessageSchema,
  DifficultySchema,
  InternalSettlementRequestSchema,
  MAX_PLAUSIBLE_WPM_TENTHS,
  MAX_PLAYERS,
  RoomCodeSchema,
  RoomVisibilitySchema,
  WS_CLOSE_CODES,
  WS_RATE_LIMIT_PER_SEC,
  buildSignedSettlementRequest,
  calculateMetrics,
  generatePrompt,
  hasProAccess,
  sanitizeDuckForEntitlement,
  verifyRealtimeJwt,
  type ClientWsMessage,
  type Difficulty,
  type InternalSettlementPlayer,
  type InternalSettlementRequest,
  type PacerBotSpeed,
  type PlayerBadge,
  type PlayerRoleInRoom,
  type RoomPlayerState,
  type RoomSnapshot,
  type RoomStatus,
  type RoomVisibility,
  type ServerWsMessage,
  type TelemetrySummary,
  type WsErrorCode,
} from "@typing-game/shared";
import { z } from "zod";
import {
  DEFAULT_HELLO_TIMEOUT_MS,
  getRoomTimers,
  type RealtimeEnv,
  type RoomTimersConfig,
} from "./env";
import { getLobbyDirectoryStub } from "./lobby-directory-do";
import { computePacerBotProgress } from "./pacer-bot";

const ROOM_STORAGE_KEY = "room";
const MIN_RACE_DURATION_MS = 500;
const PACER_BOT_PLAYER_ID = "bot:pacer";
const MAX_SETTLEMENT_RETRIES = 3;
const MAX_PENDING_SETTLEMENTS = 10;
const IN_FLIGHT_SETTLEMENT_RECOVERY_BUFFER_MS = 2_000;
const PROGRESS_PERSIST_INTERVAL_MS = 2_000;
const MAX_PENDING_UNAUTHENTICATED_SOCKETS = 8;
const MAX_WS_CLOSE_REASON_BYTES = 123;
const MIN_REALTIME_SECRET_LENGTH = 32;
export const HELLO_TIMEOUT_MS = DEFAULT_HELLO_TIMEOUT_MS;
const PUBLIC_PODIUM_CLOSED_REASON =
  "Not enough players remaining for another match. Re-queue via Quick Match or start a solo Pacer Bot sprint.";
const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();

async function deriveGuestPlayerId(trimmedGuestId: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(`guest:${trimmedGuestId}`),
  );
  const hex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return `guest:${hex.slice(0, 24)}`;
}

const InitRoomPayloadSchema = z.object({
  roomCode: RoomCodeSchema,
  visibility: RoomVisibilitySchema,
  difficulty: DifficultySchema.default("easy"),
  createdAt: z.number().int().nonnegative(),
});

export interface RoomPlayerRecord extends RoomPlayerState {
  joinedAt: number;
  telemetrySummary?: TelemetrySummary | null;
}

export interface PendingSettlementState {
  matchId: string;
  payloadJson: string;
  attempts: number;
  nextRetryAt: number;
}

export interface RoomDurableState {
  roomCode: string;
  visibility: RoomVisibility;
  status: RoomStatus;
  difficulty: Difficulty;
  createdAt: number;
  matchId: string | null;
  promptSeed: number | null;
  totalWords: number;
  promptLength: number;
  pacerBotEnabled: boolean;
  pacerBotSpeed: PacerBotSpeed;
  isRanked: boolean;
  countdownEndsAt: number | null;
  raceStartedAt: number | null;
  raceDeadlineAt: number | null;
  autoStartEndsAt: number | null;
  podiumEndsAt: number | null;
  pacerNextTickAt: number | null;
  idleCleanupAt: number | null;
  reconnectDeadlines: Record<string, number>;
  pendingSettlements: PendingSettlementState[];
  players: RoomPlayerRecord[];
}

interface SocketAttachment {
  socketId: string;
  authenticated: boolean;
  playerId: string | null;
  rateTimestamps: number[];
  superseded: boolean;
  connectedAt: number;
}

function createInitialAttachment(now: number): SocketAttachment {
  return {
    socketId: crypto.randomUUID(),
    authenticated: false,
    playerId: null,
    rateTimestamps: [],
    superseded: false,
    connectedAt: now,
  };
}

function readAttachment(ws: WebSocket): SocketAttachment {
  const raw = ws.deserializeAttachment() as Partial<SocketAttachment> | null;
  return {
    socketId:
      typeof raw?.socketId === "string" ? raw.socketId : crypto.randomUUID(),
    authenticated: raw?.authenticated === true,
    playerId: typeof raw?.playerId === "string" ? raw.playerId : null,
    rateTimestamps: Array.isArray(raw?.rateTimestamps)
      ? raw.rateTimestamps
      : [],
    superseded: raw?.superseded === true,
    connectedAt:
      typeof raw?.connectedAt === "number" && Number.isFinite(raw.connectedAt)
        ? raw.connectedAt
        : 0,
  };
}

function truncateCloseReason(reason: string): string {
  const encoded = textEncoder.encode(reason);
  if (encoded.byteLength <= MAX_WS_CLOSE_REASON_BYTES) {
    return reason;
  }
  let end = MAX_WS_CLOSE_REASON_BYTES;
  while (end > 0 && (encoded[end]! & 0xc0) === 0x80) {
    end -= 1;
  }
  return textDecoder.decode(encoded.subarray(0, end));
}

function sendJson(ws: WebSocket, message: ServerWsMessage): void {
  try {
    ws.send(JSON.stringify(message));
  } catch {
    // Ignore errors when writing to a socket that already closed.
  }
}

function closeSocket(ws: WebSocket, code: number, reason: string): void {
  try {
    ws.close(code, truncateCloseReason(reason));
  } catch {
    // Ignore errors when closing an already closed socket.
  }
}

function rejectUnacceptedUpgrade(
  code: WsErrorCode,
  message: string,
  closeCode: number,
): Response {
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();
  sendJson(server, { type: "error", code, message });
  closeSocket(server, closeCode, message);
  return new Response(null, { status: 101, webSocket: client });
}

function toPublicPlayerState(record: RoomPlayerRecord): RoomPlayerState {
  return {
    playerId: record.playerId,
    displayName: record.displayName,
    isGuest: record.isGuest,
    role: record.role,
    status: record.status,
    isHost: record.isHost,
    completedWords: record.completedWords,
    charIndex: record.charIndex,
    wpmTenths: record.wpmTenths,
    grossWpmTenths: record.grossWpmTenths,
    accuracyBps: record.accuracyBps,
    placement: record.placement,
    durationMs: record.durationMs,
    finishedAt: record.finishedAt,
    ...(record.duck ? { duck: record.duck } : {}),
    ...(record.badge ? { badge: record.badge } : {}),
  };
}

function formatPacerBotName(speed: PacerBotSpeed): string {
  return `Pacer Bot (${speed} WPM)`;
}

function createPacerBotPlayer(
  speed: PacerBotSpeed,
  now: number,
): RoomPlayerRecord {
  return {
    playerId: PACER_BOT_PLAYER_ID,
    displayName: formatPacerBotName(speed),
    isGuest: false,
    role: "bot",
    status: "connected",
    isHost: false,
    completedWords: 0,
    charIndex: 0,
    wpmTenths: 0,
    grossWpmTenths: 0,
    accuracyBps: 10_000,
    placement: null,
    durationMs: null,
    finishedAt: null,
    duck: { finish: "cyber-duck", accessory: "none", trail: "minimal-line" },
    joinedAt: now,
  };
}

function resetPlayerRoundStats(
  player: RoomPlayerRecord,
  roleOverride?: PlayerRoleInRoom,
): RoomPlayerRecord {
  player.role = roleOverride ?? player.role;
  player.status = "connected";
  player.completedWords = 0;
  player.charIndex = 0;
  player.wpmTenths = 0;
  player.grossWpmTenths = 0;
  player.accuracyBps = 10_000;
  player.placement = null;
  player.durationMs = null;
  player.finishedAt = null;
  player.telemetrySummary = null;
  return player;
}

function computeIsRanked(state: RoomDurableState): boolean {
  if (state.pacerBotEnabled) {
    return false;
  }
  const humanRacers = state.players.filter((p) => p.role === "racer").length;
  return humanRacers >= 2;
}

function generatePromptSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] ?? 1;
}

function getNextAlarmTimestamp(
  state: RoomDurableState,
  earliestHelloDeadline: number | null = null,
): number | null {
  const candidates: number[] = [];

  for (const entry of state.pendingSettlements) {
    candidates.push(entry.nextRetryAt);
  }

  if (state.status === "closed") {
    return candidates.length === 0 ? null : Math.min(...candidates);
  }

  if (earliestHelloDeadline !== null) {
    candidates.push(earliestHelloDeadline);
  }
  if (state.status === "countdown" && state.countdownEndsAt !== null) {
    candidates.push(state.countdownEndsAt);
  }
  if (state.status === "countdown" || state.status === "racing") {
    for (const deadline of Object.values(state.reconnectDeadlines)) {
      candidates.push(deadline);
    }
  }
  if (state.status === "racing") {
    if (state.pacerBotEnabled && state.pacerNextTickAt !== null) {
      candidates.push(state.pacerNextTickAt);
    }
    if (state.raceDeadlineAt !== null) {
      candidates.push(state.raceDeadlineAt);
    }
  }
  if (state.status === "finished" && state.podiumEndsAt !== null) {
    candidates.push(state.podiumEndsAt);
  }
  if (state.idleCleanupAt !== null) {
    candidates.push(state.idleCleanupAt);
  }

  if (candidates.length === 0) {
    return null;
  }
  return Math.min(...candidates);
}

function assignPlacements(players: RoomPlayerRecord[]): void {
  const finishers = players
    .filter(
      (p) =>
        (p.role === "racer" || p.role === "bot") && p.status === "finished",
    )
    .slice()
    .sort((a, b) => {
      const aPlausible = a.wpmTenths <= MAX_PLAUSIBLE_WPM_TENTHS ? 0 : 1;
      const bPlausible = b.wpmTenths <= MAX_PLAUSIBLE_WPM_TENTHS ? 0 : 1;
      if (aPlausible !== bPlausible) {
        return aPlausible - bPlausible;
      }
      const aFin = a.finishedAt ?? Number.MAX_SAFE_INTEGER;
      const bFin = b.finishedAt ?? Number.MAX_SAFE_INTEGER;
      if (aFin !== bFin) {
        return aFin - bFin;
      }
      return a.joinedAt - b.joinedAt;
    });

  finishers.forEach((p, idx) => {
    p.placement = idx + 1;
  });
}

function buildSortedResults(
  players: readonly RoomPlayerRecord[],
): RoomPlayerState[] {
  return players
    .filter((p) => p.role === "racer" || p.role === "bot")
    .slice()
    .sort((a, b) => {
      if (a.placement !== null && b.placement !== null) {
        return a.placement - b.placement;
      }
      if (a.placement !== null) {
        return -1;
      }
      if (b.placement !== null) {
        return 1;
      }
      return a.joinedAt - b.joinedAt;
    })
    .map(toPublicPlayerState);
}

/**
 * Per-room SQLite-backed Durable Object managing WebSocket Hibernation sessions,
 * 4-player capacity, public auto-start & podium lifecycle, Pacer Bot ticks,
 * Strict Word Lock finish verification, and signed match settlement retries.
 */
export class RoomDO extends DurableObject<RealtimeEnv> {
  private roomState: RoomDurableState | null | undefined = undefined;
  private queue: Promise<void> = Promise.resolve();
  private lastProgressPersistAt = 0;
  private lastScheduledAlarmAt: number | null | undefined = undefined;
  private readonly inFlightSettlements = new Map<string, Promise<void>>();

  /**
   * Awaits all currently in-flight settlement HTTP requests and their completion handlers.
   */
  async waitForPendingSettlements(): Promise<void> {
    while (this.inFlightSettlements.size > 0) {
      await Promise.allSettled(Array.from(this.inFlightSettlements.values()));
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async loadState(): Promise<RoomDurableState | null> {
    if (this.roomState === undefined) {
      const stored =
        await this.ctx.storage.get<RoomDurableState>(ROOM_STORAGE_KEY);
      if (stored) {
        stored.pacerNextTickAt = stored.pacerNextTickAt ?? null;
        stored.pendingSettlements = Array.isArray(stored.pendingSettlements)
          ? stored.pendingSettlements
          : [];
      }
      this.roomState = stored ?? null;
    }
    return this.roomState;
  }

  private getEarliestHelloDeadline(helloTimeoutMs: number): number | null {
    let earliest: number | null = null;
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (att.superseded || att.authenticated) {
        continue;
      }
      const deadline = att.connectedAt + helloTimeoutMs;
      if (earliest === null || deadline < earliest) {
        earliest = deadline;
      }
    }
    return earliest;
  }

  private getEffectiveNextAlarmTimestamp(
    state: RoomDurableState,
    timers = getRoomTimers(this.env),
  ): number | null {
    const helloDeadline =
      state.status === "closed"
        ? null
        : this.getEarliestHelloDeadline(timers.helloTimeoutMs);
    return getNextAlarmTimestamp(state, helloDeadline);
  }

  private async scheduleAlarm(state: RoomDurableState): Promise<void> {
    const nextAlarm = this.getEffectiveNextAlarmTimestamp(state);
    if (nextAlarm === null) {
      if (this.lastScheduledAlarmAt !== null) {
        await this.ctx.storage.deleteAlarm();
        this.lastScheduledAlarmAt = null;
      }
    } else if (nextAlarm !== this.lastScheduledAlarmAt) {
      await this.ctx.storage.setAlarm(nextAlarm);
      this.lastScheduledAlarmAt = nextAlarm;
    }
  }

  private async persistAndSchedule(): Promise<void> {
    if (!this.roomState) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.lastScheduledAlarmAt = null;
      this.lastProgressPersistAt = 0;
      return;
    }

    await this.ctx.storage.put(ROOM_STORAGE_KEY, this.roomState);
    await this.scheduleAlarm(this.roomState);
  }

  private async syncLobbyDirectory(
    state: RoomDurableState,
    now: number,
  ): Promise<boolean> {
    if (state.visibility !== "public" || state.status === "closed") {
      return true;
    }
    const stub = getLobbyDirectoryStub(this.env);
    try {
      const res = await stub.fetch("https://lobby.internal/internal/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: state.roomCode,
          difficulty: state.difficulty,
          playerCount: Math.min(MAX_PLAYERS, state.players.length),
          maxPlayers: MAX_PLAYERS,
          status: state.status,
          createdAt: state.createdAt,
          updatedAt: now,
        }),
      });
      await res.body?.cancel().catch(() => undefined);
      if (!res.ok) {
        console.error(
          "[RoomDO] Failed to sync room to LobbyDirectoryDO:",
          state.roomCode,
          res.status,
        );
        return false;
      }
      return true;
    } catch (err) {
      console.error(
        "[RoomDO] Error syncing room to LobbyDirectoryDO:",
        state.roomCode,
        err,
      );
      return false;
    }
  }

  private async removeFromLobbyDirectory(
    roomCode: string,
    options?: { requireNoActiveHolds?: boolean },
  ): Promise<{ ok: boolean; activeHold: boolean }> {
    const stub = getLobbyDirectoryStub(this.env);
    try {
      const url = new URL(
        `https://lobby.internal/internal/rooms/${encodeURIComponent(roomCode)}`,
      );
      if (options?.requireNoActiveHolds) {
        url.searchParams.set("requireNoActiveHolds", "1");
      }
      const res = await stub.fetch(url.toString(), { method: "DELETE" });
      await res.body?.cancel().catch(() => undefined);
      if (res.status === 409) {
        return { ok: false, activeHold: true };
      }
      if (!res.ok) {
        console.error(
          "[RoomDO] Failed to delist room from LobbyDirectoryDO:",
          roomCode,
          res.status,
        );
        return { ok: false, activeHold: false };
      }
      return { ok: true, activeHold: false };
    } catch (err) {
      console.error(
        "[RoomDO] Error delisting room from LobbyDirectoryDO:",
        roomCode,
        err,
      );
      return { ok: false, activeHold: false };
    }
  }

  private getConnectedHumanIds(): Set<string> {
    const connected = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (!att.superseded && att.authenticated && att.playerId) {
        connected.add(att.playerId);
      }
    }
    return connected;
  }

  private buildSnapshot(
    state: RoomDurableState,
    selfPlayerId?: string,
  ): RoomSnapshot {
    return {
      roomCode: state.roomCode,
      visibility: state.visibility,
      status: state.status,
      difficulty: state.difficulty,
      maxPlayers: MAX_PLAYERS,
      matchId: state.matchId,
      promptSeed: state.promptSeed,
      totalWords: state.totalWords,
      pacerBotEnabled: state.pacerBotEnabled,
      pacerBotSpeed: state.pacerBotSpeed,
      isRanked: state.isRanked,
      countdownEndsAt: state.countdownEndsAt,
      raceStartedAt: state.raceStartedAt,
      podiumEndsAt: state.podiumEndsAt,
      players: state.players.map(toPublicPlayerState),
      ...(selfPlayerId ? { selfPlayerId } : {}),
    };
  }

  private broadcastMessage(
    message: ServerWsMessage,
    excludeSocketId?: string,
  ): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (att.superseded || !att.authenticated) {
        continue;
      }
      if (excludeSocketId && att.socketId === excludeSocketId) {
        continue;
      }
      sendJson(ws, message);
    }
  }

  private broadcastSnapshots(state: RoomDurableState): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (att.superseded || !att.authenticated || !att.playerId) {
        continue;
      }
      sendJson(ws, {
        type: "room_snapshot",
        room: this.buildSnapshot(state, att.playerId),
      });
    }
  }

  private rejectSocket(
    ws: WebSocket,
    att: SocketAttachment,
    code: WsErrorCode,
    message: string,
    closeCode: number,
  ): void {
    att.superseded = true;
    ws.serializeAttachment(att);
    sendJson(ws, { type: "error", code, message });
    closeSocket(ws, closeCode, message);
  }

  private closeAllAuthenticatedSockets(reason: string, code: number): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (!att.superseded) {
        att.superseded = true;
        ws.serializeAttachment(att);
        if (att.authenticated) {
          sendJson(ws, { type: "room_closed", reason });
        }
        closeSocket(ws, code, reason);
      }
    }
  }

  private async cleanupClosedRoomIfSettled(
    state: RoomDurableState,
  ): Promise<void> {
    if (state.pendingSettlements.length === 0) {
      this.roomState = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.lastScheduledAlarmAt = null;
      this.lastProgressPersistAt = 0;
    } else {
      await this.persistAndSchedule();
    }
  }

  private async closeRoomOrDeferCleanup(
    state: RoomDurableState,
    reason: string,
  ): Promise<void> {
    this.closeAllAuthenticatedSockets(reason, WS_CLOSE_CODES.ROOM_CLOSED);
    if (state.visibility === "public") {
      await this.removeFromLobbyDirectory(state.roomCode);
    }
    state.status = "closed";
    state.idleCleanupAt = null;
    await this.cleanupClosedRoomIfSettled(state);
  }

  private async persistAndBroadcastCountdown(
    state: RoomDurableState,
    durationMs: number,
  ): Promise<void> {
    await this.persistAndSchedule();
    this.broadcastSnapshots(state);
    this.broadcastMessage({
      type: "countdown",
      secondsRemaining: Math.ceil(durationMs / 1000),
      endsAt: state.countdownEndsAt!,
    });
  }

  private upsertPacerBot(
    state: RoomDurableState,
    speed: PacerBotSpeed,
    now: number,
  ): void {
    const existingBot = state.players.find(
      (p) => p.playerId === PACER_BOT_PLAYER_ID,
    );
    if (existingBot) {
      existingBot.displayName = formatPacerBotName(speed);
      existingBot.role = "bot";
      resetPlayerRoundStats(existingBot, "bot");
      return;
    }
    state.players.push(createPacerBotPlayer(speed, now));
  }

  private removePacerBot(state: RoomDurableState): void {
    state.players = state.players.filter((p) => p.role !== "bot");
  }

  private beginCountdownRound(
    state: RoomDurableState,
    durationMs: number,
    now: number,
  ): void {
    const seed = generatePromptSeed();
    const prompt = generatePrompt(state.difficulty, seed);

    for (const p of state.players) {
      if (p.role === "racer" || p.role === "bot") {
        resetPlayerRoundStats(p);
      }
    }

    state.status = "countdown";
    state.matchId = crypto.randomUUID();
    state.promptSeed = seed;
    state.totalWords = prompt.words.length;
    state.promptLength = prompt.text.length;
    state.isRanked = computeIsRanked(state);
    state.countdownEndsAt = now + durationMs;
    state.autoStartEndsAt =
      state.visibility === "public" ? state.countdownEndsAt : null;
    state.raceStartedAt = null;
    state.raceDeadlineAt = null;
    state.podiumEndsAt = null;
    state.pacerNextTickAt = null;
    state.idleCleanupAt = null;
    state.reconnectDeadlines = {};
  }

  private cancelPublicAutoStartToWaiting(state: RoomDurableState): void {
    for (const p of state.players) {
      if (p.role === "racer") {
        resetPlayerRoundStats(p, "racer");
      }
    }
    state.status = "waiting";
    state.matchId = null;
    state.promptSeed = null;
    state.totalWords = 0;
    state.promptLength = 0;
    state.countdownEndsAt = null;
    state.autoStartEndsAt = null;
    state.raceStartedAt = null;
    state.raceDeadlineAt = null;
    state.podiumEndsAt = null;
    state.pacerNextTickAt = null;
    state.reconnectDeadlines = {};
    state.isRanked = computeIsRanked(state);
  }

  private transferPrivateHost(state: RoomDurableState): void {
    if (state.visibility !== "private") {
      return;
    }

    const connectedIds = this.getConnectedHumanIds();
    const hasActiveHost = state.players.some(
      (p) =>
        p.isHost &&
        p.role !== "bot" &&
        p.status !== "dnf" &&
        connectedIds.has(p.playerId),
    );
    if (hasActiveHost) {
      return;
    }

    for (const p of state.players) {
      p.isHost = false;
    }

    const sortedConnected = state.players
      .filter((p) => p.role !== "bot" && connectedIds.has(p.playerId))
      .slice()
      .sort((a, b) => a.joinedAt - b.joinedAt);

    const nextHost =
      sortedConnected.find((p) => p.status !== "dnf") ?? sortedConnected[0];
    if (nextHost) {
      nextHost.isHost = true;
    }
  }

  private supersedeExistingSockets(
    playerId: string,
    keepSocketId: string,
  ): void {
    for (const other of this.ctx.getWebSockets()) {
      const att = readAttachment(other);
      if (
        att.socketId !== keepSocketId &&
        att.playerId === playerId &&
        !att.superseded
      ) {
        att.superseded = true;
        other.serializeAttachment(att);
        closeSocket(other, 1000, "Superseded by newer connection");
      }
    }
  }

  private markPlayerDnf(
    state: RoomDurableState,
    player: RoomPlayerRecord,
    broadcastEvent: boolean,
  ): void {
    delete state.reconnectDeadlines[player.playerId];
    player.status = "dnf";
    if (player.isHost) {
      player.isHost = false;
      this.transferPrivateHost(state);
    }
    if (broadcastEvent) {
      this.broadcastMessage({
        type: "player_finished",
        playerId: player.playerId,
        placement: null,
        status: "dnf",
        wpmTenths: player.wpmTenths,
        grossWpmTenths: player.grossWpmTenths ?? player.wpmTenths,
        accuracyBps: player.accuracyBps,
        durationMs: null,
      });
    }
  }

  private async finalizeSocketDisconnect(ws: WebSocket): Promise<void> {
    const att = readAttachment(ws);
    if (att.superseded) {
      return;
    }
    att.superseded = true;
    ws.serializeAttachment(att);
    if (!att.authenticated || !att.playerId) {
      const state = await this.loadState();
      if (state && state.status !== "closed") {
        await this.scheduleAlarm(state);
      }
      return;
    }
    await this.handleDisconnect(att.playerId, Date.now());
  }

  private resolveSettlementBaseUrl(logOnError: boolean): string | null {
    const raw = this.env.WEB_APP_URL?.trim();
    if (!raw) {
      return null;
    }
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      if (logOnError) {
        console.error(
          "[RoomDO] Invalid WEB_APP_URL for settlement; dropping entry:",
          raw,
        );
      }
      return null;
    }

    if (
      parsed.protocol !== "https:" &&
      !(
        parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
      )
    ) {
      if (logOnError) {
        console.error(
          "[RoomDO] Refusing insecure non-local HTTP WEB_APP_URL for settlement; dropping entry:",
          parsed.origin,
        );
      }
      return null;
    }

    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
  }

  private trackSettlementPromise(matchId: string, promise: Promise<void>): void {
    const tracked = promise.finally(() => {
      if (this.inFlightSettlements.get(matchId) === tracked) {
        this.inFlightSettlements.delete(matchId);
      }
    });
    this.inFlightSettlements.set(matchId, tracked);
    if (typeof this.ctx.waitUntil === "function") {
      this.ctx.waitUntil(tracked);
    }
  }

  private async finishSettlementOutcome(
    matchId: string,
    outcome: "drop" | "retry",
    attemptNow: number,
    timers: RoomTimersConfig,
  ): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.loadState();
      if (!state) {
        return;
      }
      const entryIndex = state.pendingSettlements.findIndex(
        (item) => item.matchId === matchId,
      );
      if (entryIndex === -1) {
        return;
      }
      const entry = state.pendingSettlements[entryIndex]!;
      const attemptNumber = entry.attempts + 1;

      if (outcome === "retry" && attemptNumber <= MAX_SETTLEMENT_RETRIES) {
        const delay = timers.settlementRetryBaseMs * 2 ** (attemptNumber - 1);
        entry.attempts = attemptNumber;
        entry.nextRetryAt = Math.max(Date.now(), attemptNow) + delay;
      } else {
        state.pendingSettlements.splice(entryIndex, 1);
      }

      if (state.status === "closed") {
        await this.cleanupClosedRoomIfSettled(state);
      } else {
        await this.persistAndSchedule();
      }
    });
  }

  private dispatchSettlement(
    matchId: string,
    payloadJson: string,
    attemptNow: number,
  ): void {
    if (this.inFlightSettlements.has(matchId)) {
      return;
    }

    const timers = getRoomTimers(this.env);
    const baseUrl = this.resolveSettlementBaseUrl(true);
    const secret = this.env.INTERNAL_SETTLEMENT_SECRET?.trim();
    if (!baseUrl || !secret || secret.length < MIN_REALTIME_SECRET_LENGTH) {
      this.trackSettlementPromise(
        matchId,
        this.finishSettlementOutcome(matchId, "drop", attemptNow, timers),
      );
      return;
    }

    const runAttempt = async (): Promise<void> => {
      let shouldRetry = false;
      try {
        const parsedPayload = InternalSettlementRequestSchema.parse(
          JSON.parse(payloadJson) as InternalSettlementRequest,
        );
        const signed = await buildSignedSettlementRequest(
          parsedPayload,
          secret,
          Date.now(),
        );
        const response = await fetch(`${baseUrl}/api/internal/matches/settle`, {
          method: "POST",
          headers: signed.headers,
          body: signed.body,
          signal: AbortSignal.timeout(timers.settlementTimeoutMs),
        });
        await response.body?.cancel().catch(() => undefined);

        if (
          response.ok ||
          (response.status >= 400 && response.status < 500)
        ) {
          shouldRetry = false;
        } else if (response.status >= 500) {
          shouldRetry = true;
        }
      } catch (err) {
        if (err instanceof SyntaxError || err instanceof z.ZodError) {
          console.error(
            "[RoomDO] Dropping invalid pending settlement payload:",
            matchId,
            err,
          );
          shouldRetry = false;
        } else {
          shouldRetry = true;
        }
      }

      await this.finishSettlementOutcome(
        matchId,
        shouldRetry ? "retry" : "drop",
        attemptNow,
        timers,
      );
    };

    this.trackSettlementPromise(matchId, runAttempt());
  }

  private enqueueSettlement(
    state: RoomDurableState,
    now: number,
  ): PendingSettlementState | null {
    const baseUrl = this.resolveSettlementBaseUrl(true);
    const secret = this.env.INTERNAL_SETTLEMENT_SECRET?.trim();
    if (
      !baseUrl ||
      !secret ||
      secret.length < MIN_REALTIME_SECRET_LENGTH ||
      !state.matchId
    ) {
      return null;
    }

    const authenticatedFinishers = state.players.filter(
      (p) =>
        !p.isGuest &&
        p.role === "racer" &&
        p.status === "finished" &&
        p.playerId.startsWith("user:"),
    );

    if (authenticatedFinishers.length === 0) {
      return null;
    }

    if (state.pendingSettlements.some((s) => s.matchId === state.matchId)) {
      return null;
    }

    const humanPlayerCount = state.players.filter(
      (p) => p.role === "racer",
    ).length;

    const results: InternalSettlementPlayer[] = authenticatedFinishers.map(
      (p) => ({
        userId: p.playerId.slice("user:".length),
        wpmTenths: p.wpmTenths,
        grossWpmTenths: p.grossWpmTenths ?? p.wpmTenths,
        accuracyBps: p.accuracyBps,
        durationMs: p.durationMs ?? MIN_RACE_DURATION_MS,
        wordsTyped: p.completedWords,
        placement: p.placement,
        telemetrySummary: p.telemetrySummary ?? null,
      }),
    );

    const requestPayload = InternalSettlementRequestSchema.parse({
      matchId: state.matchId,
      roomType: state.visibility,
      difficulty: state.difficulty,
      humanPlayerCount,
      pacerBotEnabled: state.pacerBotEnabled,
      results,
    });

    while (state.pendingSettlements.length >= MAX_PENDING_SETTLEMENTS) {
      state.pendingSettlements.shift();
    }

    const timers = getRoomTimers(this.env);
    const entry: PendingSettlementState = {
      matchId: state.matchId,
      payloadJson: JSON.stringify(requestPayload),
      attempts: 0,
      nextRetryAt:
        now +
        timers.settlementTimeoutMs +
        IN_FLIGHT_SETTLEMENT_RECOVERY_BUFFER_MS,
    };
    state.pendingSettlements.push(entry);
    return entry;
  }

  private async transitionToFinished(
    state: RoomDurableState,
    now: number,
  ): Promise<void> {
    const timers = getRoomTimers(this.env);
    state.status = "finished";
    state.countdownEndsAt = null;
    state.autoStartEndsAt = null;
    state.raceDeadlineAt = null;
    state.pacerNextTickAt = null;
    state.reconnectDeadlines = {};

    if (state.visibility === "public") {
      state.podiumEndsAt = now + timers.podiumMs;
      state.idleCleanupAt = null;
    } else {
      state.podiumEndsAt = null;
      state.idleCleanupAt = now + timers.idleCleanupMs;
      this.transferPrivateHost(state);
    }

    assignPlacements(state.players);
    const newSettlement = this.enqueueSettlement(state, now);

    if (state.visibility === "public") {
      await this.syncLobbyDirectory(state, now);
    }
    await this.persistAndSchedule();

    const results = buildSortedResults(state.players);
    this.broadcastMessage({
      type: "race_finished",
      matchId: state.matchId!,
      isRanked: state.isRanked,
      podiumEndsAt: state.podiumEndsAt,
      results,
    });
    this.broadcastSnapshots(state);

    if (newSettlement) {
      this.dispatchSettlement(
        newSettlement.matchId,
        newSettlement.payloadJson,
        now,
      );
    }
  }

  private async maybeFinishRace(
    state: RoomDurableState,
    now: number,
  ): Promise<boolean> {
    if (state.status !== "racing" && state.status !== "countdown") {
      return false;
    }
    const racers = state.players.filter(
      (p) => p.role === "racer" || p.role === "bot",
    );
    if (racers.length === 0) {
      return false;
    }

    const connectedIds = this.getConnectedHumanIds();
    const hasLiveHuman = state.players.some(
      (p) => p.role !== "bot" && connectedIds.has(p.playerId),
    );
    const allDone = racers.every(
      (p) =>
        p.status === "finished" ||
        p.status === "dnf" ||
        (p.role === "bot" && !hasLiveHuman),
    );
    if (!allDone) {
      return false;
    }
    if (!hasLiveHuman) {
      for (const p of state.players) {
        if (
          p.role === "bot" &&
          p.status !== "finished" &&
          p.status !== "dnf"
        ) {
          this.markPlayerDnf(state, p, false);
        }
      }
    }
    await this.transitionToFinished(state, now);
    return true;
  }

  private async handleDisconnect(
    playerId: string,
    now: number,
  ): Promise<void> {
    const state = await this.loadState();
    if (!state || state.status === "closed") {
      return;
    }

    // If another active socket still represents this player, do not mark disconnected.
    if (this.getConnectedHumanIds().has(playerId)) {
      return;
    }

    const playerIdx = state.players.findIndex((p) => p.playerId === playerId);
    if (playerIdx === -1) {
      return;
    }
    const player = state.players[playerIdx]!;
    const timers = getRoomTimers(this.env);

    if (
      player.role === "spectator" ||
      state.status === "waiting" ||
      (state.visibility === "public" && state.status === "countdown")
    ) {
      state.players.splice(playerIdx, 1);
      if (state.visibility === "public" && state.status === "countdown") {
        const remainingRacers = state.players.filter(
          (p) => p.role === "racer",
        ).length;
        if (remainingRacers < 2) {
          this.cancelPublicAutoStartToWaiting(state);
        }
      }
      state.isRanked = computeIsRanked(state);
      this.transferPrivateHost(state);
      if (state.visibility === "public") {
        await this.syncLobbyDirectory(state, now);
      }
    } else if (state.status === "finished") {
      player.isHost = false;
      this.transferPrivateHost(state);
    } else if (state.status === "countdown" || state.status === "racing") {
      if (player.status === "connected") {
        player.status = "reconnecting";
        state.reconnectDeadlines[player.playerId] =
          now + timers.disconnectGraceMs;
      } else if (player.status === "finished") {
        player.isHost = false;
        this.transferPrivateHost(state);
      }
    }

    if (this.getConnectedHumanIds().size === 0) {
      if (state.status === "racing") {
        if (await this.maybeFinishRace(state, now)) {
          return;
        }
      }
      if (
        state.status === "waiting" ||
        (state.visibility === "private" && state.status === "finished")
      ) {
        state.idleCleanupAt = now + timers.idleCleanupMs;
      }
    }

    await this.persistAndSchedule();
    this.broadcastSnapshots(state);
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/internal/init") {
      return this.enqueue(async () => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "INVALID_JSON" }, { status: 400 });
        }
        const parsed = InitRoomPayloadSchema.safeParse(body);
        if (!parsed.success) {
          return Response.json(
            { error: "INVALID_INIT_PAYLOAD" },
            { status: 400 },
          );
        }

        const existing = await this.loadState();
        if (existing) {
          return Response.json({ error: "ALREADY_EXISTS" }, { status: 409 });
        }

        const timers = getRoomTimers(this.env);
        this.roomState = {
          roomCode: parsed.data.roomCode,
          visibility: parsed.data.visibility,
          status: "waiting",
          difficulty: parsed.data.difficulty,
          createdAt: parsed.data.createdAt,
          matchId: null,
          promptSeed: null,
          totalWords: 0,
          promptLength: 0,
          pacerBotEnabled: false,
          pacerBotSpeed: 80,
          isRanked: false,
          countdownEndsAt: null,
          raceStartedAt: null,
          raceDeadlineAt: null,
          autoStartEndsAt: null,
          podiumEndsAt: null,
          pacerNextTickAt: null,
          idleCleanupAt: parsed.data.createdAt + timers.idleCleanupMs,
          reconnectDeadlines: {},
          pendingSettlements: [],
          players: [],
        };

        await this.persistAndSchedule();
        return Response.json({ ok: true }, { status: 200 });
      });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      return this.enqueue(async () => {
        const state = await this.loadState();
        if (!state || state.status === "closed") {
          return rejectUnacceptedUpgrade(
            "ROOM_NOT_FOUND",
            "Room not found",
            WS_CLOSE_CODES.NOT_FOUND,
          );
        }

        let pendingCount = 0;
        for (const existingWs of this.ctx.getWebSockets()) {
          const existingAtt = readAttachment(existingWs);
          if (!existingAtt.superseded && !existingAtt.authenticated) {
            pendingCount += 1;
          }
        }
        if (pendingCount >= MAX_PENDING_UNAUTHENTICATED_SOCKETS) {
          return rejectUnacceptedUpgrade(
            "RATE_LIMITED",
            "Too many pending unauthenticated connections",
            WS_CLOSE_CODES.RATE_LIMITED,
          );
        }

        const pair = new WebSocketPair();
        const client = pair[0];
        const server = pair[1];
        server.serializeAttachment(createInitialAttachment(Date.now()));
        this.ctx.acceptWebSocket(server);
        await this.scheduleAlarm(state);
        return new Response(null, { status: 101, webSocket: client });
      });
    }

    return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  override async webSocketMessage(
    ws: WebSocket,
    raw: string | ArrayBuffer,
  ): Promise<void> {
    return this.enqueue(async () => {
      const now = Date.now();
      const att = readAttachment(ws);
      if (att.superseded) {
        return;
      }

      const recent = att.rateTimestamps.filter((ts) => now - ts < 1000);
      recent.push(now);
      if (recent.length > WS_RATE_LIMIT_PER_SEC) {
        att.rateTimestamps = recent;
        this.rejectSocket(
          ws,
          att,
          "RATE_LIMITED",
          `Rate limit exceeded (max ${WS_RATE_LIMIT_PER_SEC} messages per second)`,
          WS_CLOSE_CODES.RATE_LIMITED,
        );
        if (att.authenticated && att.playerId) {
          await this.handleDisconnect(att.playerId, now);
        }
        return;
      }
      att.rateTimestamps = recent;
      ws.serializeAttachment(att);

      const text = typeof raw === "string" ? raw : textDecoder.decode(raw);
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(text);
      } catch {
        if (!att.authenticated) {
          this.rejectSocket(
            ws,
            att,
            "UNAUTHORIZED",
            "First message must be valid hello JSON",
            WS_CLOSE_CODES.UNAUTHORIZED,
          );
          return;
        }
        sendJson(ws, {
          type: "error",
          code: "INVALID_MESSAGE",
          message: "Malformed JSON payload",
        });
        return;
      }

      if (!att.authenticated) {
        await this.handleHelloMessage(ws, att, rawJson, now);
        return;
      }

      const parsed = ClientWsMessageSchema.safeParse(rawJson);
      if (!parsed.success) {
        sendJson(ws, {
          type: "error",
          code: "INVALID_MESSAGE",
          message: "Invalid WebSocket message",
        });
        return;
      }

      await this.handleAuthenticatedMessage(ws, att, parsed.data, now);
    });
  }

  private async handleHelloMessage(
    ws: WebSocket,
    att: SocketAttachment,
    rawJson: unknown,
    now: number,
  ): Promise<void> {
    if (
      typeof rawJson !== "object" ||
      rawJson === null ||
      (rawJson as Record<string, unknown>).type !== "hello"
    ) {
      this.rejectSocket(
        ws,
        att,
        "UNAUTHORIZED",
        "First message must be hello",
        WS_CLOSE_CODES.UNAUTHORIZED,
      );
      return;
    }

    const parsedHello = ClientWsHelloMessageSchema.safeParse(rawJson);
    if (!parsedHello.success) {
      this.rejectSocket(
        ws,
        att,
        "UNAUTHORIZED",
        "Invalid hello credentials",
        WS_CLOSE_CODES.UNAUTHORIZED,
      );
      return;
    }

    const initialState = await this.loadState();
    if (!initialState || initialState.status === "closed") {
      this.rejectSocket(
        ws,
        att,
        "ROOM_NOT_FOUND",
        "Room not found",
        WS_CLOSE_CODES.NOT_FOUND,
      );
      return;
    }

    let playerId: string;
    let displayName: string;
    let isGuest: boolean;
    let cyberDuckUnlocked = false;
    let isPro = false;
    let badge: PlayerBadge | null = null;

    if (parsedHello.data.token) {
      const secret = this.env.REALTIME_JWT_SECRET?.trim();
      const claims =
        secret && secret.length >= MIN_REALTIME_SECRET_LENGTH
          ? await verifyRealtimeJwt(parsedHello.data.token, secret)
          : null;
      if (!claims) {
        this.rejectSocket(
          ws,
          att,
          "UNAUTHORIZED",
          "Invalid or expired authentication token",
          WS_CLOSE_CODES.UNAUTHORIZED,
        );
        return;
      }
      playerId = `user:${claims.sub}`;
      displayName = claims.name;
      isGuest = false;
      cyberDuckUnlocked = claims.cyberDuckUnlocked === true;
      isPro = hasProAccess({ plan: claims.plan, role: claims.role });
      badge = claims.badge ?? null;
    } else {
      const trimmedGuestId = parsedHello.data.guestId?.trim() ?? "";
      const guestName = parsedHello.data.displayName;
      if (!trimmedGuestId || !guestName) {
        this.rejectSocket(
          ws,
          att,
          "UNAUTHORIZED",
          "Guest identity requires non-blank guestId and displayName",
          WS_CLOSE_CODES.UNAUTHORIZED,
        );
        return;
      }
      playerId = await deriveGuestPlayerId(trimmedGuestId);
      displayName = guestName;
      isGuest = true;
    }

    const sanitizedDuck = parsedHello.data.duck
      ? sanitizeDuckForEntitlement(parsedHello.data.duck, {
          isPro,
          cyberDuckUnlocked,
        })
      : undefined;

    // Re-read after async JWT verification so capacity/existence checks stay atomic.
    const state = await this.loadState();
    if (!state || state.status === "closed") {
      this.rejectSocket(
        ws,
        att,
        "ROOM_NOT_FOUND",
        "Room not found",
        WS_CLOSE_CODES.NOT_FOUND,
      );
      return;
    }

    const existing = state.players.find((p) => p.playerId === playerId);
    if (existing) {
      this.supersedeExistingSockets(playerId, att.socketId);
      if (sanitizedDuck) {
        existing.duck = sanitizedDuck;
      }
      existing.badge = badge;
      if (existing.status === "reconnecting") {
        existing.status = "connected";
        delete state.reconnectDeadlines[playerId];
      }
      if (state.status !== "finished") {
        state.idleCleanupAt = null;
      }
      att.authenticated = true;
      att.playerId = playerId;
      ws.serializeAttachment(att);
      this.transferPrivateHost(state);
      await this.persistAndSchedule();
      this.broadcastSnapshots(state);
      return;
    }

    if (
      (state.status === "waiting" || state.status === "finished") &&
      state.players.length >= MAX_PLAYERS
    ) {
      const connectedIds = this.getConnectedHumanIds();
      const beforeCount = state.players.length;
      state.players = state.players.filter(
        (p) => p.role === "bot" || connectedIds.has(p.playerId),
      );
      if (state.players.length !== beforeCount) {
        this.transferPrivateHost(state);
      }
    }

    const humanCount = state.players.filter((p) => p.role !== "bot").length;
    if (humanCount >= MAX_PLAYERS) {
      this.rejectSocket(
        ws,
        att,
        "ROOM_FULL",
        `Room is full (max ${MAX_PLAYERS} players)`,
        WS_CLOSE_CODES.ROOM_FULL,
      );
      return;
    }

    if (state.players.length >= MAX_PLAYERS) {
      if (state.status === "waiting" && state.pacerBotEnabled) {
        state.pacerBotEnabled = false;
        this.removePacerBot(state);
      } else {
        this.rejectSocket(
          ws,
          att,
          "ROOM_FULL",
          `Room is full (max ${MAX_PLAYERS} players)`,
          WS_CLOSE_CODES.ROOM_FULL,
        );
        return;
      }
    }

    const isPublicCountdownJoin =
      state.visibility === "public" &&
      state.status === "countdown" &&
      !state.pacerBotEnabled;
    const role: PlayerRoleInRoom =
      state.status === "waiting" || isPublicCountdownJoin
        ? "racer"
        : "spectator";
    const isHost =
      state.visibility === "private" &&
      !state.players.some((p) => p.isHost && p.role !== "bot");

    state.players.push({
      playerId,
      displayName,
      isGuest,
      role,
      status: "connected",
      isHost,
      completedWords: 0,
      charIndex: 0,
      wpmTenths: 0,
      grossWpmTenths: 0,
      accuracyBps: 10_000,
      placement: null,
      durationMs: null,
      finishedAt: null,
      ...(sanitizedDuck ? { duck: sanitizedDuck } : {}),
      ...(badge ? { badge } : {}),
      joinedAt: now,
    });

    if (state.status !== "finished") {
      state.idleCleanupAt = null;
    }

    const timers = getRoomTimers(this.env);
    let countdownMessage: Extract<ServerWsMessage, { type: "countdown" }> | null =
      null;

    if (state.visibility === "public" && !state.pacerBotEnabled) {
      const humanRacers = state.players.filter(
        (p) => p.role === "racer",
      ).length;
      if (state.status === "waiting" && humanRacers >= 2) {
        const durationMs =
          humanRacers >= MAX_PLAYERS
            ? timers.autoStartFullMs
            : timers.autoStartMs;
        this.beginCountdownRound(state, durationMs, now);
        countdownMessage = {
          type: "countdown",
          secondsRemaining: Math.ceil(durationMs / 1000),
          endsAt: state.countdownEndsAt!,
        };
      } else if (
        state.status === "countdown" &&
        state.countdownEndsAt !== null
      ) {
        if (humanRacers >= MAX_PLAYERS) {
          const accelerated = Math.min(
            state.countdownEndsAt,
            now + timers.autoStartFullMs,
          );
          state.countdownEndsAt = accelerated;
          state.autoStartEndsAt = accelerated;
        }
        countdownMessage = {
          type: "countdown",
          secondsRemaining: Math.max(
            0,
            Math.ceil((state.countdownEndsAt - now) / 1000),
          ),
          endsAt: state.countdownEndsAt,
        };
      }
    }

    if (state.status === "waiting" || state.status === "countdown") {
      state.isRanked = computeIsRanked(state);
    }

    att.authenticated = true;
    att.playerId = playerId;
    ws.serializeAttachment(att);

    if (state.visibility === "public") {
      await this.syncLobbyDirectory(state, now);
    }
    await this.persistAndSchedule();
    this.broadcastSnapshots(state);
    if (countdownMessage) {
      this.broadcastMessage(countdownMessage);
    }
  }

  private async handleAuthenticatedMessage(
    ws: WebSocket,
    att: SocketAttachment,
    msg: ClientWsMessage,
    now: number,
  ): Promise<void> {
    if (msg.type === "ping") {
      sendJson(ws, {
        type: "pong",
        serverTimeMs: now,
        ...(msg.clientTimeMs !== undefined
          ? { clientTimeMs: msg.clientTimeMs }
          : {}),
      });
      return;
    }

    if (msg.type === "hello") {
      sendJson(ws, {
        type: "error",
        code: "INVALID_STATE",
        message: "Already authenticated",
      });
      return;
    }

    const state = await this.loadState();
    if (!state || state.status === "closed") {
      this.rejectSocket(
        ws,
        att,
        "ROOM_NOT_FOUND",
        "Room not found",
        WS_CLOSE_CODES.NOT_FOUND,
      );
      return;
    }

    const player = state.players.find((p) => p.playerId === att.playerId);
    if (!player) {
      this.rejectSocket(
        ws,
        att,
        "UNAUTHORIZED",
        "Player is no longer registered in this room",
        WS_CLOSE_CODES.UNAUTHORIZED,
      );
      return;
    }

    switch (msg.type) {
      case "set_difficulty": {
        if (state.visibility !== "private" || !player.isHost) {
          sendJson(ws, {
            type: "error",
            code: "FORBIDDEN",
            message: "Only the room host can change difficulty",
          });
          return;
        }
        if (state.status !== "waiting") {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Difficulty can only be changed while waiting",
          });
          return;
        }
        state.difficulty = msg.difficulty;
        await this.persistAndSchedule();
        this.broadcastSnapshots(state);
        return;
      }

      case "configure_pacer_bot": {
        if (state.visibility !== "private" || !player.isHost) {
          sendJson(ws, {
            type: "error",
            code: "FORBIDDEN",
            message: "Only the room host can configure Pacer Bot",
          });
          return;
        }
        if (state.status !== "waiting") {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Pacer Bot can only be configured while waiting",
          });
          return;
        }

        if (msg.enabled) {
          const humanCount = state.players.filter(
            (p) => p.role !== "bot",
          ).length;
          if (humanCount >= MAX_PLAYERS) {
            sendJson(ws, {
              type: "error",
              code: "INVALID_STATE",
              message: `Cannot enable Pacer Bot when ${MAX_PLAYERS} human players are present`,
            });
            return;
          }
          const speed = msg.targetWpm ?? state.pacerBotSpeed;
          state.pacerBotEnabled = true;
          state.pacerBotSpeed = speed;
          this.upsertPacerBot(state, speed, now);
        } else {
          state.pacerBotEnabled = false;
          if (msg.targetWpm !== undefined) {
            state.pacerBotSpeed = msg.targetWpm;
          }
          this.removePacerBot(state);
        }

        state.isRanked = computeIsRanked(state);
        await this.persistAndSchedule();
        this.broadcastSnapshots(state);
        return;
      }

      case "start_match": {
        if (state.visibility !== "private" || !player.isHost) {
          sendJson(ws, {
            type: "error",
            code: "FORBIDDEN",
            message: "Only the room host can start the match",
          });
          return;
        }
        if (state.status !== "waiting") {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Match can only start from waiting state",
          });
          return;
        }
        if (!state.players.some((p) => p.role === "racer")) {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "At least one racer is required to start the match",
          });
          return;
        }

        const timers = getRoomTimers(this.env);
        this.beginCountdownRound(state, timers.countdownMs, now);
        await this.persistAndBroadcastCountdown(state, timers.countdownMs);
        return;
      }

      case "start_pacer_match": {
        if (state.status !== "waiting") {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Pacer Bot match can only start from waiting state",
          });
          return;
        }
        if (state.visibility === "private" && !player.isHost) {
          sendJson(ws, {
            type: "error",
            code: "FORBIDDEN",
            message: "Only the room host can start a Pacer Bot match",
          });
          return;
        }

        const humanCount = state.players.filter((p) => p.role !== "bot").length;
        if (state.visibility === "public" && humanCount > 1) {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Solo Pacer Bot sprint requires a single player",
          });
          return;
        }
        if (humanCount >= MAX_PLAYERS) {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: `Cannot start Pacer Bot match when ${MAX_PLAYERS} human players are present`,
          });
          return;
        }

        // CRITICAL: deregister from LobbyDirectoryDO BEFORE converting to private session.
        if (state.visibility === "public") {
          const delist = await this.removeFromLobbyDirectory(state.roomCode, {
            requireNoActiveHolds: true,
          });
          if (!delist.ok) {
            sendJson(ws, {
              type: "error",
              code: "INVALID_STATE",
              message: delist.activeHold
                ? "Another player is joining this room — please wait a moment for them to connect."
                : "Failed to delist public room before starting Pacer Bot match",
            });
            return;
          }
          state.visibility = "private";
          for (const p of state.players) {
            p.isHost = p.playerId === player.playerId;
          }
        }

        const timers = getRoomTimers(this.env);
        state.pacerBotEnabled = true;
        state.pacerBotSpeed = msg.targetWpm;
        this.upsertPacerBot(state, msg.targetWpm, now);
        this.beginCountdownRound(state, timers.countdownMs, now);
        await this.persistAndBroadcastCountdown(state, timers.countdownMs);
        return;
      }

      case "progress": {
        if (player.role !== "racer") {
          sendJson(ws, {
            type: "error",
            code: "FORBIDDEN",
            message: "Spectators cannot submit progress",
          });
          return;
        }
        if (state.status !== "racing" || player.status !== "connected") {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Cannot submit progress outside an active race",
          });
          return;
        }

        const clampedCompletedWords = Math.max(
          0,
          Math.min(msg.completedWords, state.totalWords),
        );
        const clampedCharIndex = Math.max(
          0,
          Math.min(msg.charIndex, state.promptLength),
        );
        const clampedAccuracyBps = Math.max(
          0,
          Math.min(10_000, msg.accuracyBps),
        );
        const elapsedMs =
          state.raceStartedAt !== null
            ? Math.max(0, now - state.raceStartedAt)
            : 0;
        const serverMetrics = calculateMetrics({
          correctChars: clampedCharIndex,
          totalTypedChars: clampedCharIndex,
          correctKeystrokes: clampedCharIndex,
          totalKeystrokes: clampedCharIndex,
          elapsedMs,
        });

        player.completedWords = clampedCompletedWords;
        player.charIndex = clampedCharIndex;
        player.wpmTenths = serverMetrics.wpmTenths;
        player.grossWpmTenths = serverMetrics.grossWpmTenths;
        player.accuracyBps = clampedAccuracyBps;

        if (now - this.lastProgressPersistAt >= PROGRESS_PERSIST_INTERVAL_MS) {
          this.lastProgressPersistAt = now;
          await this.persistAndSchedule();
        }
        this.broadcastMessage(
          {
            type: "player_progress",
            playerId: player.playerId,
            completedWords: player.completedWords,
            charIndex: player.charIndex,
            wpmTenths: player.wpmTenths,
            accuracyBps: player.accuracyBps,
          },
          att.socketId,
        );
        return;
      }

      case "finish": {
        if (player.role !== "racer") {
          sendJson(ws, {
            type: "error",
            code: "FORBIDDEN",
            message: "Spectators cannot finish a race",
          });
          return;
        }
        if (
          state.status !== "racing" ||
          state.raceStartedAt === null ||
          state.promptSeed === null
        ) {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Race is not active",
          });
          return;
        }
        if (player.status !== "connected") {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Player has already finished or been marked DNF",
          });
          return;
        }

        const prompt = generatePrompt(state.difficulty, state.promptSeed);
        if (
          msg.correctChars !== prompt.text.length ||
          msg.totalKeystrokes < prompt.text.length ||
          msg.correctKeystrokes > msg.totalKeystrokes
        ) {
          sendJson(ws, {
            type: "error",
            code: "INVALID_MESSAGE",
            message:
              "Invalid finish payload (Strict Word Lock requires full prompt and valid keystrokes)",
          });
          return;
        }

        const durationMs = Math.max(
          MIN_RACE_DURATION_MS,
          now - state.raceStartedAt,
        );
        const metrics = calculateMetrics({
          correctChars: prompt.text.length,
          totalTypedChars: Math.max(prompt.text.length, msg.totalTypedChars),
          correctKeystrokes: msg.correctKeystrokes,
          totalKeystrokes: msg.totalKeystrokes,
          elapsedMs: durationMs,
        });

        player.status = "finished";
        player.completedWords = prompt.words.length;
        player.charIndex = prompt.text.length;
        player.wpmTenths = metrics.wpmTenths;
        player.grossWpmTenths = metrics.grossWpmTenths;
        player.accuracyBps = metrics.accuracyBps;
        player.durationMs = durationMs;
        player.finishedAt = now;
        player.telemetrySummary = msg.telemetrySummary ?? null;
        assignPlacements(state.players);

        this.broadcastMessage({
          type: "player_finished",
          playerId: player.playerId,
          placement: player.placement,
          status: "finished",
          wpmTenths: player.wpmTenths,
          grossWpmTenths: player.grossWpmTenths,
          accuracyBps: player.accuracyBps,
          durationMs: player.durationMs,
        });

        const finishedRace = await this.maybeFinishRace(state, now);
        if (!finishedRace) {
          await this.persistAndSchedule();
          this.broadcastSnapshots(state);
        }
        return;
      }

      case "rematch": {
        if (state.visibility !== "private" || !player.isHost) {
          sendJson(ws, {
            type: "error",
            code: "FORBIDDEN",
            message: "Only the room host can trigger rematch",
          });
          return;
        }
        if (state.status !== "finished") {
          sendJson(ws, {
            type: "error",
            code: "INVALID_STATE",
            message: "Rematch is only available after the race finishes",
          });
          return;
        }

        const connectedIds = this.getConnectedHumanIds();
        state.players = state.players
          .filter((p) => p.role !== "bot" && connectedIds.has(p.playerId))
          .map((p) => resetPlayerRoundStats(p, "racer"));

        if (state.pacerBotEnabled && state.players.length < MAX_PLAYERS) {
          this.upsertPacerBot(state, state.pacerBotSpeed, now);
        } else {
          state.pacerBotEnabled = false;
        }

        this.transferPrivateHost(state);

        state.status = "waiting";
        state.matchId = null;
        state.promptSeed = null;
        state.totalWords = 0;
        state.promptLength = 0;
        state.isRanked = computeIsRanked(state);
        state.countdownEndsAt = null;
        state.autoStartEndsAt = null;
        state.raceStartedAt = null;
        state.raceDeadlineAt = null;
        state.podiumEndsAt = null;
        state.pacerNextTickAt = null;
        state.reconnectDeadlines = {};
        state.idleCleanupAt =
          connectedIds.size === 0
            ? now + getRoomTimers(this.env).idleCleanupMs
            : null;

        await this.persistAndSchedule();
        this.broadcastSnapshots(state);
        return;
      }
    }
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    return this.enqueue(async () => {
      const safeCode =
        code === 1000 || (code >= 3000 && code <= 4999) ? code : 1000;
      closeSocket(ws, safeCode, reason);
      await this.finalizeSocketDisconnect(ws);
    });
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    return this.enqueue(async () => {
      await this.finalizeSocketDisconnect(ws);
    });
  }

  private async processActiveAlarm(
    state: RoomDurableState,
    timers: RoomTimersConfig,
    effectiveNow: number,
    wallNow: number,
    enteredAsRacing: boolean,
    enteredAsCountdown: boolean,
    enteredWithDuePodium: boolean,
    enteredWithDueIdleCleanup: boolean,
  ): Promise<void> {
    let shouldBroadcastSnapshots = false;

    // 1. Process reconnect grace expirations
    if (state.status === "countdown" || state.status === "racing") {
      for (const [playerId, deadline] of Object.entries(
        state.reconnectDeadlines,
      )) {
        if (effectiveNow < deadline) {
          continue;
        }
        delete state.reconnectDeadlines[playerId];
        const player = state.players.find((p) => p.playerId === playerId);
        if (!player || player.status !== "reconnecting") {
          continue;
        }
        this.markPlayerDnf(state, player, state.status === "racing");
        shouldBroadcastSnapshots = true;
      }

      const finishedFromDnf = await this.maybeFinishRace(state, effectiveNow);
      if (finishedFromDnf) {
        shouldBroadcastSnapshots = false;
      }
    }

    // 2. Process countdown -> racing transition
    if (
      enteredAsCountdown &&
      state.status === "countdown" &&
      state.countdownEndsAt !== null &&
      effectiveNow >= state.countdownEndsAt
    ) {
      state.countdownEndsAt = null;
      state.autoStartEndsAt = null;
      state.status = "racing";
      state.raceStartedAt = wallNow;
      state.raceDeadlineAt = wallNow + timers.maxRaceMs;
      state.pacerNextTickAt = state.pacerBotEnabled
        ? wallNow + timers.pacerTickMs
        : null;

      if (state.visibility === "public") {
        await this.syncLobbyDirectory(state, wallNow);
      }

      this.broadcastMessage({
        type: "race_started",
        matchId: state.matchId!,
        difficulty: state.difficulty,
        promptSeed: state.promptSeed!,
        startedAt: state.raceStartedAt,
      });
      shouldBroadcastSnapshots = true;
    }

    // 3. Process Pacer Bot tick (only if race was already active before this alarm tick)
    if (
      enteredAsRacing &&
      state.status === "racing" &&
      state.pacerBotEnabled &&
      state.pacerNextTickAt !== null &&
      effectiveNow >= state.pacerNextTickAt &&
      state.raceStartedAt !== null &&
      state.promptSeed !== null
    ) {
      const bot = state.players.find(
        (p) => p.playerId === PACER_BOT_PLAYER_ID && p.role === "bot",
      );
      if (!bot || bot.status !== "connected") {
        state.pacerNextTickAt = null;
      } else {
        const prompt = generatePrompt(state.difficulty, state.promptSeed);
        const elapsedMs = Math.max(0, effectiveNow - state.raceStartedAt);
        const progress = computePacerBotProgress({
          seed: state.promptSeed,
          targetWpm: state.pacerBotSpeed,
          words: prompt.words,
          elapsedMs,
        });

        bot.completedWords = progress.completedWords;
        bot.charIndex = progress.charIndex;
        bot.wpmTenths = progress.currentWpmTenths;
        bot.grossWpmTenths = progress.currentWpmTenths;
        bot.accuracyBps = 10_000;

        this.broadcastMessage({
          type: "player_progress",
          playerId: bot.playerId,
          completedWords: bot.completedWords,
          charIndex: bot.charIndex,
          wpmTenths: bot.wpmTenths,
          accuracyBps: bot.accuracyBps,
        });

        if (progress.finished) {
          const durationMs = Math.max(
            MIN_RACE_DURATION_MS,
            effectiveNow - state.raceStartedAt,
          );
          bot.status = "finished";
          bot.durationMs = durationMs;
          bot.finishedAt = effectiveNow;
          state.pacerNextTickAt = null;
          assignPlacements(state.players);

          this.broadcastMessage({
            type: "player_finished",
            playerId: bot.playerId,
            placement: bot.placement,
            status: "finished",
            wpmTenths: bot.wpmTenths,
            grossWpmTenths: bot.grossWpmTenths ?? bot.wpmTenths,
            accuracyBps: bot.accuracyBps,
            durationMs: bot.durationMs,
          });

          const finishedFromBot = await this.maybeFinishRace(
            state,
            effectiveNow,
          );
          if (finishedFromBot) {
            shouldBroadcastSnapshots = false;
          }
        } else {
          state.pacerNextTickAt = effectiveNow + timers.pacerTickMs;
        }
      }
    }

    // 4. Process max race timeout (only if race was already active before this alarm tick)
    if (
      enteredAsRacing &&
      state.status === "racing" &&
      state.raceDeadlineAt !== null &&
      effectiveNow >= state.raceDeadlineAt
    ) {
      state.raceDeadlineAt = null;
      state.pacerNextTickAt = null;
      for (const p of state.players) {
        if (
          (p.role === "racer" || p.role === "bot") &&
          (p.status === "connected" || p.status === "reconnecting")
        ) {
          this.markPlayerDnf(state, p, true);
        }
      }
      await this.transitionToFinished(state, effectiveNow);
      shouldBroadcastSnapshots = false;
    }

    // 5. Process public post-match podium expiry (only if due on entry)
    if (
      enteredWithDuePodium &&
      state.status === "finished" &&
      state.podiumEndsAt !== null &&
      effectiveNow >= state.podiumEndsAt
    ) {
      state.podiumEndsAt = null;
      const connectedIds = this.getConnectedHumanIds();
      const remainingHumans = state.players.filter(
        (p) => p.role !== "bot" && connectedIds.has(p.playerId),
      );

      if (remainingHumans.length >= 2) {
        state.players = remainingHumans.map((p) =>
          resetPlayerRoundStats(p, "racer"),
        );
        this.cancelPublicAutoStartToWaiting(state);
        this.broadcastSnapshots(state);

        const durationMs =
          state.players.length >= MAX_PLAYERS
            ? timers.autoStartFullMs
            : timers.autoStartMs;
        this.beginCountdownRound(state, durationMs, effectiveNow);
        await this.syncLobbyDirectory(state, effectiveNow);
        await this.persistAndBroadcastCountdown(state, durationMs);
        return;
      }

      await this.closeRoomOrDeferCleanup(state, PUBLIC_PODIUM_CLOSED_REASON);
      return;
    }

    // 6. Process idle room cleanup (only if already scheduled & due before this alarm tick)
    if (
      enteredWithDueIdleCleanup &&
      state.idleCleanupAt !== null &&
      effectiveNow >= state.idleCleanupAt
    ) {
      await this.closeRoomOrDeferCleanup(state, "Room closed due to inactivity");
      return;
    }

    await this.persistAndSchedule();
    if (shouldBroadcastSnapshots) {
      this.broadcastSnapshots(state);
    }
  }

  override async alarm(): Promise<void> {
    return this.enqueue(async () => {
      // The runtime has consumed the scheduled alarm before invoking alarm().
      this.lastScheduledAlarmAt = null;

      const state = await this.loadState();
      if (
        !state ||
        (state.status === "closed" && state.pendingSettlements.length === 0)
      ) {
        return;
      }

      const timers = getRoomTimers(this.env);
      const nextDeadline = this.getEffectiveNextAlarmTimestamp(state, timers);
      if (nextDeadline === null) {
        return;
      }

      const wallNow = Date.now();
      // When tests invoke runDurableObjectAlarm(), wallNow may precede nextDeadline;
      // advance effectiveNow only to the earliest pending deadline so later deadlines wait their turn.
      const effectiveNow = Math.max(wallNow, nextDeadline);

      if (state.status !== "closed") {
        for (const ws of this.ctx.getWebSockets()) {
          const att = readAttachment(ws);
          if (att.superseded || att.authenticated) {
            continue;
          }
          if (effectiveNow >= att.connectedAt + timers.helloTimeoutMs) {
            this.rejectSocket(
              ws,
              att,
              "UNAUTHORIZED",
              "Authentication handshake timed out",
              WS_CLOSE_CODES.UNAUTHORIZED,
            );
          }
        }
      }

      const enteredAsRacing = state.status === "racing";
      const enteredAsCountdown = state.status === "countdown";
      const enteredWithDuePodium =
        state.status === "finished" &&
        state.podiumEndsAt !== null &&
        effectiveNow >= state.podiumEndsAt;
      const enteredWithDueIdleCleanup =
        state.status !== "closed" &&
        state.idleCleanupAt !== null &&
        effectiveNow >= state.idleCleanupAt;

      const toDispatch: Array<{ matchId: string; payloadJson: string }> = [];
      for (const entry of state.pendingSettlements) {
        if (effectiveNow < entry.nextRetryAt) {
          continue;
        }
        // Hold a crash-recovery deadline past the fetch timeout so alarm() never spins on an in-flight request.
        entry.nextRetryAt =
          effectiveNow +
          timers.settlementTimeoutMs +
          IN_FLIGHT_SETTLEMENT_RECOVERY_BUFFER_MS;
        if (!this.inFlightSettlements.has(entry.matchId)) {
          toDispatch.push({
            matchId: entry.matchId,
            payloadJson: entry.payloadJson,
          });
        }
      }

      const dispatchDue = (): void => {
        for (const item of toDispatch) {
          this.dispatchSettlement(item.matchId, item.payloadJson, effectiveNow);
        }
      };

      if (state.status === "closed") {
        await this.cleanupClosedRoomIfSettled(state);
        dispatchDue();
        return;
      }

      await this.processActiveAlarm(
        state,
        timers,
        effectiveNow,
        wallNow,
        enteredAsRacing,
        enteredAsCountdown,
        enteredWithDuePodium,
        enteredWithDueIdleCleanup,
      );
      dispatchDue();
    });
  }
}
