import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useBlocker } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertCancelButton,
  AlertDialogAction,
} from "./ui/alert-dialog";

type Guard = {
  register: (id: string, dirty: boolean) => void;
  forget: (id: string) => void;
  discard: (action: () => void) => void;
  saved: (id: string, action: () => void) => void;
};
const Context = createContext<Guard | null>(null);

/** One router blocker covers all mounted forms, including forms in dialogs. */
export function UnsavedChangesProvider({ children, preservesForms }: {
  children: ReactNode;
  preservesForms?: (current: { pathname: string; search: string }, next: { pathname: string; search: string }) => boolean;
}) {
  const { t } = useTranslation();
  const dirty = useRef(new Set<string>());
  const bypass = useRef(false);
  const [action, setAction] = useState<(() => void) | null>(null);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !bypass.current &&
      dirty.current.size > 0 &&
      !preservesForms?.(currentLocation, nextLocation) &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search),
  );
  const register = useCallback((id: string, changed: boolean) => {
    if (changed) dirty.current.add(id);
    else dirty.current.delete(id);
  }, []);
  const forget = useCallback((id: string) => {
    dirty.current.delete(id);
  }, []);
  const discard = useCallback((next: () => void) => {
    if (dirty.current.size) setAction(() => next);
    else next();
  }, []);
  const saved = useCallback((id: string, next: () => void) => {
    dirty.current.delete(id);
    next();
  }, []);
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (!dirty.current.size) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, []);
  const cancel = () => {
    setAction(null);
    if (blocker.state === "blocked") blocker.reset();
  };
  return (
    <Context.Provider value={{ register, forget, discard, saved }}>
      {children}
      <AlertDialog
        open={blocker.state === "blocked" || action !== null}
        onOpenChange={(open) => {
          if (!open) cancel();
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle className="font-semibold text-lg">
            {t("interaction.unsavedTitle")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">
            {t("interaction.unsavedHint")}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertCancelButton>
              {t("interaction.keepEditing")}
            </AlertCancelButton>
            <AlertDialogAction asChild>
              <Button
                variant="destructive"
                onClick={() => {
                  if (blocker.state === "blocked") blocker.proceed();
                  else if (action) {
                    bypass.current = true;
                    try {
                      action();
                    } finally {
                      bypass.current = false;
                    }
                  }
                  setAction(null);
                }}
              >
                {t("interaction.discard")}
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Context.Provider>
  );
}

export function useUnsavedChanges(dirty: boolean) {
  const guard = useContext(Context);
  if (!guard) throw new Error("UnsavedChangesProvider is required");
  const id = useId();
  const { register, forget, discard, saved } = guard;
  useLayoutEffect(() => {
    register(id, dirty);
  });
  useLayoutEffect(() => () => forget(id), [id, forget]);
  return {
    discard,
    saved: (action: () => void) => saved(id, action),
  };
}
