import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@fontsource/unbounded/600.css";
import "@fontsource/unbounded/800.css";
import "@fontsource/figtree/500.css";
import "@fontsource/figtree/600.css";
import "@fontsource/figtree/700.css";
import "@fontsource/figtree/800.css";

import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
