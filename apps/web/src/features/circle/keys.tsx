import { StatusBadge } from "../../components/status-badge";
import { Trash2, Ban, Check, Copy, KeyRound } from "lucide-react";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableCell,
  TableRow,
} from "../../components/ui/table";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../components/ui/collapsible";
import {
  AutomationGuide,
  AutomationTasks,
  AutomationDocs,
  KeySetup,
} from "./automation-guide";
import { useContext, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuthState, useGithubLogin } from "../auth/hooks";
import { useTranslation } from "react-i18next";
import {
  personalAccessSchema,
  keysResponseSchema,
  keyCreatedSchema,
  okSchema,
} from "@palsproxy/contracts";
import { ActorContext, useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Feedback, Pager } from "./common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { ApiError, isUnconfirmedMutation } from "../../lib/api";
import { Label } from "../../components/ui/label";
import { SelectField } from "../../components/fields";
import { Heading, Modal } from "../../components/ui/common";
import { formatDate } from "../../i18n";
import { ConfirmAction } from "../../components/confirm-action";
import { useUnsavedChanges } from "../../components/unsaved-changes";
const draftKey = "palsproxy.apiKeyDraft";
type KeyDraft = { name: string; days: string; result: string };

function resumeDraft(
  actor: string,
  result: string | null,
): KeyDraft | undefined {
  if (!result) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey) ?? "null");
    if (
      saved?.actor === actor &&
      saved.until > Date.now() &&
      typeof saved.name === "string" &&
      (saved.days === "never" || /^[1-9]\d*$/.test(saved.days))
    ) {
      return { name: saved.name, days: saved.days, result };
    }
  } catch {
    // No draft to restore when browser storage is unavailable.
  }
}

export function ApiKeys() {
  const actor = useContext(ActorContext);
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useState(() =>
    resumeDraft(actor, params.get("keyAuth")),
  );
  useEffect(() => {
    if (!params.has("keyAuth")) return;
    try {
      sessionStorage.removeItem(draftKey);
    } catch {}
    setParams({}, { replace: true });
  }, [params, setParams]);
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    [creating, setCreating] = useState(!!draft),
    query = useCircleQuery("/api-keys", keysResponseSchema, cursor),
    action = useCircleCommand(okSchema);
  return (
    <div className="space-y-4">
      <Heading
        title={t("shell.automation")}
        action={<AutomationDocs />}
        description={t("automationGuide.description")}
      />
      <AutomationGuide createKey={() => setCreating(true)} />
      <section className="space-y-3 rounded-lg border px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2>{t("circle.keys")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("circle.keyHint")}
            </p>
          </div>
          <Button size="sm" onClick={() => setCreating(true)}>
            <KeyRound aria-hidden="true" /> {t("circle.createKey")}
          </Button>
        </div>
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
                  const expired =
                    k.expires_at !== null && k.expires_at * 1000 <= Date.now();
                  const revoked = k.revoked_at !== null;
                  const remove = revoked || expired;
                  const label = t(
                    remove ? "circle.deleteKey" : "circle.revoke",
                  );
                  const expiry =
                    k.expires_at === null
                      ? t("automationGuide.never")
                      : formatDate(k.expires_at);
                  return (
                    <TableRow key={k.id}>
                      <TableCell
                        data-label={t("circle.keyName")}
                        className="whitespace-normal [overflow-wrap:anywhere] font-medium"
                      >
                        {k.name}
                      </TableCell>
                      <TableCell data-label={t("circle.keyStatus")}>
                        <StatusBadge
                          tone={revoked ? "secondary" : expired ? "warning" : "success"}
                          icon={revoked ? Ban : undefined}
                        >
                          {t(
                            revoked
                              ? "circle.revoked"
                              : expired
                                ? "circle.keyExpired"
                                : "circle.keyActive",
                          )}
                        </StatusBadge>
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
                            (k.expires_at === null
                              ? expiry
                              : t("circle.keyExpires", { date: expiry })) +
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
                              variant="dangerGhost"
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
            <p className="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground">
              {t("circle.emptyKeys")}
            </p>
          )}
          <Pager
            cursor={cursor}
            next={query.data?.next_cursor}
            onChange={setCursor}
          />
        </QueryView>
      </section>
      <AutomationTasks />
      {creating && !params.has("keyAuth") && (
        <KeyCreator
          draft={draft}
          close={() => {
            setDraft(undefined);
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}
function KeyCreator({ close, draft }: { close: () => void; draft?: KeyDraft }) {
  const github = useGithubLogin();
  const auth = useAuthState(false);
  const session = auth.session.data?.session;
  const [storageFailed, setStorageFailed] = useState(false);
  const { t } = useTranslation(),
    mutation = useCircleCommand(keyCreatedSchema),
    [days, setDays] = useState(draft?.days ?? "7"),
    [copied, setCopied] = useState(false),
    [copyFailed, setCopyFailed] = useState(false);
  const access = useCircleQuery("/me/access", personalAccessSchema);
  const maximumDays = access.data?.key_days;
  const effectiveDays =
    maximumDays === undefined
      ? undefined
      : days === "never"
        ? "never"
        : Math.min(Number(days), maximumDays);
  const [name, setName] = useState(draft?.name ?? "");
  const needsAuth = () =>
    auth.methods.data?.github.ready &&
    session &&
    (Date.now() / 1000 - session.authenticated_at > 600 ||
      (mutation.error instanceof ApiError &&
        mutation.error.code === "reauthentication_required"));
  const verifying = github.isPending || github.isSuccess;
  const busy = mutation.isPending || verifying;
  const guard = useUnsavedChanges(
    !verifying && !mutation.data && (name !== "" || days !== "7"),
  );
  return (
    <Modal
      open
      className="[&_[data-slot=dialog-header]]:text-left"
      onOpenChange={(v) => {
        if (!v && !busy) guard.discard(close);
      }}
      title={t(mutation.data ? "automationGuide.created" : "circle.createKey")}
      description={t(mutation.data ? "circle.keyOnce" : "circle.keyCreateHint")}
    >
      {mutation.data ? (
        <div className="grid min-w-0 gap-3">
          <p className="text-sm" role="status">
            {t("automationGuide.save")}
          </p>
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
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="link" className="px-0">
                {t("automationGuide.how")}
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <KeySetup />
            </CollapsibleContent>
          </Collapsible>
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
            if (busy) return;
            if (needsAuth() && session) {
              try {
                sessionStorage.setItem(
                  draftKey,
                  JSON.stringify({
                    actor: session.member.id,
                    name,
                    days: String(effectiveDays),
                    until: Date.now() + 600000,
                  }),
                );
              } catch {
                setStorageFailed(true);
                return;
              }
              github.mutate({ reauthenticate: "api_key" });
              return;
            }
            mutation.mutate({
              path: "/api-keys",
              input: {
                name: name.trim(),
                expires_in_days:
                  effectiveDays === "never" ? null : effectiveDays,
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
              disabled={busy}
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
                  disabled={busy || access.isError}
                >
                  {[...new Set([1, 7, 30, 90, maximumDays])]
                    .filter((value) => value <= maximumDays)
                    .sort((a, b) => a - b)
                    .map((value) => (
                      <option key={value} value={String(value)}>
                        {t("circle.days", { count: value })}
                      </option>
                    ))}
                  <option value="never">{t("automationGuide.never")}</option>
                </SelectField>
              )}
            </QueryView>
          </div>
          {effectiveDays === "never" && (
            <p role="status" className="rounded-md bg-muted p-3 text-sm">
              {t("automationGuide.warning")}
            </p>
          )}
          {needsAuth() ? (
            <div className="space-y-2 text-sm">
              {draft && draft.result !== "ok" && (
                <p role="alert">
                  {t(
                    draft.result === "mismatch"
                      ? "circle.keyMismatch"
                      : "circle.keyVerifyFailed",
                  )}
                </p>
              )}
              <p className="text-muted-foreground">
                {t("circle.keyVerifyHint")}
              </p>
              {storageFailed && (
                <p role="alert">{t("circle.keyStorageFailed")}</p>
              )}
              <Feedback error={github.error} />
            </div>
          ) : (
            <Feedback error={mutation.error} />
          )}
          {isUnconfirmedMutation(mutation.error) && (
            <p className="text-sm text-muted-foreground">
              {t("circle.keyRetryHint")}
            </p>
          )}
          <Button
            type="submit"
            className="min-h-11 w-full"
            disabled={busy || !name.trim() || !access.data || access.isError}
          >
            <KeyRound aria-hidden="true" />{" "}
            {t(needsAuth() ? "circle.keyVerify" : "circle.createKey")}
          </Button>
        </form>
      )}
    </Modal>
  );
}
