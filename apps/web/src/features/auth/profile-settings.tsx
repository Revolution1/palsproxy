import { useState } from "react";
import { useTranslation } from "react-i18next";
import { okSchema, type z, type sessionSchema } from "@palsproxy/contracts";
import { useCircleCommand } from "../circle/hooks";
import { Feedback } from "../circle/common";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { useUnsavedChanges } from "../../components/unsaved-changes";
import { AvatarInput } from "./avatar-input";
type Session = z.infer<typeof sessionSchema>;
export function ProfileSettings({ session }: { session: Session }) {
  const { t } = useTranslation(),
    mutation = useCircleCommand(okSchema);
  const [name, setName] = useState(session.member.display_name);
  const [baseline, setBaseline] = useState(session.member.display_name);
  const [bio, setBio] = useState(session.member.bio);
  const [baselineBio, setBaselineBio] = useState(session.member.bio);
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined);
  const [savedPreview, setSavedPreview] = useState<string | null | undefined>(
    undefined,
  );
  const [processing, setProcessing] = useState(false);
  const busy = mutation.isPending || processing;
  const preview =
    avatar === undefined
      ? savedPreview
      : avatar === null
        ? null
        : "data:image/png;base64," + avatar;
  const dirty =
    name !== baseline || bio !== baselineBio || avatar !== undefined;
  useUnsavedChanges(dirty);
  return (
    <section className="panel">
      <h2>{t("circle.profile")}</h2>
      <form
        className="mt-6 grid max-w-xl gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!dirty || busy) return;
          mutation.mutate(
            {
              path: "/me",
              method: "PATCH",
              input: {
                display_name: name,
                bio,
                ...(avatar === undefined ? {} : { avatar_png: avatar }),
              },
            },
            {
              onSuccess: () => {
                setBaseline(name);
                setBaselineBio(bio);
                if (avatar !== undefined) setSavedPreview(preview);
                setAvatar(undefined);
              },
            },
          );
        }}
      >
        <AvatarInput
          member={session.member}
          preview={preview}
          disabled={busy}
          onChange={setAvatar}
          onBusy={setProcessing}
        />
        <div className="grid gap-2">
          <Label className="m-0!" htmlFor="display-name">
            {t("circle.name")}
          </Label>
          <Input
            id="display-name"
            name="display_name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            disabled={busy}
          />
        </div>
        <div className="grid gap-2">
          <Label className="m-0!" htmlFor="member-bio">
            {t("circle.bio")}
          </Label>
          <Textarea
            id="member-bio"
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            maxLength={280}
            disabled={busy}
            aria-describedby="member-bio-hint"
          />
          <p id="member-bio-hint" className="hint m-0!">
            {t("circle.bioHint")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!dirty || busy}>{t("common.submit")}</Button>
          <Button
            type="button"
            variant="outline"
            disabled={!dirty || busy}
            onClick={() => {
              setName(baseline);
              setBio(baselineBio);
              setAvatar(undefined);
              mutation.reset();
            }}
          >
            {t("interaction.cancelChanges")}
          </Button>
        </div>
        <Feedback
          error={mutation.error}
          success={mutation.isSuccess && !dirty}
        />
      </form>
    </section>
  );
}
