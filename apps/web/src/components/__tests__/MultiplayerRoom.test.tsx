import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUILT_IN_LAYOUT_PRESETS,
  DEFAULT_VISUAL_SETTINGS,
  WS_CLOSE_CODES,
  generatePrompt,
  type ClientWsMessage,
  type LayoutConfig,
  type RoomPlayerState,
  type RoomSnapshot,
  type ServerWsMessage,
} from "@typing-game/shared";
import * as authClientModule from "../../lib/auth-client";
import { ActiveRoomProvider } from "../ActiveRoomProvider";
import * as preferencesModule from "../PreferencesProvider";
import { PreferencesProvider } from "../PreferencesProvider";
import { MultiplayerRoom } from "../MultiplayerRoom";
import { RoomRouteActivator } from "../RoomRouteActivator";

const pushMock = vi.fn();
const playKeyClickMock = vi.fn();
const playCountdownBeepMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock("../../lib/sound", () => ({
  playKeyClick: (...args: unknown[]) => playKeyClickMock(...args),
  playCountdownBeep: (...args: unknown[]) => playCountdownBeepMock(...args),
}));

const BASE_URL = "https://rt.example.com";

class MockWebSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  readonly url: string;
  readonly protocol = "";
  readonly extensions = "";
  bufferedAmount = 0;
  binaryType: BinaryType = "blob";
  readyState: number = MockWebSocket.CONNECTING;

  onopen: ((this: WebSocket, ev: Event) => unknown) | null = null;
  onmessage: ((this: WebSocket, ev: MessageEvent) => unknown) | null = null;
  onclose: ((this: WebSocket, ev: CloseEvent) => unknown) | null = null;
  onerror: ((this: WebSocket, ev: Event) => unknown) | null = null;

  sentRaw: string[] = [];
  sentMessages: ClientWsMessage[] = [];
  sentEntries: { message: ClientWsMessage; timestampMs: number }[] = [];
  closedArgs: { code?: number; reason?: string } | null = null;

  constructor(url: string) {
    super();
    this.url = url;
  }

  send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
    const text = typeof data === "string" ? data : String(data);
    const parsed = JSON.parse(text) as ClientWsMessage;
    this.sentRaw.push(text);
    this.sentMessages.push(parsed);
    this.sentEntries.push({ message: parsed, timestampMs: Date.now() });
  }

  close(code?: number, reason?: string): void {
    this.closedArgs = { code, reason };
    this.readyState = MockWebSocket.CLOSED;
  }

  simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    const event = new Event("open");
    this.dispatchEvent(event);
    this.onopen?.call(this as unknown as WebSocket, event);
  }

  simulateMessage(message: ServerWsMessage): void {
    const event = new MessageEvent("message", {
      data: JSON.stringify(message),
    });
    this.dispatchEvent(event);
    this.onmessage?.call(this as unknown as WebSocket, event);
  }

  simulateClose(code = 1006, reason = ""): void {
    this.readyState = MockWebSocket.CLOSED;
    const event = new CloseEvent("close", {
      code,
      reason,
      wasClean: code === 1000,
    });
    this.dispatchEvent(event);
    this.onclose?.call(this as unknown as WebSocket, event);
  }
}

function makePlayer(overrides: Partial<RoomPlayerState> = {}): RoomPlayerState {
  return {
    playerId: "guest:guest-1",
    displayName: "Guest-1234",
    isGuest: true,
    role: "racer",
    status: "connected",
    isHost: true,
    completedWords: 0,
    charIndex: 0,
    wpmTenths: 0,
    grossWpmTenths: 0,
    accuracyBps: 10_000,
    placement: null,
    durationMs: null,
    finishedAt: null,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    roomCode: "AB2C3D",
    visibility: "private",
    status: "waiting",
    difficulty: "easy",
    maxPlayers: 4,
    matchId: null,
    promptSeed: null,
    totalWords: 0,
    pacerBotEnabled: false,
    pacerBotSpeed: 80,
    isRanked: false,
    countdownEndsAt: null,
    raceStartedAt: null,
    podiumEndsAt: null,
    players: [makePlayer()],
    selfPlayerId: "guest:guest-1",
    ...overrides,
  };
}

function renderRoom(
  roomCode = "AB2C3D",
  options: {
    realtimeBaseUrl?: string | null;
    sockets?: MockWebSocket[];
  } = {},
) {
  const sockets = options.sockets ?? [];
  const createWebSocket = (url: string) => {
    const ws = new MockWebSocket(url);
    sockets.push(ws);
    return ws as unknown as WebSocket;
  };

  const utils = render(
    <PreferencesProvider>
      <MultiplayerRoom
        roomCode={roomCode}
        realtimeBaseUrl={
          options.realtimeBaseUrl === undefined
            ? BASE_URL
            : options.realtimeBaseUrl
        }
        createWebSocket={createWebSocket}
      />
    </PreferencesProvider>,
  );

  return { ...utils, sockets };
}

describe("MultiplayerRoom", () => {
  beforeEach(() => {
    localStorage.clear();
    pushMock.mockReset();
    playKeyClickMock.mockReset();
    playCountdownBeepMock.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("connects as guest, sends hello with guestId/displayName, and renders RoomLobbyPanel with 1/4 roster and private host controls", () => {
    localStorage.setItem(
      "typing-arena:guest",
      JSON.stringify({
        guestId: "11111111-1111-4111-8111-111111111111",
        displayName: "SpeedyGuest",
      }),
    );

    const { sockets } = renderRoom("ab2c3d");
    expect(sockets).toHaveLength(1);
    const ws = sockets[0]!;
    expect(ws.url).toBe("wss://rt.example.com/rooms/AB2C3D/ws");

    act(() => {
      ws.simulateOpen();
    });

    expect(ws.sentMessages).toEqual([
      {
        type: "hello",
        guestId: "11111111-1111-4111-8111-111111111111",
        displayName: "SpeedyGuest",
      },
    ]);

    act(() => {
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          players: [
            makePlayer({
              playerId: "guest:11111111-1111-4111-8111-111111111111",
              displayName: "SpeedyGuest",
              isHost: true,
            }),
          ],
          selfPlayerId: "guest:11111111-1111-4111-8111-111111111111",
        }),
      });
    });

    const arena = screen.getByTestId("multiplayer-arena");
    expect(arena).toHaveAttribute("data-room-status", "waiting");
    expect(arena).toHaveAttribute("data-difficulty", "easy");

    expect(screen.getByText("AB2C3D")).toBeInTheDocument();
    expect(screen.getByText("1 / 4")).toBeInTheDocument();
    expect(screen.getByText("SpeedyGuest")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /copy invite link/i }),
    ).toBeInTheDocument();

    const difficultyGroup = screen.getByRole("group", { name: /difficulty/i });
    expect(
      within(difficultyGroup).getByRole("button", { name: /^easy$/i }),
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(
      within(difficultyGroup).getByRole("button", { name: /^medium$/i }),
    );
    expect(ws.sentMessages.at(-1)).toEqual({
      type: "set_difficulty",
      difficulty: "medium",
    });

    const startBtn = screen.getByRole("button", { name: /start match/i });
    expect(startBtn).toBeEnabled();
    fireEvent.click(startBtn);
    expect(ws.sentMessages.at(-1)).toEqual({ type: "start_match" });
  });

  it("renders countdown (3, 2, 1) and unlocks Strict Word Lock typing input with prompt from (difficulty, promptSeed) on race_started", () => {
    const seed = 424242;
    const expectedPrompt = generatePrompt("medium", seed);
    const { sockets } = renderRoom("AB2C3D");
    const ws = sockets[0]!;

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({ difficulty: "medium" }),
      });
    });

    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 3,
        endsAt: Date.now() + 3000,
      });
    });
    const arenaDuringCountdown = screen.getByTestId("multiplayer-arena");
    expect(arenaDuringCountdown).toHaveAttribute("data-room-status", "countdown");
    expect(screen.getByTestId("race-countdown")).toHaveTextContent("3");
    const blurredWrapper = arenaDuringCountdown.querySelector('[data-blurred="true"]');
    expect(blurredWrapper).not.toBeNull();
    expect(blurredWrapper).toHaveAttribute("aria-hidden", "true");
    expect(blurredWrapper?.className).toContain("blur-md");
    expect(playCountdownBeepMock).toHaveBeenNthCalledWith(1, "tick");

    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 2,
        endsAt: Date.now() + 2000,
      });
    });
    expect(screen.getByTestId("race-countdown")).toHaveTextContent("2");
    expect(playCountdownBeepMock).toHaveBeenNthCalledWith(2, "tick");

    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 1,
        endsAt: Date.now() + 1000,
      });
    });
    expect(screen.getByTestId("race-countdown")).toHaveTextContent("1");
    expect(playCountdownBeepMock).toHaveBeenNthCalledWith(3, "tick");

    act(() => {
      ws.simulateMessage({
        type: "race_started",
        matchId: "match-1",
        difficulty: "medium",
        promptSeed: seed,
        startedAt: Date.now(),
      });
    });

    const arena = screen.getByTestId("multiplayer-arena");
    expect(arena).toHaveAttribute("data-room-status", "racing");
    expect(arena).toHaveAttribute("data-difficulty", "medium");
    expect(arena.querySelector('[data-blurred="true"]')).toBeNull();
    const goOverlay = screen.getByTestId("race-go");
    expect(goOverlay).toBeInTheDocument();
    expect(goOverlay.className).toContain("pointer-events-none");
    expect(playCountdownBeepMock).toHaveBeenNthCalledWith(4, "go");
    expect(playCountdownBeepMock).toHaveBeenCalledTimes(4);

    const promptEl = screen.getByLabelText("Typing prompt");
    const words = Array.from(promptEl.querySelectorAll("[data-word-index]")).map(
      (el) => el.textContent,
    );
    expect(words).toHaveLength(expectedPrompt.words.length);
    expect(words.join(" ")).toBe(expectedPrompt.text);

    const input = screen.getByLabelText("Typing sprint input");
    expect(input).toBeEnabled();
    expect(input).toHaveFocus();
  });

  it("enforces Strict Word Lock, blocks paste/drop, throttles progress updates, and sends finish with full prompt correctChars", () => {
    const seed = 7777;
    const expectedPrompt = generatePrompt("easy", seed);
    const { sockets } = renderRoom("AB2C3D");
    const ws = sockets[0]!;

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          status: "waiting",
          difficulty: "easy",
        }),
      });
      ws.simulateMessage({
        type: "race_started",
        matchId: "match-strict",
        difficulty: "easy",
        promptSeed: seed,
        startedAt: Date.now(),
      });
    });

    const arena = screen.getByTestId("multiplayer-arena");
    const promptEl = screen.getByLabelText("Typing prompt");
    const input = screen.getByLabelText("Typing sprint input");
    const firstWord = expectedPrompt.words[0]!;
    const wrongChar = firstWord[0] === "z" ? "q" : "z";

    // Typing a wrong char marks error and Space is blocked by Strict Word Lock.
    fireEvent.keyDown(input, { key: wrongChar });
    expect(
      promptEl.querySelector('[data-word-index="0"] [data-char-index="0"]'),
    ).toHaveAttribute("data-char-state", "error");

    fireEvent.keyDown(input, { key: " " });
    expect(
      promptEl.querySelector('[data-word-index="0"]'),
    ).toHaveAttribute("data-word-state", "active");
    expect(
      promptEl.querySelector('[data-word-index="1"]'),
    ).toHaveAttribute("data-word-state", "pending");

    const progressBeforeFix = ws.sentMessages.filter(
      (m) => m.type === "progress",
    );
    expect(progressBeforeFix).toHaveLength(0);

    // Block paste and track count.
    const pasteEvent = createEvent.paste(input);
    fireEvent(input, pasteEvent);
    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(arena).toHaveAttribute("data-paste-blocked-count", "1");

    // Fix char with Backspace, type first word accurately, and press Space -> advances to word 1 & sends progress.
    fireEvent.keyDown(input, { key: "Backspace" });
    for (const ch of firstWord) {
      fireEvent.keyDown(input, { key: ch });
    }
    fireEvent.keyDown(input, { key: " " });

    expect(
      promptEl.querySelector('[data-word-index="0"]'),
    ).toHaveAttribute("data-word-state", "completed");
    expect(
      promptEl.querySelector('[data-word-index="1"]'),
    ).toHaveAttribute("data-word-state", "active");

    const progressMessages = ws.sentMessages.filter(
      (m): m is Extract<ClientWsMessage, { type: "progress" }> =>
        m.type === "progress",
    );
    expect(progressMessages.length).toBeGreaterThanOrEqual(1);
    expect(progressMessages.at(-1)).toEqual({
      type: "progress",
      completedWords: 1,
      charIndex: firstWord.length + 1,
      accuracyBps: expect.any(Number),
    });
    for (const msg of progressMessages) {
      expect("wpmTenths" in msg).toBe(false);
      expect("grossWpmTenths" in msg).toBe(false);
    }

    // Finish the rest of the prompt.
    const remainingText = expectedPrompt.text.slice(firstWord.length + 1);
    for (const ch of remainingText) {
      fireEvent.keyDown(input, { key: ch });
    }

    const progressEntries = ws.sentEntries.filter(
      (entry) => entry.message.type === "progress",
    );
    expect(progressEntries.length).toBeGreaterThanOrEqual(1);
    for (const entry of progressEntries) {
      const inWindow = progressEntries.filter(
        (other) =>
          other.timestampMs >= entry.timestampMs &&
          other.timestampMs - entry.timestampMs < 1000,
      );
      expect(inWindow.length).toBeLessThanOrEqual(7);
    }

    const finishMessages = ws.sentMessages.filter(
      (m): m is Extract<ClientWsMessage, { type: "finish" }> =>
        m.type === "finish",
    );
    expect(finishMessages).toHaveLength(1);
    expect(finishMessages[0]!.correctChars).toBe(expectedPrompt.text.length);
    expect(finishMessages[0]!.completedWords).toBe(expectedPrompt.words.length);
    expect(finishMessages[0]!.telemetrySummary?.pasteBlockedCount).toBe(1);
  });

  it("renders 'This room is full (4/4)' with link back to /multiplayer on ROOM_FULL error without reconnecting", () => {
    vi.useFakeTimers();
    const { sockets } = renderRoom("AB2C3D");
    const ws = sockets[0]!;

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "error",
        code: "ROOM_FULL",
        message: "Room is full (max 4 players)",
      });
      ws.simulateClose(WS_CLOSE_CODES.ROOM_FULL, "Room is full (max 4 players)");
    });

    expect(screen.getByText(/this room is full \(4\/4\)/i)).toBeInTheDocument();
    const backLink = screen.getByRole("link", { name: /back to lobby/i });
    expect(backLink).toHaveAttribute("href", "/multiplayer");

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(sockets).toHaveLength(1);
  });

  it("renders MultiplayerPodium on race_finished with host Rematch in private rooms and Find New Match + countdown in public rooms", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          roomCode: "NEW789",
          inviteUrl: "/room/NEW789",
          visibility: "public",
          difficulty: "easy",
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const seed = 9191;
    const prompt = generatePrompt("easy", seed);
    const { sockets } = renderRoom("AB2C3D");
    const ws = sockets[0]!;

    const selfPlayer = makePlayer({
      playerId: "guest:1",
      displayName: "RacerOne",
      isHost: true,
    });
    const botPlayer = makePlayer({
      playerId: "bot:pacer",
      displayName: "Pacer Bot (80 WPM)",
      isGuest: false,
      role: "bot",
      isHost: false,
    });

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          visibility: "private",
          players: [selfPlayer, botPlayer],
          selfPlayerId: "guest:1",
          pacerBotEnabled: true,
        }),
      });
      ws.simulateMessage({
        type: "race_started",
        matchId: "match-podium",
        difficulty: "easy",
        promptSeed: seed,
        startedAt: Date.now() - 5000,
      });
    });

    const input = screen.getByLabelText("Typing sprint input");
    for (const ch of prompt.text) {
      fireEvent.keyDown(input, { key: ch });
    }

    act(() => {
      ws.simulateMessage({
        type: "race_finished",
        matchId: "match-podium",
        isRanked: false,
        podiumEndsAt: null,
        results: [
          {
            ...selfPlayer,
            status: "finished",
            placement: 1,
            wpmTenths: 924,
            accuracyBps: 9850,
            durationMs: 12_400,
          },
          {
            ...botPlayer,
            status: "finished",
            placement: 2,
            wpmTenths: 800,
            accuracyBps: 10_000,
            durationMs: 14_300,
          },
        ],
      });
    });

    const podium = screen.getByTestId("multiplayer-podium");
    expect(podium).toBeInTheDocument();
    expect(podium).toHaveTextContent("1st");
    expect(podium).toHaveTextContent("92.4");
    expect(podium).toHaveTextContent("98.5%");
    expect(podium).toHaveTextContent("2nd");
    expect(podium).toHaveTextContent("Pacer Bot (80 WPM)");

    const rematchBtn = screen.getByRole("button", { name: /^rematch$/i });
    fireEvent.click(rematchBtn);
    expect(ws.sentMessages.at(-1)).toEqual({ type: "rematch" });

    // Switch to public room race_finished to verify Find New Match + podium countdown.
    act(() => {
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          visibility: "public",
          status: "finished",
          podiumEndsAt: Date.now() + 15_000,
          isRanked: true,
          players: [
            {
              ...selfPlayer,
              isHost: false,
              status: "finished",
              placement: 1,
              wpmTenths: 950,
              accuracyBps: 9900,
              durationMs: 11_000,
            },
          ],
          selfPlayerId: "guest:1",
        }),
      });
      ws.simulateMessage({
        type: "race_finished",
        matchId: "match-public",
        isRanked: true,
        podiumEndsAt: Date.now() + 15_000,
        results: [
          {
            ...selfPlayer,
            isHost: false,
            status: "finished",
            placement: 1,
            wpmTenths: 950,
            accuracyBps: 9900,
            durationMs: 11_000,
          },
        ],
      });
    });

    expect(screen.getByTestId("podium-countdown")).toHaveTextContent(/15s/);
    expect(
      screen.queryByRole("button", { name: /^rematch$/i }),
    ).not.toBeInTheDocument();

    const findNewMatchBtn = screen.getByRole("button", {
      name: /find new match/i,
    });
    fireEvent.click(findNewMatchBtn);

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/room/NEW789");
    });
  });

  it("respects layout customization: right sidebar RaceTrack, hidden RaceTrack, and inline rival cursors without corrupting word text", () => {
    const customLayout: LayoutConfig = {
      ...BUILT_IN_LAYOUT_PRESETS.arena,
      presetId: "custom",
      raceTrackPosition: "right",
      rivalDisplay: "inline-cursors",
    };

    const prefSpy = vi
      .spyOn(preferencesModule, "usePreferences")
      .mockReturnValue({
        guest: {
          guestId: "22222222-2222-4222-8222-222222222222",
          displayName: "LayoutTester",
        },
        updateGuestName: vi.fn(),
        visual: DEFAULT_VISUAL_SETTINGS,
        updateVisual: vi.fn(),
        activeLayout: customLayout,
        selectFreePreset: vi.fn(),
        saveCustomLayout: vi.fn(),
        plan: "pro",
        role: "user",
        canCustomizeLayout: true,
        cyberDuckUnlocked: false,
        isDonor: false,
        totalDonatedCents: 0,
        quackUnlocked: false,
        unlockQuack: vi.fn(),
        refreshEntitlements: vi.fn(async () => {}),
        profilePublic: true,
        updateProfilePublic: vi.fn().mockResolvedValue({ ok: true }),
      });

    const seed = 3333;
    const expectedPrompt = generatePrompt("easy", seed);
    const sockets: MockWebSocket[] = [];
    const { rerender } = render(
      <MultiplayerRoom
        roomCode="AB2C3D"
        realtimeBaseUrl={BASE_URL}
        createWebSocket={(url) => {
          const ws = new MockWebSocket(url);
          sockets.push(ws);
          return ws as unknown as WebSocket;
        }}
      />,
    );

    const ws = sockets[0]!;
    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          players: [
            makePlayer({
              playerId: "guest:22222222-2222-4222-8222-222222222222",
              displayName: "LayoutTester",
            }),
            makePlayer({
              playerId: "guest:rival-1",
              displayName: "RivalFox",
              isHost: false,
            }),
          ],
          selfPlayerId: "guest:22222222-2222-4222-8222-222222222222",
        }),
      });
      ws.simulateMessage({
        type: "race_started",
        matchId: "match-layout",
        difficulty: "easy",
        promptSeed: seed,
        startedAt: Date.now(),
      });
      ws.simulateMessage({
        type: "player_progress",
        playerId: "guest:rival-1",
        completedWords: 2,
        charIndex: expectedPrompt.words[0]!.length + 1 + expectedPrompt.words[1]!.length + 1 + 1,
        wpmTenths: 740,
        accuracyBps: 9900,
      });
    });

    const raceTrack = screen.getByTestId("race-track");
    expect(raceTrack).toHaveAttribute("data-track-position", "right");
    expect(raceTrack).toHaveTextContent("RivalFox");
    expect(raceTrack).toHaveTextContent("74.0 WPM");

    const promptEl = screen.getByLabelText("Typing prompt");
    const word2 = promptEl.querySelector('[data-word-index="2"]');
    const rivalCursor = word2?.querySelector(
      '[data-rival-cursor="guest:rival-1"]',
    ) as HTMLElement | null;
    expect(rivalCursor).not.toBeNull();

    const rivalTrackBar = raceTrack.querySelector(
      '[data-racer-id="guest:rival-1"] [role="progressbar"] > div',
    ) as HTMLElement | null;
    expect(rivalTrackBar).not.toBeNull();
    expect(rivalCursor?.style.backgroundColor).toBe("rgb(167, 139, 250)");
    expect(rivalCursor?.style.backgroundColor).toBe(
      rivalTrackBar?.style.backgroundColor,
    );

    // Ensure inline rival marker never pollutes word textContent (Playwright compatibility).
    expect(word2?.textContent).toBe(expectedPrompt.words[2]);

    // Switch to raceTrackPosition: "hidden"
    const hiddenLayout: LayoutConfig = {
      ...customLayout,
      raceTrackPosition: "hidden",
      rivalDisplay: "bars",
    };
    prefSpy.mockReturnValue({
      guest: {
        guestId: "22222222-2222-4222-8222-222222222222",
        displayName: "LayoutTester",
      },
      updateGuestName: vi.fn(),
      visual: DEFAULT_VISUAL_SETTINGS,
      updateVisual: vi.fn(),
      activeLayout: hiddenLayout,
      selectFreePreset: vi.fn(),
      saveCustomLayout: vi.fn(),
      plan: "pro",
      role: "user",
      canCustomizeLayout: true,
      cyberDuckUnlocked: false,
      isDonor: false,
      totalDonatedCents: 0,
      quackUnlocked: false,
      unlockQuack: vi.fn(),
      refreshEntitlements: vi.fn(async () => {}),
      profilePublic: true,
      updateProfilePublic: vi.fn().mockResolvedValue({ ok: true }),
    });

    rerender(
      <MultiplayerRoom
        roomCode="AB2C3D"
        realtimeBaseUrl={BASE_URL}
        createWebSocket={(url) => {
          const nextWs = new MockWebSocket(url);
          sockets.push(nextWs);
          return nextWs as unknown as WebSocket;
        }}
      />,
    );

    expect(screen.queryByTestId("race-track")).not.toBeInTheDocument();
    expect(promptEl.querySelector("[data-rival-cursor]")).toBeNull();
  });

  it("authenticates signed-in users via fetchRealtimeAuthToken, reconnects on transient closes, and displays public solo Pacer Bot & spectator controls", async () => {
    vi.useFakeTimers();
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-42",
        email: "alice@example.com",
        displayName: "Alice",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/preferences") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "Alice",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/realtime/token") {
        return new Response(
          JSON.stringify({
            token: "jwt-token-xyz",
            expiresAt: Date.now() + 60_000,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const sockets: MockWebSocket[] = [];
    renderRoom("PUB234", { sockets });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(sockets).toHaveLength(1);
    const ws1 = sockets[0]!;

    act(() => {
      ws1.simulateOpen();
    });
    expect(ws1.sentMessages[0]).toEqual({
      type: "hello",
      token: "jwt-token-xyz",
    });

    act(() => {
      ws1.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          roomCode: "PUB234",
          visibility: "public",
          status: "waiting",
          players: [
            makePlayer({
              playerId: "user:user-42",
              displayName: "Alice",
              isGuest: false,
              isHost: false,
            }),
          ],
          selfPlayerId: "user:user-42",
        }),
      });
    });

    // Public solo room exposes Race vs. Pacer Bot button.
    const pacerBtn = screen.getByRole("button", {
      name: /race vs\. pacer bot/i,
    });
    fireEvent.click(pacerBtn);
    expect(ws1.sentMessages.at(-1)).toEqual({
      type: "start_pacer_match",
      targetWpm: 80,
    });

    // Transient unexpected socket close triggers Reconnecting banner and reconnects.
    act(() => {
      ws1.simulateClose(1006, "Abnormal closure");
    });
    expect(screen.getByText(/reconnecting/i)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(sockets).toHaveLength(2);
    const ws2 = sockets[1]!;

    act(() => {
      ws2.simulateOpen();
      ws2.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          roomCode: "PUB234",
          visibility: "public",
          status: "racing",
          promptSeed: 555,
          players: [
            makePlayer({
              playerId: "user:user-42",
              displayName: "Alice",
              role: "spectator",
              isHost: false,
            }),
          ],
          selfPlayerId: "user:user-42",
        }),
      });
    });

    expect(screen.queryByText(/reconnecting\.\.\./i)).not.toBeInTheDocument();
    expect(screen.getByText(/spectating/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Typing sprint input")).toBeDisabled();
  });

  it("falls back to guest hello when fetchRealtimeAuthToken returns 401 and handles ROOM_CLOSED + invalid codes + terminal close codes", async () => {
    vi.useFakeTimers();

    // 1. Invalid room code does not open a WebSocket.
    const { sockets: invalidSockets, unmount: unmountInvalid } = renderRoom("0O1IAB");
    expect(invalidSockets).toHaveLength(0);
    expect(screen.getByText(/room not found/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to lobby/i })).toHaveAttribute(
      "href",
      "/multiplayer",
    );
    unmountInvalid();

    // 2. Signed-in user whose /api/realtime/token returns 401 falls back to guest hello.
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-401",
        email: "expired@example.com",
        displayName: "ExpiredUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/preferences") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "ExpiredUser",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/realtime/token") {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const sockets: MockWebSocket[] = [];
    renderRoom("AB2C3D", { sockets });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(sockets).toHaveLength(1);
    const ws = sockets[0]!;
    act(() => {
      ws.simulateOpen();
    });

    expect(ws.sentMessages[0]).toMatchObject({
      type: "hello",
      guestId: expect.any(String),
      displayName: expect.any(String),
    });

    // 3. ROOM_CLOSED renders server reason and Find New Match without reconnecting.
    act(() => {
      ws.simulateMessage({
        type: "room_closed",
        reason: "Room closed due to inactivity",
      });
      ws.simulateClose(WS_CLOSE_CODES.ROOM_CLOSED, "Room closed due to inactivity");
    });

    expect(screen.getByText("Room closed due to inactivity")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /find new match/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to lobby/i })).toHaveAttribute(
      "href",
      "/multiplayer",
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(sockets).toHaveLength(1);
  });

  it("renders RaceTrack badges (You, Bot, Host, Reconnecting, DNF, #1), Copy Invite Link, Pacer Bot config, and personal WpmSparkline on podium", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const arenaLayout: LayoutConfig = {
      ...BUILT_IN_LAYOUT_PRESETS.arena,
    };
    vi.spyOn(preferencesModule, "usePreferences").mockReturnValue({
      guest: {
        guestId: "33333333-3333-4333-8333-333333333333",
        displayName: "HostUser",
      },
      updateGuestName: vi.fn(),
      visual: DEFAULT_VISUAL_SETTINGS,
      updateVisual: vi.fn(),
      activeLayout: arenaLayout,
      selectFreePreset: vi.fn(),
      saveCustomLayout: vi.fn(),
      plan: "free",
      role: "user",
      canCustomizeLayout: false,
      cyberDuckUnlocked: false,
      isDonor: false,
      totalDonatedCents: 0,
      quackUnlocked: false,
      unlockQuack: vi.fn(),
      refreshEntitlements: vi.fn(async () => {}),
      profilePublic: true,
      updateProfilePublic: vi.fn().mockResolvedValue({ ok: true }),
    });

    const seed = 10101;
    const prompt = generatePrompt("easy", seed);
    const sockets: MockWebSocket[] = [];
    render(
      <MultiplayerRoom
        roomCode="HST992"
        realtimeBaseUrl={BASE_URL}
        createWebSocket={(url) => {
          const ws = new MockWebSocket(url);
          sockets.push(ws);
          return ws as unknown as WebSocket;
        }}
      />,
    );

    const ws = sockets[0]!;
    const selfPlayer = makePlayer({
      playerId: "guest:33333333-3333-4333-8333-333333333333",
      displayName: "HostUser",
      isHost: true,
    });
    const rivalReconnecting = makePlayer({
      playerId: "guest:r2",
      displayName: "ReconRacer",
      isHost: false,
      status: "reconnecting",
    });
    const rivalDnf = makePlayer({
      playerId: "guest:r3",
      displayName: "DnfRacer",
      isHost: false,
      status: "dnf",
    });
    const botPlayer = makePlayer({
      playerId: "bot:pacer",
      displayName: "Pacer Bot (110 WPM)",
      isGuest: false,
      role: "bot",
      isHost: false,
    });

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          roomCode: "HST992",
          players: [selfPlayer],
          selfPlayerId: selfPlayer.playerId,
        }),
      });
    });

    // Copy invite link
    fireEvent.click(screen.getByRole("button", { name: /copy invite link/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/room\/HST992$/),
      );
      expect(screen.getByRole("button", { name: /copied!/i })).toBeInTheDocument();
    });

    // Enable Pacer Bot at 110 WPM
    fireEvent.click(screen.getByRole("switch", { name: /pacer bot/i }));
    expect(ws.sentMessages.at(-1)).toEqual({
      type: "configure_pacer_bot",
      enabled: true,
      targetWpm: 80,
    });
    fireEvent.click(screen.getByRole("button", { name: "110 WPM" }));
    expect(ws.sentMessages.at(-1)).toEqual({
      type: "configure_pacer_bot",
      enabled: true,
      targetWpm: 110,
    });

    // Transition to active race with 4 racers in various states + spectator
    act(() => {
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          roomCode: "HST992",
          status: "racing",
          matchId: "match-badges",
          promptSeed: seed,
          totalWords: prompt.words.length,
          pacerBotEnabled: true,
          pacerBotSpeed: 110,
          players: [
            { ...selfPlayer, placement: 1, status: "connected" },
            rivalReconnecting,
            rivalDnf,
            botPlayer,
          ],
          selfPlayerId: selfPlayer.playerId,
        }),
      });
    });

    const raceTrack = screen.getByTestId("race-track");
    expect(raceTrack).toHaveAttribute("data-track-position", "top");
    expect(within(raceTrack).getByText("You")).toBeInTheDocument();
    expect(within(raceTrack).getByText("Host")).toBeInTheDocument();
    expect(within(raceTrack).getByText("Bot")).toBeInTheDocument();
    expect(within(raceTrack).getByText("Reconnecting")).toBeInTheDocument();
    expect(within(raceTrack).getByText("DNF")).toBeInTheDocument();
    expect(within(raceTrack).getByText("#1")).toBeInTheDocument();

    const progressBars = raceTrack.querySelectorAll('[role="progressbar"] > div');
    expect(progressBars.length).toBe(4);
    for (const bar of progressBars) {
      expect(bar.className).toContain("transition-all duration-200 ease-out");
    }

    // Complete race and inspect personal WpmSparkline + guest CTA on MultiplayerPodium
    const input = screen.getByLabelText("Typing sprint input");
    for (const ch of prompt.text) {
      fireEvent.keyDown(input, { key: ch });
    }

    act(() => {
      ws.simulateMessage({
        type: "race_finished",
        matchId: "match-badges",
        isRanked: false,
        podiumEndsAt: null,
        results: [
          {
            ...selfPlayer,
            status: "finished",
            placement: 1,
            wpmTenths: 1050,
            accuracyBps: 9920,
            durationMs: 10_200,
          },
          { ...botPlayer, status: "finished", placement: 2, wpmTenths: 1100 },
          rivalReconnecting,
          rivalDnf,
        ],
      });
    });

    const podium = screen.getByTestId("multiplayer-podium");
    expect(podium).toHaveAttribute("data-sparkline-position", "sidebar");
    expect(within(podium).getByTestId("sparkline-readout")).toBeInTheDocument();
    expect(
      within(podium).getByText(
        /sign in to save your personal best to the global leaderboard/i,
      ),
    ).toBeInTheDocument();
  });

  it("ticks countdown locally, sends mid-word progress every 250ms, hides sparkline when sparklinePosition is hidden, and skips reconnect on terminal close codes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:00:00.000Z"));

    const hiddenSparklineLayout: LayoutConfig = {
      ...BUILT_IN_LAYOUT_PRESETS.minimal,
      presetId: "custom",
      sparklinePosition: "hidden",
    };
    vi.spyOn(preferencesModule, "usePreferences").mockReturnValue({
      guest: {
        guestId: "44444444-4444-4444-8444-444444444444",
        displayName: "TimerTester",
      },
      updateGuestName: vi.fn(),
      visual: DEFAULT_VISUAL_SETTINGS,
      updateVisual: vi.fn(),
      activeLayout: hiddenSparklineLayout,
      selectFreePreset: vi.fn(),
      saveCustomLayout: vi.fn(),
      plan: "pro",
      role: "user",
      canCustomizeLayout: true,
      cyberDuckUnlocked: false,
      isDonor: false,
      totalDonatedCents: 0,
      quackUnlocked: false,
      unlockQuack: vi.fn(),
      refreshEntitlements: vi.fn(async () => {}),
      profilePublic: true,
      updateProfilePublic: vi.fn().mockResolvedValue({ ok: true }),
    });

    const seed = 20202;
    const prompt = generatePrompt("easy", seed);
    const { sockets } = renderRoom("AB2C3D");
    const ws = sockets[0]!;

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          players: [
            makePlayer({
              playerId: "guest:44444444-4444-4444-8444-444444444444",
              displayName: "TimerTester",
            }),
          ],
          selfPlayerId: "guest:44444444-4444-4444-8444-444444444444",
        }),
      });
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 3,
        endsAt: Date.now() + 3000,
      });
    });

    expect(screen.getByTestId("race-countdown")).toHaveTextContent("3");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("race-countdown")).toHaveTextContent("2");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("race-countdown")).toHaveTextContent("1");

    act(() => {
      ws.simulateMessage({
        type: "race_started",
        matchId: "match-timer",
        difficulty: "easy",
        promptSeed: seed,
        startedAt: Date.now(),
      });
    });

    const input = screen.getByLabelText("Typing sprint input");
    const firstWord = prompt.words[0]!;
    expect(firstWord.length).toBeGreaterThanOrEqual(2);

    // First char at 0ms -> no progress yet (< 250ms and word incomplete).
    fireEvent.keyDown(input, { key: firstWord[0]! });
    expect(ws.sentMessages.filter((m) => m.type === "progress")).toHaveLength(0);

    // Advance 250ms and type second char -> sends mid-word progress update.
    act(() => {
      vi.advanceTimersByTime(250);
    });
    fireEvent.keyDown(input, { key: firstWord[1]! });
    const midWordProgress = ws.sentMessages.filter((m) => m.type === "progress");
    expect(midWordProgress).toHaveLength(1);
    expect(midWordProgress[0]).toMatchObject({
      type: "progress",
      completedWords: 0,
    });

    // Complete prompt cleanly and verify sparklinePosition: "hidden" omits sparkline.
    const restStart = 2;
    for (const ch of firstWord.slice(restStart)) {
      fireEvent.keyDown(input, { key: ch });
    }
    for (const ch of prompt.text.slice(firstWord.length)) {
      fireEvent.keyDown(input, { key: ch });
    }

    act(() => {
      ws.simulateMessage({
        type: "race_finished",
        matchId: "match-timer",
        isRanked: false,
        podiumEndsAt: null,
        results: [
          makePlayer({
            playerId: "guest:44444444-4444-4444-8444-444444444444",
            displayName: "TimerTester",
            status: "finished",
            placement: 1,
            wpmTenths: 850,
          }),
        ],
      });
    });

    const podium = screen.getByTestId("multiplayer-podium");
    expect(podium).toHaveAttribute("data-sparkline-position", "hidden");
    expect(
      within(podium).queryByTestId("sparkline-readout"),
    ).not.toBeInTheDocument();

    // Terminal close code (4029 RATE_LIMITED) does NOT attempt reconnect.
    act(() => {
      ws.simulateClose(WS_CLOSE_CODES.RATE_LIMITED, "Rate limit exceeded");
    });
    expect(screen.getByText("Rate limit exceeded")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Rate limit exceeded" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(sockets).toHaveLength(1);
  });

  it("caps reconnect attempts at 3 when sockets open and immediately drop (1006) without room_snapshot, and respects selfPlayer.isGuest on podium", async () => {
    vi.useFakeTimers();

    // Signed-in user whose /api/realtime/token fails -> joins as guest -> podium still sees isGuestUser=true
    vi.spyOn(authClientModule, "useAuthSession").mockReturnValue({
      user: {
        id: "user-fallback",
        email: "fallback@example.com",
        displayName: "FallbackUser",
        image: null,
        plan: "free",
        role: "user",
      },
      isPending: false,
    });

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/preferences") {
        return new Response(
          JSON.stringify({
            visualSettings: DEFAULT_VISUAL_SETTINGS,
            activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
            displayName: "FallbackUser",
            plan: "free",
            role: "user",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/realtime/token") {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const sockets: MockWebSocket[] = [];
    renderRoom("AB2C3D", { sockets });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(sockets).toHaveLength(1);

    // Finish a race as fallback guest (user !== null, selfPlayer.isGuest === true)
    const wsInitial = sockets[0]!;
    const guestSelf = makePlayer({
      playerId: "guest:hashed-fallback-id",
      displayName: "Guest-Fallback",
      isGuest: true,
      isHost: true,
    });

    act(() => {
      wsInitial.simulateOpen();
      wsInitial.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          players: [guestSelf],
          selfPlayerId: guestSelf.playerId,
        }),
      });
      wsInitial.simulateMessage({
        type: "race_finished",
        matchId: "match-fallback",
        isRanked: false,
        podiumEndsAt: null,
        results: [
          {
            ...guestSelf,
            status: "finished",
            placement: 1,
            wpmTenths: 800,
            accuracyBps: 9800,
            durationMs: 12_000,
          },
        ],
      });
    });

    const podium = screen.getByTestId("multiplayer-podium");
    expect(
      within(podium).getByText(
        /sign in to save your personal best to the global leaderboard/i,
      ),
    ).toBeInTheDocument();

    // Now simulate post-upgrade 1006 drops without ever receiving room_snapshot on retries
    act(() => {
      wsInitial.simulateClose(1006, "Drop 0");
    });

    for (const [idx, delayMs] of [500, 1500, 3500].entries()) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delayMs);
      });
      expect(sockets).toHaveLength(idx + 2);
      const retryWs = sockets[idx + 1]!;
      act(() => {
        retryWs.simulateOpen();
        retryWs.simulateClose(1006, `Immediate drop ${idx + 1}`);
      });
    }

    // Must terminate with CONNECTION_LOST (<h2>, not <h1>) and schedule no 4th retry
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /lost connection to the race room/i,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(sockets).toHaveLength(4);
  });

  it("visibly flags implausible finishers (>2600 WPM) on MultiplayerPodium while ranking legitimate finisher #1", () => {
    const { sockets } = renderRoom("AB2C3D");
    const ws = sockets[0]!;

    const legitimateSelf = makePlayer({
      playerId: "guest:legit",
      displayName: "LegitTyper",
      isHost: true,
    });
    const implausibleRival = makePlayer({
      playerId: "guest:cheater",
      displayName: "SpeedHack",
      isHost: false,
    });

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          visibility: "public",
          players: [legitimateSelf, implausibleRival],
          selfPlayerId: legitimateSelf.playerId,
          isRanked: true,
        }),
      });
      ws.simulateMessage({
        type: "race_finished",
        matchId: "match-flagged-podium",
        isRanked: true,
        podiumEndsAt: Date.now() + 15_000,
        results: [
          {
            ...legitimateSelf,
            status: "finished",
            placement: 1,
            wpmTenths: 1050,
            accuracyBps: 9850,
            durationMs: 14_000,
          },
          {
            ...implausibleRival,
            status: "finished",
            placement: 2,
            wpmTenths: 3200,
            accuracyBps: 10_000,
            durationMs: 500,
          },
        ],
      });
    });

    const podium = screen.getByTestId("multiplayer-podium");
    const rows = within(podium).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("1st");
    expect(rows[0]).toHaveTextContent("LegitTyper");
    expect(rows[0]).toHaveTextContent("Finished");
    expect(rows[1]).toHaveTextContent("2nd");
    expect(rows[1]).toHaveTextContent("SpeedHack");
    expect(rows[1]).toHaveTextContent("Flagged (implausible)");
  });

  it("hides GO! flash after 700ms, skips tick > 3, plays countdown audio with soundEnabled=false, and resets across cancelled countdowns", () => {
    vi.useFakeTimers();
    vi.spyOn(preferencesModule, "usePreferences").mockReturnValue({
      guest: {
        guestId: "55555555-5555-4555-8555-555555555555",
        displayName: "MutedTester",
      },
      updateGuestName: vi.fn(),
      visual: { ...DEFAULT_VISUAL_SETTINGS, soundEnabled: false },
      updateVisual: vi.fn(),
      activeLayout: BUILT_IN_LAYOUT_PRESETS.minimal,
      selectFreePreset: vi.fn(),
      saveCustomLayout: vi.fn(),
      plan: "free",
      role: "user",
      canCustomizeLayout: false,
      cyberDuckUnlocked: false,
      isDonor: false,
      totalDonatedCents: 0,
      quackUnlocked: false,
      unlockQuack: vi.fn(),
      refreshEntitlements: vi.fn(async () => {}),
      profilePublic: true,
      updateProfilePublic: vi.fn().mockResolvedValue({ ok: true }),
    });

    const sockets: MockWebSocket[] = [];
    render(
      <MultiplayerRoom
        roomCode="AB2C3D"
        realtimeBaseUrl={BASE_URL}
        createWebSocket={(url) => {
          const ws = new MockWebSocket(url);
          sockets.push(ws);
          return ws as unknown as WebSocket;
        }}
      />,
    );
    const ws = sockets[0]!;

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          players: [
            makePlayer({
              playerId: "guest:55555555-5555-4555-8555-555555555555",
              displayName: "MutedTester",
            }),
          ],
          selfPlayerId: "guest:55555555-5555-4555-8555-555555555555",
        }),
      });
    });

    // Seconds > 3 must not trigger ticks.
    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 5,
        endsAt: Date.now() + 5000,
      });
    });
    expect(playCountdownBeepMock).not.toHaveBeenCalled();

    // Tick 3 plays even when visual.soundEnabled is false.
    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 3,
        endsAt: Date.now() + 3000,
      });
    });
    expect(playCountdownBeepMock).toHaveBeenCalledTimes(1);
    expect(playCountdownBeepMock).toHaveBeenLastCalledWith("tick");

    // Cancel countdown back to waiting, then restart -> 3, 2, 1 and GO replay cleanly.
    act(() => {
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({ status: "waiting" }),
      });
    });
    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 3,
        endsAt: Date.now() + 3000,
      });
    });
    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 2,
        endsAt: Date.now() + 2000,
      });
    });
    act(() => {
      ws.simulateMessage({
        type: "countdown",
        secondsRemaining: 1,
        endsAt: Date.now() + 1000,
      });
    });

    expect(playCountdownBeepMock).toHaveBeenCalledTimes(4);

    act(() => {
      ws.simulateMessage({
        type: "race_started",
        matchId: "match-go-timer",
        difficulty: "easy",
        promptSeed: 1234,
        startedAt: Date.now(),
      });
    });

    expect(playCountdownBeepMock).toHaveBeenCalledTimes(5);
    expect(playCountdownBeepMock).toHaveBeenLastCalledWith("go");
    expect(screen.getByTestId("race-go")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(699);
    });
    expect(screen.getByTestId("race-go")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("race-go")).not.toBeInTheDocument();
  });

  it("renders in-room Leave room button calling requestLeave('/multiplayer') and wires leaveRoom onto Podium & fatal error links", () => {
    const sockets: MockWebSocket[] = [];
    const renderInProvider = () =>
      render(
        <PreferencesProvider>
          <ActiveRoomProvider>
            <RoomRouteActivator roomCode="AB2C3D" />
            <MultiplayerRoom
              roomCode="AB2C3D"
              realtimeBaseUrl={BASE_URL}
              createWebSocket={(url) => {
                const ws = new MockWebSocket(url);
                sockets.push(ws);
                return ws as unknown as WebSocket;
              }}
            />
          </ActiveRoomProvider>
        </PreferencesProvider>,
      );

    // 1. Waiting view Leave room button opens LeaveRoomDialog and navigates on confirm.
    const firstRender = renderInProvider();
    const ws1 = sockets[0]!;
    act(() => {
      ws1.simulateOpen();
      ws1.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({ status: "waiting" }),
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    const waitingDialog = screen.getByRole("alertdialog");
    expect(waitingDialog).toHaveTextContent("Leave room AB2C3D?");
    expect(waitingDialog).not.toHaveTextContent("Your current race won't count.");

    fireEvent.click(
      within(waitingDialog).getByRole("button", { name: "Stay in room" }),
    );
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    // 2. Racing view Leave room button includes active race warning & confirms to /multiplayer.
    act(() => {
      ws1.simulateMessage({
        type: "race_started",
        matchId: "match-leave",
        difficulty: "easy",
        promptSeed: 888,
        startedAt: Date.now(),
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    const racingDialog = screen.getByRole("alertdialog");
    expect(racingDialog).toHaveTextContent("Your current race won't count.");
    fireEvent.click(
      within(racingDialog).getByRole("button", { name: "Leave room" }),
    );
    expect(pushMock).toHaveBeenCalledWith("/multiplayer");
    firstRender.unmount();

    // 3. Podium Back to Lobby & Leave links call leaveRoom (no dialog) and top bar Leave room opens dialog.
    const secondRender = renderInProvider();
    const ws2 = sockets[1]!;
    act(() => {
      ws2.simulateOpen();
      ws2.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({ status: "finished", visibility: "private" }),
      });
      ws2.simulateMessage({
        type: "race_finished",
        matchId: "match-podium-leave",
        isRanked: false,
        podiumEndsAt: null,
        results: [
          makePlayer({
            status: "finished",
            placement: 1,
            wpmTenths: 900,
            accuracyBps: 9900,
            durationMs: 10_000,
          }),
        ],
      });
    });

    expect(screen.getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    const podiumBackLink = screen.getByRole("link", { name: "Back to Lobby" });
    fireEvent.click(podiumBackLink);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    // Public podium "Leave" link also clears active room cleanly.
    act(() => {
      ws2.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          status: "finished",
          visibility: "public",
          podiumEndsAt: Date.now() + 10_000,
        }),
      });
      ws2.simulateMessage({
        type: "race_finished",
        matchId: "match-podium-leave-pub",
        isRanked: true,
        podiumEndsAt: Date.now() + 10_000,
        results: [
          makePlayer({
            status: "finished",
            placement: 1,
            wpmTenths: 900,
            accuracyBps: 9900,
            durationMs: 10_000,
          }),
        ],
      });
    });
    const publicLeaveLink = screen.getByRole("link", { name: /^Leave$/ });
    fireEvent.click(publicLeaveLink);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    // 4. Fatal error view omits top bar Leave room button and wires leaveRoom on Back to Lobby & Solo Arena.
    act(() => {
      ws2.simulateMessage({
        type: "room_closed",
        reason: "Room closed",
      });
      ws2.simulateClose(WS_CLOSE_CODES.ROOM_CLOSED, "Room closed");
    });
    expect(
      screen.queryByRole("button", { name: "Leave room" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Lobby" })).toHaveAttribute(
      "href",
      "/multiplayer",
    );
    expect(screen.getByRole("link", { name: "Solo Arena" })).toHaveAttribute(
      "href",
      "/",
    );
    fireEvent.click(screen.getByRole("link", { name: "Solo Arena" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    secondRender.unmount();
  });

  it("links authenticated players to /players/[userId] in lobby and podium while keeping guests and bots unlinked", () => {
    const { sockets } = renderRoom("LNK234");

    const ws = sockets[0]!;
    const authSelf = makePlayer({
      playerId: "user:auth-self",
      displayName: "SignedHost",
      isGuest: false,
      isHost: true,
    });
    const authRival = makePlayer({
      playerId: "user:auth-rival",
      displayName: "SignedRival",
      isGuest: false,
      isHost: false,
    });
    const guestRival = makePlayer({
      playerId: "guest:g-1",
      displayName: "GuestRival",
      isGuest: true,
      isHost: false,
    });
    const botRival = makePlayer({
      playerId: "bot:pacer",
      displayName: "Pacer Bot (80 WPM)",
      isGuest: false,
      role: "bot",
      isHost: false,
    });

    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          roomCode: "LNK234",
          players: [authSelf, authRival, guestRival, botRival],
          selfPlayerId: authSelf.playerId,
        }),
      });
    });

    const lobby = screen.getByTestId("room-lobby-panel");
    expect(
      within(lobby).getByRole("link", { name: "SignedHost" }),
    ).toHaveAttribute("href", "/players/auth-self");
    expect(
      within(lobby).getByRole("link", { name: "SignedRival" }),
    ).toHaveAttribute("href", "/players/auth-rival");
    expect(
      within(lobby).queryByRole("link", { name: "GuestRival" }),
    ).not.toBeInTheDocument();
    expect(
      within(lobby).queryByRole("link", { name: /Pacer Bot/i }),
    ).not.toBeInTheDocument();

    act(() => {
      ws.simulateMessage({
        type: "race_finished",
        matchId: "match-links",
        isRanked: false,
        podiumEndsAt: null,
        results: [
          { ...authSelf, status: "finished", placement: 1, wpmTenths: 1000 },
          { ...authRival, status: "finished", placement: 2, wpmTenths: 950 },
          { ...guestRival, status: "finished", placement: 3, wpmTenths: 850 },
          { ...botRival, status: "finished", placement: 4, wpmTenths: 800 },
        ],
      });
    });

    const podium = screen.getByTestId("multiplayer-podium");
    expect(
      within(podium)
        .getAllByRole("link", { name: "SignedRival" })
        .every((el) => el.getAttribute("href") === "/players/auth-rival"),
    ).toBe(true);
    expect(
      within(podium).getByRole("link", { name: "SignedHost" }),
    ).toHaveAttribute("href", "/players/auth-self");
    expect(
      within(podium).queryByRole("link", { name: "GuestRival" }),
    ).not.toBeInTheDocument();
    expect(
      within(podium).queryByRole("link", { name: /Pacer Bot/i }),
    ).not.toBeInTheDocument();
  });

  it("hides inline rival carets for free users when showRivalCursors is false while keeping RaceTrack bars visible", () => {
    const prefSpy = vi
      .spyOn(preferencesModule, "usePreferences")
      .mockReturnValue({
        guest: {
          guestId: "22222222-2222-4222-8222-222222222222",
          displayName: "FreeRacer",
        },
        updateGuestName: vi.fn(),
        visual: { ...DEFAULT_VISUAL_SETTINGS, showRivalCursors: false },
        updateVisual: vi.fn(),
        activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
        selectFreePreset: vi.fn(),
        saveCustomLayout: vi.fn(),
        plan: "free",
        role: "user",
        canCustomizeLayout: false,
        cyberDuckUnlocked: false,
        isDonor: false,
        totalDonatedCents: 0,
        quackUnlocked: false,
        unlockQuack: vi.fn(),
        refreshEntitlements: vi.fn(async () => {}),
        profilePublic: true,
        updateProfilePublic: vi.fn().mockResolvedValue({ ok: true }),
      });

    const seed = 4444;
    const expectedPrompt = generatePrompt("easy", seed);
    const sockets: MockWebSocket[] = [];
    const { rerender } = render(
      <MultiplayerRoom
        roomCode="FR33A2"
        realtimeBaseUrl={BASE_URL}
        createWebSocket={(url) => {
          const ws = new MockWebSocket(url);
          sockets.push(ws);
          return ws as unknown as WebSocket;
        }}
      />,
    );

    const ws = sockets[0]!;
    act(() => {
      ws.simulateOpen();
      ws.simulateMessage({
        type: "room_snapshot",
        room: makeSnapshot({
          roomCode: "FR33A2",
          players: [
            makePlayer({
              playerId: "guest:22222222-2222-4222-8222-222222222222",
              displayName: "FreeRacer",
            }),
            makePlayer({
              playerId: "guest:rival-1",
              displayName: "RivalDuck",
              isHost: false,
            }),
          ],
          selfPlayerId: "guest:22222222-2222-4222-8222-222222222222",
        }),
      });
      ws.simulateMessage({
        type: "race_started",
        matchId: "match-free-caret-off",
        difficulty: "easy",
        promptSeed: seed,
        startedAt: Date.now(),
      });
      ws.simulateMessage({
        type: "player_progress",
        playerId: "guest:rival-1",
        completedWords: 1,
        charIndex: expectedPrompt.words[0]!.length + 1 + 1,
        wpmTenths: 720,
        accuracyBps: 9800,
      });
    });

    const raceTrack = screen.getByTestId("race-track");
    expect(raceTrack).toHaveTextContent("RivalDuck");

    const promptEl = screen.getByLabelText("Typing prompt");
    expect(promptEl.querySelector("[data-rival-cursor]")).toBeNull();

    prefSpy.mockReturnValue({
      guest: {
        guestId: "22222222-2222-4222-8222-222222222222",
        displayName: "FreeRacer",
      },
      updateGuestName: vi.fn(),
      visual: DEFAULT_VISUAL_SETTINGS,
      updateVisual: vi.fn(),
      activeLayout: BUILT_IN_LAYOUT_PRESETS.arena,
      selectFreePreset: vi.fn(),
      saveCustomLayout: vi.fn(),
      plan: "free",
      role: "user",
      canCustomizeLayout: false,
      cyberDuckUnlocked: false,
      isDonor: false,
      totalDonatedCents: 0,
      quackUnlocked: false,
      unlockQuack: vi.fn(),
      refreshEntitlements: vi.fn(async () => {}),
      profilePublic: true,
      updateProfilePublic: vi.fn().mockResolvedValue({ ok: true }),
    });

    rerender(
      <MultiplayerRoom
        roomCode="FR33A2"
        realtimeBaseUrl={BASE_URL}
        createWebSocket={(url) => {
          const ws2 = new MockWebSocket(url);
          sockets.push(ws2);
          return ws2 as unknown as WebSocket;
        }}
      />,
    );

    expect(
      promptEl.querySelector('[data-rival-cursor="guest:rival-1"]'),
    ).not.toBeNull();
  });
});
