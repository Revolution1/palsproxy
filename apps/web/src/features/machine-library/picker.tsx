import { useState } from "react";
import { useTranslation } from "react-i18next";
import { machinesResponseSchema } from "@palsproxy/contracts";
import { Modal } from "../../components/ui/common";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
export function MachinePicker({
  choose,
  close,
}: {
  choose: (id: string) => void;
  close: () => void;
}) {
  const { t } = useTranslation(),
    [draft, setDraft] = useState(""),
    [q, setQuery] = useState(""),
    [cursor, setCursor] = useState("");
  const query = useCircleQuery(
    "/machines" + (q ? "?q=" + encodeURIComponent(q) : ""),
    machinesResponseSchema,
    cursor,
  );
  return (
    <Modal
      open
      title={t("machineListMonitor.choose")}
      description={t("machineListMonitor.pickerHint")}
      onOpenChange={(open) => !open && close()}
    >
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(draft.trim());
          setCursor("");
        }}
      >
        <div className="min-w-0 flex-1 space-y-2">
          <Label htmlFor="monitor-server-search">
            {t("machineFilters.search")}
          </Label>
          <Input
            id="monitor-server-search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={80}
          />
        </div>
        <Button type="submit" variant="outline">
          {t("machineFilters.apply")}
        </Button>
      </form>
      <QueryView query={query}>
        {!query.isError && query.data && (
          <ul className="m-0! list-none space-y-2 p-0!">
            {query.data.items.length ? (
              query.data.items.map((machine) => (
                <li key={machine.id}>
                  <Button
                    variant="outline"
                    className="h-auto w-full justify-start whitespace-normal py-3 text-left break-words"
                    onClick={() => choose(machine.id)}
                  >
                    {machine.name}
                  </Button>
                </li>
              ))
            ) : (
              <li>{t("machineFilters.empty")}</li>
            )}
          </ul>
        )}
        <Pager
          cursor={cursor}
          next={query.isError ? null : query.data?.next_cursor}
          onChange={setCursor}
        />
      </QueryView>
    </Modal>
  );
}
