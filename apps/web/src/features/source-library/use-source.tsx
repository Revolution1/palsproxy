import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  subscriptionSourceLimit,
  type Source,
  subscriptionsResponseSchema,
} from "@palsproxy/contracts";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
export function UseSource({
  sources,
  existingOnly = false,
  close,
}: {
  sources: Source[];
  existingOnly?: boolean;
  close: () => void;
}) {
  const { t } = useTranslation();
  const ids = sources.map((s) => s.id);
  const navigate = useNavigate();
  const [cursor, setCursor] = useState("");
  const [selected, setSelected] = useState("");
  const query = useCircleQuery(
    "/subscriptions",
    subscriptionsResponseSchema,
    cursor,
  );
  const target = query.data?.items.find((s) => s.id === selected);
  const duplicates = sources.filter((s) => target?.source_ids.includes(s.id));
  const added = sources.filter((s) => !target?.source_ids.includes(s.id));
  const newIds = added.map((s) => s.id);
  const total = (target?.source_ids.length ?? 0) + added.length;
  return (
    <Modal
      open
      onOpenChange={(open) => !open && close()}
      title={t(existingOnly ? "sourceLibrary.addExisting" : "shell.useSource")}
      description={t(
        existingOnly ? "libraryUX.existingHint" : "shell.useSourceHint",
      )}
    >
      <div className="max-h-32 overflow-auto break-words rounded-md bg-muted p-3 text-sm">
        <strong>{t("sourceLibrary.selected", { count: ids.length })}</strong>
        <p>{sources.map((s) => s.name).join(" · ")}</p>
      </div>
      {(!existingOnly || query.data?.items.length === 0) && (
        <Button
          disabled={!ids.length}
          onClick={() =>
            navigate(
              "/subscriptions/new?" +
                new URLSearchParams(
                  ids.length === 1
                    ? { source: ids[0] }
                    : { sources: ids.join(",") },
                ).toString(),
            )
          }
        >
          {t("subscriptions.create")}
        </Button>
      )}
      <QueryView query={query}>
        {query.data?.items.length ? (
          <>
            {!existingOnly && (
              <p className="text-sm font-semibold">
                {t("sourceLibrary.addExisting")}
              </p>
            )}
            <SelectField
              aria-label={t("shell.existingSubscription")}
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">{t("shell.existingSubscription")}</option>
              {query.data.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </SelectField>
            {target && (
              <div
                role="status"
                className="grid max-h-40 gap-1 overflow-auto break-words text-sm"
              >
                {added.length > 0 && (
                  <p>
                    {t("libraryUX.add", {
                      names: added.map((s) => s.name).join(" · "),
                    })}
                  </p>
                )}
                {duplicates.length > 0 && (
                  <p>
                    {t("libraryUX.skip", {
                      names: duplicates.map((s) => s.name).join(" · "),
                    })}
                  </p>
                )}
                <p
                  className={
                    total > subscriptionSourceLimit
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }
                >
                  {t("libraryUX.capacity", {
                    total,
                    limit: subscriptionSourceLimit,
                  })}
                </p>
                {!added.length && (
                  <Button asChild variant="link">
                    <Link to={"/subscriptions/" + target.id}>
                      {t("libraryUX.open")}
                    </Link>
                  </Button>
                )}
              </div>
            )}
            <Button
              variant="outline"
              disabled={
                !target || !newIds.length || total > subscriptionSourceLimit
              }
              onClick={() =>
                navigate(
                  `/subscriptions/${selected}?tab=inputs&edit=1&` +
                    new URLSearchParams(
                      newIds.length === 1
                        ? { addSource: newIds[0] }
                        : { addSources: newIds.join(",") },
                    ).toString(),
                )
              }
            >
              {t("shell.addExisting")}
            </Button>
          </>
        ) : (
          <p>{t("subscriptions.empty")}</p>
        )}
        <Pager
          cursor={cursor}
          next={query.data?.next_cursor}
          onChange={(value) => {
            setSelected("");
            setCursor(value);
          }}
        />
      </QueryView>
    </Modal>
  );
}
