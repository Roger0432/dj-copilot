import { memo, useId } from "react";

const colors = [
  ["#211043", "#fe437a", "#ff9c52", "#ffe990", "#190d36"],
  ["#300e46", "#9650fa", "#e998ff", "#ffe8d9", "#1a0d39"],
  ["#032641", "#0093ab", "#4ffdea", "#ecfff6", "#072032"],
  ["#862026", "#ff582c", "#ffc641", "#ffedb9", "#4f1522"],
  ["#121145", "#304be0", "#73a3ff", "#e1eaff", "#110f31"],
  ["#123331", "#42a995", "#d0f773", "#fff9bd", "#0d2f30"],
];
export const Cover = memo(function Cover({ index }: { index: number }) {
  const id = useId().replaceAll(":", "");
  const [sky, haze, light, sun, ink] = colors[index % colors.length];
  const random = (x: number) => Math.sin(x * 77.39 + index) * 0.5 + 0.5;
  const hills = (n: number) =>
    Array.from({ length: 161 }, (_, x) => {
      const y =
        95 +
        n * 9 -
        Math.abs(x - 80) * (0.29 + n * 0.045) +
        7 * Math.sin(x * 0.076 + 4 * n + index) +
        3 * Math.sin(x * 0.28 + n) +
        random(x + n) * 4;
      return x + "," + y;
    }).join(" ");
  return (
    <svg className="cover" viewBox="0 0 160 160" aria-hidden="true">
      <defs>
        <linearGradient id={id + "sky"} x2="0" y2="1">
          <stop stopColor={sky} />
          <stop offset=".42" stopColor={haze} />
          <stop offset=".67" stopColor={light} />
          <stop offset="1" stopColor={ink} />
        </linearGradient>
        <linearGradient id={id + "sun"} x2="0" y2="1">
          <stop stopColor={sun} />
          <stop offset="1" stopColor={light} />
        </linearGradient>
        <filter id={id + "grain"}>
          <feTurbulence
            baseFrequency=".7"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
      </defs>
      <path fill={"url(#" + id + "sky)"} d="M0 0H160V160H0Z" />
      {Array.from({ length: 80 }, (_, i) => (
        <circle
          key={i}
          cx={random(i) * 160}
          cy={random(i + 200) * 65}
          r={random(i + 20) * 0.65}
          fill="white"
          opacity=".66"
        />
      ))}
      <circle cx="80" cy="73" r="44" fill={light} opacity=".16" />
      <circle cx="80" cy="73" r="37" fill={"url(#" + id + "sun)"} />
      {Array.from({ length: 8 }, (_, i) => (
        <rect
          key={i}
          x="40"
          width="80"
          height={0.45 + i * 0.29}
          y={71 + i * 4.6}
          fill={haze}
        />
      ))}
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <polygon
          key={n}
          points={"0,160 " + hills(n) + " 160,160"}
          fill={ink}
          opacity={0.24 + n * 0.15}
        />
      ))}
      <path d="M77 115L15 160H146L83 115Z" fill={sky} />
      {[0, 1].map((n) => (
        <path
          key={n}
          d={n ? "M82 115L138 160H144Z" : "M78 115L21 160H16Z"}
          fill={haze}
        />
      ))}
      {[0, 1, 2, 3].map((n) => (
        <rect
          key={n}
          x={79.7 - n * 0.32}
          width={0.6 + n * 0.64}
          height={1 + n * n}
          y={117 + n * n * 3}
          fill={light}
        />
      ))}
      <rect
        width="160"
        height="160"
        filter={"url(#" + id + "grain)"}
        opacity=".13"
      />
    </svg>
  );
});
