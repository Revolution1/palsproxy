import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { subscriptionsResponseSchema } from "@palsproxy/contracts";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { SelectField } from "../../components/fields";
import { useCircleQuery } from "../circle/hooks";
import { QueryView, Pager } from "../circle/common";
export function UseSource({
  sourceId,
  sourceIds,
  existingOnly = false,
  close,
}: {
  sourceId?: string;
  sourceIds?: string[];
  existingOnly?: boolean;
  close: () => void;
}) {
  const { t } = useTranslation();
  const ids = sourceIds ?? (sourceId ? [sourceId] : []);
  const navigate = useNavigate();
  const [cursor, setCursor] = useState("");
  const [selected, setSelected] = useState("");
  const query = useCircleQuery(
    "/subscriptions",
    subscriptionsResponseSchema,
    cursor,
  );
  return (
    <Modal
      open
      onOpenChange={(open) => !open && close()}
      title={t("shell.useSource")}
      description={t("shell.useSourceHint")}
    >
      {!existingOnly && (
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
            <Button
              variant="outline"
              disabled={!selected}
              onClick={() =>
                navigate(
                  `/subscriptions/${selected}?tab=inputs&edit=1&` +
                    new URLSearchParams(
                      ids.length === 1
                        ? { addSource: ids[0] }
                        : { addSources: ids.join(",") },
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
          onChange={setCursor}
        />
      </QueryView>
    </Modal>
  );
}
