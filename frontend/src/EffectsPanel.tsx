import { SlidersHorizontal, RotateCcw } from "lucide-react";
import { neutral, type Effects } from "./effects";
const knobs = [
  ["filter", "Filtre", -100, 100],
  ["bass", "Greus", -18, 6],
  ["echo", "Eco", 0, 100],
  ["pulse", "Pols", 0, 100],
] as const;
export function EffectsPanel({
  value,
  change,
}: {
  value: Effects;
  change: (v: Effects) => void;
}) {
  return (
    <section className="fx">
      <div className="row">
        <h2>
          <SlidersHorizontal />
          Efectes
        </h2>
        <button onClick={() => change(neutral)}>
          <RotateCcw size={14} /> Reinicia
        </button>
      </div>
      <div className="knobs">
        {knobs.map(([key, title, min, max]) => (
          <label key={key}>
            {title}
            <output>
              {value[key]}
              {key === "bass" ? " dB" : "%"}
            </output>
            <input
              type="range"
              min={min}
              max={max}
              aria-label={title}
              value={value[key]}
              onChange={(e) => change({ ...value, [key]: +e.target.value })}
              onDoubleClick={() => change({ ...value, [key]: 0 })}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
