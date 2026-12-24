import { Link } from "react-router-dom";

import { AppShell } from "../components/AppShell";

export function NotFound() {
  return (
    <AppShell narrow>
      <section className="hl-lost-wrap" aria-labelledby="lost-heading">
        <div className="hl-lost-stage" aria-hidden="true">
          <svg
            className="hl-lost-svg"
            viewBox="0 0 360 190"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Glowing path & direction arrow */}
            <path
              className="hl-lost-path"
              d="M28 164 Q165 154 328 158"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="6 6"
            />
            <g className="hl-lost-arrow">
              <path
                d="M294 128 L334 128 M322 117 L334 128 L322 139"
                stroke="currentColor"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>

            {/* Walking pair: Adult + Baby holding hands */}
            <g className="hl-walk-pair">
              {/* Adult figure */}
              <g className="hl-walk-adult">
                <circle cx="132" cy="48" r="13" fill="currentColor" />
                <path
                  d="M132 63 L132 112"
                  stroke="currentColor"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                />
                {/* Adult back/pointing arm */}
                <path
                  className="hl-arm-point"
                  d="M132 74 L154 64"
                  stroke="currentColor"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                {/* Adult legs */}
                <path
                  className="hl-leg-a"
                  d="M132 112 L118 154"
                  stroke="currentColor"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                />
                <path
                  className="hl-leg-b"
                  d="M132 112 L145 154"
                  stroke="currentColor"
                  strokeWidth="5.5"
                  strokeLinecap="round"
                />
              </g>

              {/* Joined hands (adult hand -> baby hand) */}
              <path
                className="hl-joined-hands"
                d="M134 78 Q154 96 174 106"
                stroke="currentColor"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <circle className="hl-hand-glow" cx="156" cy="94" r="4.5" fill="currentColor" />

              {/* Baby / Toddler figure */}
              <g className="hl-walk-baby">
                <circle cx="188" cy="88" r="9.5" fill="currentColor" />
                <path
                  d="M188 99 L188 128"
                  stroke="currentColor"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                {/* Baby free arm */}
                <path
                  className="hl-baby-arm"
                  d="M188 106 L202 114"
                  stroke="currentColor"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                />
                {/* Baby legs */}
                <path
                  className="hl-baby-leg-a"
                  d="M188 128 L179 154"
                  stroke="currentColor"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <path
                  className="hl-baby-leg-b"
                  d="M188 128 L197 154"
                  stroke="currentColor"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
              </g>
            </g>
          </svg>
        </div>

        <p className="hl-eyebrow">Off the setlist</p>
        <h1 id="lost-heading" className="hl-title">
          You seem to be lost
        </h1>
        <p className="hl-muted-text hl-lost-copy">
          This page isn&apos;t on the floor. Let us guide you right back to the music.
        </p>

        <div className="hl-inline-row hl-lost-actions">
          <Link to="/" className="hl-primary-btn">
            Take me home
          </Link>
          <Link to="/library" className="hl-secondary-btn">
            Browse Library
          </Link>
          <Link to="/sets" className="hl-ghost-btn">
            My sets
          </Link>
        </div>
      </section>
    </AppShell>
  );
}
