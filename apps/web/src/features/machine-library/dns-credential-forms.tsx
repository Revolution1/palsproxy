import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import {
  dnsConnectionCreateSchema,
  dnsConnectionCreatedSchema,
  dnsConnectionRotateSchema,
  dnsConnectionSchema,
  okSchema,
  z,
} from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Modal } from "../../components/ui/common";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { ApiError, isUnconfirmedMutation } from "../../lib/api";
type Connection = z.infer<typeof dnsConnectionSchema>;
type Fields = {
  name: string;
  zone_id: string;
  zone_name: string;
  names: string;
  token: string;
};
export function DNSCredentialEditor({
  host,
  snapshot,
  close,
  created,
}: {
  host: string;
  snapshot?: Connection;
  close: () => void;
  created?: (id: string) => void;
}) {
  const { t } = useTranslation(),
    form = useForm<Fields>({
      defaultValues: {
        name: "",
        zone_id: "",
        zone_name: "",
        names:
          z.ipv4().safeParse(host).success || z.ipv6().safeParse(host).success
            ? ""
            : host,
        token: "",
      },
    }),
    mutation = useCircleCommand(
      z.union([dnsConnectionCreatedSchema, okSchema]),
      { gcTime: 0 },
    ),
    guard = useUnsavedChanges(form.formState.isDirty),
    [validation, setValidation] = useState<unknown>(null),
    uncertain = isUnconfirmedMutation(mutation.error),
    locked = mutation.isPending || uncertain;
  const fieldError = (field: keyof Fields) =>
    form.formState.errors[field] ? (
      <p
        id={"dns-error-" + field}
        role="alert"
        className="text-sm text-destructive"
      >
        {form.formState.errors[field]?.message}
      </p>
    ) : null;
  const dismiss = () => !mutation.isPending && guard.discard(close);
  return (
    <Modal
      open
      title={t(snapshot ? "dnsCredentials.rotate" : "dnsCredentials.add")}
      description={t(
        snapshot ? "dnsCredentials.rotateHint" : "dnsCredentials.createHint",
      )}
      onOpenChange={(open) => !open && dismiss()}
    >
      <form
        noValidate
        className="dns-credential-form flex flex-col gap-4"
        onSubmit={form.handleSubmit((values) => {
          form.clearErrors();
          const input = snapshot
            ? { token: values.token }
            : {
                ...values,
                provider: "cloudflare",
                names: values.names.split(/[\s,]+/).filter(Boolean),
              };
          const parsed = (
            snapshot ? dnsConnectionRotateSchema : dnsConnectionCreateSchema
          ).safeParse(input);
          if (!parsed.success) {
            const fields = new Set<keyof Fields>();
            for (const issue of parsed.error.issues) {
              const field = String(
                issue.path[0] ?? (snapshot ? "token" : "names"),
              );
              if (
                ["name", "zone_id", "zone_name", "names", "token"].includes(
                  field,
                )
              )
                fields.add(field as keyof Fields);
            }
            for (const field of fields)
              form.setError(field, {
                type: "validate",
                message: t("errors.invalid_input"),
              });
            const first = fields.values().next().value;
            if (first) form.setFocus(first);
            setValidation(new ApiError("invalid_input", "Invalid input"));
            return;
          }
          setValidation(null);
          mutation.mutate(
            {
              path: snapshot
                ? "/dns-connections/" + snapshot.id + "/credential"
                : "/dns-connections",
              method: snapshot ? "PUT" : "POST",
              revision: snapshot?.revision,
              input: parsed.data,
            },
            {
              onSuccess: (result) =>
                guard.saved(() => {
                  "id" in result ? created?.(result.id) : close();
                }),
            },
          );
        })}
      >
        {snapshot ? (
          <p className="break-all text-sm">
            {snapshot.name} · {snapshot.zone_name}
          </p>
        ) : (
          <>
            {(["name", "zone_id", "zone_name"] as const).map((field) => (
              <div key={field} className="flex flex-col gap-2">
                <Label htmlFor={"dns-" + field}>
                  {t("dnsCredentials.fields." + field)}
                </Label>
                <Input
                  id={"dns-" + field}
                  {...form.register(field)}
                  aria-invalid={!!form.formState.errors[field]}
                  aria-describedby={
                    form.formState.errors[field]
                      ? "dns-error-" + field
                      : undefined
                  }
                  required
                  maxLength={
                    field === "name" ? 80 : field === "zone_id" ? 32 : 253
                  }
                  disabled={locked}
                  autoComplete="off"
                  spellCheck={false}
                />
                {fieldError(field)}
              </div>
            ))}
            <div className="flex flex-col gap-2">
              <Label htmlFor="dns-names">{t("dnsCredentials.allowed")}</Label>
              <Textarea
                id="dns-names"
                {...form.register("names")}
                aria-invalid={!!form.formState.errors.names}
                required
                maxLength={12000}
                disabled={locked}
                spellCheck={false}
                aria-describedby="dns-names-hint dns-error-names"
              />
              {fieldError("names")}
              <p id="dns-names-hint" className="text-sm text-muted-foreground">
                {t("dnsCredentials.namesHint")}
              </p>
            </div>
          </>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="dns-token">{t("dnsCredentials.token")}</Label>
          <Input
            id="dns-token"
            type="password"
            {...form.register("token")}
            aria-invalid={!!form.formState.errors.token}
            required
            minLength={16}
            maxLength={512}
            autoComplete="new-password"
            disabled={locked}
            spellCheck={false}
            aria-describedby="dns-token-hint dns-error-token"
          />
          {fieldError("token")}
          <p id="dns-token-hint" className="text-sm text-muted-foreground">
            {t("dnsCredentials.tokenHint")}
          </p>
        </div>
        {uncertain && (
          <Alert>
            <AlertDescription>{t("dnsCredentials.uncertain")}</AlertDescription>
          </Alert>
        )}
        <Feedback
          error={validation ?? mutation.error}
          pending={mutation.isPending}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {t(uncertain ? "dnsCredentials.retry" : "common.submit")}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={dismiss}
            disabled={mutation.isPending}
          >
            {t("machines.cancel")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function DNSCredentialRevoke({
  snapshot,
  close,
}: {
  snapshot: Connection;
  close: () => void;
}) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(okSchema, { gcTime: 0 });
  return (
    <Modal
      open
      title={t("dnsCredentials.revoke")}
      description={t("dnsCredentials.revokeHint", { name: snapshot.name })}
      onOpenChange={(open) => !open && !mutation.isPending && close()}
    >
      <Feedback error={mutation.error} pending={mutation.isPending} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={mutation.isPending} onClick={close}>
          {t("machines.cancel")}
        </Button>
        <Button
          variant="destructive"
          disabled={mutation.isPending}
          onClick={() =>
            mutation.mutate(
              {
                path: "/dns-connections/" + snapshot.id + "/revoke",
                revision: snapshot.revision,
              },
              { onSuccess: close },
            )
          }
        >
          {t("dnsCredentials.confirmRevoke")}
        </Button>
      </div>
    </Modal>
  );
}
