import { useEffect, useRef, useState } from "react";
import {
  useForm,
  type DefaultValues,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z, ResponseSchema } from "@palsproxy/contracts";
import { ApiError } from "./api";
import { useUnsavedChanges } from "../components/unsaved-changes";

/** RHF owns field state; this hook adds the resource revision and conflict rules. */
export function useVersionedForm<T extends FieldValues>({
  values,
  revision,
  schema,
  initialDirty = false,
  dependencyVersion,
  conflictOnRevision = false,
  readReady = true,
}: {
  values: T;
  revision?: number;
  schema: ResponseSchema<T>;
  initialDirty?: boolean;
  dependencyVersion?: string;
  // Write-only values cannot reveal whether a concurrent revision changed a secret.
  conflictOnRevision?: boolean;
  readReady?: boolean;
}) {
  const form = useForm<T, unknown, T>({
    defaultValues: values as DefaultValues<T>,
    resolver: zodResolver(schema as z.ZodType<T, T>),
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const [base, setBase] = useState({ values, revision, dependencyVersion });
  const [pendingDraft, setPendingDraft] = useState(initialDirty);
  const [forcedConflict, setForcedConflict] = useState(false);
  const dirty = form.formState.isDirty || pendingDraft;
  const guard = useUnsavedChanges(dirty);
  const latest = useRef({ values, revision, dependencyVersion });
  latest.current = { values, revision, dependencyVersion };
  const signature = JSON.stringify(values);
  const baseSignature = JSON.stringify(base.values);
  const newer =
    dependencyVersion !== base.dependencyVersion ||
    (revision !== undefined &&
      base.revision !== undefined &&
      revision > base.revision);
  const stale =
    forcedConflict ||
    (newer && (signature !== baseSignature || (dirty && conflictOnRevision)));
  useEffect(() => {
    if (
      revision === base.revision &&
      dependencyVersion === base.dependencyVersion
    )
      return;
    if (
      revision !== undefined &&
      base.revision !== undefined &&
      revision < base.revision &&
      dependencyVersion === base.dependencyVersion
    )
      return;
    if (!dirty || (!conflictOnRevision && signature === baseSignature)) {
      if (!dirty) form.reset(latest.current.values);
      setBase(latest.current);
      setForcedConflict(false);
    }
  }, [
    revision,
    base.revision,
    dependencyVersion,
    base.dependencyVersion,
    dirty,
    signature,
    baseSignature,
    form.reset,
    conflictOnRevision,
  ]);
  const loadLatest = () => {
    if (!readReady) return;
    guard.discard(() => {
      form.reset(latest.current.values);
      setBase(latest.current);
      setPendingDraft(false);
      setForcedConflict(false);
    });
  };
  const keepDraft = () => {
    if (!readReady) return;
    // Explicit user choice only. No retry or write occurs here.
    const draft = form.getValues();
    form.reset(latest.current.values);
    form.reset(draft, { keepDefaultValues: true });
    setBase(latest.current);
    setForcedConflict(false);
  };
  const accept = (saved: T, action: () => void = () => {}) => {
    form.reset(saved);
    setBase({
      values: saved,
      revision: base.revision === undefined ? undefined : base.revision + 1,
      dependencyVersion: latest.current.dependencyVersion,
    });
    setPendingDraft(false);
    setForcedConflict(false);
    guard.saved(action);
  };
  const report = (error: unknown, prefix = "") => {
    if (!(error instanceof ApiError)) return;
    for (const issue of error.fields) {
      const path = [prefix, ...issue.path]
        .filter((value) => value !== "")
        .join(".");
      if (path)
        form.setError(path as FieldPath<T>, {
          type: "server",
          message: issue.code,
        });
    }
    if (["revision_conflict", "source_sharing_changed"].includes(error.code))
      setForcedConflict(true);
  };
  return {
    form,
    dirty,
    stale,
    revision: base.revision,
    loadLatest,
    keepDraft,
    accept,
    report,
    discard: (action: () => void) => (dirty ? guard.discard(action) : action()),
  };
}
