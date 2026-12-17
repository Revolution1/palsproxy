import { Link } from "react-router-dom";
import { useState } from "react";
import { Layers } from "lucide-react";
import { useTranslation } from "react-i18next";
import { okSchema, recipeApplicationPreviewSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Modal } from "../../components/ui/common";
import { Feedback, QueryView, queryAccessDenied } from "../circle/common";
import { useCircleCommand, useCircleQuery } from "../circle/hooks";
import { isUnconfirmedMutation } from "../../lib/api";

export function ApplyRecipeToSubscriptions({
  id,
  version,
}: {
  id: string;
  version: number;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        onClick={() => setOpen(true)}
      >
        <Layers className="size-4" aria-hidden="true" />
        {t("recipeApplication.open")}
      </Button>
      {open && (
        <ApplicationReview
          path={`/recipes/${id}/versions/${version}/application`}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

function ApplicationReview({
  path,
  close,
}: {
  path: string;
  close: () => void;
}) {
  const { t } = useTranslation();
  const impact = useCircleQuery(path, recipeApplicationPreviewSchema);
  const command = useCircleCommand(okSchema);
  const data = queryAccessDenied(impact) ? undefined : impact.data;
  return (
    <Modal
      open
      title={t("recipeApplication.open")}
      description={t("recipeApplication.description")}
      onOpenChange={(open) => {
        if (!open && !command.isPending) close();
      }}
    >
      <div className="grid gap-4">
        <QueryView query={impact}>
          {data &&
            (data.subscriptions.length ? (
              <ul className="m-0! max-h-56 list-none divide-y overflow-y-auto p-0!">
                {data.subscriptions.map(({ id, name, status }) => (
                  <li
                    key={id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <Link
                      to={"/subscriptions/" + id}
                      className="min-w-0 underline [overflow-wrap:anywhere]"
                    >
                      {name}
                    </Link>
                    <Badge variant="outline">
                      {t("subscriptions." + status)}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("recipeApplication.empty")}
              </p>
            ))}
        </QueryView>
        {isUnconfirmedMutation(command.error) && (
          <p className="text-sm text-muted-foreground" role="status">
            {t("recipeApplication.uncertain")}
          </p>
        )}
        <Feedback error={command.error} pending={command.isPending} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={command.isPending}
            onClick={close}
          >
            {t("interaction.cancel")}
          </Button>
          <Button
            type="button"
            disabled={
              !data?.subscriptions.length ||
              impact.isFetching ||
              impact.isError ||
              command.isPending
            }
            onClick={() => {
              if (data)
                command.mutate(
                  { path, input: { impact_token: data.impact_token } },
                  {
                    onSuccess: close,
                    onError: (error) => {
                      if (isUnconfirmedMutation(error)) void impact.refetch();
                    },
                  },
                );
            }}
          >
            {t("recipeApplication.apply")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
