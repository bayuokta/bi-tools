import { useEffect } from "react";

import { AppShell } from "./components/AppShell";
import { useActionLogging } from "./hooks/useActionLogging";
import { useSessionLog } from "./hooks/useSessionLog";
import { useAppStore } from "./state/app";

export default function App() {
  const theme = useAppStore((state) => state.theme);
  useSessionLog();
  useActionLogging();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  return <AppShell />;
}
