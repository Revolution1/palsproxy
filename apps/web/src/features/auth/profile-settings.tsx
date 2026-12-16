import { useRef, useState } from "react";
import { ExternalLink, Eye } from "lucide-react";
import { useTranslation } from "react-i18next";
import { okSchema, type z, type sessionSchema } from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { MemberDetails } from "../circle/member-details";
import { MemberAvatar } from "../../components/member-avatar";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { formatNumber } from "../../i18n";

type Session = z.infer<typeof sessionSchema>;
export function ProfileSettings({ session: { member } }: { session: Session }) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(okSchema);
  const [preview, setPreview] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [baseline, setBaseline] = useState({
    display_name: member.display_name,
    bio: member.bio,
  });
  const [draft, setDraft] = useState(baseline);
  const dirty =
    draft.display_name !== baseline.display_name || draft.bio !== baseline.bio;
  const invalid = !draft.display_name.trim();
  const busy = mutation.isPending;
  useUnsavedChanges(dirty);
  return (
    <section className="panel min-w-0">
      <div className="flex items-center flex-wrap gap-2 justify-between">
        <h2 className="m-0!">{t("circle.profile")}</h2>
        <Button
          ref={trigger}
          size="sm"
          variant="ghost"
          onClick={() => setPreview(true)}
        >
          <Eye />
          {t("sessions.viewProfile")}
        </Button>
      </div>
      <p className="mt-2! mb-4! text-sm text-muted-foreground">
        {t("sessions.profileHint")}
      </p>
      <div className="flex items-center gap-3">
        <MemberAvatar member={member} className="size-14" />
        <div className="min-w-0">
          <div className="truncate font-semibold">{member.display_name}</div>
          {member.avatar_url ? (
            <a
              href="https://github.com/settings/profile"
              target="_blank"
              rel="noreferrer"
              className="inline-flex gap-1 items-center text-sm text-muted-foreground hover:underline"
            >
              {t("sessions.avatarSource")} <ExternalLink size={13} />
            </a>
          ) : (
            <span className="text-sm text-muted-foreground">
              {t("sessions.initial")}
            </span>
          )}
        </div>
      </div>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!dirty || busy || invalid) return;
          const input = {
            display_name: draft.display_name.trim(),
            bio: draft.bio.trim(),
          };
          mutation.mutate(
            { path: "/me", method: "PATCH", input },
            {
              onSuccess: () => {
                setBaseline(input);
                setDraft(input);
              },
            },
          );
        }}
      >
        <div className="grid gap-2">
          <Label className="m-0!" htmlFor="display-name">
            {t("circle.name")}
          </Label>
          <Input
            id="display-name"
            value={draft.display_name}
            maxLength={80}
            disabled={busy}
            aria-invalid={invalid}
            aria-describedby={invalid ? "name-error" : undefined}
            onChange={(e) =>
              setDraft({ ...draft, display_name: e.target.value })
            }
          />
          {invalid && (
            <span
              id="name-error"
              role="alert"
              className="text-sm text-destructive"
            >
              {t("sessions.nameRequired")}
            </span>
          )}
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <Label className="m-0!" htmlFor="member-bio">
              {t("circle.bio")}
            </Label>
            <span
              id="bio-length"
              className="text-xs tabular-nums text-muted-foreground"
            >
              {formatNumber(draft.bio.length)} / {formatNumber(280)}
            </span>
          </div>
          <Textarea
            className="min-h-20"
            id="member-bio"
            value={draft.bio}
            maxLength={280}
            disabled={busy}
            aria-describedby="bio-length"
            onChange={(e) => setDraft({ ...draft, bio: e.target.value })}
          />
        </div>
        <div className="flex items-center flex-wrap gap-2">
          <Button disabled={!dirty || busy || invalid}>
            {t(busy ? "common.working" : "common.submit")}
          </Button>
          {dirty && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setDraft(baseline);
                mutation.reset();
              }}
            >
              {t("interaction.cancelChanges")}
            </Button>
          )}
          {mutation.isSuccess && !dirty && (
            <span role="status" className="text-sm text-muted-foreground">
              {t("sessions.saved")}
            </span>
          )}
        </div>
        {mutation.error && <Feedback error={mutation.error} />}
      </form>
      {preview && (
        <MemberDetails
          self
          member={member}
          close={() => setPreview(false)}
          restoreFocus={() => trigger.current?.focus()}
        />
      )}
    </section>
  );
}
