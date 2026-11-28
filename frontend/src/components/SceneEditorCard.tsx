"use client";

import React, { useState } from "react";
import { X, RefreshCw, Loader2 } from "lucide-react";
import {
  AnimationStyle,
  ReelProject,
  Scene,
  VisualType,
  regenerateSceneApi,
} from "../lib/api";

interface SceneTweakerModalProps {
  reelId: string;
  scene: Scene | null;
  onClose: () => void;
  onUpdated: (reel: ReelProject) => void;
}

export default function SceneTweakerModal({
  reelId,
  scene,
  onClose,
  onUpdated,
}: SceneTweakerModalProps) {
  const [headline, setHeadline] = useState(scene?.headline || "");
  const [narration, setNarration] = useState(scene?.narration || "");
  const [prompt, setPrompt] = useState(scene?.espresso_prompt || "");
  const [visualType, setVisualType] = useState<VisualType>(
    scene?.visual_type || "drawing"
  );
  const [animation, setAnimation] = useState<AnimationStyle>(
    scene?.animation || "zoom_in"
  );
  const [photo, setPhoto] = useState(Boolean(scene?.espresso_photo));
  const [statCallout, setStatCallout] = useState(scene?.stat_callout || "");
  const [voicePace, setVoicePace] = useState<number>(scene?.voice_pace ?? -0.8);
  const [voiceEnergy, setVoiceEnergy] = useState<number>(
    scene?.voice_energy ?? 0.88
  );
  const [saving, setSaving] = useState(false);

  if (!scene) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await regenerateSceneApi(reelId, scene.index, {
        headline,
        narration,
        espresso_prompt: prompt,
        visual_type: visualType,
        animation,
        espresso_photo: photo,
        stat_callout: statCallout,
        voice_pace: voicePace,
        voice_energy: voiceEnergy,
      });
      onUpdated(updated);
      onClose();
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#111216] border border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.07]">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-amber-400">
              0{scene.index + 1}
            </span>
            <h3 className="text-sm font-medium text-white">Edit Beat</h3>
            {scene.voice_direction && (
              <span className="text-[10px] font-mono text-zinc-500">
                · {scene.voice_direction}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-zinc-500 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="block text-[10px] font-mono uppercase text-zinc-500 mb-1">
                Headline
              </label>
              <input
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono uppercase text-zinc-500 mb-1">
                Stat Pill
              </label>
              <input
                value={statCallout}
                onChange={(e) => setStatCallout(e.target.value)}
                placeholder="2.4x"
                className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-zinc-500 mb-1">
              Voiceover
            </label>
            <textarea
              rows={2}
              value={narration}
              onChange={(e) => setNarration(e.target.value)}
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[10px] font-mono uppercase text-zinc-500 mb-1">
              F13 Espresso Prompt
            </label>
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-xl bg-black/50 border border-white/[0.1] px-3 py-2 text-xs font-mono text-white focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <select
              value={visualType}
              onChange={(e) => setVisualType(e.target.value as VisualType)}
              className="rounded-xl bg-black/50 border border-white/[0.1] px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="drawing">Drawing</option>
              <option value="chart">Chart</option>
              <option value="map">Map</option>
              <option value="diagram">Diagram</option>
            </select>

            <select
              value={animation}
              onChange={(e) => setAnimation(e.target.value as AnimationStyle)}
              className="rounded-xl bg-black/50 border border-white/[0.1] px-2.5 py-1.5 text-xs text-zinc-200"
            >
              <option value="photo_morph">Photo Morph</option>
              <option value="draw_reveal">Draw Reveal</option>
              <option value="zoom_in">Zoom</option>
              <option value="pan_drift">Pan</option>
              <option value="pop_in">Pop</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-zinc-400 cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={photo}
                onChange={(e) => setPhoto(e.target.checked)}
                className="accent-amber-400"
              />
              Photo
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="flex justify-between text-[10px] font-mono text-zinc-500 mb-1">
                <span>PACE</span>
                <span className="text-amber-300">{voicePace.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={-2.5}
                max={1.5}
                step={0.1}
                value={voicePace}
                onChange={(e) => setVoicePace(parseFloat(e.target.value))}
                className="w-full accent-amber-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-[10px] font-mono text-zinc-500 mb-1">
                <span>ENERGY</span>
                <span className="text-amber-300">{voiceEnergy.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={1.25}
                step={0.05}
                value={voiceEnergy}
                onChange={(e) => setVoiceEnergy(parseFloat(e.target.value))}
                className="w-full accent-amber-400"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-3 py-2 rounded-xl text-xs text-zinc-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-xs transition disabled:opacity-40 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Rendering
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" /> Regenerate
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
