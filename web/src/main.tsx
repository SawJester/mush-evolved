import { CSPProvider } from "@base-ui/react/csp-provider";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { MeProvider } from "./account/api.ts";
import { App } from "./App.tsx";
import { CONDUCT_PATH } from "./conduct/path.ts";
import { CrashBoundary } from "./CrashBoundary.tsx";
import { EmoteLayer } from "./emotes/Emote.tsx";
import { ToastProvider } from "./Toasts.tsx";
import { loadGameLocale } from "./i18n/index.ts";
import { PRIVACY_PATH } from "./privacy/path.ts";
import { AccountNotices } from "./sanctions/AccountNotices.tsx";
import { SiteNav } from "./site/SiteNav.tsx";
import "./styles.css";
import "./uiScale.ts";
import "./hudPixels.ts";
import { scheduleUiStatePreload } from "./preloadUiStates.ts";

// Client-side routes (React Router, declarative mode). The Worker serves index.html for any unknown path
// (`not_found_handling` in server/wrangler.jsonc) and Vite does the same in dev, so a reload on any route works.

// The ship map editor, in dev builds only (`npm run dev`, then /editor): never in a production bundle.
const ShipEditor = import.meta.env.DEV ? lazy(() => import("./editor/ShipEditor.tsx")) : null;
// The mush2 design kit, a showcase of our own components, also dev builds only (/design-kit-mush2, one page per component).
const Mush2Kit = import.meta.env.DEV ? lazy(() => Promise.all([import("./designKit/Mush2Kit.tsx"), loadGameLocale()]).then(([mod]) => mod)) : null;
// The finished games list (#155), at /games: loaded only when first visited.
const GamesPage = lazy(() => import("./games/GamesPage.tsx"));
// A finished game's replay (#370), at /replay/<id>: loaded only when first visited, alongside the game UI text.
// A finished game's page (#792), at /games/:id: the end screen, with the game locale it needs, as the replay loads it.
const FinishedGamePage = lazy(() => Promise.all([import("./games/FinishedGamePage.tsx"), loadGameLocale()]).then(([mod]) => mod));
// A player's public profile (#806), at /players/:publicId: also loaded only when first visited.
const ProfilePage = lazy(() => import("./profile/ProfilePage.tsx"));
const ReplayPage = lazy(() => Promise.all([import("./replay/ReplayPage.tsx"), loadGameLocale()]).then(([mod]) => mod));
// The ships to watch (#846), at /watch, and one of them four cycles late, at /watch/<id>, with the game UI text it needs.
const WatchPage = lazy(() => import("./watch/WatchPage.tsx"));
const WatchShipPage = lazy(() => Promise.all([import("./watch/WatchShipPage.tsx"), loadGameLocale()]).then(([mod]) => mod));
// The staff page (#352, #77), at /staff/*: also loaded only when first visited. The server checks every staff call.
const StaffPage = lazy(() => import("./staff/StaffPage.tsx"));
// The player's own sanctions (#661), at /sanctions: also loaded only when first visited.
const SanctionsPage = lazy(() => import("./sanctions/SanctionsPage.tsx"));
// The code of conduct (#290), at /rules: also loaded only when first visited.
const ConductPage = lazy(() => import("./conduct/ConductPage.tsx"));
// The privacy page (#966), at /privacy: also loaded only when first visited.
const PrivacyPage = lazy(() => import("./privacy/PrivacyPage.tsx"));
// The account's site notifications (#665).
const NotificationsPage = lazy(() => import("./notifications/NotificationsPage.tsx"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* A crash (most often a tab left open across a deploy) reloads or offers Reload instead of a blank page. */}
    <CrashBoundary>
    {/* No style elements from Base UI: the CSP allows no inline styles (web/public/_headers). Their rules are in base.css. */}
    <CSPProvider disableStyleElements>
      <BrowserRouter>
        <ToastProvider>
          {/* The account (/api/me) every page shares, and the site nav, which hides itself on the game and the dev tools. */}
          <MeProvider>
            <SiteNav />
            <AccountNotices />
            <Suspense fallback={null}>
              <Routes>
                <Route path="/games" element={<GamesPage />} />
                <Route path="/games/:id" element={<FinishedGamePage />} />
                <Route path="/players/:publicId" element={<ProfilePage />} />
                <Route path="/replay/:id" element={<ReplayPage />} />
                <Route path="/watch" element={<WatchPage />} />
                <Route path="/watch/:id" element={<WatchShipPage />} />
                <Route path="/staff/*" element={<StaffPage />} />
                <Route path="/sanctions" element={<SanctionsPage />} />
                <Route path={CONDUCT_PATH} element={<ConductPage />} />
                <Route path={PRIVACY_PATH} element={<PrivacyPage />} />
                <Route path="/notifications" element={<NotificationsPage />} />
                {ShipEditor && <Route path="/editor" element={<ShipEditor />} />}
                {Mush2Kit && <Route path="/design-kit-mush2/*" element={<Mush2Kit />} />}
                {/* Everything else: the lobby at / and the game at /play (App has its own routes), and unknown paths. */}
                <Route path="*" element={<App />} />
              </Routes>
            </Suspense>
          </MeProvider>
          <EmoteLayer />
        </ToastProvider>
      </BrowserRouter>
    </CSPProvider>
    </CrashBoundary>
  </StrictMode>,
);

scheduleUiStatePreload();
