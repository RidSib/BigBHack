"use client";

import React, { useRef, useState } from "react";
import {
  X,
  Sparkles,
  Mic,
  Square,
  Upload,
  Loader2,
  Check,
  Volume2,
} from "lucide-react";
import { cloneVoiceApi, designVoiceApi, promoteVoiceApi } from "../lib/api";

interface VoiceDesignerModalProps {
  open: boolean;
  language: string;
  onClose: () => void;
  onVoiceCreated: (voiceUid: string) => void;
}

const VOICE_PROMPT_PRESETS = [
  {
    label: "Viral Tech Founder",
    prompt:
      "Charismatic, high-energy young tech founder with crisp diction, urgent punchy rhythm, and confident studio delivery.",
  },
  {
    label: "Johnny Harris Doc",
    prompt:
      "Deep, warm cinematic documentary storyteller with intriguing pauses, lean-in intensity, and magnetic authority.",
  },
  {
    label: "Savage Roaster",
    prompt:
      "Sharp, fast-talking witty narrator with playful sarcasm, expressive pitch swings, and punchy comedic timing.",
  },
];

export default function VoiceDesignerModal({
  open,
  language,
  onClose,
  onVoiceCreated,
}: VoiceDesignerModalProps) {
  const [tab, setTab] = useState<"design" | "clone">("design");
  const [prompt, setPrompt] = useState(VOICE_PROMPT_PRESETS[0].prompt);
  const [previewText, setPreviewText] = useState(
    "Stop scrolling. Everything you thought about this is dead wrong—and here is the proof."
  );
  const [voiceName, setVoiceName] = useState("My Viral Narrator");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{
    embedding_id: string;
    audio_data_url: string;
    duration_s: number;
  } | null>(null);

  // Cloning state
  const [recording, setRecording] = useState(false);
  const [cloneAudioB64, setCloneAudioB64] = useState<string | null>(null);
  const [cloneFilename, setCloneFilename] = useState("recording.webm");
  const [clonePreviewUrl, setClonePreviewUrl] = useState<string | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  if (!open) return null;

  const handleDesign = async () => {
    setError(null);
    setLoading(true);
    setDraft(null);
    try {
      const res = await designVoiceApi({
        prompt,
        language,
        preview_text: previewText,
      });
      setDraft(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Voice design failed");
    } finally {
      setLoading(false);
    }
  };

  const handlePromote = async () => {
    if (!draft) return;
    setError(null);
    setSaving(true);
    try {
      const res = await promoteVoiceApi({
        embedding_id: draft.embedding_id,
        name: voiceName.trim() || "Custom Voice",
        description: prompt.slice(0, 120),
      });
      if (res.uid) {
        onVoiceCreated(res.uid);
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save voice");
    } finally {
      setSaving(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (evt) => {
        if (evt.data.size > 0) chunksRef.current.push(evt.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        setClonePreviewUrl(URL.createObjectURL(blob));
        setCloneFilename("mic-recording.webm");
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || "");
          const b64 = dataUrl.split(",")[1] || "";
          setCloneAudioB64(b64);
        };
        reader.readAsDataURL(blob);
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Microphone access denied");
    }
  };

  const stopRecording = () => {
    mediaRecRef.current?.stop();
    setRecording(false);
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setCloneFilename(file.name);
    setClonePreviewUrl(URL.createObjectURL(file));
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || "");
      setCloneAudioB64(dataUrl.split(",")[1] || "");
    };
    reader.readAsDataURL(file);
  };

  const handleCloneSubmit = async () => {
    if (!cloneAudioB64) return;
    setError(null);
    setSaving(true);
    try {
      const res = await cloneVoiceApi({
        audio_b64: cloneAudioB64,
        filename: cloneFilename,
        language,
        name: voiceName.trim() || "Cloned Voice",
      });
      if (res.uid) {
        onVoiceCreated(res.uid);
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cloning failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-3xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-400 text-zinc-950 flex items-center justify-center">
              <Mic className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                Gradium Custom Voice Studio
              </h3>
              <p className="text-[11px] text-zinc-400">
                Design a brand-new narrator from text or clone your own voice
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-4 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setTab("design");
              setError(null);
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              tab === "design"
                ? "bg-amber-400 text-zinc-950"
                : "bg-zinc-950 text-zinc-400 hover:text-white border border-zinc-800"
            }`}
          >
            ✨ Design Voice from Prompt
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("clone");
              setError(null);
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              tab === "clone"
                ? "bg-amber-400 text-zinc-950"
                : "bg-zinc-950 text-zinc-400 hover:text-white border border-zinc-800"
            }`}
          >
            🎙 Instant Voice Clone
          </button>
        </div>

        <div className="p-5 space-y-4">
          {tab === "design" ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {VOICE_PROMPT_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setPrompt(p.prompt)}
                    className="px-2.5 py-1 rounded-full bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                  Describe the Voice Persona
                </label>
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                  Audition Line
                </label>
                <input
                  value={previewText}
                  onChange={(e) => setPreviewText(e.target.value)}
                  className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleDesign}
                disabled={loading || !prompt.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-100 hover:bg-white text-zinc-950 font-bold text-xs py-2.5 transition disabled:opacity-40 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Generating Voice Draft...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" /> Generate & Audition Voice
                  </>
                )}
              </button>

              {draft && (
                <div className="rounded-2xl bg-zinc-950 border border-amber-400/40 p-3.5 space-y-3">
                  <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
                    <Volume2 className="w-4 h-4" /> Audition Preview ({draft.duration_s}s)
                  </div>
                  <audio controls src={draft.audio_data_url} className="w-full h-9" />
                  <div className="flex gap-2">
                    <input
                      value={voiceName}
                      onChange={(e) => setVoiceName(e.target.value)}
                      placeholder="Voice name"
                      className="flex-1 rounded-xl bg-zinc-900 border border-zinc-700 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handlePromote}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs px-4 py-2 transition disabled:opacity-40 cursor-pointer"
                    >
                      {saving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                      Save & Use
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div>
                <label className="block text-[11px] font-mono uppercase text-zinc-400 mb-1">
                  Voice Name
                </label>
                <input
                  value={voiceName}
                  onChange={(e) => setVoiceName(e.target.value)}
                  placeholder="e.g. Founder Voice"
                  className="w-full rounded-xl bg-zinc-950 border border-zinc-700 px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={recording ? stopRecording : startRecording}
                  className={`flex flex-col items-center justify-center gap-2 rounded-2xl border p-4 text-xs font-semibold transition cursor-pointer ${
                    recording
                      ? "bg-rose-500/20 border-rose-500 text-rose-300 animate-pulse"
                      : "bg-zinc-950 border-zinc-800 hover:border-zinc-600 text-zinc-200"
                  }`}
                >
                  {recording ? (
                    <>
                      <Square className="w-5 h-5 fill-current" /> Stop Recording
                    </>
                  ) : (
                    <>
                      <Mic className="w-5 h-5 text-amber-400" /> Record 10s Sample
                    </>
                  )}
                </button>

                <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border bg-zinc-950 border-zinc-800 hover:border-zinc-600 p-4 text-xs font-semibold text-zinc-200 cursor-pointer">
                  <Upload className="w-5 h-5 text-amber-400" />
                  Upload Audio Clip
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                </label>
              </div>

              {clonePreviewUrl && (
                <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-3 space-y-2">
                  <p className="text-[11px] font-mono text-zinc-400 truncate">
                    Sample ready: {cloneFilename}
                  </p>
                  <audio controls src={clonePreviewUrl} className="w-full h-9" />
                  <button
                    type="button"
                    onClick={handleCloneSubmit}
                    disabled={saving || !cloneAudioB64}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-bold text-xs py-2.5 transition disabled:opacity-40 cursor-pointer"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Cloning into Gradium...
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" /> Clone & Use This Voice
                      </>
                    )}
                  </button>
                </div>
              )}
            </>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
