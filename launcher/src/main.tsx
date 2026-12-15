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

// each of the four windows loads only its own screen: the overlay, the card and the tooltip do not parse the main window's code
const Root = lazy(() => (isOverlay ? import("./ui/Overlay").then((m) => ({ default: m.Overlay }))
  : isCard ? import("./ui/CardWindow").then((m) => ({ default: m.CardWindow }))
  : isTip ? import("./ui/TipWindow").then((m) => ({ default: m.TipWindow }))
  : import("./ui/App")));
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
