import { s } from "../styles/classes";
import { useEffect } from "react";

import { useToastStore } from "../state/toast";

export function Toast() {
  const message = useToastStore((state) => state.message);
  const clear = useToastStore((state) => state.clear);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(clear, 3500);
    return () => window.clearTimeout(timer);
  }, [clear, message]);

  if (!message) return null;
  return (
    <div className={s("toast")} role="status">
      {message}
    </div>
  );
}
