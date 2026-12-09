/// <reference types="@cloudflare/vitest-plugin/types" />
import {
  CreateRoomResponseSchema,
  InternalSettlementRequestSchema,
  MAX_PLAUSIBLE_WPM_TENTHS,
  MAX_PLAYERS,
  RoomCodeSchema,
  WS_CLOSE_CODES,
  WS_RATE_LIMIT_PER_SEC,
  generatePrompt,
  signRealtimeJwt,
  type RoomSnapshot,
  type ServerWsMessage,
} from "@typing-game/shared";
import {
  env,
  runDurableObjectAlarm,
  runInDurableObject,
  SELF,
} from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getRoomTimers, type RealtimeEnv } from "../env";
import worker from "../index";

interface CloseInfo {
  code: number;
  reason: string;
}

class TestWsClient {
  readonly ws: WebSocket;
  private readonly messages: ServerWsMessage[] = [];
  private readonly waiters: Array<{
    predicate: (msg: ServerWsMessage) => boolean;
    resolve: (msg: ServerWsMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  private closeInfo: CloseInfo | null = null;
  private closeWaiters: Array<{
    resolve: (info: CloseInfo) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  private closed = false;

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.accept();

    ws.addEventListener("message", (event) => {
      const text =
        typeof event.data === "string"
          ? event.data
          : new TextDecoder().decode(event.data as ArrayBuffer);
      const parsed = JSON.parse(text) as ServerWsMessage;

      const waiterIdx = this.waiters.findIndex((w) => w.predicate(parsed));
      if (waiterIdx !== -1) {
        const [waiter] = this.waiters.splice(waiterIdx, 1);
        clearTimeout(waiter!.timer);
        waiter!.resolve(parsed);
        return;
      }

      this.messages.push(parsed);
    });

    ws.addEventListener("close", (event) => {
      this.closed = true;
      const info: CloseInfo = { code: event.code, reason: event.reason };
      this.closeInfo = info;

      for (const waiter of this.closeWaiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.resolve(info);
      }
      for (const waiter of this.waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(
          new Error(
            `WebSocket closed (${event.code} ${event.reason}) while waiting for message`,
          ),
        );
      }
    });
  }

  send(payload: unknown): void {
    this.ws.send(JSON.stringify(payload));
  }

  waitForMessage<T extends ServerWsMessage["type"]>(
    type: T,
    predicate?: (msg: Extract<ServerWsMessage, { type: T }>) => boolean,
    timeoutMs = 2_000,
  ): Promise<Extract<ServerWsMessage, { type: T }>> {
    const match = (msg: ServerWsMessage): boolean =>
      msg.type === type &&
      (!predicate || predicate(msg as Extract<ServerWsMessage, { type: T }>));

    const existingIdx = this.messages.findIndex(match);
    if (existingIdx !== -1) {
      const [found] = this.messages.splice(existingIdx, 1);
      return Promise.resolve(found as Extract<ServerWsMessage, { type: T }>);
    }

    if (this.closed) {
      return Promise.reject(
        new Error(
          `WebSocket already closed (${this.closeInfo?.code}) before ${type} arrived`,
        ),
      );
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.timer === timer);
        if (idx !== -1) {
          this.waiters.splice(idx, 1);
        }
        reject(new Error(`Timed out waiting for WS message type "${type}"`));
      }, timeoutMs);

      this.waiters.push({
        predicate: match,
        resolve: (msg) =>
          resolve(msg as Extract<ServerWsMessage, { type: T }>),
        reject,
        timer,
      });
    });
  }

  waitForClose(timeoutMs = 2_000): Promise<CloseInfo> {
    if (this.closeInfo) {
      return Promise.resolve(this.closeInfo);
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.closeWaiters.findIndex((w) => w.timer === timer);
        if (idx !== -1) {
          this.closeWaiters.splice(idx, 1);
        }
        reject(new Error("Timed out waiting for WebSocket close"));
      }, timeoutMs);

      this.closeWaiters.push({ resolve, reject, timer });
    });
  }

  async closeAndWait(): Promise<void> {
    if (this.closed) {
      return;
    }
    try {
      this.ws.close(1000, "test cleanup");
    } catch {
      return;
    }
    await this.waitForClose(1_000).catch(() => undefined);
  }
}

const openClients: TestWsClient[] = [];
const TEST_ORIGIN = "http://test.local";
let testIpCounter = 1;

function nextTestIp(): string {
  const n = testIpCounter;
  testIpCounter += 1;
  const octet3 = Math.floor(n / 250) % 250;
  const octet4 = (n % 250) + 1;
  return `198.51.${octet3}.${octet4}`;
}

async function connectWs(roomCode: string): Promise<TestWsClient> {
  const res = await SELF.fetch(`https://realtime.test/rooms/${roomCode}/ws`, {
    headers: {
      Upgrade: "websocket",
      Origin: TEST_ORIGIN,
      "CF-Connecting-IP": nextTestIp(),
    },
  });
  expect(res.status).toBe(101);
  expect(res.webSocket).toBeTruthy();
  const client = new TestWsClient(res.webSocket!);
  openClients.push(client);
  return client;
}

async function createPrivateRoom(
  difficulty: "easy" | "medium" | "hard" = "easy",
): Promise<string> {
  const res = await SELF.fetch("https://realtime.test/rooms", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: TEST_ORIGIN,
      "CF-Connecting-IP": nextTestIp(),
    },
    body: JSON.stringify({ difficulty }),
  });
  expect(res.status).toBe(201);
  const json = CreateRoomResponseSchema.parse(await res.json());
  expect(json.visibility).toBe("private");
  expect(json.difficulty).toBe(difficulty);
  expect(json.inviteUrl).toBe(`/room/${json.roomCode}`);
  return json.roomCode;
}

async function joinAsGuest(
  roomCode: string,
  guestId: string,
  displayName: string,
): Promise<{ client: TestWsClient; snapshot: RoomSnapshot }> {
  const client = await connectWs(roomCode);
  client.send({ type: "hello", guestId, displayName });
  const msg = await client.waitForMessage("room_snapshot");
  return { client, snapshot: msg.room };
}

function getRoomStub(roomCode: string): DurableObjectStub {
  const id = env.ROOMS.idFromName(roomCode);
  return env.ROOMS.get(id);
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(openClients.splice(0).map((c) => c.closeAndWait()));
  // Let DO webSocketClose handlers settle before isolatedStorage unwinds
  await new Promise((r) => setTimeout(r, 25));
});

describe("apps/realtime HTTP routes & RoomDO 4-player state machine", () => {
  it("GET /health and POST /rooms return expected responses with CORS headers", async () => {
    const preflight = await SELF.fetch("https://realtime.test/rooms", {
      method: "OPTIONS",
      headers: { Origin: TEST_ORIGIN },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(
      TEST_ORIGIN,
    );
    expect(preflight.headers.get("Vary")).toBe("Origin");

    const healthRes = await SELF.fetch("https://realtime.test/health", {
      headers: { Origin: TEST_ORIGIN },
    });
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });
    expect(healthRes.headers.get("Access-Control-Allow-Origin")).toBe(
      TEST_ORIGIN,
    );

    const roomCode = await createPrivateRoom("medium");
    expect(RoomCodeSchema.safeParse(roomCode).success).toBe(true);
  });

  it("rejects uninitialized rooms with ROOM_NOT_FOUND (4004) and non-hello pre-auth messages with UNAUTHORIZED (4001)", async () => {
    const missing = await connectWs("ZZZZZZ");
    missing.send({
      type: "hello",
      guestId: "guest-missing",
      displayName: "MissingRoom",
    });

    const notFoundErr = await missing.waitForMessage("error");
    expect(notFoundErr.code).toBe("ROOM_NOT_FOUND");
    const notFoundClose = await missing.waitForClose();
    expect(notFoundClose.code).toBe(WS_CLOSE_CODES.NOT_FOUND);

    const code = await createPrivateRoom("easy");
    const unauth = await connectWs(code);
    unauth.send({ type: "start_match" });

    const unauthErr = await unauth.waitForMessage("error");
    expect(unauthErr.code).toBe("UNAUTHORIZED");
    const unauthClose = await unauth.waitForClose();
    expect(unauthClose.code).toBe(WS_CLOSE_CODES.UNAUTHORIZED);
  });

  it("authenticates valid HS256 JWT hello and rejects expired or tampered JWTs with UNAUTHORIZED (4001)", async () => {
    const code = await createPrivateRoom("easy");
    const secret = env.REALTIME_JWT_SECRET!;
    const nowSec = Math.floor(Date.now() / 1000);

    const validJwt = await signRealtimeJwt(
      {
        sub: "user_123",
        name: "AliceFast",
        isGuest: false,
        plan: "pro",
        role: "user",
      },
      secret,
      { nowSec, ttlSec: 600 },
    );

    const authed = await connectWs(code);
    authed.send({
      type: "hello",
      token: validJwt,
      guestId: "ignored-guest",
      displayName: "Ignored",
    });

    const snapMsg = await authed.waitForMessage("room_snapshot");
    expect(snapMsg.room.selfPlayerId).toBe("user:user_123");
    expect(snapMsg.room.players).toHaveLength(1);
    expect(snapMsg.room.players[0]).toMatchObject({
      playerId: "user:user_123",
      displayName: "AliceFast",
      isGuest: false,
      isHost: true,
      role: "racer",
      status: "connected",
    });

    // Tampered JWT
    const parts = validJwt.split(".");
    const tamperedJwt = `${parts[0]}.${parts[1]}.tampered_signature_000000000000`;
    const tamperedClient = await connectWs(code);
    tamperedClient.send({ type: "hello", token: tamperedJwt });
    const tamperedErr = await tamperedClient.waitForMessage("error");
    expect(tamperedErr.code).toBe("UNAUTHORIZED");
    expect((await tamperedClient.waitForClose()).code).toBe(
      WS_CLOSE_CODES.UNAUTHORIZED,
    );

    // Expired JWT
    const expiredJwt = await signRealtimeJwt(
      {
        sub: "user_expired",
        name: "OldUser",
        isGuest: false,
        plan: "free",
        role: "user",
      },
      secret,
      { nowSec: nowSec - 700, ttlSec: 60 },
    );
    const expiredClient = await connectWs(code);
    expiredClient.send({ type: "hello", token: expiredJwt });
    const expiredErr = await expiredClient.waitForMessage("error");
    expect(expiredErr.code).toBe("UNAUTHORIZED");
    expect((await expiredClient.waitForClose()).code).toBe(
      WS_CLOSE_CODES.UNAUTHORIZED,
    );
  });

  it("enforces MAX_PLAYERS = 4 cap and rejects 5th client with ROOM_FULL (4009)", async () => {
    expect(MAX_PLAYERS).toBe(4);
    const code = await createPrivateRoom("easy");

    for (let i = 1; i <= 4; i += 1) {
      const { snapshot } = await joinAsGuest(code, `g-${i}`, `Player ${i}`);
      expect(snapshot.players).toHaveLength(i);
    }

    const fifth = await connectWs(code);
    fifth.send({
      type: "hello",
      guestId: "g-5",
      displayName: "Player 5",
    });

    const err = await fifth.waitForMessage("error");
    expect(err.code).toBe("ROOM_FULL");
    const close = await fifth.waitForClose();
    expect(close.code).toBe(WS_CLOSE_CODES.ROOM_FULL);
  });

  it("handles host controls, FORBIDDEN for non-host, and host transfer on disconnect", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "host-1", "HostOne");
    const p2 = await joinAsGuest(code, "guest-2", "SecondPlayer");
    const p3 = await joinAsGuest(code, "guest-3", "ThirdPlayer");

    expect(p1.snapshot.players[0]?.isHost).toBe(true);
    expect(p2.snapshot.players[1]?.isHost).toBe(false);

    // Non-host cannot change difficulty or start match
    p2.client.send({ type: "set_difficulty", difficulty: "hard" });
    const diffForbidden = await p2.client.waitForMessage("error");
    expect(diffForbidden.code).toBe("FORBIDDEN");

    p2.client.send({ type: "start_match" });
    const startForbidden = await p2.client.waitForMessage("error");
    expect(startForbidden.code).toBe("FORBIDDEN");

    // Host updates difficulty
    p1.client.send({ type: "set_difficulty", difficulty: "medium" });
    const updatedSnap = await p2.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.difficulty === "medium",
    );
    expect(updatedSnap.room.difficulty).toBe("medium");

    // Host disconnects -> earliest-joined remaining human (p2) becomes host
    await p1.client.closeAndWait();
    const transferSnap = await p2.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.players.length === 2,
    );
    const p2Entry = transferSnap.room.players.find(
      (p) => p.playerId === p2.snapshot.selfPlayerId,
    );
    const p3Entry = transferSnap.room.players.find(
      (p) => p.playerId === p3.snapshot.selfPlayerId,
    );
    expect(p2Entry?.isHost).toBe(true);
    expect(p3Entry?.isHost).toBe(false);

    // New host (p2) can now update difficulty
    p2.client.send({ type: "set_difficulty", difficulty: "hard" });
    const p3HardSnap = await p3.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.difficulty === "hard",
    );
    expect(p3HardSnap.room.difficulty).toBe("hard");
  });

  it("joins latecomer as spectator during racing, blocks their progress/finish, and promotes on rematch", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "racer-1", "Racer One");
    const p2 = await joinAsGuest(code, "racer-2", "Racer Two");
    const stub = getRoomStub(code);

    p1.client.send({ type: "start_match" });
    await p1.client.waitForMessage("countdown");

    // Advance countdown -> racing immediately via alarm
    const ran = await runDurableObjectAlarm(stub);
    expect(ran).toBe(true);
    const started = await p1.client.waitForMessage("race_started");
    await p2.client.waitForMessage("race_started");

    // 3rd client joins while racing -> spectator
    const late = await joinAsGuest(code, "late-3", "Late Spectator");
    const lateSelf = late.snapshot.players.find(
      (p) => p.playerId === late.snapshot.selfPlayerId,
    );
    expect(lateSelf?.role).toBe("spectator");

    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    // Spectator progress & finish are rejected
    late.client.send({
      type: "progress",
      completedWords: 2,
      charIndex: 10,
      accuracyBps: 10_000,
    });
    const specProgErr = await late.client.waitForMessage("error");
    expect(specProgErr.code).toBe("FORBIDDEN");

    late.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    const specFinErr = await late.client.waitForMessage("error");
    expect(specFinErr.code).toBe("FORBIDDEN");

    // Both racers finish
    const finishPayload = {
      type: "finish" as const,
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    };
    p1.client.send(finishPayload);
    p2.client.send(finishPayload);
    await p1.client.waitForMessage("race_finished");

    // Non-host cannot trigger rematch
    late.client.send({ type: "rematch" });
    const rematchForbidden = await late.client.waitForMessage("error");
    expect(rematchForbidden.code).toBe("FORBIDDEN");

    // Host triggers rematch -> spectator promoted to racer in waiting
    p1.client.send({ type: "rematch" });
    const rematchSnap = await late.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "waiting",
    );
    const promoted = rematchSnap.room.players.find(
      (p) => p.playerId === late.snapshot.selfPlayerId,
    );
    expect(promoted?.role).toBe("racer");
    expect(promoted?.status).toBe("connected");
    expect(rematchSnap.room.players).toHaveLength(3);
  });

  it("enforces Strict Word Lock finish validation, server clock metrics, and deterministic placements", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "fin-1", "First Finisher");
    const p2 = await joinAsGuest(code, "fin-2", "Second Finisher");
    const stub = getRoomStub(code);

    p1.client.send({ type: "start_match" });
    await p1.client.waitForMessage("countdown");
    await runDurableObjectAlarm(stub);

    const started = await p1.client.waitForMessage("race_started");
    await p2.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    // Reject forged partial finish
    p1.client.send({
      type: "finish",
      correctChars: prompt.text.length - 1,
      totalTypedChars: prompt.text.length - 1,
      correctKeystrokes: prompt.text.length - 1,
      totalKeystrokes: prompt.text.length - 1,
    });
    const invalidFinishErr = await p1.client.waitForMessage("error");
    expect(invalidFinishErr.code).toBe("INVALID_MESSAGE");

    // Progress broadcast reaches rival
    p1.client.send({
      type: "progress",
      completedWords: 5,
      charIndex: 24,
      accuracyBps: 9800,
    });
    const prog = await p2.client.waitForMessage("player_progress");
    expect(prog.playerId).toBe(p1.snapshot.selfPlayerId);
    expect(prog.completedWords).toBe(5);

    // First valid finish
    p1.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length + 2,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length + 2,
    });
    const p1Finished = await p2.client.waitForMessage(
      "player_finished",
      (m) => m.playerId === p1.snapshot.selfPlayerId,
    );
    expect(p1Finished.placement).toBe(1);
    expect(p1Finished.status).toBe("finished");
    expect(p1Finished.durationMs).toBeGreaterThanOrEqual(500);
    expect(p1Finished.wpmTenths).toBeGreaterThan(0);

    // Slight delay then second finish
    await new Promise((r) => setTimeout(r, 30));
    p2.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });

    const raceFinished = await p1.client.waitForMessage("race_finished");
    expect(raceFinished.matchId).toBe(started.matchId);
    expect(raceFinished.isRanked).toBe(true);
    expect(raceFinished.results.map((r) => [r.playerId, r.placement])).toEqual([
      [p1.snapshot.selfPlayerId, 1],
      [p2.snapshot.selfPlayerId, 2],
    ]);
  });

  it("rate-limits clients sending more than 10 messages per second with RATE_LIMITED (4029)", async () => {
    const code = await createPrivateRoom("easy");
    const { client } = await joinAsGuest(code, "spammer", "Spammer");
    // Note: `hello` already counted as message #1 in the 1s window!
    // Sending WS_RATE_LIMIT_PER_SEC more messages makes 11 within 1 second.
    for (let i = 0; i < WS_RATE_LIMIT_PER_SEC; i += 1) {
      client.send({ type: "ping", clientTimeMs: i });
    }

    const err = await client.waitForMessage("error");
    expect(err.code).toBe("RATE_LIMITED");
    const close = await client.waitForClose();
    expect(close.code).toBe(WS_CLOSE_CODES.RATE_LIMITED);
  });

  it("holds disconnect grace slot for reconnecting player, then marks DNF and finishes race on alarm expiry", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "grace-1", "GraceHost");
    const p2 = await joinAsGuest(code, "grace-2", "GraceRival");
    const stub = getRoomStub(code);

    p1.client.send({ type: "start_match" });
    await p1.client.waitForMessage("countdown");
    await runDurableObjectAlarm(stub);
    const started = await p1.client.waitForMessage("race_started");
    await p2.client.waitForMessage("race_started");

    // p2 disconnects mid-race -> marked reconnecting
    await p2.client.closeAndWait();
    const reconnectingSnap = await p1.client.waitForMessage(
      "room_snapshot",
      (m) =>
        m.room.players.some(
          (p) =>
            p.playerId === p2.snapshot.selfPlayerId &&
            p.status === "reconnecting",
        ),
    );
    expect(reconnectingSnap.room.status).toBe("racing");

    // p2 reconnects with same guestId before grace expires -> restored to connected
    const p2Rejoined = await joinAsGuest(code, "grace-2", "GraceRival");
    expect(p2Rejoined.snapshot.selfPlayerId).toBe(p2.snapshot.selfPlayerId);
    expect(
      p2Rejoined.snapshot.players.find(
        (p) => p.playerId === p2.snapshot.selfPlayerId,
      )?.status,
    ).toBe("connected");

    // Now p2 finishes, while p1 (the host) disconnects and does NOT return
    const prompt = generatePrompt(started.difficulty, started.promptSeed);
    p2Rejoined.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    await p2Rejoined.client.waitForMessage(
      "player_finished",
      (m) => m.playerId === p2.snapshot.selfPlayerId,
    );

    await p1.client.closeAndWait();
    await p2Rejoined.client.waitForMessage(
      "room_snapshot",
      (m) =>
        m.room.players.some(
          (p) =>
            p.playerId === p1.snapshot.selfPlayerId &&
            p.status === "reconnecting",
        ),
    );

    // Let grace alarm fire -> p1 marked DNF, race completes, host transfers to p2
    const alarmRan = await runDurableObjectAlarm(stub);
    expect(alarmRan).toBe(true);

    const dnfMsg = await p2Rejoined.client.waitForMessage(
      "player_finished",
      (m) => m.playerId === p1.snapshot.selfPlayerId,
    );
    expect(dnfMsg.status).toBe("dnf");
    expect(dnfMsg.placement).toBeNull();

    const raceFinished = await p2Rejoined.client.waitForMessage("race_finished");
    expect(raceFinished.results).toHaveLength(2);
    expect(
      raceFinished.results.find((r) => r.playerId === p2.snapshot.selfPlayerId)
        ?.placement,
    ).toBe(1);
    expect(
      raceFinished.results.find((r) => r.playerId === p1.snapshot.selfPlayerId)
        ?.status,
    ).toBe("dnf");

    const finalSnap = await p2Rejoined.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "finished",
    );
    expect(
      finalSnap.room.players.find((p) => p.playerId === p2.snapshot.selfPlayerId)
        ?.isHost,
    ).toBe(true);
  });

  it("clears room storage on idle cleanup alarm when room becomes empty", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "idle-1", "IdlePlayer");
    const stub = getRoomStub(code);

    await p1.client.closeAndWait();
    // Wait briefly for webSocketClose handler to schedule idle alarm
    await new Promise((r) => setTimeout(r, 30));

    const alarmRan = await runDurableObjectAlarm(stub);
    expect(alarmRan).toBe(true);

    // Room storage has been wiped -> subsequent join gets ROOM_NOT_FOUND (4004)
    const afterCleanup = await connectWs(code);
    afterCleanup.send({
      type: "hello",
      guestId: "idle-2",
      displayName: "AfterCleanup",
    });
    const err = await afterCleanup.waitForMessage("error");
    expect(err.code).toBe("ROOM_NOT_FOUND");
    expect((await afterCleanup.waitForClose()).code).toBe(
      WS_CLOSE_CODES.NOT_FOUND,
    );
  });

  it("marks unfinished racers DNF when MAX_RACE_MS expires and closes idle finished rooms", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "max-1", "FastPlayer");
    const p2 = await joinAsGuest(code, "max-2", "SlowPlayer");
    const stub = getRoomStub(code);

    p1.client.send({ type: "start_match" });
    await p1.client.waitForMessage("countdown");
    await runDurableObjectAlarm(stub);
    const started = await p1.client.waitForMessage("race_started");
    await p2.client.waitForMessage("race_started");

    const prompt = generatePrompt(started.difficulty, started.promptSeed);
    p1.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    await p1.client.waitForMessage("player_finished");

    // Trigger MAX_RACE_MS timeout -> p2 becomes DNF and race transitions to finished
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const p2Dnf = await p1.client.waitForMessage(
      "player_finished",
      (m) => m.playerId === p2.snapshot.selfPlayerId,
    );
    expect(p2Dnf.status).toBe("dnf");
    expect(p2Dnf.placement).toBeNull();

    const finished = await p1.client.waitForMessage("race_finished");
    expect(finished.results.map((r) => [r.playerId, r.status])).toEqual([
      [p1.snapshot.selfPlayerId, "finished"],
      [p2.snapshot.selfPlayerId, "dnf"],
    ]);

    // Trigger IDLE_CLEANUP_MS on finished room without rematch -> closes sockets with 4010
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const closedMsg = await p1.client.waitForMessage("room_closed");
    expect(closedMsg.reason).toContain("inactivity");
    const closedInfo = await p1.client.waitForClose();
    expect(closedInfo.code).toBe(WS_CLOSE_CODES.ROOM_CLOSED);
  });

  it("enforces REALTIME_ALLOWED_ORIGINS allowlist for CORS when configured", async () => {
    const customEnv = {
      ...env,
      REALTIME_ALLOWED_ORIGINS: "https://typing.example.com, http://localhost:3000",
    };

    const allowedRes = await worker.fetch(
      new Request("https://realtime.test/health", {
        headers: { Origin: "https://typing.example.com" },
      }),
      customEnv,
    );
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://typing.example.com",
    );
    expect(allowedRes.headers.get("Vary")).toBe("Origin");

    const disallowedRes = await worker.fetch(
      new Request("https://realtime.test/health", {
        headers: { Origin: "https://evil.example.com" },
      }),
      customEnv,
    );
    expect(disallowedRes.status).toBe(200);
    expect(disallowedRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(disallowedRes.headers.get("Vary")).toBe("Origin");
  });

  it("restores host authority when the sole player disconnects and reconnects during finished, allowing rematch", async () => {
    const code = await createPrivateRoom("easy");
    const host = await joinAsGuest(code, "solo-host", "SoloHost");
    const stub = getRoomStub(code);

    host.client.send({ type: "start_match" });
    await host.client.waitForMessage("countdown");
    await runDurableObjectAlarm(stub);
    const started = await host.client.waitForMessage("race_started");

    const prompt = generatePrompt(started.difficulty, started.promptSeed);
    host.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    await host.client.waitForMessage("race_finished");

    // Host refreshes/disconnects while alone on the podium (finished)
    await host.client.closeAndWait();

    // Host reconnects with the same guestId -> must regain isHost = true and be able to rematch
    const rejoined = await joinAsGuest(code, "solo-host", "SoloHost");
    expect(rejoined.snapshot.status).toBe("finished");
    expect(rejoined.snapshot.selfPlayerId).toBe(host.snapshot.selfPlayerId);
    const selfPlayer = rejoined.snapshot.players.find(
      (p) => p.playerId === host.snapshot.selfPlayerId,
    );
    expect(selfPlayer?.isHost).toBe(true);

    rejoined.client.send({ type: "rematch" });
    const rematchSnap = await rejoined.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "waiting",
    );
    expect(
      rematchSnap.room.players.find(
        (p) => p.playerId === host.snapshot.selfPlayerId,
      )?.isHost,
    ).toBe(true);
  });

  it("hashes guest guestId in room_snapshot and blocks hijacking victim socket or host authority", async () => {
    const code = await createPrivateRoom("easy");
    const victimRawGuestId = "victim-secret-uuid-987654321";
    const victim = await joinAsGuest(code, victimRawGuestId, "VictimHost");

    expect(victim.snapshot.selfPlayerId).toMatch(/^guest:[0-9a-f]{24}$/);
    expect(victim.snapshot.selfPlayerId).not.toBe(`guest:${victimRawGuestId}`);
    expect(JSON.stringify(victim.snapshot)).not.toContain(victimRawGuestId);

    // Attacker reads victim's public playerId suffix from room_snapshot and tries to impersonate
    const leakedSuffix = victim.snapshot.selfPlayerId!.slice("guest:".length);
    const attacker = await joinAsGuest(code, leakedSuffix, "Attacker");

    expect(JSON.stringify(attacker.snapshot)).not.toContain(victimRawGuestId);
    expect(attacker.snapshot.selfPlayerId).toMatch(/^guest:[0-9a-f]{24}$/);
    expect(attacker.snapshot.selfPlayerId).not.toBe(
      victim.snapshot.selfPlayerId,
    );
    expect(attacker.snapshot.players).toHaveLength(2);
    expect(
      attacker.snapshot.players.find(
        (p) => p.playerId === attacker.snapshot.selfPlayerId,
      )?.isHost,
    ).toBe(false);
    expect(
      attacker.snapshot.players.find(
        (p) => p.playerId === victim.snapshot.selfPlayerId,
      )?.isHost,
    ).toBe(true);

    // Attacker does NOT inherit host authority and cannot hijack host commands
    attacker.client.send({ type: "set_difficulty", difficulty: "hard" });
    const forbiddenErr = await attacker.client.waitForMessage("error");
    expect(forbiddenErr.code).toBe("FORBIDDEN");

    // Victim socket remains open (not superseded) and retains host authority
    victim.client.send({ type: "set_difficulty", difficulty: "medium" });
    const mediumSnap = await attacker.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.difficulty === "medium",
    );
    expect(mediumSnap.room.difficulty).toBe("medium");

    // Legitimate victim reconnect with raw guestId derives the exact same playerId
    const victimReconnect = await joinAsGuest(
      code,
      victimRawGuestId,
      "VictimHost",
    );
    expect(victimReconnect.snapshot.selfPlayerId).toBe(
      victim.snapshot.selfPlayerId,
    );
  });

  it("rejects WebSocket upgrades on GET /rooms/:code/ws with 403 when REALTIME_ALLOWED_ORIGINS excludes Origin", async () => {
    const code = await createPrivateRoom("easy");
    const customEnv = {
      ...env,
      REALTIME_ALLOWED_ORIGINS:
        "https://typing.example.com, http://localhost:3000",
    };

    const missingOriginRes = await worker.fetch(
      new Request(`https://realtime.test/rooms/${code}/ws`, {
        headers: { Upgrade: "websocket" },
      }),
      customEnv,
    );
    expect(missingOriginRes.status).toBe(403);

    const disallowedOriginRes = await worker.fetch(
      new Request(`https://realtime.test/rooms/${code}/ws`, {
        headers: {
          Upgrade: "websocket",
          Origin: "https://evil.example.com",
        },
      }),
      customEnv,
    );
    expect(disallowedOriginRes.status).toBe(403);

    const allowedOriginRes = await worker.fetch(
      new Request(`https://realtime.test/rooms/${code}/ws`, {
        headers: {
          Upgrade: "websocket",
          Origin: "https://typing.example.com",
        },
      }),
      customEnv,
    );
    expect(allowedOriginRes.status).toBe(101);
    expect(allowedOriginRes.webSocket).toBeTruthy();

    const allowedClient = new TestWsClient(allowedOriginRes.webSocket!);
    openClients.push(allowedClient);
    allowedClient.send({
      type: "hello",
      guestId: "allowed-origin-guest",
      displayName: "AllowedOrigin",
    });
    const snapMsg = await allowedClient.waitForMessage("room_snapshot");
    expect(snapMsg.room.roomCode).toBe(code);
  });

  it("ignores client WPM and computes server-side", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "wpm-1", "RacerOne");
    const p2 = await joinAsGuest(code, "wpm-2", "RacerTwo");
    const stub = getRoomStub(code);

    p1.client.send({ type: "start_match" });
    await p1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await p1.client.waitForMessage("race_started");
    await p2.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    await new Promise((r) => setTimeout(r, 40));

    // Client sends spoofed WPM fields + out-of-range charIndex/completedWords
    p1.client.send({
      type: "progress",
      completedWords: 99_999,
      charIndex: 99_999,
      wpmTenths: 99_999,
      grossWpmTenths: 99_999,
      accuracyBps: 9_800,
    });

    const prog = await p2.client.waitForMessage("player_progress");
    expect(prog.playerId).toBe(p1.snapshot.selfPlayerId);
    expect(prog.completedWords).toBe(prompt.words.length);
    expect(prog.charIndex).toBe(prompt.text.length);
    expect(prog.wpmTenths).toBeGreaterThan(0);
    expect(prog.wpmTenths).not.toBe(99_999);
    expect(prog.accuracyBps).toBe(9_800);
  });

  it("rejects totalKeystrokes 0 and correct>total", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "fin-val-1", "FinValidator");
    const stub = getRoomStub(code);

    p1.client.send({ type: "start_match" });
    await p1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await p1.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    // 1. totalKeystrokes = 0 -> INVALID_MESSAGE
    p1.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: 0,
      totalKeystrokes: 0,
    });
    const zeroErr = await p1.client.waitForMessage("error");
    expect(zeroErr.code).toBe("INVALID_MESSAGE");

    // 2. correctKeystrokes > totalKeystrokes -> INVALID_MESSAGE
    p1.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length + 1,
      totalKeystrokes: prompt.text.length,
    });
    const gtErr = await p1.client.waitForMessage("error");
    expect(gtErr.code).toBe("INVALID_MESSAGE");

    // 3. totalKeystrokes < prompt.text.length -> INVALID_MESSAGE
    p1.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length - 1,
      totalKeystrokes: prompt.text.length - 1,
    });
    const ltErr = await p1.client.waitForMessage("error");
    expect(ltErr.code).toBe("INVALID_MESSAGE");

    // 4. Valid finish still succeeds
    p1.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    const finished = await p1.client.waitForMessage("race_finished");
    expect(finished.matchId).toBe(started.matchId);
  });

  it("progress burst does not call storage.put per message", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "burst-1", "BurstOne");
    const p2 = await joinAsGuest(code, "burst-2", "BurstTwo");
    const stub = getRoomStub(code);

    p1.client.send({ type: "start_match" });
    await p1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await p1.client.waitForMessage("race_started");
    await p2.client.waitForMessage("race_started");

    let putCalls = 0;
    let setAlarmCalls = 0;
    await runInDurableObject(stub, (_instance, state) => {
      const origPut = state.storage.put.bind(state.storage);
      state.storage.put = (async (...args: unknown[]) => {
        putCalls += 1;
        return await (origPut as (...a: unknown[]) => Promise<unknown>)(...args);
      }) as typeof state.storage.put;

      const origSetAlarm = state.storage.setAlarm.bind(state.storage);
      state.storage.setAlarm = (async (...args: unknown[]) => {
        setAlarmCalls += 1;
        return await (origSetAlarm as (...a: unknown[]) => Promise<unknown>)(
          ...args,
        );
      }) as typeof state.storage.setAlarm;
    });

    for (let i = 1; i <= 6; i += 1) {
      p1.client.send({
        type: "progress",
        completedWords: i,
        charIndex: i * 4,
        accuracyBps: 9_900,
      });
    }

    for (let i = 1; i <= 6; i += 1) {
      const prog = await p2.client.waitForMessage(
        "player_progress",
        (m) => m.charIndex === i * 4,
      );
      expect(prog.completedWords).toBe(i);
    }

    await runInDurableObject(stub, () => {
      expect(putCalls).toBe(1);
      expect(setAlarmCalls).toBe(0);
    });
  });

  it("uninitialized room closes immediately with 4004", async () => {
    const missingCode = "QQQQQQ";
    const missing = await connectWs(missingCode);

    // Do NOT send hello — server must reject immediately on upgrade
    const err = await missing.waitForMessage("error");
    expect(err.code).toBe("ROOM_NOT_FOUND");
    const closeInfo = await missing.waitForClose();
    expect(closeInfo.code).toBe(WS_CLOSE_CODES.NOT_FOUND);

    await runInDurableObject(getRoomStub(missingCode), async (_inst, state) => {
      const stored = await state.storage.list();
      expect(stored.size).toBe(0);
      expect(await state.storage.getAlarm()).toBeNull();
      expect(state.getWebSockets()).toHaveLength(0);
    });
  });

  it("closes socket that never sends hello after timeout", async () => {
    expect(getRoomTimers(env).helloTimeoutMs).toBe(10_000);
    expect(
      getRoomTimers({ ...env, HELLO_TIMEOUT_MS: "2500" }).helloTimeoutMs,
    ).toBe(2500);

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const authed = await joinAsGuest(code, "hello-ok", "AuthedPlayer");

    const silent = await connectWs(code);

    await runInDurableObject(stub, async (_inst, state) => {
      expect(await state.storage.getAlarm()).not.toBeNull();
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    const err = await silent.waitForMessage("error");
    expect(err.code).toBe("UNAUTHORIZED");
    const close = await silent.waitForClose();
    expect(close.code).toBe(WS_CLOSE_CODES.UNAUTHORIZED);

    // Authenticated player remains connected
    authed.client.send({ type: "ping", clientTimeMs: 42 });
    const pong = await authed.client.waitForMessage("pong");
    expect(pong.clientTimeMs).toBe(42);

    // Env-overridden HELLO_TIMEOUT_MS (< IDLE_CLEANUP_MS) closes silent socket on empty room without closing room
    const overrideCode = await createPrivateRoom("easy");
    const overrideStub = getRoomStub(overrideCode);
    await runInDurableObject(overrideStub, (instance) => {
      const doAny = instance as unknown as { env: RealtimeEnv };
      doAny.env = { ...doAny.env, HELLO_TIMEOUT_MS: "200" };
    });
    const silentOnEmpty = await connectWs(overrideCode);
    expect(await runDurableObjectAlarm(overrideStub)).toBe(true);
    expect((await silentOnEmpty.waitForMessage("error")).code).toBe(
      "UNAUTHORIZED",
    );
    expect((await silentOnEmpty.waitForClose()).code).toBe(
      WS_CLOSE_CODES.UNAUTHORIZED,
    );
    const lateJoiner = await joinAsGuest(overrideCode, "late-ok", "LateOk");
    expect(lateJoiner.snapshot.roomCode).toBe(overrideCode);
  });

  it("rejects 9th pending unauthenticated socket", async () => {
    const code = await createPrivateRoom("easy");
    const pendingClients: TestWsClient[] = [];

    for (let i = 0; i < 8; i += 1) {
      pendingClients.push(await connectWs(code));
    }

    const ninth = await connectWs(code);
    const err = await ninth.waitForMessage("error");
    expect(err.code).toBe("RATE_LIMITED");
    const close = await ninth.waitForClose();
    expect(close.code).toBe(WS_CLOSE_CODES.RATE_LIMITED);

    // Authenticating one pending socket frees a pending slot
    pendingClients[0]!.send({
      type: "hello",
      guestId: "pending-to-authed",
      displayName: "AuthedNow",
    });
    await pendingClients[0]!.waitForMessage("room_snapshot");

    const tenth = await connectWs(code);
    tenth.send({
      type: "hello",
      guestId: "tenth-user",
      displayName: "TenthUser",
    });
    const snap = await tenth.waitForMessage("room_snapshot");
    expect(snap.room.players).toHaveLength(2);
  });

  it("friend can join finished private room after two racers closed tabs", async () => {
    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const r1 = await joinAsGuest(code, "pod-1", "Racer1");
    const r2 = await joinAsGuest(code, "pod-2", "Racer2");
    const r3 = await joinAsGuest(code, "pod-3", "Racer3");
    const r4 = await joinAsGuest(code, "pod-4", "Racer4");

    r1.client.send({ type: "start_match" });
    await r1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await r1.client.waitForMessage("race_started");
    await Promise.all([
      r2.client.waitForMessage("race_started"),
      r3.client.waitForMessage("race_started"),
      r4.client.waitForMessage("race_started"),
    ]);

    const prompt = generatePrompt(started.difficulty, started.promptSeed);
    const fin = {
      type: "finish" as const,
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    };
    r1.client.send(fin);
    r2.client.send(fin);
    r3.client.send(fin);
    r4.client.send(fin);
    await r1.client.waitForMessage("race_finished");

    // Two racers (including original host r1) close their tabs on podium
    await r1.client.closeAndWait();
    await r4.client.closeAndWait();

    // Wait briefly for close handlers to run & transfer host to r2
    const afterLeavesSnap = await r2.client.waitForMessage(
      "room_snapshot",
      (m) =>
        m.room.players.some(
          (p) => p.playerId === r2.snapshot.selfPlayerId && p.isHost,
        ),
    );
    expect(afterLeavesSnap.room.status).toBe("finished");

    // 5th friend joins the finished room -> disconnected r1/r4 pruned, friend admitted
    const r5 = await joinAsGuest(code, "pod-5", "FriendFive");
    expect(r5.snapshot.status).toBe("finished");
    expect(r5.snapshot.players).toHaveLength(3);
    expect(
      r5.snapshot.players.some((p) => p.playerId === r5.snapshot.selfPlayerId),
    ).toBe(true);
    expect(
      r5.snapshot.players.find((p) => p.playerId === r2.snapshot.selfPlayerId)
        ?.isHost,
    ).toBe(true);

    // New host r2 triggers rematch -> friend r5 is promoted to racer
    r2.client.send({ type: "rematch" });
    const rematchSnap = await r5.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "waiting",
    );
    expect(
      rematchSnap.room.players.find(
        (p) => p.playerId === r5.snapshot.selfPlayerId,
      )?.role,
    ).toBe("racer");
  });

  it("/internal/init refuses when closed state exists", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("{}", { status: 503 }),
    );

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const token = await signRealtimeJwt(
      {
        sub: "usr_closed_init",
        name: "ClosedInitUser",
        isGuest: false,
        plan: "pro",
        role: "user",
      },
      env.REALTIME_JWT_SECRET!,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );
    const ws = await connectWs(code);
    ws.send({ type: "hello", token });
    await ws.waitForMessage("room_snapshot");

    ws.send({ type: "start_match" });
    await ws.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await ws.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    ws.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    await ws.waitForMessage("race_finished");
    await runInDurableObject(stub, async (instance) => {
      await (
        instance as unknown as { waitForPendingSettlements: () => Promise<void> }
      ).waitForPendingSettlements();
    });

    await ws.closeAndWait();
    // Run retries + idle cleanup until room is closed with a pending settlement
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await runInDurableObject(stub, async (instance) => {
      await (
        instance as unknown as { waitForPendingSettlements: () => Promise<void> }
      ).waitForPendingSettlements();
    });

    // Force status closed while retaining pendingSettlements to verify /internal/init guard
    await runInDurableObject(stub, async (instance) => {
      const doAny = instance as unknown as {
        roomState: { status: string; pendingSettlements: unknown[] } | null;
        persistAndSchedule: () => Promise<void>;
      };
      expect(doAny.roomState?.pendingSettlements.length).toBeGreaterThan(0);
      doAny.roomState!.status = "closed";
      await doAny.persistAndSchedule();
    });

    const reinitRes = await stub.fetch("https://room.internal/internal/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomCode: code,
        visibility: "private",
        difficulty: "easy",
        createdAt: Date.now(),
      }),
    });
    expect(reinitRes.status).toBe(409);
    expect(await reinitRes.json()).toEqual({ error: "ALREADY_EXISTS" });

    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as {
        roomState: { status: string; pendingSettlements: unknown[] } | null;
      };
      expect(doAny.roomState?.status).toBe("closed");
      expect(doAny.roomState?.pendingSettlements).toHaveLength(1);
    });
  });

  it("webSocketClose echoes only 1000 or 3000..4999 and caps reason at 123 bytes", async () => {
    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);

    await runInDurableObject(stub, async (instance) => {
      const closedCalls: Array<{ code: number; reason: string }> = [];
      const makeMockWs = () =>
        ({
          deserializeAttachment: () => ({
            socketId: "mock-sock",
            authenticated: false,
            playerId: null,
            rateTimestamps: [],
            superseded: true,
            connectedAt: Date.now(),
          }),
          serializeAttachment: () => {},
          close: (closeCode: number, closeReason: string) => {
            closedCalls.push({ code: closeCode, reason: closeReason });
          },
        }) as unknown as WebSocket;

      const doInst = instance as unknown as {
        webSocketClose: (
          ws: WebSocket,
          code: number,
          reason: string,
        ) => Promise<void>;
      };

      // Non-echoable 1001 + long ASCII reason
      await doInst.webSocketClose(makeMockWs(), 1001, "x".repeat(200));
      expect(closedCalls[0]!.code).toBe(1000);
      expect(
        new TextEncoder().encode(closedCalls[0]!.reason).byteLength,
      ).toBeLessThanOrEqual(123);

      // Multi-byte UTF-8 truncation must not split a character or exceed 123 bytes
      const emojiReason = "😀".repeat(40); // 160 UTF-8 bytes
      await doInst.webSocketClose(makeMockWs(), 1005, emojiReason);
      expect(closedCalls[1]!.code).toBe(1000);
      expect(
        new TextEncoder().encode(closedCalls[1]!.reason).byteLength,
      ).toBeLessThanOrEqual(123);
      expect(closedCalls[1]!.reason).not.toContain("\uFFFD");

      // Valid 3000..4999 code is echoed verbatim
      await doInst.webSocketClose(makeMockWs(), 3005, "Custom close");
      expect(closedCalls[2]).toEqual({ code: 3005, reason: "Custom close" });
    });
  });

  it("ranks plausible finishers ahead of implausible finishers (>2600 WPM) in race_finished and settlement", async () => {
    const capturedSettlements: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedSettlements.push(String(init?.body ?? ""));
      return new Response(
        JSON.stringify({ matchId: "m", settledCount: 2, results: [] }),
        { status: 200 },
      );
    });

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);

    const tokenA = await signRealtimeJwt(
      {
        sub: "usr_implausible_a",
        name: "ImplausibleA",
        isGuest: false,
        plan: "free",
        role: "user",
      },
      env.REALTIME_JWT_SECRET!,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );
    const tokenB = await signRealtimeJwt(
      {
        sub: "usr_plausible_b",
        name: "PlausibleB",
        isGuest: false,
        plan: "free",
        role: "user",
      },
      env.REALTIME_JWT_SECRET!,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );

    const wsA = await connectWs(code);
    wsA.send({ type: "hello", token: tokenA });
    const snapA = await wsA.waitForMessage("room_snapshot");

    const wsB = await connectWs(code);
    wsB.send({ type: "hello", token: tokenB });
    const snapB = await wsB.waitForMessage("room_snapshot");

    wsA.send({ type: "start_match" });
    await wsA.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await wsA.waitForMessage("race_started");
    await wsB.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    // Player A finishes immediately in 500ms -> implausible WPM (> 2600 tenths)
    wsA.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    const aFinished = await wsB.waitForMessage(
      "player_finished",
      (m) => m.playerId === snapA.room.selfPlayerId,
    );
    expect(aFinished.wpmTenths).toBeGreaterThan(MAX_PLAUSIBLE_WPM_TENTHS);

    // Move raceStartedAt back 20 seconds so Player B finishes with a plausible WPM (<= 2600 tenths)
    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as {
        roomState: { raceStartedAt: number | null } | null;
      };
      doAny.roomState!.raceStartedAt = Date.now() - 20_000;
    });

    wsB.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });

    const raceFinished = await wsB.waitForMessage("race_finished");
    const bResult = raceFinished.results.find(
      (r) => r.playerId === snapB.room.selfPlayerId,
    );
    const aResult = raceFinished.results.find(
      (r) => r.playerId === snapA.room.selfPlayerId,
    );
    expect(bResult?.wpmTenths).toBeLessThanOrEqual(MAX_PLAUSIBLE_WPM_TENTHS);
    expect(bResult?.placement).toBe(1);
    expect(aResult?.placement).toBe(2);
    expect(raceFinished.results.map((r) => [r.playerId, r.placement])).toEqual([
      [snapB.room.selfPlayerId, 1],
      [snapA.room.selfPlayerId, 2],
    ]);

    await runInDurableObject(stub, async (instance) => {
      await (
        instance as unknown as { waitForPendingSettlements: () => Promise<void> }
      ).waitForPendingSettlements();
    });
    expect(capturedSettlements).toHaveLength(1);
    const settlementPayload = InternalSettlementRequestSchema.parse(
      JSON.parse(capturedSettlements[0]!),
    );
    expect(
      settlementPayload.results.find((r) => r.userId === "usr_plausible_b")
        ?.placement,
    ).toBe(1);
    expect(
      settlementPayload.results.find((r) => r.userId === "usr_implausible_a")
        ?.placement,
    ).toBe(2);
  });

  it("rejects JWT authentication when REALTIME_JWT_SECRET is shorter than 32 characters", async () => {
    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const weakSecret = "short-realtime-secret-31-chars!";
    expect(weakSecret.length).toBe(31);

    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as { env: RealtimeEnv };
      doAny.env = { ...doAny.env, REALTIME_JWT_SECRET: weakSecret };
    });

    const token = await signRealtimeJwt(
      {
        sub: "usr_weak_jwt",
        name: "WeakJwt",
        isGuest: false,
        plan: "free",
        role: "user",
      },
      weakSecret,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );

    const ws = await connectWs(code);
    ws.send({ type: "hello", token });
    const err = await ws.waitForMessage("error");
    expect(err.code).toBe("UNAUTHORIZED");
    const closeInfo = await ws.waitForClose();
    expect(closeInfo.code).toBe(WS_CLOSE_CODES.UNAUTHORIZED);
  });

  it("propagates custom duck cosmetics from hello into room_snapshot and assigns Cyber Duck to Pacer Bot", async () => {
    const code = await createPrivateRoom("easy");
    const ws = await connectWs(code);
    const customDuck = {
      finish: "coral",
      accessory: "beanie",
      trail: "sparks",
    } as const;
    ws.send({
      type: "hello",
      guestId: "duck-guest-1",
      displayName: "fast_beak",
      duck: customDuck,
    });

    const snap = await ws.waitForMessage("room_snapshot");
    expect(snap.room.players[0]?.duck).toEqual(customDuck);

    ws.send({ type: "configure_pacer_bot", enabled: true, targetWpm: 80 });
    const botSnap = await ws.waitForMessage("room_snapshot");
    const botPlayer = botSnap.room.players.find((p) => p.role === "bot");
    expect(botPlayer?.duck).toEqual({
      finish: "cyber-duck",
      accessory: "none",
      trail: "minimal-line",
    });

    await ws.closeAndWait();
  });

  it("downgrades spoofed cyber-duck finish for guests and unentitled users but preserves it when cyberDuckUnlocked is true", async () => {
    const code = await createPrivateRoom("easy");

    // 1. Guest spoofing cyber-duck is downgraded to mallard-teal (accessory & trail preserved)
    const guestWs = await connectWs(code);
    guestWs.send({
      type: "hello",
      guestId: "cyber-spoof-guest",
      displayName: "spoof_guest",
      duck: { finish: "cyber-duck", accessory: "crown", trail: "sparks" },
    });
    const guestSnap = await guestWs.waitForMessage("room_snapshot");
    const guestPlayer = guestSnap.room.players.find(
      (p) => p.playerId === guestSnap.room.selfPlayerId,
    );
    expect(guestPlayer?.duck).toEqual({
      finish: "mallard-teal",
      accessory: "crown",
      trail: "sparks",
    });

    // 2. Signed-in user without cyberDuckUnlocked is downgraded on initial join and reconnect
    const lockedToken = await signRealtimeJwt(
      {
        sub: "usr_locked_duck",
        name: "LockedDuck",
        isGuest: false,
        plan: "free",
        role: "user",
      },
      env.REALTIME_JWT_SECRET!,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );
    const lockedWs = await connectWs(code);
    lockedWs.send({
      type: "hello",
      token: lockedToken,
      duck: { finish: "cyber-duck", accessory: "shades", trail: "subtle-ripple" },
    });
    const lockedSnap = await lockedWs.waitForMessage("room_snapshot");
    const lockedPlayer = lockedSnap.room.players.find(
      (p) => p.playerId === lockedSnap.room.selfPlayerId,
    );
    expect(lockedPlayer?.duck).toEqual({
      finish: "mallard-teal",
      accessory: "shades",
      trail: "subtle-ripple",
    });

    const lockedReconnectWs = await connectWs(code);
    lockedReconnectWs.send({
      type: "hello",
      token: lockedToken,
      duck: { finish: "cyber-duck", accessory: "beanie", trail: "sparks" },
    });
    const reconnectSnap = await lockedReconnectWs.waitForMessage("room_snapshot");
    const reconnectedPlayer = reconnectSnap.room.players.find(
      (p) => p.playerId === reconnectSnap.room.selfPlayerId,
    );
    expect(reconnectedPlayer?.duck).toEqual({
      finish: "mallard-teal",
      accessory: "beanie",
      trail: "sparks",
    });

    // 3. Signed-in user with cyberDuckUnlocked: true keeps cyber-duck
    const unlockedToken = await signRealtimeJwt(
      {
        sub: "usr_unlocked_duck",
        name: "FastDuck",
        isGuest: false,
        plan: "free",
        role: "user",
        cyberDuckUnlocked: true,
      },
      env.REALTIME_JWT_SECRET!,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );
    const unlockedWs = await connectWs(code);
    unlockedWs.send({
      type: "hello",
      token: unlockedToken,
      duck: { finish: "cyber-duck", accessory: "crown", trail: "sparks" },
    });
    const unlockedSnap = await unlockedWs.waitForMessage("room_snapshot");
    const unlockedPlayer = unlockedSnap.room.players.find(
      (p) => p.playerId === unlockedSnap.room.selfPlayerId,
    );
    expect(unlockedPlayer?.duck).toEqual({
      finish: "cyber-duck",
      accessory: "crown",
      trail: "sparks",
    });

    await Promise.all([
      guestWs.closeAndWait(),
      lockedReconnectWs.closeAndWait(),
      unlockedWs.closeAndWait(),
    ]);
  });

  it("sanitizes spoofed supporter duck cosmetics for free/guest players and broadcasts supporter cosmetics + badge for Pro players", async () => {
    const code = await createPrivateRoom("easy");

    // 1. Free user attempting supporter cosmetics gets sanitized to free defaults and receives no badge
    const freeToken = await signRealtimeJwt(
      {
        sub: "usr_free_cosmetic",
        name: "FreeCosmetic",
        isGuest: false,
        plan: "free",
        role: "user",
      },
      env.REALTIME_JWT_SECRET!,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );
    const freeWs = await connectWs(code);
    freeWs.send({
      type: "hello",
      token: freeToken,
      duck: {
        finish: "royal-obsidian",
        accessory: "golden-top-hat",
        trail: "gold-stardust",
        frame: "supporter-gold",
      },
    });
    const freeSnap = await freeWs.waitForMessage("room_snapshot");
    const freePlayer = freeSnap.room.players.find(
      (p) => p.playerId === freeSnap.room.selfPlayerId,
    );
    expect(freePlayer?.duck).toEqual({
      finish: "mallard-teal",
      accessory: "shades",
      trail: "minimal-line",
    });
    expect(freePlayer?.badge).toBeUndefined();

    // 2. Pro user with verified supporter badge keeps all supporter cosmetics and broadcasts badge
    const proToken = await signRealtimeJwt(
      {
        sub: "usr_pro_cosmetic",
        name: "ProSupporter",
        isGuest: false,
        plan: "pro",
        role: "user",
        badge: "supporter",
      },
      env.REALTIME_JWT_SECRET!,
      { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
    );
    const proWs = await connectWs(code);
    proWs.send({
      type: "hello",
      token: proToken,
      duck: {
        finish: "iridescent-holo",
        accessory: "golden-top-hat",
        trail: "gold-stardust",
        frame: "supporter-holo",
      },
    });
    const proSnap = await proWs.waitForMessage("room_snapshot");
    const proPlayer = proSnap.room.players.find(
      (p) => p.playerId === proSnap.room.selfPlayerId,
    );
    expect(proPlayer?.duck).toEqual({
      finish: "iridescent-holo",
      accessory: "golden-top-hat",
      trail: "gold-stardust",
      frame: "supporter-holo",
    });
    expect(proPlayer?.badge).toBe("supporter");

    await Promise.all([freeWs.closeAndWait(), proWs.closeAndWait()]);
  });
});
