"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import {
  MOODS,
  MoodId,
  VoiceOption,
  cloneVoiceApi,
  designVoiceApi,
  fetchVoices,
  previewVoiceApi,
  promoteVoiceApi,
} from "../../lib/api";

interface VoiceLabModalProps {
  open: boolean;
  brandName: string;
  sampleLine: string;
  currentVoiceId: string;
  currentMood: MoodId;
  onClose: () => void;
  onSelectVoice: (voice: { id: string; name: string; mood?: MoodId }) => void;
}

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "de", label: "German" },
  { code: "fr", label: "French" },
  { code: "es", label: "Spanish" },
  { code: "it", label: "Italian" },
  { code: "pt-BR", label: "Portuguese" },
];

export default function VoiceLabModal({
  open,
  brandName,
  sampleLine,
  currentVoiceId,
  currentMood,
  onClose,
  onSelectVoice,
}: VoiceLabModalProps) {
  const [tab, setTab] = useState<"audition" | "clone" | "design">("audition");
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [search, setSearch] = useState("");
  const [testText, setTestText] = useState("");
  const [testMood, setTestMood] = useState<MoodId>(currentMood);

  // Audio playback state
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const previewCacheRef = useRef<Record<string, string>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Clone voice state
  const [cloneName, setCloneName] = useState("");
  const [cloneLang, setCloneLang] = useState("en");
  const [cloneFile, setCloneFile] = useState<{ b64: string; filename: string; url: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [cloning, setCloning] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Design voice state
  const [designPrompt, setDesignPrompt] = useState(
    "Warm, sharp modern narrator with natural conversational pacing and clear studio presence."
  );
  const [designLang, setDesignLang] = useState("en");
  const [designName, setDesignName] = useState("");
  const [designing, setDesigning] = useState(false);
  const [savingDesign, setSavingDesign] = useState(false);
  const [designedResult, setDesignedResult] = useState<{
    embedding_id: string;
    duration_s: number;
    audio_data_url: string;
  } | null>(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      audioRef.current?.pause();
      setPlayingVoiceId(null);
      return;
    }
    setError(null);
    setTestMood(currentMood);
    setTestText(
      sampleLine?.trim()
        ? sampleLine.trim().slice(0, 180)
        : `Welcome to ${brandName}. Clear storytelling built to stand out on every feed.`
    );
    setCloneName(`${brandName} Voice`);
    setDesignName(`${brandName} Studio Voice`);

    let cancelled = false;
    setLoadingVoices(true);
    fetchVoices(false)
      .then((res) => {
        if (!cancelled) setVoices(res.voices || []);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load voices");
      })
      .finally(() => {
        if (!cancelled) setLoadingVoices(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, brandName, sampleLine, currentMood]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      audioRef.current?.pause();
    };
  }, []);

  const filteredVoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = voices.filter((v) => {
      if (!q) return true;
      return `${v.name} ${v.description} ${v.language} ${v.uid}`.toLowerCase().includes(q);
    });
    // Float active brand voice & default mood preset voices to top
    const presetIds = new Set(MOODS.map((m) => m.defaultVoiceId));
    return [...list].sort((a, b) => {
      if (a.uid === currentVoiceId) return -1;
      if (b.uid === currentVoiceId) return 1;
      const ap = presetIds.has(a.uid) ? 0 : 1;
      const bp = presetIds.has(b.uid) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return a.name.localeCompare(b.name);
    });
  }, [voices, search, currentVoiceId]);

  if (!open) return null;

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingVoiceId(null);
  };

  const handlePlayPreview = async (voice: VoiceOption) => {
    setError(null);
    if (playingVoiceId === voice.uid) {
      stopAudio();
      return;
    }
    stopAudio();
    const line = testText.trim() || `Hello from ${brandName}.`;
    const cacheKey = `${voice.uid}|${testMood}|${line}`;
    let dataUrl = previewCacheRef.current[cacheKey];

    if (!dataUrl) {
      setLoadingPreviewId(voice.uid);
      try {
        const res = await previewVoiceApi({
          voice_id: voice.uid,
          text: line,
          mood: testMood,
          language: voice.language?.slice(0, 2) || "en",
        });
        dataUrl = res.audio_data_url;
        previewCacheRef.current[cacheKey] = dataUrl;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Voice audition failed");
        setLoadingPreviewId(null);
        return;
      } finally {
        setLoadingPreviewId(null);
      }
    }

    const audio = audioRef.current;
    if (audio && dataUrl) {
      audio.src = dataUrl;
      audio.onended = () => setPlayingVoiceId(null);
      setPlayingVoiceId(voice.uid);
      audio.play().catch(() => setPlayingVoiceId(null));
    }
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        const url = URL.createObjectURL(blob);
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const ext = (mr.mimeType || "").includes("mp4") ? "m4a" : "webm";
        setCloneFile({ b64: btoa(bin), filename: `voice_sample.${ext}`, url });
      };
      mr.start();
      recorderRef.current = mr;
      setRecording(true);
      setRecordSecs(0);
      timerRef.current = window.setInterval(() => setRecordSecs((s) => s + 1), 1000);
    } catch {
      setError("Microphone permission denied — upload a WAV/MP3/M4A file instead.");
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      const b64 = res.includes(",") ? res.split(",")[1] : res;
      setCloneFile({ b64, filename: file.name, url: URL.createObjectURL(file) });
    };
    reader.readAsDataURL(file);
  };

  const handleClone = async () => {
    if (!cloneFile || !cloneName.trim()) {
      setError("Record or upload a 10–20s voice clip and give it a name.");
      return;
    }
    setCloning(true);
    setError(null);
    try {
      const created = await cloneVoiceApi({
        audio_b64: cloneFile.b64,
        filename: cloneFile.filename,
        language: cloneLang,
        name: cloneName.trim(),
        description: `Cloned for ${brandName}`,
      });
      const refreshed = await fetchVoices(true);
      setVoices(refreshed.voices || []);
      onSelectVoice({ id: created.uid, name: created.name, mood: testMood });
      setTab("audition");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Voice cloning failed");
    } finally {
      setCloning(false);
    }
  };

  const handleDesign = async () => {
    if (!designPrompt.trim()) return;
    setDesigning(true);
    setError(null);
    try {
      const res = await designVoiceApi({
        prompt: designPrompt.trim(),
        language: designLang,
        preview_text: testText.trim() || `Welcome to ${brandName}.`,
      });
      setDesignedResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Voice design failed");
    } finally {
      setDesigning(false);
    }
  };

  const handlePromoteDesign = async () => {
    if (!designedResult || !designName.trim()) return;
    setSavingDesign(true);
    setError(null);
    try {
      const saved = await promoteVoiceApi({
        embedding_id: designedResult.embedding_id,
        name: designName.trim(),
        description: designPrompt.trim().slice(0, 120),
      });
      const refreshed = await fetchVoices(true);
      setVoices(refreshed.voices || []);
      onSelectVoice({ id: saved.uid, name: saved.name, mood: testMood });
      setTab("audition");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save designed voice");
    } finally {
      setSavingDesign(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <audio ref={audioRef} preload="none" />

      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] rounded-3xl bg-[#0E1118] border border-white/[0.12] shadow-[0_32px_96px_rgba(0,0,0,0.85)] overflow-hidden flex flex-col"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] bg-[#121622] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center">
              <Volume2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Voice Lab &amp; Clone</h3>
              <p className="text-[11px] text-zinc-400">
                Audition Gradium narrators or clone a custom voice for {brandName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            aria-label="Close voice lab"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 3-Tab Switcher */}
        <div className="px-5 pt-3 pb-2 border-b border-white/[0.06] flex items-center gap-1.5 bg-[#0C0F16]">
          {[
            { id: "audition" as const, label: "Test & Pick Voice", icon: Volume2 },
            { id: "clone" as const, label: "Clone Voice", icon: Mic },
            { id: "design" as const, label: "Design Voice", icon: Sparkles },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  active
                    ? "bg-amber-400 text-zinc-950"
                    : "text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === "audition" && (
            <>
              {/* Live Brand Sample Line + Delivery Mood */}
              <div className="rounded-2xl bg-black/40 border border-white/[0.08] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Test Script (Played when you click ▶ on any voice)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono text-zinc-500">Delivery:</span>
                    <select
                      value={testMood}
                      onChange={(e) => setTestMood(e.target.value as MoodId)}
                      className="rounded-lg bg-zinc-900 border border-white/[0.1] px-2 py-0.5 text-[11px] text-white"
                    >
                      {MOODS.map((m) => (
                        <option key={m.id} value={m.id} className="bg-zinc-900">
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <input
                  value={testText}
                  onChange={(e) => setTestText(e.target.value)}
                  placeholder="Type any sentence to test how each narrator sounds..."
                  className="w-full rounded-xl bg-black/50 border border-white/[0.08] focus:border-amber-400/50 focus:outline-none px-3 py-2 text-xs text-zinc-100"
                />
              </div>

              {/* Search & Refresh */}
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 rounded-xl bg-black/40 border border-white/[0.08] px-3 py-1.5">
                  <Search className="w-3.5 h-3.5 text-zinc-500" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter voices by name, accent, or language..."
                    className="flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setLoadingVoices(true);
                    try {
                      const res = await fetchVoices(true);
                      setVoices(res.voices || []);
                    } finally {
                      setLoadingVoices(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-300 cursor-pointer"
                  title="Refresh voices"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingVoices ? "animate-spin text-amber-400" : ""}`} />
                </button>
              </div>

              {/* Voice Cards */}
              {loadingVoices && voices.length === 0 ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>Loading Gradium voice catalog...</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {filteredVoices.slice(0, 32).map((v) => {
                    const isSelected = v.uid === currentVoiceId;
                    const isPlaying = playingVoiceId === v.uid;
                    const isLoading = loadingPreviewId === v.uid;
                    const moodPreset = MOODS.find((m) => m.defaultVoiceId === v.uid);

                    return (
                      <div
                        key={v.uid}
                        className={`rounded-2xl p-3 border transition flex items-center justify-between gap-2.5 ${
                          isSelected
                            ? "bg-amber-400/[0.09] border-amber-400/45"
                            : "bg-black/35 border-white/[0.07] hover:border-white/[0.18]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => handlePlayPreview(v)}
                            disabled={isLoading}
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition cursor-pointer ${
                              isPlaying
                                ? "bg-amber-400 text-zinc-950"
                                : "bg-white/[0.07] hover:bg-amber-400/20 text-zinc-200 hover:text-amber-300"
                            }`}
                            aria-label={isPlaying ? `Stop ${v.name}` : `Play ${v.name}`}
                          >
                            {isLoading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : isPlaying ? (
                              <Square className="w-3 h-3 fill-current" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            )}
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-white truncate">{v.name}</span>
                              {moodPreset && (
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[9px] font-mono text-amber-300 shrink-0">
                                  {moodPreset.label}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {v.description || v.language || "Gradium Voice"}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            stopAudio();
                            onSelectVoice({
                              id: v.uid,
                              name: moodPreset ? `${v.name} · ${moodPreset.label}` : v.name,
                              mood: moodPreset?.id || testMood,
                            });
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 transition cursor-pointer ${
                            isSelected
                              ? "bg-amber-400 text-zinc-950"
                              : "bg-white/[0.06] hover:bg-white/[0.14] text-zinc-200"
                          }`}
                        >
                          {isSelected ? (
                            <span className="inline-flex items-center gap-1">
                              <Check className="w-3 h-3" /> Active
                            </span>
                          ) : (
                            "Use"
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === "clone" && (
            <div className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Clone a founder, host, or brand spokesperson voice directly via Gradium Instant Voice
                Cloning (10–25 seconds of clean speech works best).
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl bg-black/40 border border-white/[0.08] p-4 flex flex-col items-center justify-center gap-3 text-center">
                  <button
                    type="button"
                    onClick={recording ? stopRecording : startRecording}
                    className={`w-14 h-14 rounded-full flex items-center justify-center transition cursor-pointer ${
                      recording
                        ? "bg-rose-500 text-white animate-pulse"
                        : "bg-amber-400/15 border border-amber-400/40 text-amber-300 hover:bg-amber-400/25"
                    }`}
                  >
                    {recording ? <Square className="w-5 h-5 fill-current" /> : <Mic className="w-5 h-5" />}
                  </button>
                  <div>
                    <p className="text-xs font-bold text-white">
                      {recording ? `Recording · ${recordSecs}s` : "Record with Mic"}
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {recording ? "Click to stop capture" : "Speak naturally for 10–20s"}
                    </p>
                  </div>
                </div>

                <label className="rounded-2xl bg-black/40 border border-dashed border-white/[0.14] hover:border-amber-400/45 p-4 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer transition">
                  <Upload className="w-5 h-5 text-zinc-300" />
                  <div>
                    <p className="text-xs font-bold text-white">Upload Audio Sample</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5">WAV, MP3, M4A, or WebM</p>
                  </div>
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={handleUploadFile}
                    className="sr-only"
                  />
                </label>
              </div>

              {cloneFile && (
                <div className="rounded-xl bg-emerald-500/[0.08] border border-emerald-400/30 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-emerald-300 truncate">{cloneFile.filename}</span>
                    <button
                      type="button"
                      onClick={() => setCloneFile(null)}
                      className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                  <audio controls src={cloneFile.url} className="w-full h-8" />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <input
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value)}
                  placeholder="Voice name"
                  className="sm:col-span-2 rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2.5 text-white"
                />
                <select
                  value={cloneLang}
                  onChange={(e) => setCloneLang(e.target.value)}
                  className="rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2.5 text-white"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-zinc-900">
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={cloning || !cloneFile || !cloneName.trim()}
                onClick={handleClone}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs transition cursor-pointer disabled:opacity-45"
              >
                {cloning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
                <span>{cloning ? "Cloning Voice via Gradium..." : "Clone & Assign to Brand"}</span>
              </button>
            </div>
          )}

          {tab === "design" && (
            <div className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Describe the exact voice persona you want — Gradium Voice Design synthesizes a
                custom brand voice from text so you can preview and save it.
              </p>

              <textarea
                rows={3}
                value={designPrompt}
                onChange={(e) => setDesignPrompt(e.target.value)}
                placeholder="e.g. Crisp British female documentary narrator, slightly dry wit, warm studio mic..."
                className="w-full rounded-xl bg-black/45 border border-white/[0.1] px-3.5 py-2.5 text-xs text-white"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <input
                  value={designName}
                  onChange={(e) => setDesignName(e.target.value)}
                  placeholder="Save voice as..."
                  className="sm:col-span-2 rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2.5 text-white"
                />
                <select
                  value={designLang}
                  onChange={(e) => setDesignLang(e.target.value)}
                  className="rounded-xl bg-black/45 border border-white/[0.1] px-3 py-2.5 text-white"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-zinc-900">
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={designing || !designPrompt.trim()}
                onClick={handleDesign}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-white font-semibold text-xs transition cursor-pointer disabled:opacity-45"
              >
                {designing ? <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" /> : <Sparkles className="w-3.5 h-3.5 text-amber-400" />}
                <span>{designing ? "Synthesizing Custom Voice..." : "Generate Voice Preview"}</span>
              </button>

              {designedResult && (
                <div className="rounded-2xl bg-amber-400/[0.07] border border-amber-400/30 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-amber-200">
                      Preview Ready ({designedResult.duration_s.toFixed(1)}s)
                    </span>
                  </div>
                  <audio controls src={designedResult.audio_data_url} className="w-full h-9" />
                  <button
                    type="button"
                    disabled={savingDesign || !designName.trim()}
                    onClick={handlePromoteDesign}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs cursor-pointer disabled:opacity-45"
                  >
                    {savingDesign ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>{savingDesign ? "Saving Voice..." : "Save & Assign to Brand"}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
