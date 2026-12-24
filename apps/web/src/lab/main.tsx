import { lazy, StrictMode, Suspense, type ComponentType, type LazyExoticComponent } from "react";
import { createRoot } from "react-dom/client";
import "../ui/theme.css";

/**
 * 只在开发时用的样张页（像 iPhone 的 CardLab）：/lab.html?lab=sofy|cards|bodies|things，加 &theme=dark 看深色。
 * 一块一块摆出来对着 iPhone 看，截图自查也用它。不进正式包。整页对话连模拟后端看（scripts/mock-server.ts）。
 */
const labs: Record<string, LazyExoticComponent<ComponentType>> = {
  sofy: lazy(() => import("./sofy.tsx")),
  cards: lazy(() => import("./cards.tsx")),
  bodies: lazy(() => import("./bodies.tsx")),
  things: lazy(() => import("./things.tsx")),
};

const params = new URLSearchParams(location.search);
const theme = params.get("theme");
if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
const Lab = labs[params.get("lab") ?? "sofy"];

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense>{Lab ? <Lab /> : <p style={{ padding: 20 }}>{Object.keys(labs).join(" / ")}</p>}</Suspense>
  </StrictMode>,
);
