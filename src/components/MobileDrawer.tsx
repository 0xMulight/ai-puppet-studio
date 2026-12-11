import React, { useState } from 'react';
import { ChevronDown, Layers, Sliders, Smile, Sparkles, Wind } from 'lucide-react';
import {
  ACTION_PRESETS,
  MOOD_PRESETS,
  type ActionId,
  type MoodId,
  type RigLayerSpec,
  type RigPose,
  type SimulationSettings,
} from '../core/rigTypes';
import { StudioSlider } from './StudioSlider';

type MobileSheet = 'none' | 'mood' | 'action' | 'params' | 'physics' | 'layers';

interface MobileDrawerProps {
  activeMood: MoodId;
  activeAction: ActionId;
  poseView: RigPose;
  simSettings: SimulationSettings;
  layers: RigLayerSpec[];
  layerVisibility: Record<string, boolean>;
  onSelectMood: (id: MoodId) => void;
  onTriggerAction: (id: ActionId) => void;
  onPoseSlider: (key: keyof RigPose, val: number) => void;
  onSimChange: (updater: (prev: SimulationSettings) => SimulationSettings) => void;
  onToggleLayer: (id: string, checked: boolean) => void;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({
  activeMood,
  activeAction,
  poseView,
  simSettings,
  layers,
  layerVisibility,
  onSelectMood,
  onTriggerAction,
  onPoseSlider,
  onSimChange,
  onToggleLayer,
}) => {
  const [sheet, setSheet] = useState<MobileSheet>('none');

  const toggle = (target: MobileSheet) => {
    setSheet((cur) => (cur === target ? 'none' : target));
  };

  return (
    <div className="sm:hidden fixed inset-x-2 bottom-14 z-30 flex flex-col gap-1.5 pointer-events-none">
      {sheet !== 'none' && (
        <div className="pointer-events-auto glass-panel rounded-2xl p-3 max-h-[38dvh] studio-scroll">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold text-purple-300">快捷控制面板</span>
            <button
              type="button"
              onClick={() => setSheet('none')}
              className="p-1 rounded-lg hover:bg-white/10 text-[var(--text-secondary)] cursor-pointer"
              aria-label="收起面板"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>

          {sheet === 'mood' && (
            <div className="grid grid-cols-3 gap-1.5">
              {MOOD_PRESETS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMood(m.id)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                    activeMood === m.id
                      ? 'bg-gradient-to-r from-pink-500 to-fuchsia-500 text-white'
                      : 'bg-white/6 text-[var(--text-secondary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}

          {sheet === 'action' && (
            <div className="grid grid-cols-3 gap-1.5">
              {ACTION_PRESETS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onTriggerAction(a.id)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                    activeAction === a.id
                      ? 'bg-cyan-500/30 text-cyan-200 border border-cyan-400/40'
                      : 'bg-white/6 text-[var(--text-secondary)]'
                  }`}
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}

          {sheet === 'params' && (
            <div className="grid grid-cols-1 gap-y-1">
              <StudioSlider label="头 X (左右)" value={poseView.headYaw} min={-35} max={35} unit="°" onChange={(v) => onPoseSlider('headYaw', v)} />
              <StudioSlider label="头 Y (上下)" value={poseView.headPitch} min={-30} max={30} unit="°" onChange={(v) => onPoseSlider('headPitch', v)} />
              <StudioSlider label="右大臂抬起" value={poseView.armRightAngle} min={-45} max={105} unit="°" tone="purple" onChange={(v) => onPoseSlider('armRightAngle', v)} />
              <StudioSlider label="右小臂肘弯" value={poseView.armRightElbow} min={-65} max={115} unit="°" tone="purple" onChange={(v) => onPoseSlider('armRightElbow', v)} />
              <StudioSlider label="左大臂抬起" value={poseView.armLeftAngle} min={-45} max={105} unit="°" tone="purple" onChange={(v) => onPoseSlider('armLeftAngle', v)} />
              <StudioSlider label="右腿迈步" value={poseView.legRightHip} min={-35} max={45} unit="°" tone="purple" onChange={(v) => onPoseSlider('legRightHip', v)} />
            </div>
          )}

          {sheet === 'physics' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
              <StudioSlider label="紫发晃动强度" value={simSettings.hairGain} min={0} max={2} defaultValue={1} tone="purple" onChange={(v) => onSimChange((c) => ({ ...c, hairGain: v }))} />
              <StudioSlider label="环境风力" value={simSettings.windForce} min={-1} max={1} defaultValue={0} tone="cyan" onChange={(v) => onSimChange((c) => ({ ...c, windForce: v }))} />
            </div>
          )}

          {sheet === 'layers' && (
            <div className="grid grid-cols-2 gap-1">
              {layers.map((p) => {
                const checked = layerVisibility[p.id] !== false;
                return (
                  <label key={p.id} className="flex items-center gap-1.5 text-xs py-1 px-1.5 rounded-lg bg-white/4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => onToggleLayer(p.id, e.target.checked)}
                      className="accent-pink-500"
                    />
                    <span className="truncate">{p.label}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Compact Dock Bar (<1024px) */}
      <div className="pointer-events-auto glass-panel rounded-2xl p-1 flex items-center justify-around">
        {(
          [
            { id: 'mood', label: '表情', icon: Smile },
            { id: 'action', label: '动作', icon: Sparkles },
            { id: 'params', label: '参数', icon: Sliders },
            { id: 'physics', label: '物理', icon: Wind },
            { id: 'layers', label: '图层', icon: Layers },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => toggle(id)}
            className={`flex-1 py-1.5 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
              sheet === id ? 'bg-purple-500 text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};
