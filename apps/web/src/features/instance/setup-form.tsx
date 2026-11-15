import { useTranslation } from "react-i18next";
import { errorKey } from "../../i18n";
import { useState, type FormEvent } from "react";
import { setupSchema } from "@palsproxy/contracts";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { useInitializeInstance } from "./hooks";
export function SetupForm() {
  const { t } = useTranslation();
  const initialize = useInitializeInstance();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const parsed = setupSchema.safeParse({
      siteName: form.get("siteName"),
      ownerName: form.get("ownerName"),
      ownerEmail: form.get("ownerEmail"),
    });
    if (!parsed.success) {
      setError("errors.invalid_input");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await initialize(parsed.data, secret);
      setSecret("");
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h1>{t("setup.title")}</h1>
      <p>{t("setup.intro")}</p>
      <form noValidate onSubmit={submit} className="instance-form">
        <Label htmlFor="site-name">{t("setup.siteName")}</Label>
        <Input
          id="site-name"
          name="siteName"
          maxLength={80}
          required
          disabled={busy}
        />
        <Label htmlFor="owner-name">{t("setup.ownerName")}</Label>
        <Input
          id="owner-name"
          name="ownerName"
          maxLength={80}
          required
          disabled={busy}
        />
        <Label htmlFor="owner-email">{t("setup.ownerEmail")}</Label>
        <Input
          id="owner-email"
          aria-describedby="owner-email-hint"
          name="ownerEmail"
          type="email"
          maxLength={254}
          required
          disabled={busy}
        />
        <p id="owner-email-hint" className="hint">{t("setup.ownerEmailHint")}</p>
        <Label htmlFor="setup-secret">{t("common.setupSecret")}</Label>
        <Input
          id="setup-secret"
          type="password"
          autoComplete="off"
          minLength={32}
          maxLength={256}
          required
          disabled={busy}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
        <p className="hint">{t("setup.secretHint")}</p>
        {error && <p role="alert">{t(error)}</p>}
        <Button type="submit" disabled={busy}>
          {t(busy ? "setup.busy" : "setup.submit")}
        </Button>
      </form>
    </section>
  );
}
