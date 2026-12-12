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
import { personalDefaults } from "./ipc";
import { applyPrefs, loadPrefs, updatePrefs, watchSystemTheme } from "./state/prefs";
import App from "./App";

applyPrefs(loadPrefs());
watchSystemTheme();
async function start() {
  try {
    const prefs = loadPrefs();
    if (!localStorage.getItem("claude-imported") && (prefs.personalRules === undefined || prefs.personalMcp === undefined)) {
      const imported = await personalDefaults();
      if (imported) {
        updatePrefs({
          personalRules: prefs.personalRules ?? imported.personalRules,
          personalMcp: prefs.personalMcp ?? imported.personalMcp,
        });
        const saved = loadPrefs();
        if (saved.personalRules !== undefined && saved.personalMcp !== undefined) {
          localStorage.setItem("claude-imported", "yes");
        }
      }
    }
  } catch (error) { console.error("Could not load personal settings", error); }
  createRoot(document.getElementById("root")!).render(<App />);
}
void start();
