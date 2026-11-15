import type { KeyScope } from "@palsproxy/contracts";
import { useTranslation } from "react-i18next";
import { CheckField } from "../../components/fields";

const groups: Record<string, string[]> = {
  sources: ["sources", "sharing"],
  subscriptions: ["subscriptions"],
  recipes: ["recipes"],
  machines: ["machines"],
  dns_connections: ["dns"],
  members: ["members", "groups"],
  account: ["activity", "profile", "notices"],
  administration: ["site", "invitations"],
};

export function KeyPermissions({
  available,
  selected,
  disabled,
  onChange,
}: {
  available: KeyScope[];
  selected: KeyScope[];
  disabled: boolean;
  onChange: (scopes: KeyScope[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3">
      {Object.entries(groups).map(([group, prefixes]) => {
        const scopes = available.filter((scope) =>
          prefixes.includes(scope.split(":")[0]),
        );
        if (!scopes.length) return null;
        return (
          <fieldset key={group} className="min-w-0 rounded-md border px-3 pb-3">
            <legend className="px-1 text-sm font-medium">
              {t("keyResources." + group)} ·{" "}
              {scopes.filter((scope) => selected.includes(scope)).length}/
              {scopes.length}
            </legend>
            <div className="grid gap-2 pt-2">
              {scopes.map((scope) => (
                <label
                  key={scope}
                  className="flex items-start gap-3 text-sm leading-5 py-1"
                >
                  <CheckField
                    checked={selected.includes(scope)}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange(
                        event.target.checked
                          ? [...selected, scope]
                          : selected.filter((value) => value !== scope),
                      )
                    }
                  />
                  <span>
                    {t("circle.scope." + scope, { nsSeparator: false })}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
