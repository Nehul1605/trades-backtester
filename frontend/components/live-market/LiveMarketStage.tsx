"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import {
  useTracks,
  VideoTrack,
  AudioTrack,
  RoomAudioRenderer,
  useLocalParticipant,
  useRemoteParticipants,
  useDataChannel,
  useRoomContext,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import { toast } from "sonner";
import {
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  Monitor,
  MonitorOff,
  Users,
  Shield,
  MessageSquare,
  Square,
  UserCheck,
  Radio,
  Maximize2,
  Minimize2,
  Minus,
  Volume1,
  Volume2,
  VolumeX,
  Loader2,
  LogOut,
  Send,
  Crown,
  Share2,
  MoreVertical,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { streamSFX } from "@/lib/soundEffects";
import { useLiveMeeting } from "./LiveMeetingProvider";


interface LiveMarketStageProps {
  sessionData: any;
  isHostOrCoHost: boolean;
  isHost: boolean;
  onStartStream: () => void;
  onEndStream: () => void;
  onOpenCoHostModal: () => void;
}

export function LiveMarketStage({
  sessionData,
  isHostOrCoHost,
  isHost,
  onStartStream,
  onEndStream,
  onOpenCoHostModal,
}: LiveMarketStageProps) {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();
  const { setIsMinimized, leaveSession } = useLiveMeeting();

  // Local state for media toggles
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);
  const [isMicLoading, setIsMicLoading] = useState(false);
  const [isCamLoading, setIsCamLoading] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [mobilePanel, setMobilePanel] = useState<"none" | "chat" | "participants">("none");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [activeTab, setActiveTab] = useState<"chat" | "participants">("chat");

  const toggleTab = (tab: "chat" | "participants") => {
    if (activeTab === tab && showSidebar) {
      setShowSidebar(false);
    } else {
      setActiveTab(tab);
      setShowSidebar(true);
    }
  };

  const toggleMobilePanel = (panel: "chat" | "participants") => {
    setMobilePanel((prev) => {
      if (prev === panel) {
        return "none";
      }
      setActiveTab(panel);
      if (panel === "chat") {
        setUnreadChatCount(0);
      }
      return panel;
    });
  };

  const { data: session } = useSession();
  const userToken = (session?.user as any)?.accessToken;

  const [chatMessage, setChatMessage] = useState("");
  const [messages, setMessages] = useState<Array<{ messageId?: string; sender: string; text: string; time: string }>>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const prevMsgCountRef = useRef(0);
  const initialHistoryLoadedRef = useRef(false);

  // Per-participant voice volume state (10% to 100% scale)
  const [userVolumes, setUserVolumes] = useState<Record<string, number>>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("live_stream_user_volumes");
        if (saved) return JSON.parse(saved);
      } catch (e) {}
    }
    return {};
  });

  const scrollToBottom = () => {
    const viewport = messagesEndRef.current?.closest(
      "[data-radix-scroll-area-viewport]"
    ) as HTMLElement | null;
    if (viewport) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  };

  useEffect(() => {
    if (activeTab === "chat") {
      scrollToBottom();
    }
    if (initialHistoryLoadedRef.current && messages.length > prevMsgCountRef.current) {
      const diff = messages.length - prevMsgCountRef.current;
      if (mobilePanel !== "chat") {
        setUnreadChatCount((c) => c + diff);
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages, activeTab, mobilePanel]);

  const [refreshCounter, setRefreshCounter] = useState(0);

  // Fetch stored chat history from backend on session mount
  useEffect(() => {
    if (!sessionData?._id || !userToken) return;

    const fetchChatHistory = async () => {
      try {
        const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5555";
        const res = await fetch(`${BACKEND_URL}/api/live-sessions/${sessionData._id}/messages`, {
          headers: { Authorization: `Bearer ${userToken}` },
        });
        if (res.ok) {
          const data = await res.json();
          const formatted: Array<{ messageId: string; sender: string; text: string; time: string }> = [];
          data.forEach((m: any) => {
            const mId = m.messageId || m._id || `msg_${Math.random()}`;
            seenMessageIdsRef.current.add(mId);
            formatted.push({
              messageId: mId,
              sender: m.sender || "Trader",
              text: m.text,
              time: m.time || new Date(m.createdAt || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            });
          });
          prevMsgCountRef.current = formatted.length;
          initialHistoryLoadedRef.current = true;
          setMessages(formatted);
        } else {
          initialHistoryLoadedRef.current = true;
        }
      } catch (err) {
        initialHistoryLoadedRef.current = true;
        console.error("Failed to load live chat history:", err);
      }
    };

    fetchChatHistory();
  }, [sessionData?._id, userToken]);

  // Synchronize React states with actual track states of localParticipant on mount / changes
  useEffect(() => {
    if (localParticipant) {
      setIsMicOn(localParticipant.isMicrophoneEnabled);
      setIsCamOn(localParticipant.isCameraEnabled);
      setIsScreenSharing(localParticipant.isScreenShareEnabled);
    }
  }, [localParticipant]);

  useEffect(() => {
    if (!room) return;
    const triggerRefresh = () => {
      if (localParticipant) {
        setIsMicOn(localParticipant.isMicrophoneEnabled);
        setIsCamOn(localParticipant.isCameraEnabled);
        setIsScreenSharing(localParticipant.isScreenShareEnabled);
      }
      setRefreshCounter((prev) => prev + 1);
    };

    room.on("trackMuted", triggerRefresh);
    room.on("trackUnmuted", triggerRefresh);
    room.on("trackPublished", triggerRefresh);
    room.on("trackUnpublished", triggerRefresh);
    room.on("trackSubscribed", triggerRefresh);
    room.on("trackUnsubscribed", triggerRefresh);
    room.on("localTrackPublished", triggerRefresh);
    room.on("localTrackUnpublished", triggerRefresh);
    room.on("participantConnected", triggerRefresh);
    room.on("participantDisconnected", triggerRefresh);

    return () => {
      room.off("trackMuted", triggerRefresh);
      room.off("trackUnmuted", triggerRefresh);
      room.off("trackPublished", triggerRefresh);
      room.off("trackUnpublished", triggerRefresh);
      room.off("trackSubscribed", triggerRefresh);
      room.off("trackUnsubscribed", triggerRefresh);
      room.off("localTrackPublished", triggerRefresh);
      room.off("localTrackUnpublished", triggerRefresh);
      room.off("participantConnected", triggerRefresh);
      room.off("participantDisconnected", triggerRefresh);
    };
  }, [room, localParticipant]);

  // Ensure remote Screen Share tracks stay subscribed & enabled (fixes mobile Chrome video pause/black screen)
  useEffect(() => {
    remoteParticipants.forEach((p) => {
      p.trackPublications.forEach((pub) => {
        if (pub.source === Track.Source.ScreenShare) {
          if (!pub.isSubscribed) {
            pub.setSubscribed(true);
          }
          if (!pub.isEnabled) {
            pub.setEnabled(true);
          }
        }
      });
    });
  }, [remoteParticipants, refreshCounter]);

  // Synchronize per-participant voice volumes to LiveKit WebRTC Audio Tracks
  useEffect(() => {
    remoteParticipants.forEach((p) => {
      const volPercent = userVolumes[p.identity] ?? 100;
      p.audioTrackPublications.forEach((pub) => {
        if (pub.track) {
          (pub.track as any).setVolume?.(volPercent / 100);
        }
      });
    });
  }, [remoteParticipants, userVolumes, refreshCounter]);

  const handleParticipantVolumeChange = useCallback((identity: string, volPercent: number) => {
    const targetVol = Math.max(10, Math.min(100, volPercent));
    setUserVolumes((prev) => {
      const updated = { ...prev, [identity]: targetVol };
      try {
        localStorage.setItem("live_stream_user_volumes", JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });

    const p = remoteParticipants.find((rp) => rp.identity === identity);
    if (p) {
      p.audioTrackPublications.forEach((pub) => {
        if (pub.track) {
          (pub.track as any).setVolume?.(targetVol / 100);
        }
      });
    }
  }, [remoteParticipants]);

  // Stream audio volume for viewers
  const [isMuted, setIsMuted] = useState(false);

  // Fullscreen state
  const [isFullscreen, setIsFullscreen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  // Setup Data Channel for Live Chat
  const { send, message } = useDataChannel("chat");

  const handleModerationCommand = useCallback(async (cmd: any) => {
    // Only target local participant
    const target = cmd.targetIdentity;
    if (target === localParticipant.identity || target === "all") {
      // Don't mute the host themselves on "all"
      if (target === "all" && isHost) return;

      try {
        if (cmd.action === "mute") {
          if (!localParticipant.isMicrophoneEnabled) return;
          await localParticipant.setMicrophoneEnabled(false);
          setIsMicOn(false);
          streamSFX.playMuteSound();
          toast.info("The host has muted your microphone.");
        } else if (cmd.action === "unmute") {
          if (localParticipant.isMicrophoneEnabled) return;
          toast("The host requested you to unmute your microphone.", {
            action: {
              label: "Unmute",
              onClick: async () => {
                if (isMicLoading) return;
                setIsMicLoading(true);
                try {
                  await localParticipant.setMicrophoneEnabled(true);
                  setIsMicOn(true);
                  streamSFX.playUnmuteSound();
                  toast.success("Microphone Unmuted");
                } catch (err: any) {
                  toast.error("Failed to unmute: " + (err.message || err));
                } finally {
                  setIsMicLoading(false);
                }
              }
            },
            duration: 10000,
          });
        }
      } catch (err: any) {
        console.error("Failed to run remote moderation command:", err);
      }
    }
  }, [localParticipant, isHost, isMicLoading]);

  const sendModerationCommand = (action: "mute" | "unmute", targetIdentity: string) => {
    if (!isHostOrCoHost) return;

    const packet = {
      type: "moderation",
      action,
      targetIdentity,
      sender: localParticipant?.name || localParticipant?.identity || "Host",
    };

    try {
      const encoded = new TextEncoder().encode(JSON.stringify(packet));
      send(encoded, { reliable: true });
      if (action === "mute") {
        streamSFX.playMuteSound();
      } else {
        streamSFX.playUnmuteSound();
      }
      if (targetIdentity === "all") {
        toast.success(`Requested everyone to ${action}.`);
      } else {
        toast.success(`Requested participant to ${action}.`);
      }
    } catch (err) {
      console.error("Failed to send moderation command:", err);
    }
  };

  // Receive DataChannel messages with strict ID deduplication & proper TextDecoder
  useEffect(() => {
    if (!message) return;
    try {
      let decoded = "";
      const rawPayload = message.payload as any;
      if (typeof rawPayload === "string") {
        decoded = rawPayload;
      } else if (rawPayload instanceof Uint8Array || rawPayload instanceof ArrayBuffer) {
        decoded = new TextDecoder().decode(rawPayload);
      } else {
        decoded = new TextDecoder().decode(new Uint8Array(rawPayload));
      }

      const parsed = JSON.parse(decoded);
      if (parsed.type === "moderation") {
        handleModerationCommand(parsed);
      } else {
        const msgId = parsed.messageId || parsed.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        if (seenMessageIdsRef.current.has(msgId)) {
          return; // Ignore duplicate
        }
        seenMessageIdsRef.current.add(msgId);
        setMessages((prev) => {
          if (prev.some((m: any) => (m.messageId || m.id) === msgId)) {
            return prev;
          }
          return [...prev, { ...parsed, messageId: msgId }];
        });
      }
    } catch (err) {
      console.error("Failed to parse chat message", err);
    }
  }, [message, handleModerationCommand]);

  // Periodic background polling sync every 3 seconds
  // Ensures 100% reliable chat delivery across mobile and desktop even if WebRTC drops or packets jitter
  useEffect(() => {
    if (!sessionData?._id || !userToken) return;

    const syncChatHistory = async () => {
      try {
        const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5555";
        const res = await fetch(`${BACKEND_URL}/api/live-sessions/${sessionData._id}/messages`, {
          headers: { Authorization: `Bearer ${userToken}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setMessages((prev) => {
              let hasNew = false;
              const next = [...prev];
              data.forEach((m: any) => {
                const mId = m.messageId || m._id?.toString() || `${m.sender}_${m.time}_${m.text}`;
                if (!seenMessageIdsRef.current.has(mId)) {
                  seenMessageIdsRef.current.add(mId);
                  next.push({
                    messageId: mId,
                    sender: m.sender || "Trader",
                    text: m.text,
                    time: m.time || new Date(m.createdAt || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                  });
                  hasNew = true;
                }
              });
              return hasNew ? next : prev;
            });
          }
        }
      } catch (err) {
        // Soft fail
      }
    };

    const timer = setInterval(syncChatHistory, 3000);
    return () => clearInterval(timer);
  }, [sessionData?._id, userToken]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatMessage.trim()) return;

    const msgId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    const newMsg = {
      type: "chat",
      messageId: msgId,
      sender: localParticipant?.name || localParticipant?.identity || (session?.user as any)?.name || "Trader",
      text: chatMessage.trim(),
      time: timeStr,
    };

    // 1. Mark as seen & update local state
    seenMessageIdsRef.current.add(msgId);
    setMessages((prev) => [...prev, newMsg]);
    setChatMessage("");

    // 2. Broadcast live via LiveKit DataChannel
    try {
      const encoded = new TextEncoder().encode(JSON.stringify(newMsg));
      send(encoded, { reliable: true });
    } catch (err) {
      console.error("Failed to send LiveKit DataChannel message:", err);
    }

    // 3. Persist message in Mongoose Backend DB
    if (sessionData?._id && userToken) {
      try {
        const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5555";
        await fetch(`${BACKEND_URL}/api/live-sessions/${sessionData._id}/messages`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${userToken}`,
          },
          body: JSON.stringify(newMsg),
        });
      } catch (err) {
        console.error("Failed to save live message to database:", err);
      }
    }
  };


  // Tracks query
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false }
  );

  const screenShareTrack = tracks.find((t) => t.source === Track.Source.ScreenShare);
  const cameraTracks = tracks.filter((t) => t.source === Track.Source.Camera);

  // Toggle Microhpone
  const toggleMic = async () => {
    if (isMicLoading) return;
    setIsMicLoading(true);
    try {
      const nextState = !isMicOn;
      await localParticipant.setMicrophoneEnabled(nextState);
      setIsMicOn(nextState);
      if (nextState) {
        streamSFX.playUnmuteSound();
      } else {
        streamSFX.playMuteSound();
      }
      toast.success(nextState ? "Microphone Unmuted" : "Microphone Muted");
    } catch (err: any) {
      toast.error("Failed to toggle microphone: " + (err.message || err));
    } finally {
      setIsMicLoading(false);
    }
  };

  // Toggle Camera
  const toggleCam = async () => {
    if (isCamLoading) return;
    setIsCamLoading(true);
    try {
      const nextState = !isCamOn;
      await localParticipant.setCameraEnabled(nextState);
      setIsCamOn(nextState);
      toast.success(nextState ? "Camera Turned On" : "Camera Turned Off");
    } catch (err: any) {
      toast.error("Failed to toggle camera: " + (err.message || err));
    } finally {
      setIsCamLoading(false);
    }
  };

  // Toggle Screen Share
  const toggleScreenShare = async () => {
    if (!isHostOrCoHost) return;
    try {
      const nextState = !isScreenSharing;
      await localParticipant.setScreenShareEnabled(nextState, {
        audio: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "include",
        systemAudio: "include",
        contentHint: "detail",
      });
      const actualState = localParticipant.isScreenShareEnabled;
      setIsScreenSharing(actualState);
      if (actualState) {
        streamSFX.playScreenShareStartSound();
        toast.success("Screen Share Started");
      } else {
        streamSFX.playScreenShareStopSound();
        toast.success("Screen Share Stopped");
      }
    } catch (err: any) {
      setIsScreenSharing(localParticipant.isScreenShareEnabled);
      if (err?.name !== "NotAllowedError") {
        toast.error("Failed to toggle screen share: " + (err.message || err));
      }
    }
  };

  const isLive = sessionData?.status === "live";

  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);

  // Fullscreen toggle with CSS fallback for mobile browsers (iOS / Android Chrome)
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && !isPseudoFullscreen) {
        if (stageRef.current?.requestFullscreen) {
          try {
            await stageRef.current.requestFullscreen();
            setIsFullscreen(true);
            return;
          } catch {
            // Fallback to CSS fullscreen on browsers that block element fullscreen
          }
        }
        setIsPseudoFullscreen(true);
        setIsFullscreen(true);
      } else {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        }
        setIsPseudoFullscreen(false);
        setIsFullscreen(false);
      }
    } catch (err) {
      setIsPseudoFullscreen((prev) => {
        const next = !prev;
        setIsFullscreen(next);
        return next;
      });
    }
  };

  // Listen for fullscreen exit via Escape
  useEffect(() => {
    const handleFSChange = () => {
      if (!document.fullscreenElement && !isPseudoFullscreen) {
        setIsFullscreen(false);
      } else if (document.fullscreenElement) {
        setIsFullscreen(true);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isPseudoFullscreen) {
        setIsPseudoFullscreen(false);
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", handleFSChange);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", handleFSChange);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isPseudoFullscreen]);

  const latestMessage = messages.length > 0 ? messages[messages.length - 1] : null;

  return (
    <div
      ref={stageRef}
      className={
        isPseudoFullscreen
          ? "fixed inset-0 z-[9998] flex flex-col lg:flex-row gap-3 lg:gap-4 w-screen h-[100dvh] bg-background p-2 sm:p-4 overflow-y-auto overflow-x-hidden"
          : "flex flex-col lg:flex-row gap-3 lg:gap-4 w-full min-w-0 max-w-full lg:h-[780px] h-auto bg-card/60 backdrop-blur-xl border border-border/60 rounded-2xl p-2 sm:p-4 overflow-hidden relative shadow-2xl"
      }
    >
      {/* AUTOMATIC WEBRTC ROOM AUDIO RENDERER (MICROPHONE VOICE + SCREEN SHARE AUDIO) */}
      <RoomAudioRenderer volume={isMuted ? 0 : 1} />

      {/* LEFT: MAIN STREAMING & VIDEO STAGE */}
      <div className="flex-1 min-w-0 w-full flex flex-col justify-between lg:h-full h-auto bg-background/80 rounded-xl border border-border/40 overflow-hidden relative">
        {/* TOP BAR OVERLAY */}
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 lg:px-6 lg:py-4 bg-gradient-to-b from-background/95 to-background/60 border-b border-border/20 lg:border-b-0 z-10 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            {isLive ? (
              <Badge className="bg-red-500/20 text-red-500 border-red-500/40 px-2 sm:px-3 py-0.5 sm:py-1 text-[10px] sm:text-xs font-bold uppercase tracking-wider animate-pulse flex items-center gap-1 shrink-0">
                <Radio className="w-3 h-3 sm:w-3.5 sm:h-3.5" /> LIVE
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground border-border px-2 sm:px-3 py-0.5 sm:py-1 text-[10px] sm:text-xs uppercase shrink-0">
                ENDED
              </Badge>
            )}

            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base lg:text-lg font-black tracking-tight uppercase text-foreground leading-tight truncate">
                {sessionData?.title || "Live Market Broadcast"}
              </h2>
              <p className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5 truncate">
                <span className="truncate">Host: {sessionData?.host?.name || "Trader"}</span>
                {sessionData?.category && (
                  <span className="hidden sm:inline-block bg-primary/10 text-primary px-2 py-0.5 rounded text-[10px] font-bold shrink-0">
                    {sessionData.category}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <div className="flex items-center gap-1.5 bg-card border border-border/60 rounded-full px-2.5 py-1 text-[11px] sm:text-xs text-muted-foreground">
              <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary" />
              <span className="font-semibold text-foreground">
                {(remoteParticipants?.length || 0) + 1}
              </span>
              <span className="hidden sm:inline text-[10px]">watching</span>
            </div>

            {sessionData?.coHosts?.length > 0 && (
              <Badge variant="secondary" className="hidden sm:flex items-center gap-1 text-[11px]">
                <Shield className="w-3 h-3 text-emerald-400" />
                {sessionData.coHosts.length} Co-Host{sessionData.coHosts.length > 1 ? "s" : ""}
              </Badge>
            )}

            {/* TELEGRAM-STYLE MOBILE 3-DOTS MENU */}
            <Popover open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="lg:hidden h-8 w-8 rounded-full text-foreground hover:bg-card"
                  title="Stream Options"
                >
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                container={stageRef.current}
                align="end"
                className="w-56 p-1.5 bg-card/95 backdrop-blur-xl border border-border/80 shadow-2xl z-[9999] rounded-xl lg:hidden"
              >
                <div className="flex flex-col gap-1">
                  <button
                    onClick={() => {
                      setMobileMenuOpen(false);
                      toggleFullscreen();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg hover:bg-accent text-left"
                  >
                    {isFullscreen ? <Minimize2 className="w-4 h-4 text-primary" /> : <Maximize2 className="w-4 h-4 text-primary" />}
                    <span>{isFullscreen ? "Exit Fullscreen" : "Fullscreen Stage"}</span>
                  </button>

                  <button
                    onClick={() => {
                      setMobileMenuOpen(false);
                      if (isPseudoFullscreen) {
                        setIsPseudoFullscreen(false);
                        setIsFullscreen(false);
                      }
                      setIsMinimized(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg hover:bg-accent text-left"
                  >
                    <Minus className="w-4 h-4 text-primary" />
                    <span>Minimize Mini-Player</span>
                  </button>

                  <button
                    onClick={() => {
                      const nextMuted = !isMuted;
                      setIsMuted(nextMuted);
                      if (nextMuted) {
                        streamSFX.playMuteSound();
                      } else {
                        streamSFX.playUnmuteSound();
                      }
                      setMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg hover:bg-accent text-left"
                  >
                    {isMuted ? <VolumeX className="w-4 h-4 text-destructive" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
                    <span>{isMuted ? "Unmute Stream Audio" : "Mute Stream Audio"}</span>
                  </button>

                  {isHost && (
                    <button
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenCoHostModal();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg hover:bg-primary/10 text-primary text-left"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>Assign Co-Host</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-border/50" />

                  {isHostOrCoHost && isLive ? (
                    <>
                      <button
                        onClick={() => {
                          setMobileMenuOpen(false);
                          streamSFX.playUserLeaveSound();
                          leaveSession();
                          toast.info("You left the stream room. Broadcast remains live for other participants.");
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg hover:bg-accent text-muted-foreground text-left"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Leave Room</span>
                      </button>
                      <button
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onEndStream();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-lg bg-destructive/15 hover:bg-destructive/25 text-destructive text-left"
                      >
                        <Square className="w-4 h-4 fill-current" />
                        <span>End Session</span>
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => {
                        setMobileMenuOpen(false);
                        streamSFX.playUserLeaveSound();
                        leaveSession();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-bold rounded-lg bg-destructive/10 hover:bg-destructive/20 text-destructive text-left"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Leave Stream</span>
                    </button>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        {/* CENTER VIDEO STAGE */}
        <div
          className={`w-full min-w-0 relative flex items-center justify-center p-1.5 sm:p-3 lg:p-4 overflow-hidden bg-black/50 ${
            isPseudoFullscreen ? "flex-1 min-h-[60vh]" : "h-[220px] sm:h-[320px] lg:h-auto lg:flex-1 lg:min-h-0"
          }`}
        >
          {/* SCREEN SHARE PRESENTATION VIEW */}
          {screenShareTrack && screenShareTrack.publication ? (
            <div className="w-full h-full min-h-[200px] relative rounded-lg overflow-hidden border border-primary/30 flex items-center justify-center bg-black">
              <VideoTrack trackRef={screenShareTrack} className="w-full h-full object-contain" />
              {!screenShareTrack.publication.track && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 backdrop-blur-sm z-10 pointer-events-none">
                  <Loader2 className="w-7 h-7 text-primary animate-spin" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Loading Screen Share...
                  </span>
                </div>
              )}
              <div className="absolute top-2 left-2 sm:top-3 sm:left-3 max-w-[70%] bg-background/80 backdrop-blur-md px-2.5 py-1 rounded border border-border text-[10px] sm:text-xs font-bold text-primary flex items-center gap-1.5 truncate z-10">
                <Monitor className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary animate-pulse shrink-0" />
                <span className="truncate">{screenShareTrack.participant.name}&apos;s Screen</span>
              </div>
              {/* Quick 1-tap Fullscreen on video overlay for mobile & desktop */}
              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? "Exit Fullscreen" : "Fullscreen Screen Share"}
                className="lg:hidden absolute top-2 right-2 w-8 h-8 rounded-lg bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/90 z-10"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          ) : cameraTracks.length > 0 && cameraTracks.some((t) => t.publication) ? (
            /* CAMERA TRACKS GRID */
            <div
              className={`w-full h-full grid gap-2 sm:gap-4 ${
                cameraTracks.length === 1
                  ? "grid-cols-1"
                  : cameraTracks.length === 2
                  ? "grid-cols-1 md:grid-cols-2"
                  : "grid-cols-2 md:grid-cols-3"
              }`}
            >
              {cameraTracks.map((tRef, idx) => (
                <div
                  key={tRef.participant.identity + idx}
                  className="relative w-full h-full min-h-[180px] bg-card/60 rounded-xl overflow-hidden border border-border/50 flex items-center justify-center group"
                >
                  {tRef.publication ? (
                    <VideoTrack trackRef={tRef} className="w-full h-full object-cover" />
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <Avatar className="h-14 w-14 sm:h-16 sm:w-16 border-2 border-primary">
                        <AvatarFallback className="bg-primary/20 text-primary font-bold text-lg sm:text-xl">
                          {tRef.participant.name?.substring(0, 2).toUpperCase() || "TR"}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-xs font-bold text-muted-foreground">
                        {tRef.participant.name} (Camera Off)
                      </span>
                    </div>
                  )}
                  <div className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3 bg-black/70 backdrop-blur-sm px-2.5 py-1 rounded text-[11px] sm:text-xs font-bold text-white flex items-center gap-1.5">
                    {tRef.participant.identity === localParticipant.identity ? "You" : tRef.participant.name}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* OFFLINE / WAITING STAGE DISPLAY */
            <div className="flex flex-col items-center justify-center text-center space-y-3 sm:space-y-4 max-w-md p-4 sm:p-8">
              <div className="relative">
                <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center animate-pulse">
                  <Radio className="w-7 h-7 sm:w-10 sm:h-10 text-primary" />
                </div>
                <div className="absolute -top-1 -right-1 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-primary flex items-center justify-center text-primary-foreground font-black text-[10px] sm:text-xs">
                  Pro
                </div>
              </div>

              <div>
                <h3 className="text-base sm:text-xl font-bold uppercase tracking-tight text-foreground">
                  Waiting for Host Video / Screen Share
                </h3>
                <p className="text-[11px] sm:text-xs text-muted-foreground mt-1.5 sm:mt-2 leading-relaxed">
                  The session is live! Audio and real-time order flow streams will play automatically as hosts begin broadcasting.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* MOBILE TELEGRAM-STYLE CONTROLS BAR (< lg) */}
        <div className="flex flex-wrap lg:hidden items-center justify-between gap-1.5 px-2 py-2 bg-background/95 border-t border-border/40 w-full min-w-0 z-10">
          <div className="flex items-center gap-1 min-w-0">
            <Button
              variant={isMicOn ? "default" : "destructive"}
              size="sm"
              onClick={toggleMic}
              disabled={!isLive || isMicLoading}
              className="rounded-full h-8 px-2 text-[11px] font-bold gap-1 shrink-0"
              title={isMicOn ? "Mute Mic" : "Unmute Mic"}
            >
              {isMicLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isMicOn ? (
                <Mic className="w-3.5 h-3.5" />
              ) : (
                <MicOff className="w-3.5 h-3.5" />
              )}
              <span>{isMicOn ? "Mic" : "Muted"}</span>
            </Button>

            <Button
              variant={isCamOn ? "default" : "secondary"}
              size="sm"
              onClick={toggleCam}
              disabled={!isLive || isCamLoading}
              className="rounded-full h-8 px-2 text-[11px] font-bold gap-1 shrink-0"
              title={isCamOn ? "Turn Camera Off" : "Turn Camera On"}
            >
              {isCamLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isCamOn ? (
                <VideoIcon className="w-3.5 h-3.5 text-primary" />
              ) : (
                <VideoOff className="w-3.5 h-3.5" />
              )}
              <span>Cam</span>
            </Button>

            {isHostOrCoHost ? (
              <Button
                variant={isScreenSharing ? "default" : "outline"}
                size="sm"
                onClick={toggleScreenShare}
                disabled={!isLive}
                className={`rounded-full h-8 px-2 text-[11px] font-bold gap-1 shrink-0 ${
                  isScreenSharing ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""
                }`}
                title={isScreenSharing ? "Stop Screen Share" : "Share Screen"}
              >
                {isScreenSharing ? <MonitorOff className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5 text-emerald-400" />}
                <span>{isScreenSharing ? "Stop" : "Share"}</span>
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  const nextMuted = !isMuted;
                  setIsMuted(nextMuted);
                  if (nextMuted) {
                    streamSFX.playMuteSound();
                  } else {
                    streamSFX.playUnmuteSound();
                  }
                }}
                title={isMuted ? "Unmute Audio" : "Mute Audio"}
                className="rounded-full h-8 w-8 text-muted-foreground hover:text-foreground shrink-0 border border-border/50"
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5 text-destructive" /> : <Volume2 className="w-3.5 h-3.5 text-emerald-400" />}
              </Button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant={mobilePanel === "chat" ? "default" : "outline"}
              size="sm"
              onClick={() => toggleMobilePanel("chat")}
              className="rounded-full h-8 px-2 text-[11px] font-bold gap-1 relative shrink-0"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Chat</span>
              {unreadChatCount > 0 ? (
                <span className="ml-0.5 px-1 py-0 rounded-full bg-red-500 text-white text-[9px] font-black">
                  {unreadChatCount}
                </span>
              ) : (
                <span className="text-[10px] opacity-75">({messages.length})</span>
              )}
            </Button>

            <Button
              variant={mobilePanel === "participants" ? "default" : "outline"}
              size="sm"
              onClick={() => toggleMobilePanel("participants")}
              className="rounded-full h-8 px-2 text-[11px] font-bold gap-1 shrink-0"
              title="Participants"
            >
              <Users className="w-3.5 h-3.5" />
              <span>{(remoteParticipants?.length || 0) + 1}</span>
            </Button>
          </div>
        </div>

        {/* MOBILE 1-TAP CHAT TEASER STRIP (VISIBLE WHEN CHAT/USERS COLLAPSED) */}
        {mobilePanel === "none" && (
          <button
            type="button"
            onClick={() => toggleMobilePanel("chat")}
            className="lg:hidden w-full px-3 py-2 border-t border-border/30 bg-card/40 hover:bg-card/70 flex items-center justify-between gap-2 text-left transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <MessageSquare className="w-3.5 h-3.5 text-primary shrink-0" />
              {latestMessage ? (
                <p className="text-[11px] text-muted-foreground truncate">
                  <span className="font-bold text-foreground">{latestMessage.sender}: </span>
                  {latestMessage.text}
                </p>
              ) : (
                <span className="text-[11px] text-muted-foreground truncate">
                  Tap to open Live Chat ({messages.length})...
                </span>
              )}
            </div>
            <span className="text-[10px] font-black uppercase text-primary shrink-0">
              Open Chat
            </span>
          </button>
        )}

        {/* DESKTOP BOTTOM CONTROLS TOOLBAR (UNCHANGED FOR >= lg) */}
        <div className="hidden lg:flex px-6 py-4 bg-gradient-to-t from-background to-background/90 border-t border-border/40 flex-wrap items-center justify-between gap-4 z-10">
          {/* LEFT CONTROLS: HOST / COHOST TOOLS */}
          {isHostOrCoHost ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={isMicOn ? "default" : "destructive"}
                size="sm"
                onClick={toggleMic}
                disabled={!isLive || isMicLoading}
                className="rounded-full px-4 text-xs font-bold gap-2 min-w-[100px]"
              >
                {isMicLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isMicOn ? (
                  <Mic className="w-4 h-4" />
                ) : (
                  <MicOff className="w-4 h-4" />
                )}
                {isMicLoading ? "Muting..." : isMicOn ? "Mic On" : "Muted"}
              </Button>

              <Button
                variant={isCamOn ? "default" : "secondary"}
                size="sm"
                onClick={toggleCam}
                disabled={!isLive || isCamLoading}
                className="rounded-full px-4 text-xs font-bold gap-2 min-w-[110px]"
              >
                {isCamLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isCamOn ? (
                  <VideoIcon className="w-4 h-4 text-primary" />
                ) : (
                  <VideoOff className="w-4 h-4" />
                )}
                {isCamLoading ? "Loading..." : isCamOn ? "Camera On" : "Cam Off"}
              </Button>

              <Button
                variant={isScreenSharing ? "default" : "outline"}
                size="sm"
                onClick={toggleScreenShare}
                disabled={!isLive}
                className={`rounded-full px-4 text-xs font-bold gap-2 ${
                  isScreenSharing ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""
                }`}
              >
                {isScreenSharing ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4 text-emerald-400" />}
                {isScreenSharing ? "Stop Share" : "Share Screen"}
              </Button>

              {isHost && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onOpenCoHostModal}
                  className="rounded-full px-3 text-xs font-bold gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                >
                  <UserCheck className="w-3.5 h-3.5" /> Assign Co-Host
                </Button>
              )}
            </div>
          ) : (
            /* VIEWERS CONTROLS - Now with Mic and Camera options, but NO Screen Share */
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={isMicOn ? "default" : "destructive"}
                size="sm"
                onClick={toggleMic}
                disabled={!isLive || isMicLoading}
                className="rounded-full px-4 text-xs font-bold gap-2 min-w-[100px]"
              >
                {isMicLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isMicOn ? (
                  <Mic className="w-4 h-4" />
                ) : (
                  <MicOff className="w-4 h-4" />
                )}
                {isMicLoading ? "Muting..." : isMicOn ? "Mic On" : "Muted"}
              </Button>

              <Button
                variant={isCamOn ? "default" : "secondary"}
                size="sm"
                onClick={toggleCam}
                disabled={!isLive || isCamLoading}
                className="rounded-full px-4 text-xs font-bold gap-2 min-w-[110px]"
              >
                {isCamLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isCamOn ? (
                  <VideoIcon className="w-4 h-4 text-primary" />
                ) : (
                  <VideoOff className="w-4 h-4" />
                )}
                {isCamLoading ? "Loading..." : isCamOn ? "Camera On" : "Cam Off"}
              </Button>

              <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-medium ml-2">
                <Shield className="w-3.5 h-3.5 text-primary" />
                <span>Audience Mode (Screen sharing disabled)</span>
              </div>
            </div>
          )}

          {/* RIGHT CONTROLS: SESSION MANAGEMENT */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                const nextMuted = !isMuted;
                setIsMuted(nextMuted);
                if (nextMuted) {
                  streamSFX.playMuteSound();
                } else {
                  streamSFX.playUnmuteSound();
                }
              }}
              title={isMuted ? "Unmute Audio" : "Mute Audio"}
              className="rounded-full text-muted-foreground hover:text-foreground"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-destructive" /> : <Volume2 className="w-4 h-4" />}
            </Button>

            {/* Minimize stage to floating mini-player */}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsMinimized(true)}
              title="Minimize Stage (Floating Mini-Player)"
              className="rounded-full text-muted-foreground hover:text-foreground hover:bg-primary/10"
            >
              <Minus className="w-4 h-4" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggleFullscreen}
              title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
              className="rounded-full text-muted-foreground hover:text-foreground"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => toggleTab("participants")}
              title="View Participants"
              className={`rounded-full ${showSidebar && activeTab === "participants" ? "text-primary bg-primary/10" : "text-muted-foreground"}`}
            >
              <Users className="w-4 h-4" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => toggleTab("chat")}
              title="Toggle Live Chat"
              className={`rounded-full ${showSidebar && activeTab === "chat" ? "text-primary bg-primary/10" : "text-muted-foreground"}`}
            >
              <MessageSquare className="w-4 h-4" />
            </Button>

            {isHostOrCoHost && isLive ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    streamSFX.playUserLeaveSound();
                    leaveSession();
                    toast.info("You left the stream room. Broadcast remains live for other participants.");
                  }}
                  className="rounded-full px-3.5 text-xs font-bold text-muted-foreground hover:text-foreground hover:border-primary/40 gap-1.5 transition-all"
                  title="Leave this broadcast room without ending session for other participants"
                >
                  <LogOut className="w-3.5 h-3.5" /> Leave Room
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={onEndStream}
                  className="rounded-full px-4 text-xs font-bold uppercase gap-1.5 shadow-md shadow-destructive/20"
                  title="End broadcast session completely for everyone"
                >
                  <Square className="w-3.5 h-3.5 fill-current" /> End Session
                </Button>
              </div>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  streamSFX.playUserLeaveSound();
                  leaveSession();
                }}
                className="rounded-full px-3 text-xs font-bold text-muted-foreground hover:text-destructive hover:border-destructive/40 gap-1"
              >
                <LogOut className="w-3.5 h-3.5" /> Leave
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT SIDEBAR: LIVE CHAT & PARTICIPANTS (Desktop: toggleable via showSidebar; Mobile: toggleable via mobilePanel) */}
      <div
        className={`w-full lg:w-80 lg:h-full h-[360px] shrink-0 bg-background/90 rounded-xl border border-border/40 flex-col justify-between overflow-hidden shadow-lg ${
          showSidebar ? "lg:flex" : "lg:hidden"
        } ${mobilePanel !== "none" ? "flex" : "hidden"}`}
      >
        {/* TABS HEADER */}
        <div className="flex border-b border-border/40 bg-card/20 items-center">
          <button
            onClick={() => {
              setActiveTab("chat");
              setUnreadChatCount(0);
              if (mobilePanel !== "none") setMobilePanel("chat");
            }}
            className={`flex-1 py-3 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 border-b-2 transition-all ${
              activeTab === "chat"
                ? "border-primary text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat ({messages.length})</span>
          </button>
          <button
            onClick={() => {
              setActiveTab("participants");
              if (mobilePanel !== "none") setMobilePanel("participants");
            }}
            className={`flex-1 py-3 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 border-b-2 transition-all ${
              activeTab === "participants"
                ? "border-primary text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Users ({(remoteParticipants?.length || 0) + 1})</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePanel("none")}
            title="Close Panel"
            className="lg:hidden px-3 py-3 text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

          {/* TAB CONTENT: CHAT */}
          {activeTab === "chat" && (
            <div className="flex-1 flex flex-col justify-between overflow-hidden min-w-0">
              {/* CHAT MESSAGES STREAM */}
              <ScrollArea className="flex-1 p-4">
                <div className="space-y-3 min-w-0 max-w-full">
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center py-16 text-muted-foreground/60 space-y-2">
                      <MessageSquare className="w-8 h-8 stroke-1 text-muted-foreground/45" />
                      <p className="text-xs">No messages yet. Say hi to the traders!</p>
                    </div>
                  ) : (
                    messages.map((msg, idx) => (
                      <div key={msg.messageId || idx} className="mb-3 space-y-1 min-w-0 max-w-full">
                        <div className="flex items-center justify-between text-[10px] gap-2 min-w-0">
                          <span className="font-bold text-primary truncate flex-1 min-w-0" title={msg.sender}>
                            {msg.sender}
                          </span>
                          <span className="text-muted-foreground/60 shrink-0">
                            {msg.time}
                          </span>
                        </div>
                        <div className="bg-card border border-border/50 rounded-lg p-2.5 text-xs text-foreground leading-relaxed break-words [overflow-wrap:anywhere] [word-break:break-word] whitespace-pre-wrap max-w-full overflow-hidden">
                          {msg.text}
                        </div>
                      </div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>

              {/* CHAT INPUT BOX */}
              <form onSubmit={handleSendMessage} className="p-3 border-t border-border/40 bg-card/20 flex gap-2 shrink-0">
                <Input
                  value={chatMessage}
                  onChange={(e) => setChatMessage(e.target.value)}
                  placeholder="Send message..."
                  maxLength={1000}
                  className="text-xs bg-background/80 border-border/60 focus-visible:ring-primary h-9 rounded-lg min-w-0 flex-1"
                />
                <Button type="submit" size="sm" className="h-9 px-3 text-xs font-bold uppercase bg-primary text-primary-foreground shrink-0">
                  Send
                </Button>
              </form>
            </div>
          )}

          {/* TAB CONTENT: PARTICIPANTS */}
          {activeTab === "participants" && (
            <div className="flex-1 flex flex-col justify-between overflow-hidden">
              {/* MUTE/UNMUTE ALL - ONLY FOR HOST */}
              {isHost && (
                <div className="px-4 py-3 border-b border-border/40 bg-card/10 flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => sendModerationCommand("mute", "all")}
                    className="flex-1 text-[10px] uppercase font-bold py-1 h-7 border-destructive/30 hover:bg-destructive/10 text-destructive-foreground flex items-center justify-center gap-1"
                  >
                    <MicOff className="w-3 h-3 text-destructive" /> Mute All
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => sendModerationCommand("unmute", "all")}
                    className="flex-1 text-[10px] uppercase font-bold py-1 h-7 border-primary/30 hover:bg-primary/10 text-primary flex items-center justify-center gap-1"
                  >
                    <Mic className="w-3 h-3 text-primary animate-pulse" /> Unmute All
                  </Button>
                </div>
              )}

              {/* PARTICIPANTS LIST */}
              <ScrollArea className="flex-1 p-4 space-y-3">
                {[
                  {
                    identity: localParticipant.identity,
                    name: localParticipant.name || "Host",
                    isHost: isHost,
                    isCoHost: isHostOrCoHost && !isHost,
                    isLocal: true,
                    isMicOn: isMicOn,
                  },
                  ...remoteParticipants.map((p) => {
                    const isCo = sessionData?.coHosts?.some(
                      (ch: any) => ch.email === p.identity || ch._id === p.identity
                    );
                    return {
                      identity: p.identity,
                      name: p.name || p.identity,
                      isHost: false,
                      isCoHost: !!isCo,
                      isLocal: false,
                      isMicOn: p.isMicrophoneEnabled,
                    };
                  }),
                ].map((p, idx) => (
                  <div
                    key={p.identity + idx}
                    className="flex items-center justify-between p-2.5 rounded-lg bg-card/40 border border-border/40 hover:bg-card/75 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <Avatar className="h-7 w-7 border border-primary/20 shrink-0">
                        <AvatarFallback className="text-[10px] font-black bg-primary/10 text-primary uppercase">
                          {p.name.substring(0, 2).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="truncate flex flex-col leading-tight">
                        <span className="text-xs font-bold text-foreground truncate">{p.name}</span>
                        <span className="text-[9px] text-muted-foreground uppercase tracking-widest font-semibold">
                          {p.isHost ? "Host" : p.isCoHost ? "Co-Host" : "Viewer"}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Status Indicator */}
                      {p.isMicOn ? (
                        <span title="Microphone Active">
                          <Mic className="w-3.5 h-3.5 text-primary animate-pulse" />
                        </span>
                      ) : (
                        <span title="Microphone Muted">
                          <MicOff className="w-3.5 h-3.5 text-muted-foreground/60" />
                        </span>
                      )}

                      {/* Telegram style Individual Voice Volume Slider (10% - 100%) */}
                      {!p.isLocal && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-1.5 text-[10px] font-bold gap-1 text-muted-foreground hover:text-foreground bg-card/60 border border-border/40 rounded-md shrink-0"
                              title={`Adjust ${p.name}'s voice volume (${userVolumes[p.identity] ?? 100}%)`}
                            >
                              {(userVolumes[p.identity] ?? 100) === 0 ? (
                                <VolumeX className="w-3 h-3 text-destructive" />
                              ) : (userVolumes[p.identity] ?? 100) < 50 ? (
                                <Volume1 className="w-3 h-3 text-amber-400" />
                              ) : (
                                <Volume2 className="w-3 h-3 text-emerald-400" />
                              )}
                              <span>{userVolumes[p.identity] ?? 100}%</span>
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent container={stageRef.current} className="w-56 p-3 bg-card/95 backdrop-blur-xl border border-border/80 shadow-2xl z-[9999]" align="end">
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-foreground truncate max-w-[120px]">{p.name} Voice</span>
                                <span className="font-black text-primary bg-primary/10 px-1.5 py-0.5 rounded text-[10px]">
                                  {userVolumes[p.identity] ?? 100}%
                                </span>
                              </div>
                              <Slider
                                min={10}
                                max={100}
                                step={5}
                                value={[userVolumes[p.identity] ?? 100]}
                                onValueChange={(vals) => handleParticipantVolumeChange(p.identity, vals[0])}
                                className="w-full cursor-pointer"
                              />
                              <div className="flex justify-between text-[9px] text-muted-foreground font-semibold pt-0.5">
                                <span>10%</span>
                                <span>50%</span>
                                <span>100%</span>
                              </div>
                            </div>
                          </PopoverContent>
                        </Popover>
                      )}

                      {/* Remote Mute Action Trigger (Visible to Host on all remote participants) */}
                      {isHost && !p.isLocal && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => sendModerationCommand(p.isMicOn ? "mute" : "unmute", p.identity)}
                          title={p.isMicOn ? "Mute user microphone" : "Unmute user microphone"}
                          className="h-6 w-6 rounded-full hover:bg-neutral-800/80 text-muted-foreground hover:text-foreground"
                        >
                          {p.isMicOn ? (
                            <MicOff className="w-3 h-3 text-destructive" />
                          ) : (
                            <Mic className="w-3 h-3 text-primary" />
                          )}
                        </Button>
                      )}
                    </div>

                  </div>
                ))}
              </ScrollArea>
            </div>
          )}
        </div>
    </div>
  );
}
