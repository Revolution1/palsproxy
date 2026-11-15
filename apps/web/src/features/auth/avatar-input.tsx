import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { avatarMaxDimension, avatarMaxBytes } from "@palsproxy/contracts";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Button } from "../../components/ui/button";
import { MemberAvatar } from "../../components/member-avatar";

async function readAvatar(file: File) {
  if (
    file.size > 5 * 1024 * 1024 ||
    !["image/png", "image/jpeg", "image/webp"].includes(file.type)
  )
    throw new Error("invalid_avatar");
  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > 16_000_000)
      throw new Error("invalid_avatar");
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      avatarMaxDimension / Math.max(image.width, image.height),
    );
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("invalid_avatar");
    // Leave space for the server's canonical PNG encoding.
    for (let attempt = 0; attempt < 4; attempt++) {
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/png").split(",")[1];
      if (data && atob(data).length <= avatarMaxBytes * 0.75) return data;
      canvas.width = Math.max(1, Math.floor(canvas.width * 0.75));
      canvas.height = Math.max(1, Math.floor(canvas.height * 0.75));
    }
    throw new Error("invalid_avatar");
  } finally {
    image.close();
  }
}

export function AvatarInput({
  member,
  preview,
  disabled,
  onChange,
  onBusy,
}: {
  member: { id: string; display_name: string; avatar_hash?: string | null };
  preview?: string | null;
  disabled: boolean;
  onChange: (png: string | null) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <div className="grid gap-3">
      <Label className="m-0!" htmlFor="member-avatar">
        {t("circle.avatar")}
      </Label>
      <div className="flex flex-wrap items-center gap-4">
        <MemberAvatar
          member={member}
          preview={preview}
          className="size-16 shrink-0"
        />
        <div className="grid min-w-0 flex-1 gap-2">
          <Input
            ref={fileInput}
            hidden
            className="hidden!"
            tabIndex={-1}
            id="member-avatar"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={disabled}
            aria-describedby="member-avatar-hint"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setError(false);
              onBusy(true);
              try {
                onChange(await readAvatar(file));
              } catch {
                setError(true);
              } finally {
                onBusy(false);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            disabled={disabled}
            onClick={() => fileInput.current?.click()}
          >
            {t("circle.chooseAvatar")}
          </Button>
          <Button
            className="justify-self-start"
            type="button"
            variant="outline"
            disabled={
              disabled ||
              !(preview ?? (preview === undefined && member.avatar_hash))
            }
            onClick={() => {
              setError(false);
              onChange(null);
            }}
          >
            {t("circle.removeAvatar")}
          </Button>
        </div>
      </div>
      <p id="member-avatar-hint" className="m-0! text-sm text-muted-foreground">
        {t("circle.avatarHint")}
      </p>
      {error && <p role="alert">{t("errors.invalid_avatar")}</p>}
    </div>
  );
}
