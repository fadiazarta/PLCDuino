import { useEffect, useCallback } from "react";
import { useProject } from "@/store/ProjectContext";

/**
 * UnsavedChangesGuard
 * - Warns on browser close/reload when isDirty = true
 * - Does NOT block React-Router navigation (too disruptive for SPA),
 *   but the beforeunload event covers the hard-close case.
 */
export const UnsavedChangesGuard = () => {
  const { state } = useProject();
  const { isDirty, currentProject } = state;

  const handleBeforeUnload = useCallback(
    (e) => {
      if (isDirty && currentProject) {
        e.preventDefault();
        // Modern browsers ignore custom messages, but the prompt still shows.
        e.returnValue = "You have unsaved changes. Are you sure you want to leave?";
        return e.returnValue;
      }
    },
    [isDirty, currentProject]
  );

  useEffect(() => {
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [handleBeforeUnload]);

  // No visible UI — purely side-effect
  return null;
};
