import type { CSSProperties } from "react";
import { DIGITAL_CLUB_LOGO_HEIGHT, DIGITAL_CLUB_LOGO_TRANSPARENT, DIGITAL_CLUB_LOGO_WIDTH } from "../brand";

export const AUTH_INTRO_TOTAL_MS = 3750;
export const AUTH_INTRO_STORAGE_KEY = "kiut-ctf-auth-intro-seen";

type TracePath = {
  d: string;
  tone: "green" | "blue";
  drawDelay: number;
  retractDelay: number;
};

const TRACE_PATHS: TracePath[] = [
  { d: "M -30 150 H 170 L 230 210 H 410 L 470 270 H 548", tone: "green", drawDelay: 0, retractDelay: 0 },
  { d: "M -30 430 H 120 V 300 H 260 L 310 250 H 430 L 480 300 V 360 H 548", tone: "blue", drawDelay: 110, retractDelay: 90 },
  { d: "M -30 760 H 220 V 640 H 460 L 548 552", tone: "green", drawDelay: 60, retractDelay: 40 },
  { d: "M 1470 160 H 1240 L 1170 230 H 990 L 940 280 H 892", tone: "blue", drawDelay: 45, retractDelay: 30 },
  { d: "M 1470 470 H 1300 V 370 H 1120 L 1060 310 H 990 L 950 350 H 892", tone: "green", drawDelay: 170, retractDelay: 125 },
  { d: "M 1470 790 H 1210 V 660 H 1000 L 892 552", tone: "blue", drawDelay: 90, retractDelay: 75 },
  { d: "M 330 -30 V 90 H 460 L 530 160 V 270 H 620", tone: "green", drawDelay: 130, retractDelay: 105 },
  { d: "M 1110 -30 V 110 H 980 L 892 198 V 270", tone: "blue", drawDelay: 200, retractDelay: 140 },
  { d: "M 400 930 V 780 H 530 L 620 690 V 590", tone: "green", drawDelay: 80, retractDelay: 65 },
  { d: "M 1120 930 V 800 H 990 L 892 702 V 590", tone: "blue", drawDelay: 150, retractDelay: 115 },
  { d: "M 720 -30 V 60 H 780 V 150 H 820 V 270", tone: "green", drawDelay: 230, retractDelay: 150 },
];

const NODES: Array<{ x: number; y: number; tone: "green" | "blue"; delay: number }> = [
  { x: 170, y: 150, tone: "green", delay: 760 },
  { x: 410, y: 210, tone: "green", delay: 920 },
  { x: 548, y: 270, tone: "green", delay: 1020 },
  { x: 310, y: 250, tone: "blue", delay: 860 },
  { x: 480, y: 300, tone: "blue", delay: 980 },
  { x: 548, y: 360, tone: "blue", delay: 1040 },
  { x: 460, y: 640, tone: "green", delay: 880 },
  { x: 548, y: 552, tone: "green", delay: 1060 },
  { x: 1170, y: 230, tone: "blue", delay: 800 },
  { x: 940, y: 280, tone: "blue", delay: 960 },
  { x: 892, y: 280, tone: "blue", delay: 1020 },
  { x: 1060, y: 310, tone: "green", delay: 900 },
  { x: 950, y: 350, tone: "green", delay: 1000 },
  { x: 892, y: 350, tone: "green", delay: 1060 },
  { x: 1000, y: 660, tone: "blue", delay: 940 },
  { x: 892, y: 552, tone: "blue", delay: 1080 },
  { x: 530, y: 160, tone: "green", delay: 820 },
  { x: 620, y: 270, tone: "green", delay: 1000 },
  { x: 980, y: 110, tone: "blue", delay: 780 },
  { x: 892, y: 198, tone: "blue", delay: 960 },
  { x: 620, y: 690, tone: "green", delay: 900 },
  { x: 620, y: 590, tone: "green", delay: 1060 },
  { x: 990, y: 800, tone: "blue", delay: 860 },
  { x: 892, y: 702, tone: "blue", delay: 1020 },
  { x: 780, y: 60, tone: "green", delay: 800 },
  { x: 820, y: 270, tone: "green", delay: 1050 },
];

function cssVars(vars: Record<string, string>): CSSProperties {
  return vars as CSSProperties;
}

export default function AuthIntro() {
  return (
    <div className="ctf-auth-intro" role="presentation" aria-hidden="true">
      <div className="ctf-auth-intro-panel">
        <span className="ctf-auth-intro-grid" />
        <svg
          className="ctf-auth-intro-circuit"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          focusable="false"
        >
          <g className="ctf-auth-intro-shapes">
            <circle
              className="ctf-auth-intro-shape"
              cx="720"
              cy="430"
              r="190"
              pathLength={1}
              stroke="#13A9E3"
              style={cssVars({ "--draw-delay": "120ms" })}
            />
            <rect
              className="ctf-auth-intro-shape"
              x="548"
              y="270"
              width="344"
              height="320"
              rx="34"
              pathLength={1}
              stroke="#06AC6A"
              style={cssVars({ "--draw-delay": "40ms" })}
            />
            <circle
              className="ctf-auth-intro-shape ctf-auth-intro-shape-inner"
              cx="720"
              cy="430"
              r="122"
              pathLength={1}
              stroke="#06AC6A"
              style={cssVars({ "--draw-delay": "220ms" })}
            />
            <rect
              className="ctf-auth-intro-shape ctf-auth-intro-shape-inner"
              x="618"
              y="340"
              width="204"
              height="180"
              rx="20"
              pathLength={1}
              stroke="#13A9E3"
              style={cssVars({ "--draw-delay": "180ms" })}
            />
          </g>

          <g fill="none" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            {TRACE_PATHS.map((item) => (
              <path
                key={item.d}
                className={`ctf-auth-intro-line is-${item.tone}`}
                d={item.d}
                pathLength={1}
                stroke={item.tone === "green" ? "#06AC6A" : "#13A9E3"}
                style={cssVars({
                  "--draw-delay": `${item.drawDelay}ms`,
                  "--retract-delay": `${1420 + item.retractDelay}ms`,
                })}
              />
            ))}
          </g>

          <g className="ctf-auth-intro-nodes">
            {NODES.map((node) => (
              <g key={`${node.x}-${node.y}`} transform={`translate(${node.x} ${node.y})`}>
                <g
                  className={`ctf-auth-intro-node is-${node.tone}`}
                  style={cssVars({
                    "--node-delay": `${node.delay}ms`,
                    "--node-out-delay": `${1320 + Math.round((node.delay - 760) * 0.9)}ms`,
                  })}
                >
                  <circle r="4.6" fill="#041b17" stroke={node.tone === "green" ? "#06AC6A" : "#13A9E3"} strokeWidth="1.6" />
                  <circle r="1.7" fill="#eafff7" />
                </g>
              </g>
            ))}
          </g>
        </svg>

        <div className="ctf-auth-intro-logo">
          <img
            src={DIGITAL_CLUB_LOGO_TRANSPARENT}
            alt=""
            width={DIGITAL_CLUB_LOGO_WIDTH}
            height={DIGITAL_CLUB_LOGO_HEIGHT}
            draggable={false}
          />
        </div>
      </div>
    </div>
  );
}
