import { useCallback, useEffect, useRef, useState } from 'react';
import type { LobbySlot } from '../game/types';
import { requestNativeMicPermission } from '../game/nativeLanHost';

interface UseLobbyVoiceOptions {
  wsRef: React.MutableRefObject<WebSocket | null>;
  roomCode: string | null;
  myClientId: string | null;
  slots: LobbySlot[];
}

export interface LobbyVoiceState {
  voiceEnabled: boolean;
  voiceError: string | null;
  speakingSelf: boolean;
  mutedPeers: Set<string>;
  toggleVoice: () => Promise<void>;
  toggleMutePeer: (clientId: string) => void;
  handleSignalMessage: (msg: Record<string, unknown>) => void;
  stopAllVoice: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  // Pure LAN/Wi-Fi host candidates work with zero external STUN; empty array avoids stalls offline
  iceServers: [],
};

export function useLobbyVoice({
  wsRef,
  roomCode,
  myClientId,
  slots,
}: UseLobbyVoiceOptions): LobbyVoiceState {
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingSelf, setSpeakingSelf] = useState(false);
  const [mutedPeers, setMutedPeers] = useState<Set<string>>(() => new Set());

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const mutedRef = useRef<Set<string>>(new Set());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<number | null>(null);
  const voiceEnabledRef = useRef(false);

  voiceEnabledRef.current = voiceEnabled;
  mutedRef.current = mutedPeers;

  const sendSignal = useCallback(
    (payload: Record<string, unknown>) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify(payload));
      }
    },
    [wsRef]
  );

  const closePeer = useCallback((peerId: string) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore close errors
      }
      peersRef.current.delete(peerId);
    }
    const audio = audioElsRef.current.get(peerId);
    if (audio) {
      try {
        audio.pause();
        audio.srcObject = null;
        audio.remove();
      } catch {
        // ignore cleanup errors
      }
      audioElsRef.current.delete(peerId);
    }
  }, []);

  const stopAllVoice = useCallback(() => {
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    for (const peerId of Array.from(peersRef.current.keys())) {
      closePeer(peerId);
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    setSpeakingSelf(false);
    if (voiceEnabledRef.current) {
      sendSignal({ type: 'voice_state', enabled: false });
    }
    setVoiceEnabled(false);
  }, [closePeer, sendSignal]);

  const ensurePeer = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(peerId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendSignal({
            type: 'rtc_ice',
            targetClientId: peerId,
            candidate: ev.candidate,
          });
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0];
        if (!stream) return;
        let audio = audioElsRef.current.get(peerId);
        if (!audio) {
          audio = document.createElement('audio');
          audio.autoplay = true;
          audio.setAttribute('playsinline', 'true');
          audio.style.display = 'none';
          document.body.appendChild(audio);
          audioElsRef.current.set(peerId, audio);
        }
        audio.srcObject = stream;
        audio.muted = mutedRef.current.has(peerId);
        audio.play().catch(() => {});
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeer(peerId);
        }
      };

      return pc;
    },
    [closePeer, sendSignal]
  );

  const connectToActivePeers = useCallback(async () => {
    if (!myClientId) return;
    const remoteVoiceIds = slots
      .filter((s) => s.mode === 'human' && s.connected && s.voiceEnabled && s.clientId && s.clientId !== myClientId)
      .map((s) => s.clientId!);

    // Close peers no longer active
    for (const pid of Array.from(peersRef.current.keys())) {
      if (!remoteVoiceIds.includes(pid)) {
        closePeer(pid);
      }
    }

    // Deterministic tie-breaker so only one peer sends the initial offer
    for (const pid of remoteVoiceIds) {
      if (peersRef.current.has(pid)) continue;
      if (myClientId < pid && voiceEnabledRef.current) {
        try {
          const pc = ensurePeer(pid);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal({ type: 'rtc_offer', targetClientId: pid, sdp: offer });
        } catch {
          // wait for peer retry or renegotiation
        }
      }
    }
  }, [closePeer, ensurePeer, myClientId, sendSignal, slots]);

  useEffect(() => {
    if (!roomCode) {
      stopAllVoice();
      setVoiceError(null);
      return;
    }
    if (voiceEnabled) {
      void connectToActivePeers();
    }
  }, [roomCode, slots, voiceEnabled, connectToActivePeers, stopAllVoice]);

  const handleSignalMessage = useCallback(
    (msg: Record<string, unknown>) => {
      const fromId = typeof msg.fromClientId === 'string' ? msg.fromClientId : '';
      if (!fromId || fromId === myClientId) return;
      const type = msg.type;

      if (type === 'rtc_offer' && msg.sdp) {
        const pc = ensurePeer(fromId);
        pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit))
          .then(async () => {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({ type: 'rtc_answer', targetClientId: fromId, sdp: answer });
          })
          .catch(() => {});
      } else if (type === 'rtc_answer' && msg.sdp) {
        const pc = peersRef.current.get(fromId);
        if (pc) {
          pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit)).catch(() => {});
        }
      } else if (type === 'rtc_ice' && msg.candidate) {
        const pc = ensurePeer(fromId);
        pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit)).catch(() => {});
      }
    },
    [ensurePeer, myClientId, sendSignal]
  );

  const toggleVoice = useCallback(async () => {
    setVoiceError(null);
    if (voiceEnabledRef.current) {
      stopAllVoice();
      return;
    }
    const micAllowed = await requestNativeMicPermission();
    if (!micAllowed) {
      setVoiceError('Microphone permission denied. Allow mic access in Android App Settings for voice chat.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone not available on this browser context (HTTPS or Android APK required).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      localStreamRef.current = stream;
      setVoiceEnabled(true);
      sendSignal({ type: 'voice_state', enabled: true });

      // Speaking meter via Web Audio AnalyserNode
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          meterTimerRef.current = window.setInterval(() => {
            analyser.getByteFrequencyData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) sum += data[i];
            setSpeakingSelf(sum / data.length > 18);
          }, 120);
        }
      } catch {
        // speaking indicator is optional cosmetic polish
      }
    } catch {
      setVoiceError('Microphone permission denied. Allow mic access to use lobby voice chat.');
    }
  }, [sendSignal, stopAllVoice]);

  const toggleMutePeer = useCallback((clientId: string) => {
    setMutedPeers((prev) => {
      const next = new Set(prev);
      const shouldMute = !next.has(clientId);
      if (shouldMute) next.add(clientId);
      else next.delete(clientId);
      const audio = audioElsRef.current.get(clientId);
      if (audio) audio.muted = shouldMute;
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      stopAllVoice();
    };
  }, [stopAllVoice]);

  return {
    voiceEnabled,
    voiceError,
    speakingSelf,
    mutedPeers,
    toggleVoice,
    toggleMutePeer,
    handleSignalMessage,
    stopAllVoice,
  };
}
