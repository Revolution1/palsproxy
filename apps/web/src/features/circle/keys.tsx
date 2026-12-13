import { Ban, Check, Copy, KeyRound } from "lucide-react";
import { AutomationGuide } from "./automation-guide";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  personalAccessSchema,
  keysResponseSchema,
  keyCreatedSchema,
  okSchema,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Feedback, Pager } from "./common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { isUnconfirmedMutation } from "../../lib/api";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { Heading, Modal } from "../../components/ui/common";
import { formatDate } from "../../i18n";
import { ConfirmAction } from "../../components/confirm-action";
import { useUnsavedChanges } from "../../components/unsaved-changes";
export function ApiKeys() {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    [creating, setCreating] = useState(false),
    query = useCircleQuery("/api-keys", keysResponseSchema, cursor),
    revoke = useCircleCommand(okSchema);
  return (
    <div className="space-y-6">
      <Heading
        title={t("shell.automation")}
        description={t("circle.keyHint")}
        action={
          <Button onClick={() => setCreating(true)}>
            <KeyRound aria-hidden="true" /> {t("circle.createKey")}
          </Button>
        }
      />
      <section className="panel space-y-4">
        <h2>{t("circle.keys")}</h2>
        <Feedback error={revoke.error} />
        <QueryView query={query}>
          <div className="grid gap-3">
            {query.data?.items.map((k) => (
              <article className="rounded-lg border p-4" key={k.id}>
                <div className="flex items-center justify-between gap-3">
                  <strong>{k.name}</strong>
                  <ConfirmAction
                    title={t("circle.revoke")}
                    description={t("interaction.revokeKeyHint")}
                    error={<Feedback error={revoke.error} />}
                    disabled={revoke.isPending || k.revoked_at !== null}
                    onConfirm={() =>
                      revoke.mutateAsync({
                        path: "/api-keys/" + k.id + "/revoke",
                      })
                    }
                    trigger={
                      <Button
                        variant="outline"
                        disabled={revoke.isPending || k.revoked_at !== null}
                      >
                        <Ban aria-hidden="true" />
                        {t(
                          k.revoked_at === null
                            ? "circle.revoke"
                            : "circle.revoked",
                        )}
                      </Button>
                    }
                  />
                </div>
                <p className="hint">
                  {k.last_used_at === null
                    ? t("automationGuide.neverUsed")
                    : t("automationGuide.lastUsed", {
                        date: formatDate(k.last_used_at),
                      })}
                </p>
                <p className="hint">
                  {t("circle.keyExpires", { date: formatDate(k.expires_at) })}
                </p>
              </article>
            ))}
          </div>
          {!query.data?.items.length && <p>{t("circle.emptyKeys")}</p>}
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        </QueryView>
      </section>
      <AutomationGuide />
      {creating && (
        <KeyCreator close={() => setCreating(false)} />
      )}
    </div>
  );
}
function KeyCreator({ close }: { close: () => void }) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(keyCreatedSchema),
    [days, setDays] = useState("7"),
    [copied, setCopied] = useState(false),
    [copyFailed, setCopyFailed] = useState(false);
  const access = useCircleQuery("/me/access", personalAccessSchema);
  const maximumDays = access.data?.key_days;
  const effectiveDays = maximumDays === undefined ? undefined : Math.min(Number(days), maximumDays);
  const [name, setName] = useState("");
  const guard = useUnsavedChanges(!mutation.data && (name !== "" || days !== "7"));
  return (
    <Modal
      open
      className="[&_[data-slot=dialog-header]]:text-left"
      onOpenChange={(v) => {
        if (!v && !mutation.isPending) guard.discard(close);
      }}
      title={t("circle.createKey")}
      description={t("circle.keyCreateHint")}
    >
      {mutation.data ? (
        <div className="instance-form">
          <p role="status">{t("circle.keyOnce")}</p>
          <Input
            aria-label={t("circle.keyValue")}
            readOnly
            value={mutation.data.token}
          />
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(mutation.data!.token);
                setCopied(true);
                setCopyFailed(false);
              } catch {
                setCopied(false);
                setCopyFailed(true);
              }
            }}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {t(copied ? "common.copied" : "circle.copyKey")}
          </Button>
          {copyFailed && <p role="alert">{t("circle.keyCopyFailed")}</p>}
          <Button variant="outline" onClick={close}>
            {t("circle.done")}
          </Button>
        </div>
      ) : (
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (access.isError || effectiveDays === undefined) return;
            mutation.mutate({
              path: "/api-keys",
              input: {
                name: name.trim(),
                expires_in_days: effectiveDays,
              },
            });
          }}
        >
          <div className="grid gap-2">
            <Label className="m-0!" htmlFor="key-name">{t("circle.keyName")}</Label>
            <Input
              id="key-name"
              name="name"
              placeholder={t("circle.keyNameExample")}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              required
              disabled={mutation.isPending}
            />
          </div>
          <div className="grid gap-2">
            <Label className="m-0!" htmlFor="key-validity">{t("circle.validity")}</Label>
            <QueryView query={access}>
              {maximumDays !== undefined && (
                <SelectField
                  id="key-validity"
                  className="min-h-[44px]!"
                  value={String(effectiveDays)}
                  onChange={(e) => setDays(e.target.value)}
                  disabled={mutation.isPending || access.isError}
                >
                  {[...new Set([1, 7, 30, 90, maximumDays])]
                    .filter((value) => value <= maximumDays)
                    .sort((a, b) => a - b)
                    .map((value) => (
                      <option key={value} value={String(value)}>
                        {t("circle.days", { count: value })}
                      </option>
                    ))}
                </SelectField>
              )}
            </QueryView>
          </div>
          <Feedback error={mutation.error} />
          {isUnconfirmedMutation(mutation.error) && (
            <p className="text-sm text-muted-foreground">{t("circle.keyRetryHint")}</p>
          )}
          <Button
            type="submit"
            className="min-h-11 w-full"
            disabled={
              mutation.isPending ||
              !name.trim() ||
              !access.data ||
              access.isError
            }
          >
            <KeyRound aria-hidden="true" /> {t("circle.createKey")}
          </Button>
        </form>
      )}
    </Modal>
  );
}
