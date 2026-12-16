import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { machinesResponseSchema } from "@palsproxy/contracts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { Input } from "../../components/ui/input";
import { Button } from "../../components/ui/button";
import { useCircleQuery } from "../circle/hooks";
import { QueryView } from "../circle/common";

type Selection = {
  current: string;
  choose: (id: string) => void;
};

export function MachinePicker({
  name,
  ...selection
}: Selection & { name?: string }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          title={t("monitorView.switch")}
          className="group h-auto w-max max-w-full gap-3 py-1 align-middle text-left whitespace-normal shadow-none hover:border-muted-foreground/40 data-[state=open]:bg-accent"
        >
          <span className="min-w-0 text-xl/7 font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-2xl/7">
            {name ?? t("monitorView.switch")}
          </span>
          <ChevronDown
            aria-hidden
            className="size-5 text-muted-foreground group-hover:text-foreground group-data-[state=open]:rotate-180"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        collisionPadding={12}
        aria-labelledby={undefined}
        aria-label={t("machineListMonitor.choose")}
        className="flex w-80 max-w-[calc(100vw-24px)] flex-col overflow-hidden"
      >
        <ServerChoices {...selection} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Keep the query and search state local to the open menu.
function ServerChoices({ current, choose }: Selection) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const [q, setQuery] = useState("");
  const [cursor, setCursor] = useState("");
  const first = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const query = useCircleQuery(
    "/machines" + (q ? "?q=" + encodeURIComponent(q) : ""),
    machinesResponseSchema,
    cursor,
  );
  const next = query.data?.next_cursor;
  const filtering = draft.trim() !== q;
  useEffect(() => {
    if (!filtering) return;
    const timer = setTimeout(() => {
      setQuery(draft.trim());
      setCursor("");
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, filtering]);

  return (
    <>
      {(draft ||
        q ||
        cursor ||
        next ||
        (query.data?.items.length ?? 0) > 8) && (
        <div className="relative border-b p-1 pb-2">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground"
          />
          <Input
            ref={search}
            type="search"
            aria-label={t("machineFilters.search")}
            placeholder={t("machineFilters.search")}
            className="pl-8"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") return;
              // Keep typing and cursor movement out of the menu's typeahead.
              event.stopPropagation();
              if (event.key === "ArrowDown" || event.key === "Enter") {
                event.preventDefault();
                if (!filtering) first.current?.focus();
              }
            }}
            maxLength={80}
          />
        </div>
      )}
      <div className="max-h-72 min-h-0 overflow-y-auto" key={cursor + ":" + q}>
        <QueryView query={query}>
          {query.isSuccess && (
            <DropdownMenuRadioGroup value={current} onValueChange={choose}>
              {query.data.items.map((machine, index) => (
                <DropdownMenuRadioItem
                  key={machine.id}
                  ref={index === 0 ? first : undefined}
                  value={machine.id}
                  disabled={filtering}
                  onKeyDown={(event) => {
                    if (
                      index === 0 &&
                      event.key === "ArrowUp" &&
                      search.current
                    ) {
                      event.preventDefault();
                      search.current.focus();
                    }
                  }}
                  className="min-h-9 cursor-pointer py-2 [overflow-wrap:anywhere] data-[state=checked]:font-medium data-[state=checked]:text-info"
                >
                  {machine.name}
                </DropdownMenuRadioItem>
              ))}
              {!query.data.items.length && (
                <p
                  role="status"
                  className="px-3 py-4 text-sm text-muted-foreground"
                >
                  {t("machineFilters.empty")}
                </p>
              )}
            </DropdownMenuRadioGroup>
          )}
        </QueryView>
      </div>
      {(cursor || next) && query.isSuccess && (
        <div className="flex justify-between border-t pt-1">
          {cursor && (
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setCursor("");
              }}
            >
              {t("circle.firstPage")}
            </DropdownMenuItem>
          )}
          {next && (
            <DropdownMenuItem
              className="ml-auto"
              onSelect={(event) => {
                event.preventDefault();
                setCursor(next);
              }}
            >
              {t("circle.nextPage")}
              <ArrowRight aria-hidden />
            </DropdownMenuItem>
          )}
        </div>
      )}
    </>
  );
}
