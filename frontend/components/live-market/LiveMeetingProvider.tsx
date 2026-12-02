"use client";

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useRef,
  useEffect,
} from "react";
import { useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { LiveKitRoom } from "@livekit/components-react";
import { Room, RoomEvent, DisconnectReason, VideoPresets, ScreenSharePresets, getLogger, LoggerNames } from "livekit-client";
import { toast } from "sonner";
import { MiniPlayer } from "./MiniPlayer";
import { streamSFX } from "@/lib/soundEffects";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5555";

interface LiveMeetingContextType {
  // State
  activeSession: any | null;
  livekitToken: string | null;
  livekitUrl: string;
  isConnected: boolean;
  isHostOrCoHost: boolean;
  isHost: boolean;
  isBroadcaster: boolean;
  room: Room | null;
  isMinimized: boolean;
  soundEnabled: boolean;

  // Actions
  joinSession: (session: any) => Promise<void>;
  leaveSession: () => void;
  handleStartStream: () => Promise<void>;
  handleEndStream: () => Promise<void>;
  fetchSessions: (silent?: boolean) => Promise<any[]>;
  sessions: any[];
  loadingSessions: boolean;
  connectingLivekit: boolean;
  setIsMinimized: (val: boolean) => void;
  toggleMinimize: () => void;
  setSoundEnabled: (val: boolean) => void;
}

const LiveMeetingContext = createContext<LiveMeetingContextType | null>(null);

export function useLiveMeeting() {
  const ctx = useContext(LiveMeetingContext);
  if (!ctx) {
    throw new Error("useLiveMeeting must be used inside LiveMeetingProvider");
  }
  return ctx;
}

export function LiveMeetingProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { data: session, status: authStatus, update: updateSession } = useSession();
  const pathname = usePathname();
  const router = useRouter();

  const [sessions, setSessions] = useState<any[]>([]);
  const [activeSession, setActiveSession] = useState<any | null>(null);
  const [livekitToken, setLivekitToken] = useState<string | null>(null);
  const [livekitUrl, setLivekitUrl] = useState<string>("");
  const [isHostOrCoHost, setIsHostOrCoHost] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [soundEnabled, setSoundEnabledState] = useState(true);

  const [loadingSessions, setLoadingSessions] = useState(true);
  const [connectingLivekit, setConnectingLivekit] = useState(false);

  const [currentUserRole, setCurrentUserRole] = useState<string>("");
  const [currentUserStatus, setCurrentUserStatus] = useState<string>("");

  const setSoundEnabled = useCallback((val: boolean) => {
    setSoundEnabledState(val);
    streamSFX.setSoundEnabled(val);
  }, []);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((prev) => !prev);
  }, []);

  useEffect(() => {
    if (session?.user) {
      setCurrentUserRole((session.user as any).role || "user");
      setCurrentUserStatus((session.user as any).status || "pending");
    }
  }, [session]);

  // Suppress benign WebRTC SCTP DataChannel teardown race logs ("User-Initiated Abort")
  // when a live room is closed or destroyed remotely.
  useEffect(() => {
    try {
      const engineLogger = getLogger(LoggerNames.Engine) as any;
      if (engineLogger && !engineLogger.__ttpAbortPatched) {
        const origFactory = engineLogger.methodFactory;
        engineLogger.methodFactory = (methodName: string, logLevel: any, loggerName: string) => {
          const rawMethod = origFactory(methodName, logLevel, loggerName);
          return (...args: any[]) => {
            const firstMsg = typeof args[0] === "string" ? args[0] : "";
            if (
              methodName === "error" &&
              (firstMsg.includes("User-Initiated Abort") ||
                firstMsg.includes("DataChannel error on lossy") ||
                firstMsg.includes("DataChannel error on reliable"))
            ) {
              return;
            }
            rawMethod(...args);
          };
        };
        engineLogger.setLevel(engineLogger.getLevel());
        engineLogger.__ttpAbortPatched = true;
      }
    } catch {
      // Safe fallback
    }
  }, []);

  const roomRef = useRef<Room | null>(null);
  const userToken = (session?.user as any)?.accessToken;
  const isBroadcaster = currentUserRole === "admin" || currentUserRole === "broadcaster";

  // Sync user profile
  const syncUserProfile = useCallback(async () => {
    if (!userToken) return;
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/auth/profile`,
        { headers: { Authorization: `Bearer ${userToken}` } }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.role) {
          setCurrentUserRole(data.role);
          setCurrentUserStatus(data.status);
          
          if (
            data.role !== (session?.user as any)?.role ||
            data.status !== (session?.user as any)?.status ||
            (data.membershipTag && data.membershipTag !== (session?.user as any)?.membershipTag)
          ) {
            await updateSession({
              role: data.role,
              status: data.status,
              membershipTag: data.membershipTag,
            });
          }
        }
      }
    } catch (err) {
      console.error("Failed to sync user profile:", err);
    }
  }, [userToken, session, updateSession]);

  // Track previous live session IDs to detect when a stream goes live
  const prevLiveIdsRef = useRef<Set<string>>(new Set());
  const initialFetchDoneRef = useRef<boolean>(false);

  // Fetch sessions
  const fetchSessions = useCallback(
    async (silent = false) => {
      if (!userToken) return [];
      syncUserProfile();
      try {
        if (!silent) setLoadingSessions(true);
        const res = await fetch(
          `${BACKEND_URL}/api/live-sessions?_t=${Date.now()}`,
          {
            headers: { Authorization: `Bearer ${userToken}` },
            cache: "no-store",
          }
        );
        if (res.ok) {
          const data = await res.json();
          const activeOnly = data.filter((s: any) => s.status !== "ended");
          setSessions(activeOnly);

          // Detect if a session is actively live
          const liveNow = activeOnly.filter((s: any) => s.status === "live");
          const currentLiveIds = new Set<string>(liveNow.map((s: any) => s._id.toString()));

          if (initialFetchDoneRef.current) {
            for (const sess of liveNow) {
              const sid = sess._id.toString();
              if (!prevLiveIdsRef.current.has(sid) && activeSession?._id?.toString() !== sid) {
                // Play stream start sound effect
                streamSFX.playStreamStartSound();
                toast.info(`🔴 Live Market Stream is NOW LIVE: "${sess.title}"`, {
                  description: "A live market broadcast is in progress. Click to join!",
                  duration: 8000,
                  action: {
                    label: "Join Stream",
                    onClick: () => {
                      router.push(
                        `/market?channel=${sess.targetAudience === "HQ" ? "hq" : "ttp"}`
                      );
                    },
                  },
                });
              }
            }
          }
          prevLiveIdsRef.current = currentLiveIds;
          initialFetchDoneRef.current = true;

          return activeOnly;
        }
      } catch (err) {
        console.error("Failed to fetch live sessions:", err);
        if (!silent) toast.error("Failed to load live sessions");
      } finally {
        if (!silent) setLoadingSessions(false);
      }
      return [];
    },
    [userToken, syncUserProfile, activeSession, router]
  );

  useEffect(() => {
    if (authStatus === "authenticated" && userToken) {
      // Immediate initial fetch
      fetchSessions();

      // Poll every 10 seconds for real-time live session synchronization
      const interval = setInterval(() => {
        fetchSessions(true);
      }, 10000);

      // Immediately re-fetch when user returns to this browser tab
      const handleVisibilityOrFocus = () => {
        if (document.visibilityState === "visible") {
          fetchSessions(true);
        }
      };

      window.addEventListener("focus", handleVisibilityOrFocus);
      document.addEventListener("visibilitychange", handleVisibilityOrFocus);

      return () => {
        clearInterval(interval);
        window.removeEventListener("focus", handleVisibilityOrFocus);
        document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      };
    }
  }, [authStatus, userToken, fetchSessions]);

  // Leave session helper
  const leaveSession = useCallback(() => {
    if (roomRef.current) {
      roomRef.current.disconnect();
      roomRef.current = null;
    }
    setActiveSession(null);
    setLivekitToken(null);
    setIsConnected(false);
    setIsHostOrCoHost(false);
    setIsHost(false);
    setIsMinimized(false);
  }, []);

  // Join session
  const joinSession = useCallback(
    async (sess: any) => {
      if (!userToken || !sess?._id) return;
      setActiveSession(sess);
      setConnectingLivekit(true);
      setLivekitToken(null);
      setIsConnected(false);

      if (roomRef.current) {
        try {
          await roomRef.current.disconnect();
        } catch {
          // Ignore disconnect cleanup error
        }
        roomRef.current = null;
      }

      try {
        const res = await fetch(
          `${BACKEND_URL}/api/live-sessions/${sess._id}/token`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${userToken}`,
            },
          }
        );

        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || "Failed to fetch stream token");
        }

        const data = await res.json();
        const lkUrl = data.livekitUrl || process.env.NEXT_PUBLIC_LIVEKIT_URL || "wss://demo.livekit.cloud";

        // Create Room client-side with high-clarity screen share & adaptive streaming options
        const room = new Room({
          adaptiveStream: true,
          dynacast: true,
          videoCaptureDefaults: {
            resolution: VideoPresets.h720.resolution,
          },
          publishDefaults: {
            simulcast: true,
            videoCodec: "vp8",
            backupCodec: true,
            degradationPreference: "maintain-resolution",
            screenShareEncoding: {
              maxBitrate: 4_000_000, // 4 Mbps for crisp trading charts & text
              maxFramerate: 30,
              priority: "high",
            },
            screenShareSimulcastLayers: [
              ScreenSharePresets.h360fps15,
              ScreenSharePresets.h720fps15,
            ],
          },
        });
        roomRef.current = room;

        const handleDisconnected = (reason?: DisconnectReason) => {
          if (reason === DisconnectReason.SERVER_SHUTDOWN || reason === DisconnectReason.ROOM_DELETED) {
            toast.info("The host has ended the live session.", { duration: 5000 });
            leaveSession();
            fetchSessions();
          }
        };

        const handleConnected = () => {
          setIsConnected(true);
          // Play stream start / call connected sound
          streamSFX.playStreamStartSound();
        };

        const handlePermissionsChanged = (arg1: any, arg2: any) => {
          // Identify participant in arguments safely
          const participant = arg1?.identity ? arg1 : (arg2?.identity ? arg2 : null);
          if (participant && participant.identity === room.localParticipant.identity) {
            const sources = participant.permissions?.canPublishSources || [];
            const canShareScreen =
              sources.includes("screen_share") || sources.includes(3);
            const hostId = (sess.host?._id || sess.host)?.toString();
            setIsHostOrCoHost(canShareScreen || room.localParticipant.identity === hostId);
          }
        };

        const handleParticipantConnected = (participant: any) => {
          // Play Telegram/Discord style participant join sound
          streamSFX.playUserJoinSound();
          toast.success(`${participant.name || participant.identity} joined the live stream!`, {
            description: "Say hello in the chat!",
            icon: "👋",
          });
        };

        const handleParticipantDisconnected = (participant: any) => {
          // Play Telegram/Discord style participant leave sound
          streamSFX.playUserLeaveSound();
          toast.info(`${participant.name || participant.identity} left the live stream.`);
        };

        room.on(RoomEvent.Disconnected, handleDisconnected);
        room.on(RoomEvent.Connected, handleConnected);
        room.on(RoomEvent.ParticipantPermissionsChanged, handlePermissionsChanged);
        room.on(RoomEvent.ParticipantConnected, handleParticipantConnected);
        room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

        setLivekitToken(data.token);
        setIsHostOrCoHost(data.isHostOrCoHost);
        setIsHost(data.isHost);
        setLivekitUrl(lkUrl);

        // Connect room
        room.connect(lkUrl, data.token)
          .then(() => {
            setIsConnected(true);
          })
          .catch((err) => {
            console.error("Failed to connect to LiveKit:", err);
            toast.error("Failed to connect to stream server");
            leaveSession();
          });

      } catch (err: any) {
        console.error("Error joining live stream:", err);
        toast.error(err.message || "Failed to join live stream");
        leaveSession();
      } finally {
        setConnectingLivekit(false);
      }
    },
    [userToken, fetchSessions, leaveSession]
  );

  // Start stream
  const handleStartStream = useCallback(async () => {
    if (!activeSession?._id || !userToken) return;
    try {
      const res = await fetch(
        `${BACKEND_URL}/api/live-sessions/${activeSession._id}/start`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${userToken}` },
        }
      );
      if (res.ok) {
        const updated = await res.json();
        setActiveSession(updated);
        // Play pop / start stream sound (Discord/Telegram style)
        streamSFX.playStreamStartSound();
        toast.success("Stream Started! You are live.");
        fetchSessions();
      } else {
        const errData = await res.json();
        toast.error(errData.error || "Failed to start stream");
      }
    } catch (err) {
      toast.error("Failed to start live stream");
    }
  }, [activeSession, userToken, fetchSessions]);

  // End stream
  const handleEndStream = useCallback(async () => {
    if (!activeSession?._id || !userToken) return;
    const sessionId = activeSession._id;
    const activeRoom = roomRef.current;
    try {
      // Gracefully disconnect WebRTC DataChannels/tracks before server deletes room
      if (activeRoom) {
        roomRef.current = null;
        try {
          await activeRoom.disconnect();
        } catch {
          // Ignore cleanup errors
        }
      }

      const res = await fetch(
        `${BACKEND_URL}/api/live-sessions/${sessionId}/end`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${userToken}` },
        }
      );
      if (res.ok) {
        streamSFX.playUserLeaveSound();
        leaveSession();
        toast.info("Session Ended");
        const remaining = await fetchSessions();
        if (remaining && remaining.length > 0) {
          joinSession(remaining[0]);
        }
      } else {
        const errData = await res.json();
        toast.error(errData.error || "Failed to end stream");
      }
    } catch (err) {
      toast.error("Failed to end live stream");
    }
  }, [activeSession, userToken, fetchSessions, leaveSession, joinSession]);

  const isOnMarketPage = pathname === "/market";
  const showMiniPlayer = (!isOnMarketPage || isMinimized) && isConnected && !!activeSession;

  const handleMaximizeFromMini = useCallback(() => {
    setIsMinimized(false);
    if (!isOnMarketPage) {
      router.push("/market");
    }
  }, [isOnMarketPage, router]);

  const contextValue = {
    activeSession,
    livekitToken,
    livekitUrl,
    isConnected,
    isHostOrCoHost,
    isHost,
    isBroadcaster,
    joinSession,
    leaveSession,
    handleStartStream,
    handleEndStream,
    fetchSessions,
    sessions,
    loadingSessions,
    connectingLivekit,
    room: roomRef.current,
    isMinimized,
    setIsMinimized,
    toggleMinimize,
    soundEnabled,
    setSoundEnabled,
  };

  return (
    <LiveMeetingContext.Provider value={contextValue}>
      {roomRef.current && livekitToken ? (
        <LiveKitRoom
          {...({ room: roomRef.current } as any)}
          data-lk-theme="default"
        >
          {children}
          {showMiniPlayer && (
            <MiniPlayer
              sessionData={activeSession}
              onLeave={leaveSession}
              onMaximize={handleMaximizeFromMini}
            />
          )}
        </LiveKitRoom>
      ) : (
        <>
          {children}
        </>
      )}
    </LiveMeetingContext.Provider>
  );
}
