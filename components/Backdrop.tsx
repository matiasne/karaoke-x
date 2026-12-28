// Animated studio lighting behind every page: a breathing red wash, two sweeping
// spotlights, a rolling floor grid and a few rising sparks. Styled in globals.css.

// Spread out by hand so the server and the browser render the same markup.
const SPARKS = [
  { left: "4%", duration: "19s", delay: "-3s" },
  { left: "13%", duration: "14s", delay: "-11s" },
  { left: "22%", duration: "22s", delay: "-7s" },
  { left: "31%", duration: "16s", delay: "-1s" },
  { left: "40%", duration: "25s", delay: "-15s" },
  { left: "49%", duration: "15s", delay: "-6s" },
  { left: "58%", duration: "21s", delay: "-13s" },
  { left: "67%", duration: "17s", delay: "-4s" },
  { left: "76%", duration: "24s", delay: "-18s" },
  { left: "85%", duration: "13s", delay: "-9s" },
  { left: "93%", duration: "20s", delay: "-2s" },
];

export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="backdrop-wash" />
      <div className="backdrop-floor">
        <div />
      </div>
      <div className="backdrop-beam backdrop-beam-l" />
      <div className="backdrop-beam backdrop-beam-r" />
      <div className="backdrop-sparks">
        {SPARKS.map((s) => (
          <i key={s.left} style={{ left: s.left, animationDuration: s.duration, animationDelay: s.delay }} />
        ))}
      </div>
    </div>
  );
}
