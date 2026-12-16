import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { OutputInputs, Source } from "@palsproxy/contracts";
import { Modal } from "../../components/ui/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { useNodeDescriptions } from "../source-library/use-node-label";
import { OutputAliases } from "./output-aliases";

export function SubscriptionDraftDrawer({
  title,
  close,
  children,
  wide,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      presentation="drawer"
      open
      title={title}
      description={t("detail.draftHint")}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      className={wide ? "sm:max-w-4xl" : undefined}
    >
      <div className="subscription-form grid min-w-0 gap-4">
        {children}
        <div className="sticky bottom-0 flex justify-end border-t bg-background py-3">
          <Button type="button" onClick={close}>
            {t("detail.applyDraft")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function NodeAliases({
  inputs,
  sources,
  loading,
  disabled,
  onChange,
}: {
  inputs: OutputInputs;
  sources: (Source | undefined)[];
  loading: boolean;
  disabled: boolean;
  onChange: (inputs: OutputInputs) => void;
}) {
  const { t } = useTranslation();
  const describe = useNodeDescriptions(sources);
  return inputs.map((input, index) => {
    const source = sources[index];
    return (
      <section
        key={input.source_id}
        className="grid min-w-0 gap-2 border-t pt-4"
      >
        {source ? (
          <>
            <h3 className="break-words">{source.name}</h3>
            <OutputAliases
              input={input}
              nodes={source.nodes}
              nodeLabel={(node) => describe(node.id, node.protocol)}
              disabled={disabled}
              onChange={(updated) =>
                onChange(
                  inputs.map((item) => (item === input ? updated : item)),
                )
              }
            />
          </>
        ) : (
          <p>
            {loading
              ? t("common.loading")
              : t("subscriptionNodes.unavailableSource", { index: index + 1 })}
          </p>
        )}
      </section>
    );
  });
}

export function RenameSubscription({
  name,
  close,
  apply,
}: {
  name: string;
  close: () => void;
  apply: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(name);
  return (
    <Modal
      open
      title={t("detail.rename")}
      description={t("detail.renamed")}
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) {
            apply(value.trim());
            close();
          }
        }}
      >
        <div className="grid gap-2">
          <Label htmlFor="subscription-name">{t("subscriptions.name")}</Label>
          <Input
            id="subscription-name"
            required
            maxLength={80}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>
            {t("interaction.cancel")}
          </Button>
          <Button type="submit" disabled={!value.trim()}>
            {t("detail.applyDraft")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
