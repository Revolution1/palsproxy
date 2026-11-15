import { KeyResourceSummary } from "./key-resource-summary";
import { ResourcePicker } from "./resource-picker";
import { KeyPermissions } from "./key-permissions";
import { AutomationGuide } from "./automation-guide";
import { keyPresets, type KeyPreset } from "./key-presets";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  personalAccessSchema,
  keysResponseSchema,
  keyCreatedSchema,
  okSchema,
  type KeyScope,
  type z,
} from "@palsproxy/contracts";
import { useCircleQuery, useCircleCommand } from "./hooks";
import { QueryView, Feedback, Pager } from "./common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { CheckField, SelectField } from "../../components/fields";
import { Modal } from "../../components/ui/common";
import { HelpTip } from "../../components/help-tip";
import { formatDate } from "../../i18n";
import { ConfirmAction } from "../../components/confirm-action";
import { useUnsavedChanges } from "../../components/unsaved-changes";
export function ApiKeys({ manager }: { manager: boolean }) {
  const { t } = useTranslation(),
    [cursor, setCursor] = useState(""),
    [creating, setCreating] = useState(false),
    query = useCircleQuery("/api-keys", keysResponseSchema, cursor),
    revoke = useCircleCommand(okSchema);
  return (
    <section className="panel space-y-6">
      <div className="flex flex-wrap justify-between gap-3">
        <h2>
          {t("circle.keys")}
          <HelpTip label={t("circle.keys")}>{t("circle.keyHint")}</HelpTip>
        </h2>
        <Button onClick={() => setCreating(true)}>
          {t("circle.createKey")}
        </Button>
      </div>
      <p>{t("circle.keyHint")}</p>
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
                {k.scopes
                  .map((s) => t("circle.scope." + s, { nsSeparator: false }))
                  .join(" · ")}
              </p>
              <KeyResourceSummary
                policy={k.resource_policy}
                scopes={k.scopes}
              />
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
      <AutomationGuide />
      {creating && (
        <KeyCreator manager={manager} close={() => setCreating(false)} />
      )}
    </section>
  );
}
function KeyCreator({
  manager,
  close,
}: {
  manager: boolean;
  close: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(keyCreatedSchema),
    [preset, setPreset] = useState("custom"),
    [scopes, setScopes] = useState<KeyScope[]>(["members:read"]),
    [dnsConnections, setDnsConnections] = useState<string[]>([]),
    [recipes, setRecipes] = useState<string[]>([]),
    [allowRecipeCreate, setAllowRecipeCreate] = useState(false),
    [sources, setSources] = useState<string[]>([]),
    [machines, setMachines] = useState<string[]>([]),
    [allowMachineCreate, setAllowMachineCreate] = useState(false),
    [allowSourceCreate, setAllowSourceCreate] = useState(false),
    [subscriptions, setSubscriptions] = useState<string[]>([]),
    [allowSubscriptionCreate, setAllowSubscriptionCreate] = useState(false),
    [groups, setGroups] = useState<string[]>([]),
    [members, setMembers] = useState<string[]>([]),
    [allowCreate, setAllowCreate] = useState(false),
    [days, setDays] = useState("7"),
    [copied, setCopied] = useState(false),
    [copyFailed, setCopyFailed] = useState(false);
  const access = useCircleQuery("/me/access", personalAccessSchema);
  const maximumDays = access.data?.key_days ?? 1;
  const effectiveDays = Math.min(Number(days), maximumDays);
  const [name, setName] = useState("");
  const signature = JSON.stringify({
    name,
    scopes,
    recipes,
    dnsConnections,
    allowRecipeCreate,
    sources,
    machines,
    allowMachineCreate,
    allowSourceCreate,
    subscriptions,
    allowSubscriptionCreate,
    groups,
    members,
    allowCreate,
    days,
  });
  const [baseline] = useState(signature);
  const guard = useUnsavedChanges(!mutation.data && signature !== baseline);
  const available: KeyScope[] = manager
    ? [
        "recipes:read",
        "recipes:write",
        "machines:read",
        "machines:write",
        "machines:enroll",
        "dns:read",
        "dns:write",
        "sharing:usage:read",
        "subscriptions:read",
        "subscriptions:write",
        "subscriptions:links",
        "sources:read",
        "sources:write",
        "sources:share",
        "sources:policy",
        "members:read",
        "groups:read",
        "groups:manage",
        "members:manage",
        "site:manage",
        "invitations:manage",
        "activity:read",
        "profile:write",
        "notices:read",
        "invitations:read",
        "invitations:write",
      ]
    : [
        "recipes:read",
        "recipes:write",
        "machines:read",
        "machines:write",
        "machines:enroll",
        "dns:read",
        "dns:write",
        "sharing:usage:read",
        "subscriptions:read",
        "subscriptions:write",
        "subscriptions:links",
        "sources:read",
        "sources:write",
        "sources:share",
        "sources:policy",
        "members:read",
        "groups:read",
        "activity:read",
        "profile:write",
        "notices:read",
        "invitations:read",
        "invitations:write",
      ];
  return (
    <Modal
      open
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
            {t(copied ? "common.copied" : "circle.copyKey")}
          </Button>
          {copyFailed && <p role="alert">{t("circle.keyCopyFailed")}</p>}
          <Button variant="outline" onClick={close}>
            {t("circle.done")}
          </Button>
        </div>
      ) : (
        <form
          className="instance-form api-key-form"
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate({
              path: "/api-keys",
              input: {
                name: new FormData(e.currentTarget).get("name"),
                scopes,
                expires_in_days: effectiveDays,
                resource_policy: {
                  dns_connections: {
                    existing_ids: scopes.some((scope) =>
                      scope.startsWith("dns:"),
                    )
                      ? dnsConnections
                      : [],
                    allow_create: false,
                  },
                  recipes: {
                    existing_ids: recipes,
                    allow_create:
                      allowRecipeCreate && scopes.includes("recipes:write"),
                  },
                  machines: {
                    existing_ids: scopes.some((s) => s.startsWith("machines:"))
                      ? machines
                      : [],
                    allow_create:
                      allowMachineCreate && scopes.includes("machines:write"),
                  },
                  subscriptions: {
                    existing_ids: subscriptions,
                    allow_create:
                      allowSubscriptionCreate &&
                      scopes.includes("subscriptions:write"),
                  },
                  sources: {
                    existing_ids: sources,
                    allow_create:
                      allowSourceCreate && scopes.includes("sources:write"),
                  },
                  groups: {
                    existing_ids: groups,
                    allow_create:
                      allowCreate && scopes.includes("groups:manage"),
                  },
                  members: { existing_ids: members },
                },
              },
            });
          }}
        >
          <Label htmlFor="key-name">{t("circle.keyName")}</Label>
          <Input
            id="key-name"
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
            disabled={mutation.isPending}
          />
          <Label htmlFor="key-preset">{t("keyPresets.label")}</Label>
          <SelectField
            id="key-preset"
            value={preset}
            disabled={mutation.isPending}
            onChange={(event) => {
              const value = event.target.value;
              setPreset(value);
              if (value === "custom") return;
              setScopes([...keyPresets[value as KeyPreset]]);
              setDnsConnections([]);
              setRecipes([]);
              setSources([]);
              setMachines([]);
              setSubscriptions([]);
              setGroups([]);
              setMembers([]);
              setAllowRecipeCreate(false);
              setAllowMachineCreate(false);
              setAllowSourceCreate(false);
              setAllowSubscriptionCreate(false);
              setAllowCreate(false);
            }}
          >
            <option value="custom">{t("keyPresets.custom")}</option>
            {Object.keys(keyPresets).map((key) => (
              <option key={key} value={key}>
                {t("keyPresets." + key)}
              </option>
            ))}
          </SelectField>
          <p className="hint">{t("keyPresets.hint")}</p>
          <Label>{t("circle.permissions")}</Label>
          <KeyPermissions
            available={available}
            selected={scopes}
            disabled={mutation.isPending}
            onChange={(value) => {
              setPreset("custom");
              setScopes(value);
            }}
          />
          {scopes.some((s) => s.startsWith("dns:")) && (
            <ResourcePicker
              kind="dns-connections"
              selected={dnsConnections}
              onChange={setDnsConnections}
              disabled={mutation.isPending}
            />
          )}
          {scopes.some((s) => s.startsWith("subscriptions:")) && (
            <>
              <ResourcePicker
                kind="subscriptions"
                selected={subscriptions}
                onChange={setSubscriptions}
                disabled={mutation.isPending}
              />
              <p className="hint">{t("circle.subscriptionKeyHint")}</p>
            </>
          )}
          {scopes.some((s) => s.startsWith("recipes:")) && (
            <ResourcePicker
              kind="recipes"
              selected={recipes}
              onChange={setRecipes}
              disabled={mutation.isPending}
            />
          )}
          {scopes.includes("recipes:write") && (
            <label className="flex gap-2 items-center">
              <CheckField
                checked={allowRecipeCreate}
                disabled={mutation.isPending}
                onChange={(e) => setAllowRecipeCreate(e.target.checked)}
              />
              {t("recipes.allowCreate")}
            </label>
          )}
          {scopes.some((s) => s.startsWith("machines:")) && (
            <>
              <ResourcePicker
                kind="machines"
                selected={machines}
                onChange={setMachines}
                disabled={mutation.isPending}
              />
              <p className="hint">{t("machines.keyHint")}</p>
            </>
          )}
          {scopes.includes("machines:write") && (
            <label className="flex gap-2 items-center">
              <CheckField
                checked={allowMachineCreate}
                disabled={mutation.isPending}
                onChange={(e) => setAllowMachineCreate(e.target.checked)}
              />
              {t("machines.allowCreate")}
            </label>
          )}
          {scopes.includes("subscriptions:write") && (
            <label className="flex gap-2 items-center">
              <CheckField
                checked={allowSubscriptionCreate}
                disabled={mutation.isPending}
                onChange={(e) => setAllowSubscriptionCreate(e.target.checked)}
              />
              {t("circle.allowSubscriptionCreate")}
            </label>
          )}
          {scopes.some(
            (s) => s.startsWith("sources:") || s === "sharing:usage:read",
          ) && (
            <ResourcePicker
              kind="sources"
              selected={sources}
              onChange={setSources}
              disabled={mutation.isPending}
            />
          )}
          {scopes.includes("sources:write") && (
            <label className="flex gap-2 items-center">
              <CheckField
                checked={allowSourceCreate}
                disabled={mutation.isPending}
                onChange={(e) => setAllowSourceCreate(e.target.checked)}
              />
              {t("sources.add")}
            </label>
          )}
          {scopes.some((s) => s.startsWith("groups:")) && (
            <ResourcePicker
              kind="groups"
              selected={groups}
              onChange={setGroups}
              disabled={mutation.isPending}
            />
          )}
          {scopes.includes("groups:manage") && (
            <label className="flex gap-2 items-center">
              <CheckField
                checked={allowCreate}
                disabled={mutation.isPending}
                onChange={(e) => setAllowCreate(e.target.checked)}
              />
              {t("circle.allowCreate")}
            </label>
          )}
          {scopes.includes("members:manage") && (
            <ResourcePicker
              kind="members"
              selected={members}
              onChange={setMembers}
              disabled={mutation.isPending}
            />
          )}
          <p className="hint">{t("circle.emptySelection")}</p>
          <SelectField
            aria-label={t("circle.validity")}
            value={String(effectiveDays)}
            onChange={(e) => setDays(e.target.value)}
            disabled={mutation.isPending}
          >
            {[
              ...new Set(
                [1, 7, 30, 90, maximumDays].filter((d) => d <= maximumDays),
              ),
            ]
              .sort((a, b) => a - b)
              .map((d) => (
                <option key={d} value={String(d)}>
                  {t("circle.days", { count: d })}
                </option>
              ))}
          </SelectField>
          <Feedback error={mutation.error} />
          <Button
            disabled={
              mutation.isPending ||
              !scopes.length ||
              !access.data ||
              access.isError
            }
          >
            {t("circle.createKey")}
          </Button>
        </form>
      )}
    </Modal>
  );
}
