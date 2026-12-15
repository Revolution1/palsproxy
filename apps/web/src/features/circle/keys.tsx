import { Trash2, Ban, Check, Copy, KeyRound } from "lucide-react";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableCell,
  TableRow,
} from "../../components/ui/table";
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
    action = useCircleCommand(okSchema);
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
        <Feedback error={action.error} />
        <QueryView query={query}>
          {query.data?.items.length ? (
            <Table
              className="responsive-table api-key-table"
              aria-label={t("circle.keys")}
            >
              <TableHeader>
                <TableRow>
                  <TableHead>{t("circle.keyName")}</TableHead>
                  <TableHead>{t("circle.keyStatus")}</TableHead>
                  <TableHead>{t("circle.keyLastCheck")}</TableHead>
                  <TableHead>{t("circle.keyExpiry")}</TableHead>
                  <TableHead className="text-right">
                    {t("circle.keyAction")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.items.map((k) => {
                  const expired = k.expires_at * 1000 <= Date.now();
                  const revoked = k.revoked_at !== null;
                  const remove = revoked || expired;
                  const label = t(
                    remove ? "circle.deleteKey" : "circle.revoke",
                  );
                  const expiry = formatDate(k.expires_at);
                  return (
                    <TableRow key={k.id}>
                      <TableCell
                        data-label={t("circle.keyName")}
                        className="whitespace-normal [overflow-wrap:anywhere] font-medium"
                      >
                        {k.name}
                      </TableCell>
                      <TableCell data-label={t("circle.keyStatus")}>
                        {t(
                          revoked
                            ? "circle.revoked"
                            : expired
                              ? "circle.keyExpired"
                              : "circle.keyActive",
                        )}
                      </TableCell>
                      <TableCell
                        data-label={t("circle.keyLastCheck")}
                        title={
                          k.last_used_at === null
                            ? undefined
                            : t("automationGuide.lastUsed", {
                                date: formatDate(k.last_used_at),
                              })
                        }
                      >
                        {k.last_used_at === null
                          ? t("automationGuide.neverUsed")
                          : formatDate(k.last_used_at)}
                      </TableCell>
                      <TableCell data-label={t("circle.keyExpiry")}>
                        {expiry}
                      </TableCell>
                      <TableCell
                        data-label={t("circle.keyAction")}
                        className="text-right"
                      >
                        <ConfirmAction
                          title={t("circle.keyConfirm", {
                            action: label,
                            name: k.name,
                          })}
                          confirmLabel={label}
                          description={
                            t("circle.keyExpires", { date: expiry }) +
                            " · " +
                            t(
                              remove
                                ? "interaction.deleteKeyHint"
                                : "interaction.revokeKeyHint",
                            )
                          }
                          error={<Feedback error={action.error} />}
                          disabled={action.isPending}
                          onConfirm={async () => {
                            await action.mutateAsync(
                              remove
                                ? {
                                    path: "/api-keys/" + k.id,
                                    method: "DELETE",
                                  }
                                : { path: "/api-keys/" + k.id + "/revoke" },
                            );
                            if (remove && query.data?.items.length === 1)
                              setCursor("");
                          }}
                          trigger={
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={action.isPending}
                            >
                              {remove ? (
                                <Trash2 aria-hidden="true" />
                              ) : (
                                <Ban aria-hidden="true" />
                              )}
                              {label}
                            </Button>
                          }
                        />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <p>{t("circle.emptyKeys")}</p>
          )}
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        </QueryView>
      </section>
      <AutomationGuide />
      {creating && <KeyCreator close={() => setCreating(false)} />}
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
  const effectiveDays =
    maximumDays === undefined ? undefined : Math.min(Number(days), maximumDays);
  const [name, setName] = useState("");
  const guard = useUnsavedChanges(
    !mutation.data && (name !== "" || days !== "7"),
  );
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
            {copied ? (
              <Check aria-hidden="true" />
            ) : (
              <Copy aria-hidden="true" />
            )}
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
            <Label className="m-0!" htmlFor="key-name">
              {t("circle.keyName")}
            </Label>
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
            <Label className="m-0!" htmlFor="key-validity">
              {t("circle.validity")}
            </Label>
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
            <p className="text-sm text-muted-foreground">
              {t("circle.keyRetryHint")}
            </p>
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
