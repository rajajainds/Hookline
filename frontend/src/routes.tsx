import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";

import { Home } from "./screens/Home";

const Admin = lazy(() => import("./screens/Admin").then((m) => ({ default: m.Admin })));
const EndScreen = lazy(() => import("./screens/EndScreen").then((m) => ({ default: m.EndScreen })));
const Library = lazy(() => import("./screens/Library").then((m) => ({ default: m.Library })));
const Live = lazy(() => import("./screens/Live").then((m) => ({ default: m.Live })));
const MySets = lazy(() => import("./screens/MySets").then((m) => ({ default: m.MySets })));
const NotFound = lazy(() => import("./screens/NotFound").then((m) => ({ default: m.NotFound })));

function ScrollToTopOnNavigate() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [pathname]);
  return null;
}

export function AppRoutes() {
  return (
    <BrowserRouter>
      <ScrollToTopOnNavigate />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/library" element={<Library />} />
          <Route path="/jainraja" element={<Admin />} />
          <Route path="/live" element={<Live />} />
          <Route path="/end/:sessionId" element={<EndScreen />} />
          <Route path="/sets" element={<MySets />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
