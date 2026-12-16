import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import { LazyMotion, MotionConfig } from "motion/react";
import { isOverlay } from "./ui/overlayWindow";
import { isCard } from "./ui/cardLink";
import { isTip } from "./ui/tipLink";
import "./ui/theme.css";
import "./ui/app.css";
import "./ui/schedule/schedule.css";
import "./ui/kit.css";

// each of the four windows loads only its own screen: the overlay, the card and the tooltip do not parse the main window's code.
// One lazy() per window: Vite gives each import() its own list of styles to load, and one import() chosen inside
// another call got the main window's list only, so the tooltip window came without its own styles (a card as wide as the screen).
const Root = isOverlay ? lazy(() => import("./ui/Overlay").then((m) => ({ default: m.Overlay })))
  : isCard ? lazy(() => import("./ui/CardWindow").then((m) => ({ default: m.CardWindow })))
  : isTip ? lazy(() => import("./ui/TipWindow").then((m) => ({ default: m.TipWindow })))
  : lazy(() => import("./ui/App"));
// Motion's animation features come in their own piece, after the first paint
const features = () => import("./ui/motionFeatures").then((m) => m.default);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {/* Motion: loaded features once for the window; it follows the system «reduce motion» setting */}
    <LazyMotion features={features} strict>
      <MotionConfig reducedMotion="user">
        <Suspense fallback={null}><Root /></Suspense>
      </MotionConfig>
    </LazyMotion>
  </React.StrictMode>,
);
