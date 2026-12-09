/// <reference types="@cloudflare/vitest-plugin/types" />
import {
  InternalSettlementRequestSchema,
  MAX_PLAYERS,
  PublicRoomsResponseSchema,
  QuickMatchResponseSchema,
  WS_CLOSE_CODES,
  generatePrompt,
  signRealtimeJwt,
  verifySettlementSignature,
  type RoomSnapshot,
  type ServerWsMessage,
} from "@typing-game/shared";
import {
  env,
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
  SELF,
} from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LOBBY_DIRECTORY_ID,
  MAX_PUBLIC_ROOMS,
  SEAT_HOLD_MS,
  getLobbyDirectoryStub,
} from "../lobby-directory-do";
import { computePacerBotProgress } from "../pacer-bot";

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

  drainMessages<T extends ServerWsMessage["type"]>(
    type: T,
  ): Array<Extract<ServerWsMessage, { type: T }>> {
    const matched: Array<Extract<ServerWsMessage, { type: T }>> = [];
    for (let i = this.messages.length - 1; i >= 0; i -= 1) {
      if (this.messages[i]!.type === type) {
        matched.unshift(
          this.messages.splice(i, 1)[0] as Extract<ServerWsMessage, { type: T }>,
        );
      }
    }
    return matched;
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
  return `198.52.${octet3}.${octet4}`;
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

async function joinAsUser(
  roomCode: string,
  sub: string,
  name: string,
): Promise<{ client: TestWsClient; snapshot: RoomSnapshot }> {
  const token = await signRealtimeJwt(
    {
      sub,
      name,
      isGuest: false,
      plan: "pro",
      role: "user",
    },
    env.REALTIME_JWT_SECRET!,
    { nowSec: Math.floor(Date.now() / 1000), ttlSec: 600 },
  );
  const client = await connectWs(roomCode);
  client.send({ type: "hello", token });
  const msg = await client.waitForMessage("room_snapshot");
  return { client, snapshot: msg.room };
}

async function quickMatch(
  difficulty: "easy" | "medium" | "hard" = "easy",
): Promise<{ status: number; roomCode: string; created?: boolean }> {
  const res = await SELF.fetch("https://realtime.test/public/quick-match", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: TEST_ORIGIN,
      "CF-Connecting-IP": nextTestIp(),
    },
    body: JSON.stringify({ difficulty }),
  });
  expect([200, 201]).toContain(res.status);
  const json = QuickMatchResponseSchema.parse(await res.json());
  expect(json.visibility).toBe("public");
  expect(json.difficulty).toBe(difficulty);
  expect(json.inviteUrl).toBe(`/room/${json.roomCode}`);
  return {
    status: res.status,
    roomCode: json.roomCode,
    created: json.created,
  };
}

async function listPublicRooms() {
  const res = await SELF.fetch("https://realtime.test/public/rooms");
  expect(res.status).toBe(200);
  return PublicRoomsResponseSchema.parse(await res.json());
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
  const json = (await res.json()) as { roomCode: string };
  return json.roomCode;
}

function getRoomStub(roomCode: string): DurableObjectStub {
  return env.ROOMS.get(env.ROOMS.idFromName(roomCode));
}

function getLobbyStub(): DurableObjectStub {
  return env.LOBBY_DIRECTORY.get(env.LOBBY_DIRECTORY.idFromName("global"));
}

async function waitForSettlements(stub: DurableObjectStub): Promise<void> {
  await runInDurableObject(stub, async (instance) => {
    const room = instance as unknown as {
      waitForPendingSettlements: () => Promise<void>;
    };
    await room.waitForPendingSettlements();
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(openClients.splice(0).map((c) => c.closeAndWait()));
  await reset();
});

describe("Pacer Bot deterministic cadence", () => {
  it("computes deterministic jittered progress for 50, 80, and 110 WPM from 0% to finished", () => {
    const prompt = generatePrompt("easy", 4242);
    const totalChars = prompt.text.length;

    const start = computePacerBotProgress({
      seed: prompt.seed,
      targetWpm: 80,
      words: prompt.words,
      elapsedMs: 0,
    });
    expect(start).toEqual({
      completedWords: 0,
      charIndex: 0,
      finished: false,
      currentWpmTenths: 0,
    });

    const a1 = computePacerBotProgress({
      seed: prompt.seed,
      targetWpm: 80,
      words: prompt.words,
      elapsedMs: 6_000,
    });
    const a2 = computePacerBotProgress({
      seed: prompt.seed,
      targetWpm: 80,
      words: prompt.words,
      elapsedMs: 6_000,
    });
    expect(a1).toEqual(a2);
    expect(a1.finished).toBe(false);
    expect(a1.completedWords).toBeGreaterThan(0);
    expect(a1.charIndex).toBeGreaterThan(0);
    expect(a1.charIndex).toBeLessThan(totalChars);
    expect(a1.currentWpmTenths).toBeGreaterThan(500);
    expect(a1.currentWpmTenths).toBeLessThan(1100);

    // Faster target speeds achieve equal or greater progress at the same elapsed time
    const slow = computePacerBotProgress({
      seed: prompt.seed,
      targetWpm: 50,
      words: prompt.words,
      elapsedMs: 10_000,
    });
    const medium = computePacerBotProgress({
      seed: prompt.seed,
      targetWpm: 80,
      words: prompt.words,
      elapsedMs: 10_000,
    });
    const fast = computePacerBotProgress({
      seed: prompt.seed,
      targetWpm: 110,
      words: prompt.words,
      elapsedMs: 10_000,
    });
    expect(fast.charIndex).toBeGreaterThan(medium.charIndex);
    expect(medium.charIndex).toBeGreaterThan(slow.charIndex);

    // Eventually reaches finished for all three speeds
    for (const speed of [50, 80, 110] as const) {
      const done = computePacerBotProgress({
        seed: prompt.seed,
        targetWpm: speed,
        words: prompt.words,
        elapsedMs: 120_000,
      });
      expect(done.finished).toBe(true);
      expect(done.completedWords).toBe(prompt.words.length);
      expect(done.charIndex).toBe(totalChars);
      expect(done.currentWpmTenths).toBeGreaterThan(speed * 7);
      expect(done.currentWpmTenths).toBeLessThan(speed * 13);
    }
  });
});

describe("LobbyDirectoryDO & Public Matchmaking", () => {
  it("routes quick-match to oldest open room for difficulty, lists public rooms, and allocates a new room once 4/4 full", async () => {
    const first = await quickMatch("medium");
    expect(first.status).toBe(201);
    expect(first.created).toBe(true);

    const listed1 = await listPublicRooms();
    expect(listed1.rooms).toHaveLength(1);
    expect(listed1.rooms[0]).toMatchObject({
      roomCode: first.roomCode,
      difficulty: "medium",
      playerCount: 0,
      maxPlayers: MAX_PLAYERS,
      status: "waiting",
    });

    // Second quick-match returns the same open room
    const second = await quickMatch("medium");
    expect(second.status).toBe(200);
    expect(second.created).toBe(false);
    expect(second.roomCode).toBe(first.roomCode);

    // Different difficulty creates a separate room
    const hard = await quickMatch("hard");
    expect(hard.status).toBe(201);
    expect(hard.roomCode).not.toBe(first.roomCode);

    // Join 2 players to medium room -> GET /public/rooms reflects 2 / 4
    await joinAsGuest(first.roomCode, "qm-1", "QuickOne");
    await joinAsGuest(first.roomCode, "qm-2", "QuickTwo");

    const listedWith2 = await listPublicRooms();
    const medSummary2 = listedWith2.rooms.find(
      (r) => r.roomCode === first.roomCode,
    );
    expect(medSummary2).toBeDefined();
    expect(medSummary2?.playerCount).toBe(2);
    expect(medSummary2?.maxPlayers).toBe(4);

    // 3rd & 4th players join -> room hits 4/4
    await joinAsGuest(first.roomCode, "qm-3", "QuickThree");
    await joinAsGuest(first.roomCode, "qm-4", "QuickFour");

    // Next quick-match for medium creates a brand new room
    const overflow = await quickMatch("medium");
    expect(overflow.status).toBe(201);
    expect(overflow.created).toBe(true);
    expect(overflow.roomCode).not.toBe(first.roomCode);

    const listedAfterFull = await listPublicRooms();
    expect(
      listedAfterFull.rooms.some((r) => r.roomCode === first.roomCode),
    ).toBe(false);
    expect(
      listedAfterFull.rooms.some((r) => r.roomCode === overflow.roomCode),
    ).toBe(true);
  });

  it("caps LobbyDirectoryDO SQLite rows at MAX_PUBLIC_ROOMS = 500", async () => {
    expect(MAX_PUBLIC_ROOMS).toBe(500);
    const lobbyStub = getLobbyStub();

    const makeCode = (index: number): string => {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let n = index;
      let code = "";
      for (let i = 0; i < 6; i += 1) {
        code = alphabet[n % alphabet.length]! + code;
        n = Math.floor(n / alphabet.length);
      }
      return code;
    };

    const totalInserted = 510;
    for (let i = 0; i < totalInserted; i += 1) {
      const res = await lobbyStub.fetch("https://lobby.internal/internal/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: makeCode(i + 1),
          difficulty: "easy",
          playerCount: i % 3,
          maxPlayers: 4,
          status: i < 20 ? "racing" : "waiting",
          createdAt: 1_000_000 + i,
          updatedAt: 1_000_000 + i,
        }),
      });
      expect(res.status).toBe(200);
    }

    const statsRes = await lobbyStub.fetch("https://lobby.internal/internal/stats");
    expect(statsRes.status).toBe(200);
    const stats = (await statsRes.json()) as { totalCount: number };
    expect(stats.totalCount).toBeLessThanOrEqual(500);
    expect(stats.totalCount).toBe(500);
  }, 15_000);

  it("auto-starts public countdown at 2 humans, cancels if < 2, accelerates at 4/4, and delists when racing", async () => {
    const { roomCode } = await quickMatch("easy");
    const stub = getRoomStub(roomCode);

    const p1 = await joinAsGuest(roomCode, "pub-1", "PublicOne");
    expect(p1.snapshot.status).toBe("waiting");
    expect(p1.snapshot.countdownEndsAt).toBeNull();

    // 2nd human triggers auto-start countdown
    const p2 = await joinAsGuest(roomCode, "pub-2", "PublicTwo");
    expect(p2.snapshot.status).toBe("countdown");
    expect(p2.snapshot.countdownEndsAt).not.toBeNull();
    expect(p2.snapshot.isRanked).toBe(true);
    await p1.client.waitForMessage("countdown");
    const initialCountdownEndsAt = p2.snapshot.countdownEndsAt!;

    // Dropping below 2 humans cancels countdown back to waiting
    await p2.client.closeAndWait();
    const cancelledSnap = await p1.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "waiting",
    );
    expect(cancelledSnap.room.countdownEndsAt).toBeNull();
    expect(cancelledSnap.room.players).toHaveLength(1);

    // Re-join p2, plus p3 & p4 (all must join as racer!) -> 4/4 accelerates countdown
    const p2b = await joinAsGuest(roomCode, "pub-2", "PublicTwo");
    expect(p2b.snapshot.status).toBe("countdown");
    const restartEndsAt = p2b.snapshot.countdownEndsAt!;

    const p3 = await joinAsGuest(roomCode, "pub-3", "PublicThree");
    expect(
      p3.snapshot.players.find((p) => p.playerId === p3.snapshot.selfPlayerId)
        ?.role,
    ).toBe("racer");

    const p4 = await joinAsGuest(roomCode, "pub-4", "PublicFour");
    expect(
      p4.snapshot.players.find((p) => p.playerId === p4.snapshot.selfPlayerId)
        ?.role,
    ).toBe("racer");
    expect(p4.snapshot.countdownEndsAt).not.toBeNull();
    expect(p4.snapshot.countdownEndsAt!).toBeLessThan(restartEndsAt);
    expect(initialCountdownEndsAt).toBeGreaterThan(0);

    // Countdown alarm transitions to racing and removes room from open public directory
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await p1.client.waitForMessage("race_started");
    await p4.client.waitForMessage("race_started");

    const openRooms = await listPublicRooms();
    expect(openRooms.rooms.some((r) => r.roomCode === roomCode)).toBe(false);
    const nextMatch = await quickMatch("easy");
    expect(nextMatch.roomCode).not.toBe(roomCode);
  });

  it("handles public podium rematch when >= 2 humans remain (promoting spectators) and closes with 4010 when <= 1 remains", async () => {
    // Case A: >= 2 humans remain on podium -> resets to waiting, promotes spectator, re-registers & starts countdown
    const matchA = await quickMatch("easy");
    const stubA = getRoomStub(matchA.roomCode);
    const a1 = await joinAsGuest(matchA.roomCode, "pod-a1", "PodA1");
    const a2 = await joinAsGuest(matchA.roomCode, "pod-a2", "PodA2");
    await a1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stubA)).toBe(true);
    const startedA = await a1.client.waitForMessage("race_started");
    await a2.client.waitForMessage("race_started");

    // 3rd player joins mid-race as spectator
    const aSpec = await joinAsGuest(matchA.roomCode, "pod-a3", "PodA3");
    expect(
      aSpec.snapshot.players.find(
        (p) => p.playerId === aSpec.snapshot.selfPlayerId,
      )?.role,
    ).toBe("spectator");

    const promptA = generatePrompt(startedA.difficulty, startedA.promptSeed);
    const finishA = {
      type: "finish" as const,
      correctChars: promptA.text.length,
      totalTypedChars: promptA.text.length,
      correctKeystrokes: promptA.text.length,
      totalKeystrokes: promptA.text.length,
    };
    a1.client.send(finishA);
    a2.client.send(finishA);

    const raceFinishedA = await a1.client.waitForMessage("race_finished");
    expect(raceFinishedA.podiumEndsAt).not.toBeNull();

    // Podium timer expires -> resets, promotes spectator, re-registers & starts auto-start countdown
    expect(await runDurableObjectAlarm(stubA)).toBe(true);
    const waitingSnap = await aSpec.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "waiting",
    );
    expect(
      waitingSnap.room.players.find(
        (p) => p.playerId === aSpec.snapshot.selfPlayerId,
      )?.role,
    ).toBe("racer");

    const countdownSnap = await aSpec.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "countdown",
    );
    expect(countdownSnap.room.countdownEndsAt).not.toBeNull();
    const openA = await listPublicRooms();
    expect(openA.rooms.some((r) => r.roomCode === matchA.roomCode)).toBe(true);

    // Case B: <= 1 human remains -> closes with room_closed + 4010 and deregisters
    const matchB = await quickMatch("hard");
    const stubB = getRoomStub(matchB.roomCode);
    const b1 = await joinAsGuest(matchB.roomCode, "pod-b1", "PodB1");
    const b2 = await joinAsGuest(matchB.roomCode, "pod-b2", "PodB2");
    await b1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stubB)).toBe(true);
    const startedB = await b1.client.waitForMessage("race_started");
    await b2.client.waitForMessage("race_started");

    const promptB = generatePrompt(startedB.difficulty, startedB.promptSeed);
    const finishB = {
      type: "finish" as const,
      correctChars: promptB.text.length,
      totalTypedChars: promptB.text.length,
      correctKeystrokes: promptB.text.length,
      totalKeystrokes: promptB.text.length,
    };
    b1.client.send(finishB);
    b2.client.send(finishB);
    await b1.client.waitForMessage("race_finished");

    // b2 leaves during podium -> only b1 (1 human) remains
    await b2.client.closeAndWait();

    expect(await runDurableObjectAlarm(stubB)).toBe(true);
    const closedMsg = await b1.client.waitForMessage("room_closed");
    expect(closedMsg.reason).toBe(
      "Not enough players remaining for another match. Re-queue via Quick Match or start a solo Pacer Bot sprint.",
    );
    const closeInfo = await b1.client.waitForClose();
    expect(closeInfo.code).toBe(WS_CLOSE_CODES.ROOM_CLOSED);

    const openB = await listPublicRooms();
    expect(openB.rooms.some((r) => r.roomCode === matchB.roomCode)).toBe(false);

    // Storage cleared -> subsequent join sees ROOM_NOT_FOUND
    const reconnectB = await connectWs(matchB.roomCode);
    reconnectB.send({
      type: "hello",
      guestId: "pod-b3",
      displayName: "AfterClose",
    });
    const errB = await reconnectB.waitForMessage("error");
    expect(errB.code).toBe("ROOM_NOT_FOUND");
  });
});

describe("Pacer Bot room integration & Review Focus #2 (public delisting)", () => {
  it("supports configure_pacer_bot in private rooms and auto-disables bot when 4th human joins", async () => {
    const code = await createPrivateRoom("easy");
    const p1 = await joinAsGuest(code, "priv-1", "Host");
    const p2 = await joinAsGuest(code, "priv-2", "Guest2");

    // Non-host cannot configure bot
    p2.client.send({
      type: "configure_pacer_bot",
      enabled: true,
      targetWpm: 110,
    });
    const forbidden = await p2.client.waitForMessage("error");
    expect(forbidden.code).toBe("FORBIDDEN");

    // Host enables 110 WPM bot
    p1.client.send({
      type: "configure_pacer_bot",
      enabled: true,
      targetWpm: 110,
    });
    const botSnap = await p1.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.pacerBotEnabled === true,
    );
    expect(botSnap.room.pacerBotSpeed).toBe(110);
    expect(botSnap.room.isRanked).toBe(false);
    expect(botSnap.room.players).toHaveLength(3);
    expect(
      botSnap.room.players.find((p) => p.playerId === "bot:pacer"),
    ).toMatchObject({
      playerId: "bot:pacer",
      role: "bot",
      displayName: "Pacer Bot (110 WPM)",
    });

    // 3rd human joins -> 3 humans + 1 bot = 4
    await joinAsGuest(code, "priv-3", "Guest3");

    // 4th human joins -> automatically disables bot so human takes 4th slot
    const p4 = await joinAsGuest(code, "priv-4", "Guest4");
    expect(p4.snapshot.pacerBotEnabled).toBe(false);
    expect(p4.snapshot.isRanked).toBe(true);
    expect(p4.snapshot.players).toHaveLength(4);
    expect(
      p4.snapshot.players.some((p) => p.playerId === "bot:pacer"),
    ).toBe(false);

    // Re-enabling bot with 4 humans present fails cleanly
    p1.client.send({
      type: "configure_pacer_bot",
      enabled: true,
      targetWpm: 80,
    });
    const fullErr = await p1.client.waitForMessage("error");
    expect(fullErr.code).toBe("INVALID_STATE");
  });

  it("delists public room from LobbyDirectoryDO BEFORE starting solo Pacer Bot match and drives bot to finish via alarms", async () => {
    const { roomCode } = await quickMatch("easy");
    const stub = getRoomStub(roomCode);
    const solo = await joinAsGuest(roomCode, "solo-bot-1", "SoloRacer");

    // Confirm listed before starting pacer match
    const beforeList = await listPublicRooms();
    expect(beforeList.rooms.some((r) => r.roomCode === roomCode)).toBe(true);

    solo.client.send({ type: "start_pacer_match", targetWpm: 80 });
    const countdownSnap = await solo.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "countdown",
    );
    expect(countdownSnap.room.visibility).toBe("private");
    expect(countdownSnap.room.pacerBotEnabled).toBe(true);
    expect(countdownSnap.room.pacerBotSpeed).toBe(80);
    expect(countdownSnap.room.isRanked).toBe(false);
    expect(
      countdownSnap.room.players.find((p) => p.playerId === "bot:pacer"),
    ).toMatchObject({
      playerId: "bot:pacer",
      role: "bot",
      displayName: "Pacer Bot (80 WPM)",
    });

    // Immediately delisted from public rooms & quick-match routes elsewhere
    const afterList = await listPublicRooms();
    expect(afterList.rooms.some((r) => r.roomCode === roomCode)).toBe(false);
    const otherQuickMatch = await quickMatch("easy");
    expect(otherQuickMatch.roomCode).not.toBe(roomCode);

    // Countdown alarm -> race_started
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await solo.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    // Step bot alarm ticks until bot progresses and finishes
    let botFinishedMsg: Extract<ServerWsMessage, { type: "player_finished" }> | null =
      null;
    let sawProgress = false;

    for (let tick = 0; tick < 120; tick += 1) {
      const ran = await runDurableObjectAlarm(stub);
      if (!ran) {
        break;
      }
      const progresses = solo.client.drainMessages("player_progress");
      if (progresses.some((p) => p.playerId === "bot:pacer" && p.charIndex > 0)) {
        sawProgress = true;
      }
      const finishes = solo.client.drainMessages("player_finished");
      const botFin = finishes.find((f) => f.playerId === "bot:pacer");
      if (botFin) {
        botFinishedMsg = botFin;
        break;
      }
    }

    expect(sawProgress).toBe(true);
    expect(botFinishedMsg).not.toBeNull();
    expect(botFinishedMsg?.placement).toBe(1);
    expect(botFinishedMsg?.status).toBe("finished");

    // Human finishes second -> race completes as unranked
    solo.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    const raceFinished = await solo.client.waitForMessage("race_finished");
    expect(raceFinished.isRanked).toBe(false);
    expect(
      raceFinished.results.map((r) => [r.playerId, r.placement]),
    ).toEqual([
      ["bot:pacer", 1],
      [solo.snapshot.selfPlayerId, 2],
    ]);
  });
});

describe("Review Focus #3: Signed settlement dispatch, retries & guest skip", () => {
  it("makes ZERO settlement HTTP requests for guest-only matches", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const g1 = await joinAsGuest(code, "guest-only-1", "GuestOne");
    const g2 = await joinAsGuest(code, "guest-only-2", "GuestTwo");

    g1.client.send({ type: "start_match" });
    await g1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await g1.client.waitForMessage("race_started");
    await g2.client.waitForMessage("race_started");

    const prompt = generatePrompt(started.difficulty, started.promptSeed);
    const fin = {
      type: "finish" as const,
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    };
    g1.client.send(fin);
    g2.client.send(fin);
    await g1.client.waitForMessage("race_finished");

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("signs settlement payload with HMAC-SHA256 and retries 503 via alarm to succeed on attempt 3", async () => {
    const capturedAttempts: Array<{
      url: string;
      rawBody: string;
      timestamp: string | null;
      signature: string | null;
    }> = [];

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const headers = new Headers(init?.headers);
        const rawBody = typeof init?.body === "string" ? init.body : "";
        capturedAttempts.push({
          url,
          rawBody,
          timestamp: headers.get("x-timestamp"),
          signature: headers.get("x-signature"),
        });

        const attemptNumber = capturedAttempts.length;
        if (attemptNumber <= 2) {
          return new Response(
            JSON.stringify({ error: "TEMPORARILY_UNAVAILABLE" }),
            {
              status: 503,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        return new Response(
          JSON.stringify({
            matchId: "settled",
            settledCount: 1,
            results: [],
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      });

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const authed = await joinAsUser(code, "usr_ranked_1", "RankedUser");
    const guest = await joinAsGuest(code, "gst_ranked_2", "GuestRival");

    authed.client.send({ type: "start_match" });
    await authed.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await authed.client.waitForMessage("race_started");
    await guest.client.waitForMessage("race_started");

    const prompt = generatePrompt(started.difficulty, started.promptSeed);
    const fin = {
      type: "finish" as const,
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    };
    authed.client.send(fin);
    guest.client.send(fin);
    await authed.client.waitForMessage("race_finished");

    // Attempt 1 fired immediately after race_finished broadcast -> 503
    await waitForSettlements(stub);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Retry 1 (attempt 2) via alarm -> 503
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await waitForSettlements(stub);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Retry 2 (attempt 3) via alarm -> 200
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await waitForSettlements(stub);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    for (const attempt of capturedAttempts) {
      expect(attempt.url).toBe("http://127.0.0.1:3000/api/internal/matches/settle");
      expect(attempt.timestamp).toMatch(/^\d+$/);
      expect(attempt.signature).toMatch(/^sha256=[0-9a-f]{64}$/);
      const verification = await verifySettlementSignature(
        attempt.rawBody,
        attempt.timestamp,
        attempt.signature,
        env.INTERNAL_SETTLEMENT_SECRET!,
      );
      expect(verification.valid).toBe(true);

      const parsedPayload = InternalSettlementRequestSchema.parse(
        JSON.parse(attempt.rawBody),
      );
      expect(parsedPayload.matchId).toBe(started.matchId);
      expect(parsedPayload.roomType).toBe("private");
      expect(parsedPayload.humanPlayerCount).toBe(2);
      expect(parsedPayload.pacerBotEnabled).toBe(false);
      expect(parsedPayload.results).toHaveLength(1);
      expect(parsedPayload.results[0]?.userId).toBe("usr_ranked_1");
    }
  });

  it("preserves DO storage on podium/idle close while settlement retry is pending, then cleans up after retry succeeds", async () => {
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls += 1;
      if (calls <= 2) {
        return new Response("{}", { status: 503 });
      }
      return new Response(
        JSON.stringify({ matchId: "m", settledCount: 1, results: [] }),
        { status: 200 },
      );
    });

    const { roomCode } = await quickMatch("easy");
    const stub = getRoomStub(roomCode);
    const u1 = await joinAsUser(roomCode, "usr_persist_1", "PersistUser");
    const g2 = await joinAsGuest(roomCode, "gst_persist_2", "LeavingGuest");
    await u1.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await u1.client.waitForMessage("race_started");
    await g2.client.waitForMessage("race_started");

    const prompt = generatePrompt(started.difficulty, started.promptSeed);
    const fin = {
      type: "finish" as const,
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    };
    u1.client.send(fin);
    g2.client.send(fin);
    await u1.client.waitForMessage("race_finished");
    // Attempt 1 (t0): 503 -> retry 1 scheduled at +200ms
    await waitForSettlements(stub);
    expect(calls).toBe(1);

    // Guest leaves -> 1 human remains on podium (podiumEndsAt at +500ms)
    await g2.client.closeAndWait();

    // Alarm #1 (+200ms): retry 1 -> 503, retry 2 scheduled at +200 + 400 = +600ms
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await waitForSettlements(stub);
    expect(calls).toBe(2);

    // Alarm #2 (+500ms): podium expires -> room closes (4010), storage preserved for pending retry 2!
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const closedMsg = await u1.client.waitForMessage("room_closed");
    expect(closedMsg.reason).toContain("Not enough players remaining");
    expect((await u1.client.waitForClose()).code).toBe(
      WS_CLOSE_CODES.ROOM_CLOSED,
    );
    expect(calls).toBe(2);

    // Alarm #3 (+600ms): retry 2 runs even on closed room -> 200, then wipes DO storage
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await waitForSettlements(stub);
    expect(calls).toBe(3);

    // No further alarms left
    expect(await runDurableObjectAlarm(stub)).toBe(false);

    // Storage wiped -> subsequent join sees ROOM_NOT_FOUND
    const reconnect = await connectWs(roomCode);
    reconnect.send({
      type: "hello",
      guestId: "after-settle",
      displayName: "LateUser",
    });
    const err = await reconnect.waitForMessage("error");
    expect(err.code).toBe("ROOM_NOT_FOUND");
  });

  it("stops immediately on permanent 4xx and caps retries at 3 (4 total attempts) on persistent 5xx", async () => {
    let calls400 = 0;
    const spy400 = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => {
        calls400 += 1;
        return new Response(JSON.stringify({ error: "INVALID_REQUEST" }), {
          status: 400,
        });
      });

    const code400 = await createPrivateRoom("easy");
    const stub400 = getRoomStub(code400);
    const u400 = await joinAsUser(code400, "usr_400", "BadReqUser");
    u400.client.send({ type: "start_match" });
    await u400.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub400)).toBe(true);
    const started400 = await u400.client.waitForMessage("race_started");
    const prompt400 = generatePrompt(started400.difficulty, started400.promptSeed);
    u400.client.send({
      type: "finish",
      correctChars: prompt400.text.length,
      totalTypedChars: prompt400.text.length,
      correctKeystrokes: prompt400.text.length,
      totalKeystrokes: prompt400.text.length,
    });
    await u400.client.waitForMessage("race_finished");
    await waitForSettlements(stub400);
    expect(calls400).toBe(1);

    // Next alarm is idle cleanup (not retry)
    await u400.client.closeAndWait();
    expect(await runDurableObjectAlarm(stub400)).toBe(true);
    expect(calls400).toBe(1);
    spy400.mockRestore();

    // Persistent 503 -> 1 initial + 3 retries = 4 total attempts, then stops
    let calls503 = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls503 += 1;
      return new Response("{}", { status: 503 });
    });

    const code503 = await createPrivateRoom("easy");
    const stub503 = getRoomStub(code503);
    const u503 = await joinAsUser(code503, "usr_503", "RetryExhaustUser");
    u503.client.send({ type: "start_match" });
    await u503.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub503)).toBe(true);
    const started503 = await u503.client.waitForMessage("race_started");
    const prompt503 = generatePrompt(started503.difficulty, started503.promptSeed);
    u503.client.send({
      type: "finish",
      correctChars: prompt503.text.length,
      totalTypedChars: prompt503.text.length,
      correctKeystrokes: prompt503.text.length,
      totalKeystrokes: prompt503.text.length,
    });
    await u503.client.waitForMessage("race_finished");
    await waitForSettlements(stub503);
    expect(calls503).toBe(1);

    // 3 retries
    expect(await runDurableObjectAlarm(stub503)).toBe(true);
    await waitForSettlements(stub503);
    expect(calls503).toBe(2);
    expect(await runDurableObjectAlarm(stub503)).toBe(true);
    await waitForSettlements(stub503);
    expect(calls503).toBe(3);
    expect(await runDurableObjectAlarm(stub503)).toBe(true);
    await waitForSettlements(stub503);
    expect(calls503).toBe(4);

    // Next alarm is idle cleanup, no 5th fetch call
    await u503.client.closeAndWait();
    expect(await runDurableObjectAlarm(stub503)).toBe(true);
    expect(calls503).toBe(4);
  });

  it("retries network errors via alarm and cleans up empty public rooms from LobbyDirectoryDO on idle expiry", async () => {
    // 1. Validation & empty-body default on POST /public/quick-match
    const badRes = await SELF.fetch("https://realtime.test/public/quick-match", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
        "CF-Connecting-IP": nextTestIp(),
      },
      body: JSON.stringify({ difficulty: "impossible" }),
    });
    expect(badRes.status).toBe(400);

    const defaultRes = await SELF.fetch(
      "https://realtime.test/public/quick-match",
      {
        method: "POST",
        headers: {
          Origin: TEST_ORIGIN,
          "CF-Connecting-IP": nextTestIp(),
        },
      },
    );
    expect(defaultRes.status).toBe(201);
    const defaultRoom = QuickMatchResponseSchema.parse(await defaultRes.json());
    expect(defaultRoom.difficulty).toBe("easy");

    // Idle cleanup removes unjoined public room from directory
    const idleStub = getRoomStub(defaultRoom.roomCode);
    expect(await runDurableObjectAlarm(idleStub)).toBe(true);
    const roomsAfterIdle = await listPublicRooms();
    expect(
      roomsAfterIdle.rooms.some((r) => r.roomCode === defaultRoom.roomCode),
    ).toBe(false);

    // 2. Network error on settlement attempt 1 -> retries cleanly on alarm
    let netCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      netCalls += 1;
      if (netCalls === 1) {
        throw new TypeError("Simulated network failure");
      }
      return new Response(
        JSON.stringify({ matchId: "net", settledCount: 1, results: [] }),
        { status: 200 },
      );
    });

    const privCode = await createPrivateRoom("easy");
    const privStub = getRoomStub(privCode);
    const uNet = await joinAsUser(privCode, "usr_net", "NetUser");
    uNet.client.send({ type: "start_match" });
    await uNet.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(privStub)).toBe(true);
    const startedNet = await uNet.client.waitForMessage("race_started");
    const promptNet = generatePrompt(
      startedNet.difficulty,
      startedNet.promptSeed,
    );
    uNet.client.send({
      type: "finish",
      correctChars: promptNet.text.length,
      totalTypedChars: promptNet.text.length,
      correctKeystrokes: promptNet.text.length,
      totalKeystrokes: promptNet.text.length,
    });
    await uNet.client.waitForMessage("race_finished");
    await waitForSettlements(privStub);
    expect(netCalls).toBe(1);

    expect(await runDurableObjectAlarm(privStub)).toBe(true);
    await waitForSettlements(privStub);
    expect(netCalls).toBe(2);
  });

  it("broadcasts race_finished before outbound settlement fetch resolves and passes an AbortSignal timeout", async () => {
    let resolveFetch!: (res: Response) => void;
    let observedSignal: AbortSignal | null | undefined;
    const fetchPendingPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        observedSignal = init?.signal;
        return fetchPendingPromise;
      });

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const user = await joinAsUser(code, "usr_slow_fetch", "SlowFetchUser");

    user.client.send({ type: "start_match" });
    await user.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await user.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    user.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });

    // race_finished arrives immediately while settlement fetch is still pending
    const raceFinished = await user.client.waitForMessage("race_finished");
    expect(raceFinished.matchId).toBe(started.matchId);
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(observedSignal).toBeInstanceOf(AbortSignal);

    resolveFetch(
      new Response(
        JSON.stringify({ matchId: started.matchId, settledCount: 1, results: [] }),
        { status: 200 },
      ),
    );
    await waitForSettlements(stub);
  });

  it("room messages are processed while settlement fetch is pending", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchPendingPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => fetchPendingPromise);

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const user = await joinAsUser(code, "usr_nonblock", "NonBlockingUser");

    user.client.send({ type: "start_match" });
    await user.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await user.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    user.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });

    await user.client.waitForMessage("race_finished");
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    // While settlement fetch is still unresolved, ping and rematch MUST be processed immediately
    user.client.send({ type: "ping", clientTimeMs: 12345 });
    const pong = await user.client.waitForMessage("pong", undefined, 500);
    expect(pong.clientTimeMs).toBe(12345);

    user.client.send({ type: "rematch" });
    const rematchSnap = await user.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "waiting",
      500,
    );
    expect(rematchSnap.room.status).toBe("waiting");

    resolveFetch(
      new Response(
        JSON.stringify({ matchId: started.matchId, settledCount: 1, results: [] }),
        { status: 200 },
      ),
    );
    await waitForSettlements(stub);
  });

  it("advances in-flight settlement nextRetryAt into the future on alarm without firing duplicate fetch", async () => {
    let resolveFetch!: (res: Response) => void;
    const fetchPendingPromise = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => fetchPendingPromise);

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const user = await joinAsUser(code, "usr_hang_alarm", "HangAlarmUser");

    user.client.send({ type: "start_match" });
    await user.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await user.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    const beforeFinish = Date.now();
    user.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });

    await user.client.waitForMessage("race_finished");
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    // Verify initial recovery deadline has a buffer past settlementTimeoutMs (10_000 + 2_000)
    // and then advance alarm directly to entry.nextRetryAt while fetch is still in flight.
    let targetAt = 0;
    await runInDurableObject(stub, async (instance) => {
      const doAny = instance as unknown as {
        roomState: {
          pendingSettlements: Array<{ matchId: string; nextRetryAt: number }>;
          idleCleanupAt: number | null;
        } | null;
        persistAndSchedule: () => Promise<void>;
      };
      const entry = doAny.roomState?.pendingSettlements[0];
      expect(entry).toBeDefined();
      expect(entry!.nextRetryAt).toBeGreaterThanOrEqual(beforeFinish + 12_000);
      targetAt = Date.now() + 500;
      entry!.nextRetryAt = targetAt;
      await doAny.persistAndSchedule();
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    // Still only 1 in-flight fetch (no duplicate concurrent fetch) and nextRetryAt bumped strictly future
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    await runInDurableObject(stub, async (instance, state) => {
      const doAny = instance as unknown as {
        roomState: {
          pendingSettlements: Array<{ matchId: string; nextRetryAt: number }>;
        } | null;
      };
      const entry = doAny.roomState?.pendingSettlements[0];
      expect(entry).toBeDefined();
      expect(entry!.nextRetryAt).toBeGreaterThanOrEqual(targetAt + 12_000);
      const scheduledAlarm = await state.storage.getAlarm();
      expect(scheduledAlarm).not.toBeNull();
      expect(scheduledAlarm!).toBeGreaterThan(targetAt);
    });

    // Also verify closed-room alarm branch advances due nextRetryAt for in-flight settlement
    let closedTargetAt = 0;
    await runInDurableObject(stub, async (instance) => {
      const doAny = instance as unknown as {
        roomState: {
          status: string;
          pendingSettlements: Array<{ matchId: string; nextRetryAt: number }>;
        } | null;
        persistAndSchedule: () => Promise<void>;
      };
      doAny.roomState!.status = "closed";
      closedTargetAt = Date.now() + 500;
      doAny.roomState!.pendingSettlements[0]!.nextRetryAt = closedTargetAt;
      await doAny.persistAndSchedule();
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await runInDurableObject(stub, async (instance, state) => {
      const doAny = instance as unknown as {
        roomState: {
          pendingSettlements: Array<{ matchId: string; nextRetryAt: number }>;
        } | null;
      };
      const entry = doAny.roomState?.pendingSettlements[0];
      expect(entry).toBeDefined();
      expect(entry!.nextRetryAt).toBeGreaterThanOrEqual(closedTargetAt + 12_000);
      const scheduledAlarm = await state.storage.getAlarm();
      expect(scheduledAlarm).toBe(entry!.nextRetryAt);
      expect(scheduledAlarm!).toBeGreaterThan(closedTargetAt);
    });

    resolveFetch(
      new Response(
        JSON.stringify({ matchId: started.matchId, settledCount: 1, results: [] }),
        { status: 200 },
      ),
    );
    await waitForSettlements(stub);
  });

  it("refuses settlement over non-local http WEB_APP_URL, logs config error, and drops entry", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("{}", { status: 200 }));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const user = await joinAsUser(code, "usr_s1", "S1User");

    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as { env: { WEB_APP_URL?: string } };
      doAny.env = {
        ...doAny.env,
        WEB_APP_URL: "http://insecure-app.example.com",
      };
    });

    user.client.send({ type: "start_match" });
    await user.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started = await user.client.waitForMessage("race_started");
    const prompt = generatePrompt(started.difficulty, started.promptSeed);

    user.client.send({
      type: "finish",
      correctChars: prompt.text.length,
      totalTypedChars: prompt.text.length,
      correctKeystrokes: prompt.text.length,
      totalKeystrokes: prompt.text.length,
    });
    await user.client.waitForMessage("race_finished");
    await waitForSettlements(stub);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as {
        roomState: { pendingSettlements: unknown[] } | null;
      };
      expect(doAny.roomState?.pendingSettlements).toHaveLength(0);
    });
  });

  it("solo human DNF vs pacer ends race without ticking bot to completion", async () => {
    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const solo = await joinAsGuest(code, "p11-solo", "SoloAbandon");

    solo.client.send({ type: "start_pacer_match", targetWpm: 50 });
    await solo.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await solo.client.waitForMessage("race_started");

    // Solo human abandons immediately after race starts
    await solo.client.closeAndWait();

    // Grace alarm fires -> human marked DNF -> race finishes immediately without ticking bot
    expect(await runDurableObjectAlarm(stub)).toBe(true);

    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as {
        roomState: {
          status: string;
          pacerNextTickAt: number | null;
          players: Array<{
            playerId: string;
            role: string;
            status: string;
            charIndex: number;
          }>;
        } | null;
      };
      expect(doAny.roomState?.status).toBe("finished");
      expect(doAny.roomState?.pacerNextTickAt).toBeNull();
      const bot = doAny.roomState?.players.find((p) => p.role === "bot");
      expect(bot?.status).toBe("dnf");
      expect(bot?.charIndex).toBe(0);
    });

    // Next alarm is idle cleanup, NOT a pacer tick
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as { roomState: unknown };
      expect(doAny.roomState).toBeNull();
    });
  });

  it("start_pacer_match returns INVALID_STATE and does not start if LobbyDirectoryDO delisting fails", async () => {
    const { roomCode } = await quickMatch("easy");
    const stub = getRoomStub(roomCode);
    const solo = await joinAsGuest(roomCode, "delist-fail", "DelistFailUser");

    vi.spyOn(console, "error").mockImplementation(() => {});
    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as {
        env: {
          LOBBY_DIRECTORY: {
            idFromName: (name: string) => DurableObjectId;
            get: (id: DurableObjectId) => {
              fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
            };
          };
        };
      };
      const origLobby = doAny.env.LOBBY_DIRECTORY;
      doAny.env = {
        ...doAny.env,
        LOBBY_DIRECTORY: {
          ...origLobby,
          idFromName: (name: string) => origLobby.idFromName(name),
          get: (id: DurableObjectId) => {
            const realStub = (
              origLobby as unknown as {
                get: (id: DurableObjectId) => {
                  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
                };
              }
            ).get(id);
            return {
              fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
                const method =
                  init?.method ??
                  (input instanceof Request ? input.method : "GET");
                if (method.toUpperCase() === "DELETE") {
                  return new Response(JSON.stringify({ error: "LOBBY_DOWN" }), {
                    status: 500,
                  });
                }
                return realStub.fetch(input, init);
              },
            };
          },
        },
      };
    });

    solo.client.send({ type: "start_pacer_match", targetWpm: 80 });
    const err = await solo.client.waitForMessage("error");
    expect(err.code).toBe("INVALID_STATE");

    await runInDurableObject(stub, (instance) => {
      const doAny = instance as unknown as {
        roomState: {
          visibility: string;
          status: string;
          pacerBotEnabled: boolean;
        } | null;
      };
      expect(doAny.roomState?.visibility).toBe("public");
      expect(doAny.roomState?.status).toBe("waiting");
      expect(doAny.roomState?.pacerBotEnabled).toBe(false);
    });
  });

  it("preserves Match 1 settlement retry when Match 2 finishes via fast rematch before Match 1 retry fires", async () => {
    const settledMatchIds: string[] = [];
    const attemptsByMatch = new Map<string, number>();
    let firstMatchId: string | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        matchId: string;
      };
      if (firstMatchId === null) {
        firstMatchId = body.matchId;
      }
      const prev = attemptsByMatch.get(body.matchId) ?? 0;
      const attempt = prev + 1;
      attemptsByMatch.set(body.matchId, attempt);

      // Fail Match 1 on attempts 1 & 2 (pushing retry 2 to +600ms > 250ms countdown);
      // succeed on Match 1 attempt 3 and on Match 2 attempt 1.
      if (body.matchId === firstMatchId && attempt <= 2) {
        return new Response("{}", { status: 503 });
      }
      settledMatchIds.push(body.matchId);
      return new Response(
        JSON.stringify({
          matchId: body.matchId,
          settledCount: 1,
          results: [],
        }),
        { status: 200 },
      );
    });

    const code = await createPrivateRoom("easy");
    const stub = getRoomStub(code);
    const authed = await joinAsUser(code, "usr_rematch_1", "FastRematchUser");
    const guest = await joinAsGuest(code, "gst_rematch_2", "FastRematchGuest");

    // --- Match 1 ---
    authed.client.send({ type: "start_match" });
    await authed.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started1 = await authed.client.waitForMessage("race_started");
    await guest.client.waitForMessage("race_started");

    const prompt1 = generatePrompt(started1.difficulty, started1.promptSeed);
    const fin1 = {
      type: "finish" as const,
      correctChars: prompt1.text.length,
      totalTypedChars: prompt1.text.length,
      correctKeystrokes: prompt1.text.length,
      totalKeystrokes: prompt1.text.length,
    };
    authed.client.send(fin1);
    guest.client.send(fin1);
    await authed.client.waitForMessage("race_finished");
    await waitForSettlements(stub);
    // Wait for Retry 1 (+200ms) -> 503, schedules Retry 2 at +600ms
    expect(attemptsByMatch.get(started1.matchId)).toBe(1);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await waitForSettlements(stub);
    expect(attemptsByMatch.get(started1.matchId)).toBe(2);
    expect(settledMatchIds).not.toContain(started1.matchId);

    // --- Immediate rematch -> Match 2 completes BEFORE Match 1's +600ms retry runs ---
    authed.client.send({ type: "rematch" });
    await authed.client.waitForMessage(
      "room_snapshot",
      (m) => m.room.status === "waiting",
    );

    authed.client.send({ type: "start_match" });
    await authed.client.waitForMessage("countdown");
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const started2 = await authed.client.waitForMessage("race_started");
    await guest.client.waitForMessage("race_started");
    expect(started2.matchId).not.toBe(started1.matchId);

    const prompt2 = generatePrompt(started2.difficulty, started2.promptSeed);
    const fin2 = {
      type: "finish" as const,
      correctChars: prompt2.text.length,
      totalTypedChars: prompt2.text.length,
      correctKeystrokes: prompt2.text.length,
      totalKeystrokes: prompt2.text.length,
    };
    authed.client.send(fin2);
    guest.client.send(fin2);
    await authed.client.waitForMessage("race_finished");

    await waitForSettlements(stub);
    expect(settledMatchIds).toContain(started2.matchId);
    expect(settledMatchIds).not.toContain(started1.matchId);

    // Trigger alarm for Match 1's pending retry 2 -> Match 1 MUST still be delivered!
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await waitForSettlements(stub);
    expect(settledMatchIds).toContain(started1.matchId);
    expect(settledMatchIds).toContain(started2.matchId);
    expect(attemptsByMatch.get(started1.matchId)).toBe(3);
    expect(attemptsByMatch.get(started2.matchId)).toBe(1);
  });
});

describe("LobbyDirectoryDO seat holds & safe eviction hardening", () => {
  const makeRoomCode = (index: number): string => {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let n = index;
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      code = alphabet[n % alphabet.length]! + code;
      n = Math.floor(n / alphabet.length);
    }
    return code;
  };

  it("three concurrent quick-matches with one free seat route extras to a new room", async () => {
    const initial = await quickMatch("easy");
    await joinAsGuest(initial.roomCode, "conc-1", "Conc1");
    await joinAsGuest(initial.roomCode, "conc-2", "Conc2");
    await joinAsGuest(initial.roomCode, "conc-3", "Conc3");

    const results = await Promise.all([
      quickMatch("easy"),
      quickMatch("easy"),
      quickMatch("easy"),
    ]);

    const matchedExisting = results.filter(
      (r) => r.roomCode === initial.roomCode,
    );
    const routedNew = results.filter((r) => r.roomCode !== initial.roomCode);

    expect(matchedExisting).toHaveLength(1);
    expect(matchedExisting[0]?.created).toBe(false);
    expect(routedNew).toHaveLength(2);
    expect(new Set(routedNew.map((r) => r.roomCode)).size).toBe(1);
    expect(routedNew.filter((r) => r.created === true)).toHaveLength(1);
    expect(routedNew.filter((r) => r.created === false)).toHaveLength(1);
  });

  it("seat holds expire after 15s", async () => {
    expect(SEAT_HOLD_MS).toBe(15_000);

    const initial = await quickMatch("medium");
    await joinAsGuest(initial.roomCode, "exp-1", "Exp1");
    await joinAsGuest(initial.roomCode, "exp-2", "Exp2");
    await joinAsGuest(initial.roomCode, "exp-3", "Exp3");

    const lobbyStub = getLobbyDirectoryStub(env);
    const t0 = Date.now();

    const claimed = await lobbyStub.quickMatch("medium", t0);
    expect(claimed.status).toBe(200);
    expect(claimed.payload.roomCode).toBe(initial.roomCode);

    const beforeExpiry = await lobbyStub.quickMatch(
      "medium",
      t0 + SEAT_HOLD_MS - 1,
    );
    expect(beforeExpiry.status).toBe(201);
    expect(beforeExpiry.payload.created).toBe(true);
    expect(beforeExpiry.payload.roomCode).not.toBe(initial.roomCode);

    await lobbyStub.removeRoom(beforeExpiry.payload.roomCode);

    const afterExpiry = await lobbyStub.quickMatch("medium", t0 + SEAT_HOLD_MS);
    expect(afterExpiry.status).toBe(200);
    expect(afterExpiry.payload.created).toBe(false);
    expect(afterExpiry.payload.roomCode).toBe(initial.roomCode);

    // Raising playerCount via upsertRoom deletes that many oldest holds
    const holdRoom = makeRoomCode(9001);
    await lobbyStub.upsertRoom({
      roomCode: holdRoom,
      difficulty: "hard",
      playerCount: 1,
      maxPlayers: 4,
      status: "waiting",
      createdAt: t0,
      updatedAt: t0,
    });
    const h1 = await lobbyStub.quickMatch("hard", t0 + 10);
    const h2 = await lobbyStub.quickMatch("hard", t0 + 20);
    expect(h1.payload.roomCode).toBe(holdRoom);
    expect(h2.payload.roomCode).toBe(holdRoom);

    await lobbyStub.upsertRoom({
      roomCode: holdRoom,
      difficulty: "hard",
      playerCount: 2,
      maxPlayers: 4,
      status: "waiting",
      createdAt: t0,
      updatedAt: t0 + 30,
    });

    const thirdMatch = await lobbyStub.quickMatch("hard", t0 + 40);
    expect(thirdMatch.payload.roomCode).toBe(holdRoom);

    const fourthMatch = await lobbyStub.quickMatch("hard", t0 + 50);
    expect(fourthMatch.payload.roomCode).not.toBe(holdRoom);
  });

  it("does not evict active waiting rooms at cap; returns LOBBY_FULL", async () => {
    const lobbyStub = getLobbyDirectoryStub(env);
    const now = Date.now();

    for (let i = 0; i < MAX_PUBLIC_ROOMS; i += 1) {
      const res = await lobbyStub.fetch("https://lobby.internal/internal/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomCode: makeRoomCode(i + 1),
          difficulty: "medium",
          playerCount: 1,
          maxPlayers: 4,
          status: "waiting",
          createdAt: now - 10_000 + i,
          updatedAt: now,
        }),
      });
      expect(res.status).toBe(200);
    }

    const fullRes = await SELF.fetch("https://realtime.test/public/quick-match", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: TEST_ORIGIN,
        "CF-Connecting-IP": nextTestIp(),
      },
      body: JSON.stringify({ difficulty: "easy" }),
    });
    expect(fullRes.status).toBe(503);
    const fullBody = (await fullRes.json()) as { code?: string };
    expect(fullBody.code).toBe("LOBBY_FULL");

    const statsRes = await lobbyStub.fetch("https://lobby.internal/internal/stats");
    expect(await statsRes.json()).toEqual({ totalCount: MAX_PUBLIC_ROOMS });

    const listed = await listPublicRooms();
    expect(listed.rooms).toHaveLength(MAX_PUBLIC_ROOMS);
    expect(listed.rooms.every((r) => r.difficulty === "medium")).toBe(true);

    // Replacing 1 active room with a stale room (>10 min old) allows evicting ONLY the stale room
    const staleCode = makeRoomCode(1);
    const staleRes = await lobbyStub.fetch("https://lobby.internal/internal/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomCode: staleCode,
        difficulty: "medium",
        playerCount: 1,
        maxPlayers: 4,
        status: "waiting",
        createdAt: now - 700_000,
        updatedAt: now - 601_000,
      }),
    });
    expect(staleRes.status).toBe(200);

    const recovered = await quickMatch("easy");
    expect(recovered.status).toBe(201);
    expect(recovered.created).toBe(true);
    expect(LOBBY_DIRECTORY_ID).toBe("global");
  }, 15_000);

  it("refuses start_pacer_match with INVALID_STATE and leaves room public when an active quick-match seat hold exists", async () => {
    const firstMatch = await quickMatch("easy");
    const roomCode = firstMatch.roomCode;
    const playerA = await joinAsGuest(roomCode, "hold-race-a", "HoldPlayerA");
    expect(playerA.snapshot.visibility).toBe("public");
    expect(playerA.snapshot.status).toBe("waiting");

    // Player B receives a quick-match seat hold for this public room before opening WS.
    const secondMatch = await quickMatch("easy");
    expect(secondMatch.status).toBe(200);
    expect(secondMatch.roomCode).toBe(roomCode);

    // Player A tries to start a solo Pacer Bot match while Player B's hold is active.
    playerA.client.send({ type: "start_pacer_match", targetWpm: 80 });
    const err = await playerA.client.waitForMessage("error");
    expect(err.code).toBe("INVALID_STATE");
    expect(err.message).toMatch(/wait a moment/i);

    // Room stays listed in public directory and remains public/waiting for Player B.
    const openRooms = await listPublicRooms();
    expect(openRooms.rooms.some((r) => r.roomCode === roomCode)).toBe(true);

    // Player B joins cleanly and auto-starts the 2-player public countdown.
    const playerB = await joinAsGuest(roomCode, "hold-race-b", "HoldPlayerB");
    expect(playerB.snapshot.visibility).toBe("public");
    expect(playerB.snapshot.status).toBe("countdown");
    expect(playerB.snapshot.players).toHaveLength(2);
    expect(
      playerB.snapshot.players.some((p) => p.playerId === "bot:pacer"),
    ).toBe(false);

    const aCountdown = await playerA.client.waitForMessage("countdown");
    expect(aCountdown.secondsRemaining).toBeGreaterThan(0);
  });
});
