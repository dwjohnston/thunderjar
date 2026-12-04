/**
 * 🤖
 * This file was created with AI
 *
 * Harness: Claude Code
 * Model: claude-opus-5-5
 * Supervising engineer: David Johnston
 *
 * Humans: add your notes here
 */

// The app's stylesheet on every story, and a toolbar toggle between the system's, light and dark themes.
import type { Decorator, Preview } from "@storybook/react-vite";
import "../src/cli/commands/view/app/styles.css";

/** Sets `data-theme` on the root, which styles.css reads to force light or dark. */
const withTheme: Decorator = (Story, { globals }) => {
  const theme = globals.theme as string | undefined;
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  return Story();
};

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "Colour scheme",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "system", title: "System" },
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "system" },
  decorators: [withTheme],
};

export default preview;
