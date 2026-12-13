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
import { applyPrefs, importedPreference, loadPrefs, updatePrefs, watchSystemTheme } from "./state/prefs";
import App from "./App";

applyPrefs(loadPrefs());
watchSystemTheme();
async function start() {
  try {
    const firstImport = !localStorage.getItem("claude-imported");
    const migration = "phobos.rules-migration.v1";
    const mcpMigration = "phobos.mcp-migration.v1";
    const migrateRules = !localStorage.getItem(migration);
    const migrateMcp = !localStorage.getItem(mcpMigration);
    if (firstImport || migrateRules || migrateMcp) {
      const imported = await personalDefaults();
      if (imported) {
        const prefs = loadPrefs();
        const personalRules = importedPreference(prefs.personalRules, imported.personalRules, migrateRules ? imported.previousRules : null, firstImport);
        const personalMcp = importedPreference(prefs.personalMcp, imported.personalMcp, migrateMcp ? imported.previousMcp : null, firstImport);
        if (personalRules !== prefs.personalRules || personalMcp !== prefs.personalMcp) {
          updatePrefs({ personalRules, personalMcp });
        }
        const saved = loadPrefs();
        if (saved.personalRules === personalRules && saved.personalMcp === personalMcp) {
          localStorage.setItem("claude-imported", "yes");
          localStorage.setItem(migration, "yes");
          if (imported.previousMcp) localStorage.setItem(mcpMigration, "yes");
        }
      }
    }
  } catch (error) { console.error("Could not load personal settings", error); }
  createRoot(document.getElementById("root")!).render(<App />);
}
void start();
