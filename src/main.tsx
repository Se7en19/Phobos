import { createRoot } from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./styles/tailwind.css";
import "./styles/phobos.css";
import "./styles/app.css";
import "./styles/settings.css";
import "./styles/composer.css";
import "./styles/ai-composer.css";
import { applyPrefs, loadPrefs, watchSystemTheme } from "./state/prefs";
import App from "./App";

applyPrefs(loadPrefs());
watchSystemTheme();
createRoot(document.getElementById("root")!).render(<App />);
